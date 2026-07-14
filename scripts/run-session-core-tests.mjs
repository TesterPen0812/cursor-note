import { mkdir, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { build } from "../desktop/node_modules/esbuild/lib/main.js";
import electronPath from "../desktop/node_modules/electron/index.js";

const outDir = new URL("../desktop/.tmp/session-core-tests/", import.meta.url);
const runtimeOutfile = new URL("agent-runtime.test.mjs", outDir);
const providerOutfile = new URL("codex-ai-provider.test.cjs", outDir);
const storeOutfile = new URL("sqlite-store.test.cjs", outDir);

let status = 1;
try {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await build({
    entryPoints: [new URL("../lib/session-core/test/agent-runtime.test.ts", import.meta.url).pathname],
    outfile: runtimeOutfile.pathname,
    bundle: true,
    platform: "node",
    format: "esm",
    sourcemap: "inline",
    target: "node22",
    logLevel: "warning",
  });
  await build({
    entryPoints: [new URL("../desktop/electron/store/sqlite-store.test.ts", import.meta.url).pathname],
    outfile: storeOutfile.pathname,
    bundle: true,
    platform: "node",
    format: "cjs",
    sourcemap: "inline",
    target: "node22",
    external: ["better-sqlite3"],
    logLevel: "warning",
  });
  await build({
    entryPoints: [new URL("../desktop/electron/adapters/codex-ai-provider.test.ts", import.meta.url).pathname],
    outfile: providerOutfile.pathname,
    bundle: true,
    platform: "node",
    format: "cjs",
    sourcemap: "inline",
    target: "node22",
    logLevel: "warning",
  });

  const coreResult = spawnSync(process.execPath, [
    "--test",
    runtimeOutfile.pathname,
    providerOutfile.pathname,
  ], {
    stdio: "inherit",
  });
  const storeResult = spawnSync(electronPath, [
    "--test",
    storeOutfile.pathname,
  ], {
    stdio: "inherit",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  status = (coreResult.status ?? 1) || (storeResult.status ?? 1);
} finally {
  await rm(outDir, { recursive: true, force: true });
}
process.exitCode = status;
