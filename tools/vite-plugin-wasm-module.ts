// `import f from 'x.wasm?wasm-module'` gives a function returning the module's bytes,
// carried inside the JS chunk, so loading WASM needs no fetch (DESIGN §2.1).
// Register in `plugins`, `worker.plugins` and vitest.config.ts.
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import type { Plugin } from 'vite';

const SUFFIX = '?wasm-module';
const PREFIX = '\0wasm-module:';
const GLUE_WASM_URL = /new URL\((["'])([^"']+\.wasm)\1,\s*import\.meta\.url\)/g;
const OCCT_WASM = /\/node_modules\/occt-import-js\/.*\.wasm$/;

// The LGPL lets a user rebuild with their own OCCT binary (DESIGN §3.1).
function sourceFile(file: string): string {
  const override = process.env.SKADIFY_OCCT_WASM;
  return override && OCCT_WASM.test(file) ? override : file;
}

export function wasmModule(): Plugin {
  return {
    name: 'skadify-wasm-module',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (!id.endsWith(SUFFIX)) return null;
      const resolved = await this.resolve(id.slice(0, -SUFFIX.length), importer, { skipSelf: true });
      return resolved ? PREFIX + resolved.id : null;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const bytes = readFileSync(sourceFile(id.slice(PREFIX.length)));
      const b64 = deflateRawSync(bytes, { level: 9 }).toString('base64');
      return `import { inflateSync } from 'fflate';
const b64 = ${JSON.stringify(b64)};
export default function wasmBinary() {
  const bin = atob(b64);
  const packed = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) packed[i] = bin.charCodeAt(i);
  return inflateSync(packed);
}
`;
    },
    // Emscripten glue computes new URL("<name>.wasm", import.meta.url) even when it is
    // given wasmBinary, and Vite would emit the .wasm as an asset for it. With
    // wasmBinary set the URL is never fetched, so a plain object stands in for it.
    transform(code, id) {
      if (!id.includes('/node_modules/')) return null;
      const out = code.replace(GLUE_WASM_URL, '({ href: $1$2$1 })');
      return out === code ? null : { code: out, map: null };
    },
  };
}
