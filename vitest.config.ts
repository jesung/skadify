import { defineConfig } from 'vitest/config';
import { buildInfo } from './tools/build-info.ts';
import { wasmModule } from './tools/vite-plugin-wasm-module.ts';

export default defineConfig({
  plugins: [wasmModule()],
  define: buildInfo(),
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'node',
    // The manifold-heavy tests take seconds each, and the land gates run while other worktrees load the CPU: at the
    // 5 s default an unrelated slow test timed out a gate (2026-12-17). Times stay bounded; this only stops load flakes.
    testTimeout: 60_000,
    // A ?wasm-module import is a generated JS module; without this, its node_modules
    // path and .wasm extension make Vitest hand it to Node's own loader.
    server: { deps: { inline: [/wasm-module:/] } },
  },
});
