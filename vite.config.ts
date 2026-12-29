import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';

/**
 * Build targets:
 *   default (CrazyGames): `npm run build`      → dist/
 *   Poki:                 `npm run build:poki` → dist-poki/  (vite --mode poki)
 * The target picks the platform SDK wrapper behind the `@platform-impl` alias.
 */
const POKI_SDK_TAG = '<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>';

function pokiSdkTag(): Plugin {
  return {
    name: 'duggy-poki-sdk',
    // Poki asks for the SDK script inside <head>, before the game code runs.
    transformIndexHtml: (html) => html.replace('</title>', `</title>\n    ${POKI_SDK_TAG}`),
  };
}

export default defineConfig(({ mode }) => {
  const poki = mode === 'poki';
  const platformImpl = poki ? './src/platform/poki.ts' : './src/platform/platform.ts';
  return {
    // Relative base so the build works from any sub-path (portals host games under their own paths).
    base: './',
    resolve: {
      alias: { '@platform-impl': fileURLToPath(new URL(platformImpl, import.meta.url)) },
    },
    plugins: poki ? [pokiSdkTag()] : [],
    build: {
      target: 'es2020',
      outDir: poki ? 'dist-poki' : 'dist',
      // Flat output (index.html + one JS file): the CrazyGames uploader takes loose files, not archives.
      assetsDir: '',
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 1500,
    },
    server: { port: 5173, host: true },
    test: {
      include: ['test/**/*.test.ts'],
      environment: 'node',
    },
  };
});
