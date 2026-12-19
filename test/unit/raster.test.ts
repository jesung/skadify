import { describe, expect, it } from 'vitest';
import { NO_PACE } from '../../src/geom/pace';
import { countIn, distanceToEdge, EDGE_EPS, fitsIn, maskOver, PACE_CELLS, perimeterMin, rasterise, rectFill, summedArea } from '../../src/geom/raster';
import { FIT_FULL, FIT_PAIR, FIT_SOLO } from '../../src/geom/tolerances';
import type { Mask2D, TriMesh } from '../../src/geom/types';
import { mulberry32 } from '../fixtures/gen';

/** The xy plane as the mask's plane: x along u, y along v. */
const XY = { o: [0, 0, 0] as [number, number, number], u: [1, 0, 0] as [number, number, number], v: [0, 1, 0] as [number, number, number] };
const flat = (xy: number[][]): Pick<TriMesh, 'positions' | 'indices'> => ({
  positions: Float32Array.from(xy.flatMap(([x = 0, y = 0]) => [x, y, 0])),
  indices: Uint32Array.from(xy.map((_, i) => i)),
});
const setCells = (m: Mask2D): number => m.data.reduce((n, x) => n + x, 0);

describe('geom/raster (§6.6 fit probe)', () => {
  it('counts any rectangle of 200 seeded masks as a brute-force count does', async () => {
    const r = mulberry32(1);
    for (let k = 0; k < 200; k++) {
      const [w, h] = [1 + Math.floor(r() * 40), 1 + Math.floor(r() * 40)];
      const mask: Mask2D = { x0: 0, z0: 0, cell: 1, w, h, data: Uint8Array.from({ length: w * h }, () => (r() < 0.6 ? 1 : 0)) };
      const sat = await summedArea(mask, NO_PACE);
      const i0 = Math.floor(r() * w), j0 = Math.floor(r() * h);
      const i1 = i0 + 1 + Math.floor(r() * (w - i0)), j1 = j0 + 1 + Math.floor(r() * (h - j0));
      let brute = 0;
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) brute += mask.data[j * w + i] ?? 0;
      expect(countIn(sat, w, i0, j0, i1, j1), `mask ${k}`).toBe(brute);
    }
  });

  it('sets the cells whose centres a triangle covers, its edges included, in either winding', async () => {
    // Corners on cell centres: the 21 centres with i + j ≤ 5 lie inside or on an edge.
    const tri = [[0.5, 0.5], [5.5, 0.5], [0.5, 5.5]];
    for (const corners of [tri, [...tri].reverse()]) {
      const mask = maskOver([0, 0], [6, 6], 1);
      expect([mask.x0, mask.z0, mask.w, mask.h]).toEqual([-1, -1, 8, 8]);
      await rasterise(mask, flat(corners), [0], { ...XY, o: [-1, -1, 0] }, NO_PACE);
      expect(setCells(mask)).toBe(21);
    }
  });

  it('paces within large triangles every PACE_CELLS cells it counts, not only per 4096 triangles (§4.4)', async () => {
    // A 1,000 × 1,000 cell square as two triangles: each row counts its covered cells, at most two more, and one, so
    // about 1,004,000 in all: a pace after every 262,144.
    expect(PACE_CELLS).toBe(262_144);
    const mask = maskOver([0, 0], [1000, 1000], 1);
    let paces = 0;
    await rasterise(mask, flat([[0, 0], [1000, 0], [1000, 1000], [0, 0], [1000, 1000], [0, 1000]]), [0, 1], XY, async () => void paces++);
    expect(setCells(mask)).toBe(1_000_000);
    expect(paces).toBe(1 + 3);
  });

  it('tests a sliver’s own cells row by row, not its bounding box', async () => {
    // The same square fanned from (0, 0) to 1,001 points on its far edges: 1,000 slivers over 750,500 rows, so at most
    // 1,000,000 + 4 · 750,500 cells counted, 16 paces. One bounding box per sliver counts about 500 M (1,907 paces).
    const ring = Array.from({ length: 1001 }, (_, k) => (k <= 500 ? [1000, 2 * k] : [2000 - 2 * k, 1000]));
    const fan = ring.slice(0, -1).flatMap((p, k) => [[0, 0], p, ring[k + 1] ?? []]);
    const mask = maskOver([0, 0], [1000, 1000], 1);
    let paces = 0;
    await rasterise(mask, flat(fan), Uint32Array.from({ length: 1000 }, (_, i) => i), XY, async () => void paces++);
    expect(setCells(mask)).toBe(1_000_000);
    expect(paces).toBeLessThanOrEqual(16);
  });

  it('counts a cell centre within EDGE_EPS of a cell outside an edge as on it', async () => {
    // A 3.5 cell wide strip whose right edge lies on the centres of column 4, then moved in by 0.0005 and 0.002 cells.
    expect(EDGE_EPS).toBe(1e-3);
    for (const [dx, cols] of [[0, 4], [-0.0005, 4], [-0.002, 3]] as const) {
      const right = 3.5 + dx;
      const mask = maskOver([0, 0], [4, 2], 1);
      await rasterise(mask, flat([[0, 0], [right, 0], [right, 2], [0, 0], [right, 2], [0, 2]]), [0, 1], { ...XY, o: [-1, -1, 0] }, NO_PACE);
      expect(setCells(mask), `dx ${dx}`).toBe(2 * cols);
    }
  });

  it("rasterises a 64-gon's area within 1 %", async () => {
    const R = 20;
    const fan: number[][] = [];
    for (let k = 0; k < 64; k++) {
      const [a, b] = [(2 * Math.PI * k) / 64, (2 * Math.PI * (k + 1)) / 64];
      fan.push([0, 0], [R * Math.cos(a), R * Math.sin(a)], [R * Math.cos(b), R * Math.sin(b)]);
    }
    const mesh = flat(fan);
    const mask = maskOver([-R, -R], [R, R], 0.25);
    await rasterise(mask, mesh, Uint32Array.from({ length: 64 }, (_, i) => i), XY, NO_PACE);
    const exact = 0.5 * 64 * R * R * Math.sin((2 * Math.PI) / 64);
    expect(Math.abs(setCells(mask) * 0.0625 - exact) / exact).toBeLessThan(0.01);
  });

  it('fits a rectangle in either orientation, where at least `fill` of its cells are set', async () => {
    // A 3 wide, 6 tall strip: 5 × 2 fits only turned.
    const strip: Mask2D = { x0: 0, z0: 0, cell: 1, w: 3, h: 6, data: new Uint8Array(18).fill(1) };
    const sat = await summedArea(strip, NO_PACE);
    expect(await fitsIn(strip, sat, [5, 2], 1, NO_PACE)).toBe(true);
    expect(await fitsIn(strip, sat, [5, 4], 1, NO_PACE)).toBe(false);
    // A 10 × 10 block: one hole is 99 % set, three are 97 %.
    const block = (holes: number): Promise<boolean> => {
      const data = new Uint8Array(100).fill(1);
      for (let k = 0; k < holes; k++) data[11 * k] = 0;
      const m: Mask2D = { x0: 0, z0: 0, cell: 1, w: 10, h: 10, data };
      return summedArea(m, NO_PACE).then((s) => fitsIn(m, s, [10, 10], 0.98, NO_PACE));
    };
    expect(await block(1)).toBe(true);
    expect(await block(2)).toBe(true);
    expect(await block(3)).toBe(false);
    // The count needed is the rectangle's own area, not its window's: a 48 × 32 block holds 98.8 % of 48.6 × 32 in a
    // window of 49 × 32 cells (1,536 of 1,525 needed; 1,537 of the window's 1,568).
    const back: Mask2D = { x0: 0, z0: 0, cell: 1, w: 48, h: 32, data: new Uint8Array(48 * 32).fill(1) };
    const padded = maskOver([0, 0], [48, 32], 1);
    for (let j = 0; j < 32; j++) padded.data.fill(1, (j + 1) * padded.w + 1, (j + 1) * padded.w + 49);
    expect(back.w * back.h).toBe(1536);
    expect(await fitsIn(padded, await summedArea(padded, NO_PACE), [48.6, 32], 0.98, NO_PACE)).toBe(true);
    expect(await fitsIn(padded, await summedArea(padded, NO_PACE), [48.6, 32.7], 0.98, NO_PACE)).toBe(false);
    // 8.6 mm covers 9 cells of 1 mm, not 10; 0.98 · 50 needs 49 cells, not 50.
    const row: Mask2D = { x0: 0, z0: 0, cell: 1, w: 50, h: 9, data: new Uint8Array(450).fill(1) };
    row.data[0] = 0;
    const rowSat = await summedArea(row, NO_PACE);
    expect(await fitsIn(row, rowSat, [8.6, 8.6], 1, NO_PACE)).toBe(true);
    expect(await fitsIn(row, rowSat, [50, 1], 0.98, NO_PACE)).toBe(true);
    // The real tolerance (§6.7): the window rounds each side up to whole cells, and the count can spend that slack along
    // the other side. Each block is full, in the mask measure() builds over a contact, one empty cell on each side: a
    // 46 mm block's is 48 cells wide, so FIT_PAIR's window of 49 counts it whole.
    const onBlock = async (bw: number, bh: number, rect: readonly [number, number]): Promise<boolean> => {
      const m = maskOver([0, 0], [bw, bh], 1);
      for (let j = 1; j <= bh; j++) m.data.fill(1, j * m.w + 1, j * m.w + 1 + bw);
      return fitsIn(m, await summedArea(m, NO_PACE), rect, 0.98, NO_PACE);
    };
    expect(await onBlock(46, 11, FIT_PAIR)).toBe(true); // 506 of 501 needed, about 95 % of its span
    expect(await onBlock(45, 11, FIT_PAIR)).toBe(false);
    expect(await onBlock(9, 10, FIT_SOLO)).toBe(true); // 90 of 89
    expect(await onBlock(8, 11, FIT_SOLO)).toBe(false);
    expect(await onBlock(48, 32, FIT_FULL)).toBe(true); // 1,536 of 1,525: no slack to spend
    expect(await onBlock(47, 32, FIT_FULL)).toBe(false);
  });

  /** A seeded mask of w × h cells of 0.5 mm, blobs of set cells inside a cell of unset margin. */
  const seeded = (r: () => number, w: number, h: number): Mask2D => {
    const mask: Mask2D = { x0: -3, z0: 2, cell: 0.5, w, h, data: new Uint8Array(w * h) };
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) mask.data[j * w + i] = r() < 0.85 ? 1 : 0;
    return mask;
  };

  it('distanceToEdge: never under the Euclidean distance to the nearest unset centre, at most 8.25 % over (§6.7)', async () => {
    const r = mulberry32(7);
    for (let k = 0; k < 50; k++) {
      const [w, h] = [3 + Math.floor(r() * 30), 3 + Math.floor(r() * 30)];
      const mask = seeded(r, w, h);
      const dt = await distanceToEdge(mask, NO_PACE);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          let truth = 0;
          if (mask.data[j * w + i]) {
            truth = Infinity;
            for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) if (!mask.data[b * w + a]) truth = Math.min(truth, 0.5 * Math.hypot(a - i, b - j));
          }
          const d = dt[j * w + i] ?? NaN;
          expect(d, `mask ${k} cell ${i},${j}`).toBeGreaterThanOrEqual(truth - 1e-6);
          expect(d, `mask ${k} cell ${i},${j}`).toBeLessThanOrEqual(1.0825 * truth + 1e-6);
        }
      }
    }
  });

  it('rectFill and perimeterMin: brute force over the cells whose centres lie in the rectangle, partly outside the mask', async () => {
    const r = mulberry32(11);
    const mask = seeded(r, 40, 30);
    const sat = await summedArea(mask, NO_PACE);
    const dt = await distanceToEdge(mask, NO_PACE);
    for (let k = 0; k < 200; k++) {
      const x0 = -5 + r() * 25, z0 = 0 + r() * 20;
      const rect = { x0, z0, x1: x0 + r() * 12, z1: z0 + r() * 12 };
      let [set, total, min, ring] = [0, 0, Infinity, 0];
      const inside: [number, number][] = [];
      for (let j = -40; j < mask.h + 40; j++) {
        for (let i = -40; i < mask.w + 40; i++) {
          const [cx, cz] = [mask.x0 + (i + 0.5) * mask.cell, mask.z0 + (j + 0.5) * mask.cell];
          if (cx < rect.x0 || cx > rect.x1 || cz < rect.z0 || cz > rect.z1) continue;
          const on = i >= 0 && j >= 0 && i < mask.w && j < mask.h;
          total++;
          set += on ? (mask.data[j * mask.w + i] ?? 0) : 0;
          inside.push([i, j]);
        }
      }
      expect(rectFill(mask, sat, rect), `rect ${k}`).toEqual({ set, total });
      if (total === 0) continue;
      const [is, js] = [inside.map(([i]) => i), inside.map(([, j]) => j)];
      const [i0, i1, j0, j1] = [Math.min(...is), Math.max(...is), Math.min(...js), Math.max(...js)];
      for (const [i, j] of inside) {
        if (i !== i0 && i !== i1 && j !== j0 && j !== j1) continue;
        ring++;
        const on = i >= 0 && j >= 0 && i < mask.w && j < mask.h;
        min = Math.min(min, on ? (dt[j * mask.w + i] ?? 0) : 0);
      }
      expect(ring).toBeGreaterThan(0);
      expect(perimeterMin(dt, mask, rect), `rect ${k}`).toBe(min);
    }
  });
});
