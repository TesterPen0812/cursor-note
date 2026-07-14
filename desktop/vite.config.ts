import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// The renderer is loaded from a dev server in development and from the built
// files over file:// in production, so a relative base is required.
const port = Number(process.env.DESKTOP_RENDERER_PORT ?? 5199);

export default defineConfig({
  base: './',
  root: path.resolve(import.meta.dirname),
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/renderer'),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
  },
});
