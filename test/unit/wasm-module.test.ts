import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Module from 'manifold-3d';
// Resolved and loaded by the plugin registered in vitest.config.ts, then evaluated in Node.
import manifoldWasm from 'manifold-3d/manifold.wasm?wasm-module';
import { describe, expect, it, vi } from 'vitest';
import { wasmModule } from '../../tools/vite-plugin-wasm-module.ts';

const manifoldDir = fileURLToPath(new URL('../../node_modules/manifold-3d/', import.meta.url));
const wasmFile = join(manifoldDir, 'manifold.wasm');
const PREFIX = '\0wasm-module:'; // the virtual id resolveId gives a ?wasm-module import

describe('?wasm-module import', () => {
  it('yields the exact bytes of the .wasm file', () => {
    expect(Buffer.from(manifoldWasm()).equals(readFileSync(wasmFile))).toBe(true);
  });

  it('initialises manifold from those bytes as wasmBinary', async () => {
    // manifold.d.ts types only locateFile; the Emscripten factory also takes wasmBinary.
    const init = Module as unknown as (config: { wasmBinary: Uint8Array }) => ReturnType<typeof Module>;
    const wasm = await init({ wasmBinary: manifoldWasm() });
    wasm.setup();
    const cube = wasm.Manifold.cube([10, 10, 10], false);
    expect(cube.volume()).toBeCloseTo(1000, 9);
    cube.delete();
  });
});

describe('wasmModule hooks', () => {
  const plugin = wasmModule();
  // Neither hook uses the plugin context.
  const load = plugin.load as (id: string) => string | null;
  const transform = plugin.transform as (code: string, id: string) => { code: string } | null;

  it("rewrites the glue's .wasm URL in node_modules code, so no .wasm asset is emitted", () => {
    const glue = readFileSync(join(manifoldDir, 'manifold.js'), 'utf8');
    expect(glue).toContain('new URL("manifold.wasm",import.meta.url)');
    const out = transform(glue, join(manifoldDir, 'manifold.js'))?.code;
    expect(out).toContain('({ href: "manifold.wasm" })');
    expect(out).not.toMatch(/new URL\([^)]*\.wasm/);
    expect(transform(glue, '/app/src/glue.js')).toBeNull();
  });

  it('reads SKADIFY_OCCT_WASM in place of an occt-import-js binary, and only there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skadify-wasm-'));
    const replacement = join(dir, 'occt.wasm');
    writeFileSync(replacement, new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
    try {
      const manifoldModule = load(PREFIX + wasmFile);
      vi.stubEnv('SKADIFY_OCCT_WASM', replacement);
      expect(load(`${PREFIX}/app/node_modules/occt-import-js/dist/occt-import-js.wasm`)).toBe(load(PREFIX + replacement));
      expect(load(PREFIX + wasmFile)).toBe(manifoldModule);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true });
    }
  });
});
