/**
 * Desktop dev launcher (macOS).
 *
 * 1. Bundles the Electron main + preload with esbuild (build.mjs).
 * 2. Starts the Vite renderer dev server.
 * 3. Waits for it to answer, then launches Electron pointed at the dev URL.
 *
 * Requires the native builds to be approved first (see README "First-time setup").
 */
import { spawn } from 'node:child_process';
import process from 'node:process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PORT = process.env.DESKTOP_RENDERER_PORT ?? '5199';
const URL = `http://localhost:${PORT}`;

function run(command, args, extraEnv = {}) {
  return spawn(command, args, {
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

function runToCompletion(command, args) {
  return new Promise((resolve, reject) => {
    const child = run(command, args);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`)),
    );
    child.on('error', reject);
  });
}

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw new Error(`Vite dev server never came up at ${url}`);
}

async function main() {
  console.log('[dev] bundling electron main + preload...');
  await runToCompletion('node', ['build.mjs']);

  console.log('[dev] starting vite renderer...');
  const vite = run('pnpm', ['exec', 'vite'], { DESKTOP_RENDERER_PORT: PORT });

  await waitForServer(URL);

  console.log('[dev] launching electron...');
  // The `electron` package's main export is the path to the binary.
  const electronBinary = require('electron');
  const electron = run(electronBinary, ['.'], { ELECTRON_RENDERER_URL: URL });

  const shutdown = () => {
    vite.kill();
    electron.kill();
    process.exit(0);
  };
  electron.on('exit', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
