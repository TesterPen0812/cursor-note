/**
 * Bundles the Electron main process + preload with esbuild.
 *
 * The renderer is built separately by Vite (see `vite.config.ts`). Native
 * modules (`electron`, `better-sqlite3`, and any `*.node` binaries) are kept
 * external — Electron loads them at runtime on the user's Mac; they are never
 * bundled and never run on Replit's Linux container.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const outdir = path.resolve(rootDir, 'dist-electron');
  await rm(outdir, { recursive: true, force: true });

  await esbuild({
    entryPoints: {
      main: path.resolve(rootDir, 'electron/main.ts'),
      preload: path.resolve(rootDir, 'electron/preload.ts'),
    },
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    bundle: true,
    outdir,
    outExtension: { '.js': '.js' },
    // Native + Electron-only modules must stay external and be resolved at
    // runtime by Electron on macOS.
    external: ['electron', 'better-sqlite3', '*.node'],
    sourcemap: 'linked',
    logLevel: 'info',
  });
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
