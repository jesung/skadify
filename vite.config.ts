import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { buildInfo } from './tools/build-info.ts';
import { site } from './tools/vite-plugin-site.ts';
import { wasmModule } from './tools/vite-plugin-wasm-module.ts';

const siteOutput = site();
const page = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  base: './',
  define: buildInfo(),
  plugins: [wasmModule(), siteOutput.main],
  // Vite applies `plugins` to worker bundles only in dev.
  worker: { format: 'es', plugins: () => [wasmModule(), siteOutput.worker] },
  build: {
    target: 'es2022',
    // The preload polyfill uses fetch, which connect-src 'none' refuses.
    // A chunk loaded by `import()` (viewer, steps) is fetched by that import alone: no <link rel="modulepreload"> is made
    // for it or for what it imports, which the page has already loaded. An HTML entry keeps its own.
    modulePreload: { polyfill: false, resolveDependencies: (_file, deps, { hostType }) => (hostType === 'html' ? deps : []) },
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: {
        index: page('./index.html'),
        privacy: page('./privacy/index.html'),
        help: page('./help/index.html'),
        'fit-test': page('./fit-test/index.html'),
      },
      output: {
        codeSplitting: {
          groups: [
            // lockdown.ts and names.ts alone, so every page can evaluate them before anything else (§2.2)
            { name: 'lockdown', test: /[\\/]src[\\/](lockdown|names)\.ts$/, priority: 2 },
            // three and the viewer: the lazily loaded `viewer` chunk of §3.4
            { name: 'viewer', test: /[\\/]src[\\/]viewer[\\/]|[\\/]node_modules[\\/]three[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
});
