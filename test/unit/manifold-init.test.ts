import { describe, expect, it, vi } from 'vitest';
import { isSolid, manifold } from '../../src/geom/manifoldBridge';

vi.mock('manifold-3d', () => ({ default: () => Promise.reject(new Error('WebAssembly is unavailable')) }));

const triangle = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(0, 1, 2) };

describe('geom/manifoldBridge init failure', () => {
  it('rejects with wasm-init-failed, not internal, every time', async () => {
    await expect(isSolid(triangle, { triStart: 0, triCount: 1 })).rejects.toMatchObject({ code: 'wasm-init-failed' });
    await expect(manifold()).rejects.toMatchObject({ code: 'wasm-init-failed' });
  });
});
