import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

const requireFromHere = createRequire(__filename);

const ENV_ALLOWLIST = [
  'HOME',
  'USER',
  'LOGNAME',
  'PATH',
  'SHELL',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'CODEX_HOME',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  '__CF_USER_TEXT_ENCODING',
] as const;

const TARGETS: Record<string, { packageName: string; triple: string }> = {
  'darwin-arm64': { packageName: '@openai/codex-darwin-arm64', triple: 'aarch64-apple-darwin' },
  'darwin-x64': { packageName: '@openai/codex-darwin-x64', triple: 'x86_64-apple-darwin' },
};

const FORBIDDEN_ITEM_TYPES = new Set([
  'command_execution',
  'file_change',
  'mcp_tool_call',
  'web_search',
]);

export type CodexProviderErrorCode =
  | 'codex_auth_missing'
  | 'codex_unavailable'
  | 'codex_timeout'
  | 'codex_cancelled'
  | 'codex_schema_invalid'
  | 'codex_policy_violation'
  | 'codex_failed';

export class CodexProviderError extends Error {
  constructor(
    readonly code: CodexProviderErrorCode,
    message: string,
    readonly fallbackEligible = false,
  ) {
    super(message);
    this.name = 'CodexProviderError';
  }
}

export interface CodexCliRunInput {
  prompt: string;
  outputSchema: object;
  workingDirectory: string;
  signal: AbortSignal;
  model?: string;
  reasoningEffort: 'low' | 'medium' | 'high';
}

export interface CodexCliRunResult {
  finalResponse: string;
  observedItemTypes: string[];
}

export interface CodexCliRunner {
  run(input: CodexCliRunInput): Promise<CodexCliRunResult>;
}

export function buildCodexEnvironment(
  source: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const key of ENV_ALLOWLIST) {
    const value = source[key];
    if (value) environment[key] = value;
  }
  environment.CODEX_INTERNAL_ORIGINATOR_OVERRIDE = 'cursornote_desktop';
  return environment;
}

export function resolveBundledCodexPath(
  platform = process.platform,
  arch = process.arch,
): string {
  const override = process.env.CURSORNOTE_CODEX_PATH?.trim();
  if (override) return override;

  const target = TARGETS[`${platform}-${arch}`];
  if (!target) {
    throw new CodexProviderError(
      'codex_unavailable',
      `Codex is not available for ${platform}-${arch}.`,
      true,
    );
  }

  try {
    const codexPackageJson = requireFromHere.resolve('@openai/codex/package.json');
    const codexPackageRequire = createRequire(codexPackageJson);
    const platformPackageJson = codexPackageRequire.resolve(`${target.packageName}/package.json`);
    return join(dirname(platformPackageJson), 'vendor', target.triple, 'bin', 'codex');
  } catch {
    throw new CodexProviderError(
      'codex_unavailable',
      'The bundled Codex executable is unavailable.',
      true,
    );
  }
}

function classifyExit(stderr: string): CodexProviderError {
  const normalized = stderr.toLowerCase();
  if (
    normalized.includes('not logged in')
    || normalized.includes('unauthorized')
    || normalized.includes('401')
    || normalized.includes('codex login')
  ) {
    return new CodexProviderError(
      'codex_auth_missing',
      'Sign in with ChatGPT is required before the real agent can run.',
      true,
    );
  }
  return new CodexProviderError(
    'codex_failed',
    'The real agent could not complete this request.',
  );
}

function eventItemType(event: unknown): string | null {
  if (!event || typeof event !== 'object') return null;
  const record = event as Record<string, unknown>;
  if (!['item.started', 'item.updated', 'item.completed'].includes(String(record.type))) return null;
  const item = record.item;
  if (!item || typeof item !== 'object') return null;
  const type = (item as Record<string, unknown>).type;
  return typeof type === 'string' ? type : null;
}

