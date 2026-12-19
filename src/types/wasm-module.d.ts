// Imports handled by tools/vite-plugin-wasm-module.ts.
declare module '*?wasm-module' {
  const wasmBinary: () => Uint8Array;
  export default wasmBinary;
}
