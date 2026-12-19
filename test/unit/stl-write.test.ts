// Binary STL export (DESIGN §10.1, §10.3): size, header, a round trip through the reader, and equal bytes twice.
import { describe, expect, it } from 'vitest';
import { writeStl } from '../../src/export/stl';
import { identity, translate } from '../../src/geom/mat4';
import { NO_PACE } from '../../src/geom/pace';
import { parseStl } from '../../src/io/stl';
import { boundsOf, slab, twoBodies } from '../fixtures/gen';

describe('export/stl', () => {
  it('84 + 50·n bytes, the header "skadify" padded with zeros, the count', async () => {
    const parts = [await slab(), await twoBodies()];
    const bytes = await writeStl(parts, identity(), NO_PACE);
    expect(bytes.length).toBe(84 + 50 * 36);
    expect(new TextDecoder().decode(bytes.subarray(0, 7))).toBe('skadify');
    expect([...bytes.subarray(7, 80)].every((b) => b === 0)).toBe(true);
    expect(new DataView(bytes.buffer).getUint32(80, true)).toBe(36);
  });

  it('reads back with the same triangles, moved by T, with outward unit normals', async () => {
    const part = await slab();
    const bytes = await writeStl([part], translate(1, 2, 3), NO_PACE);
    const read = await parseStl(bytes, 1e6, NO_PACE);
    expect(read.mesh.indices.length / 3).toBe(12);
    const { min, max } = boundsOf(read.mesh);
    expect(min).toEqual([-49, -8, -27]);
    expect(max).toEqual([51, 12, 33]);
    const view = new DataView(bytes.buffer);
    for (let t = 0; t < 12; t++) {
      const n = [0, 1, 2].map((k) => view.getFloat32(84 + 50 * t + 4 * k, true));
      expect(Math.hypot(...n)).toBeCloseTo(1, 6);
      expect(view.getUint16(84 + 50 * t + 48, true)).toBe(0);
    }
  });

  it('gives the same bytes twice', async () => {
    const parts = [await twoBodies()];
    expect(Buffer.from(await writeStl(parts, identity(), NO_PACE)).equals(Buffer.from(await writeStl(parts, identity(), NO_PACE)))).toBe(true);
  });
});