function eventAgentText(event: unknown): string | null {
  if (!event || typeof event !== 'object') return null;
  const record = event as Record<string, unknown>;
  if (record.type !== 'item.completed') return null;
  const item = record.item;
  if (!item || typeof item !== 'object') return null;
  const itemRecord = item as Record<string, unknown>;
  return itemRecord.type === 'agent_message' && typeof itemRecord.text === 'string'
    ? itemRecord.text
    : null;
}

export class NativeCodexCliRunner implements CodexCliRunner {
  constructor(
    private readonly executablePath?: string,
    private readonly environment = buildCodexEnvironment(),
  ) {}

  async run(input: CodexCliRunInput): Promise<CodexCliRunResult> {
    if (input.signal.aborted) {
      throw new CodexProviderError('codex_cancelled', 'The agent request was cancelled.');
    }
    await mkdir(input.workingDirectory, { recursive: true });
    const schemaPath = join(input.workingDirectory, 'agent-output.schema.json');
    await writeFile(schemaPath, JSON.stringify(input.outputSchema), { encoding: 'utf8', mode: 0o600 });

    const args = [
      '--sandbox', 'read-only',
      '--ask-for-approval', 'never',
      '--cd', input.workingDirectory,
      '--config', 'web_search="disabled"',
      '--config', 'shell_environment_policy.inherit="none"',
    ];
    if (input.model) args.push('--model', input.model);
    args.push(
      '--config', `model_reasoning_effort="${input.reasoningEffort}"`,
      'exec',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--skip-git-repo-check',
      '--output-schema', schemaPath,
      '--json',
      '--color', 'never',
      '-',
    );

    return new Promise<CodexCliRunResult>((resolve, reject) => {
      let settled = false;
      let finalResponse = '';
      let stderr = '';
      const observedItemTypes = new Set<string>();
      let executablePath: string;
      try {
        executablePath = this.executablePath ?? resolveBundledCodexPath();
      } catch (error) {
        reject(error);
        return;
      }
      const child = spawn(executablePath, args, {
        env: this.environment,
        signal: input.signal,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        if (!child.killed) child.kill();
        if (error) reject(error);
        else resolve({ finalResponse, observedItemTypes: [...observedItemTypes] });
      };

      child.once('error', (error) => {
        if (input.signal.aborted) {
          finish(new CodexProviderError('codex_cancelled', 'The agent request was cancelled.'));
        } else if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          finish(new CodexProviderError('codex_unavailable', 'The Codex executable is unavailable.', true));
        } else {
          finish(new CodexProviderError('codex_failed', 'The real agent could not be started.'));
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < 16_000) stderr += chunk.toString('utf8').slice(0, 16_000 - stderr.length);
      });

      if (!child.stdout || !child.stdin) {
        finish(new CodexProviderError('codex_failed', 'The real agent process could not be opened.'));
        return;
      }

      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
      lines.on('line', (line) => {
        if (settled || !line.trim()) return;
        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          finish(new CodexProviderError('codex_schema_invalid', 'The real agent returned an invalid event stream.'));
          return;
        }
        const itemType = eventItemType(event);
        if (itemType) {
          observedItemTypes.add(itemType);
          if (FORBIDDEN_ITEM_TYPES.has(itemType)) {
            finish(new CodexProviderError(
              'codex_policy_violation',
              'The real agent attempted an operation that Cursor Note does not allow.',
            ));
            return;
          }
        }
        const text = eventAgentText(event);
        if (text != null) finalResponse = text;
        if (event && typeof event === 'object' && (event as Record<string, unknown>).type === 'turn.failed') {
          finish(classifyExit(stderr));
        }
      });

      child.once('close', (code, signal) => {
        lines.close();
        if (settled) return;
        if (input.signal.aborted || signal) {
          finish(new CodexProviderError('codex_cancelled', 'The agent request was cancelled.'));
        } else if (code !== 0) {
          finish(classifyExit(stderr));
        } else if (!finalResponse.trim()) {
          finish(new CodexProviderError('codex_schema_invalid', 'The real agent returned no structured response.'));
        } else {
          finish();
        }
      });

      child.stdin.end(input.prompt);
    });
  }
}
