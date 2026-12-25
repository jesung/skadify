import { describe, expect, it } from 'vitest';
import { PACE_EVERY } from '../../src/geom/pace';
import { cutPolygons } from '../../src/io/polygon';
import { cutProblems, fanOf } from '../fixtures/gen';

// --- Fixtures. A face is a ring over `points`, its fan written first as the readers write it. ---

const NONE = { has: () => false };
const tick = async (): Promise<void> => {};

interface Cut {
  positions: Float32Array;
  ring: number[];
  /** The fan the readers write. */
  fan: number[];
  indices: number[];
  /** Faces that kept their fan without it being seen to be right. */
  fans: number;
}

/** The face `ring` (every point in order, when not given) of `points` (z is 0 when not given), fanned and cut. */
async function cut(points: number[][], ring: number[] = points.map((_, i) => i), bad: { has(vertex: number): boolean } = NONE): Promise<Cut> {
  const positions = new Float32Array(points.flatMap(([x = 0, y = 0, z = 0]) => [x, y, z]));
  const fan = fanOf(ring);
  const indices = Uint32Array.from(fan);
  const fans = await cutPolygons(indices, positions, Uint32Array.of(0, ring.length), bad, tick);
  return { positions, ring, fan, indices: [...indices], fans };
}

/** The triangles as a sorted list of names, each rotated to start at its lowest index: a cut as a set. */
function asSet(indices: number[]): string[] {
  const names: string[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a = 0, b = 0, c = 0] = indices.slice(t, t + 3);
    names.push((a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b]).join(' '));
  }
  return names.sort();
}

function expectCutRight(result: Cut): void {
  expect(cutProblems(result.positions, result.ring, result.indices)).toEqual([]);
  expect(result.fans).toBe(0);
}

/** The ring from its corner `first` on. */
const from = (first: number, n: number): number[] => Array.from({ length: n }, (_, k) => (first + k) % n);

const SQUARE = [[0, 0], [1, 0], [1, 1], [0, 1]];
// Corner 1 is inward.
const ARROWHEAD = [[0, 0], [2, 1], [4, 0], [2, 4]];
// Area 3; from (2, 0) the fan lays a triangle across the notch, from (0, 0) it is right.
const L = [[2, 0], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0]];

/** A rectangle whose top edge is a zigzag: (0, 0), (n − 3, 0), then x back to 0 at y = 2, 1, 2, … Half its corners are inward. */
function comb(n: number): number[][] {
  const points = [[0, 0], [n - 3, 0]];
  for (let i = 0; i < n - 2; i++) points.push([n - 3 - i, i % 2 === 0 ? 2 : 1]);
  return points;
}

describe('io/polygon: a fan that is right is kept', () => {
  it.each([
    ['the unit square', SQUARE],
    ['a convex pentagon', [[0, 0], [2, 0], [3, 2], [1, 3], [-1, 2]]],
  ])('%s: unchanged, not counted', async (_, points) => {
    const result = await cut(points);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(0);
    expect(cutProblems(result.positions, result.ring, result.indices)).toEqual([]);
  });

  it('the six quads of a box: unchanged, not counted', async () => {
    // ply.test.ts's cube: 10 × 20 × 30 at (1, 2, 3), as six outward quads.
    const vertices = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [1 + 10 * (i & 1), 2 + 20 * ((i >> 1) & 1), 3 + 30 * (i >> 2)]);
    const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
    const indices = Uint32Array.from(fanOf(...quads));
    const polygons = Uint32Array.from(quads.flatMap((_, q) => [2 * q, 4]));
    expect(await cutPolygons(indices, new Float32Array(vertices.flat()), polygons, NONE, tick)).toBe(0);
    expect([...indices]).toEqual(fanOf(...quads));
  });

  it('the arrowhead written from its inward corner, and the L written from (0, 0)', async () => {
    for (const result of [await cut(ARROWHEAD, from(1, 4)), await cut(L, from(5, 6))]) {
      expect(result.indices).toEqual(result.fan);
      expect(result.fans).toBe(0);
      expect(cutProblems(result.positions, result.ring, result.indices)).toEqual([]);
    }
  });

  it('a warped quad is judged by its shadow: unchanged, not counted', async () => {
    const result = await cut([[0, 0, 0], [1, 0, 0], [1, 1, 0.5], [0, 1, 0]]);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(0);
  });

  it('a straight corner away from the first corner leaves the fan', async () => {
    const result = await cut([[0, 0], [2, 0], [2, 1], [2, 2], [0, 2]]);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(0);
  });
});

describe('io/polygon: a face with an inward corner is cut', () => {
  it('the arrowhead: the two triangles that stay inside it', async () => {
    const result = await cut(ARROWHEAD);
    expect(result.fan).toEqual([0, 1, 2, 0, 2, 3]);
    expect(asSet(result.indices)).toEqual(['0 1 3', '1 2 3']);
    expectCutRight(result);
  });

  it('the arrowhead with its corners at different heights: the same two triangles', async () => {
    const result = await cut([[0, 0, 0], [2, 1, 3], [4, 0, -1], [2, 4, 2]]);
    expect(asSet(result.indices)).toEqual(['0 1 3', '1 2 3']);
    expect(result.fans).toBe(0);
  });

  it('the L from (2, 0), where the fan has a triangle of area −½ and absolute areas summing to 4', async () => {
    const result = await cut(L);
    // Today's fan: twice each triangle's area.
    const twice = (a: number, b: number, c: number): number => {
      const [[ax = 0, ay = 0] = [], [bx = 0, by = 0] = [], [cx = 0, cy = 0] = []] = [L[a], L[b], L[c]];
      return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    };
    const fanAreas = [0, 3, 6, 9].map((t) => twice(result.fan[t] ?? 0, result.fan[t + 1] ?? 0, result.fan[t + 2] ?? 0) / 2);
    expect(fanAreas).toContain(-0.5);
    expect(fanAreas.reduce((sum, area) => sum + Math.abs(area), 0)).toBe(4);
    expect(cutProblems(result.positions, result.ring, result.fan)).not.toEqual([]);
    expect(result.indices).not.toEqual(result.fan);
    expectCutRight(result);
  });

  // The L in each axis plane, as written and wound the other way (still from (2, 0), where the fan is wrong).
  const planes: [string, (x: number, y: number) => number[]][] = [
    ['xy', (x, y) => [x, y, 7]],
    ['yz', (x, y) => [7, x, y]],
    ['zx', (x, y) => [y, 7, x]],
  ];
  it.each(planes.flatMap(([plane, place]) => [false, true].map((reverse) => ({ plane, place, reverse }))))('the L in the $plane plane, wound the other way: $reverse', async ({ place, reverse }) => {
    const points = L.map(([x = 0, y = 0]) => place(x, y));
    const result = await cut(points, reverse ? [0, 5, 4, 3, 2, 1] : undefined);
    expect(cutProblems(result.positions, result.ring, result.fan)).not.toEqual([]);
    expectCutRight(result);
  });

  it('a square with a corner on its first edge: three triangles with area, summing to 4', async () => {
    const result = await cut([[0, 0], [1, 0], [2, 0], [2, 2], [0, 2]]);
    // The fan's first triangle has no area.
    expect(cutProblems(result.positions, result.ring, result.fan)).toEqual(['0 1 2: no area the face\'s way']);
    expect(result.indices).toHaveLength(9);
    expectCutRight(result);
  });

  it('two faces with triangles between them: only the faces\' slots change', async () => {
    const points = [...L, ...ARROWHEAD.map(([x = 0, y = 0]) => [x + 10, y])];
    const positions = new Float32Array(points.flatMap(([x = 0, y = 0]) => [x, y, 0]));
    const [first, second] = [from(0, 6), from(0, 4).map((v) => v + 6)];
    const loose = [0, 1, 2, 7, 6, 9, 9, 9, 9];
    const before = [5, 0, 4, ...fanOf(first), ...loose, ...fanOf(second), 8, 7, 6];
    const indices = Uint32Array.from(before);
    expect(await cutPolygons(indices, positions, Uint32Array.of(1, 6, 8, 4), NONE, tick)).toBe(0);
    const after = [...indices];
    expect(after.slice(0, 3)).toEqual([5, 0, 4]);
    expect(after.slice(15, 24)).toEqual(loose);
    expect(after.slice(30)).toEqual([8, 7, 6]);
    expect(cutProblems(positions, first, after.slice(3, 15))).toEqual([]);
    expect(cutProblems(positions, second, after.slice(24, 30))).toEqual([]);
    expect(after.slice(3, 15)).not.toEqual(fanOf(first));
    expect(asSet(after.slice(24, 30))).toEqual(['6 7 9', '7 8 9']);
  });

  it('a comb of 1,000 corners', async () => {
    const result = await cut(comb(1000));
    expect(result.indices).toHaveLength(3 * 998);
    expectCutRight(result);
  });
});

describe('io/polygon: a face that cannot be cut keeps its fan, and is counted', () => {
  it.each([
    ['five corners on a line', [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]],
    ['five corners at one point', [[3, 3], [3, 3], [3, 3], [3, 3], [3, 3]]],
    ['the bow-tie, whose lobes cancel', [[0, 0], [1, 0], [0, 1], [1, 1]]],
    ['a quad with a corner written twice in a row', [[0, 0], [1, 0], [1, 1], [1, 1]]],
  ])('%s', async (_, points) => {
    const result = await cut(points);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(1);
  });

  it('the unit square with one corner bad, whichever corner', async () => {
    for (const corner of [0, 1, 2, 3]) {
      const result = await cut(SQUARE, undefined, { has: (vertex) => vertex === corner });
      expect(result.indices).toEqual(result.fan);
      expect(result.fans).toBe(1);
    }
  });

  it('the L from (2, 0) with one corner bad: its wrong fan stays, for dropTriangles', async () => {
    const result = await cut(L, undefined, { has: (vertex) => vertex === 3 });
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(1);
  });

  // Queued (TODO.md): two corners in a row at one position keep the whole face from a cut. Neither can be an ear
  // (its triangle has the two as an edge), so both stay to the last triangle, which has no area.
  it.each([
    ['two vertices at one position, one after the other', [...L.slice(0, 4), [1, 2], ...L.slice(4)], undefined],
    ['the same vertex named twice in a row', L, [0, 1, 2, 3, 3, 4, 5]],
    ['its first corner named again to close it', L, [0, 1, 2, 3, 4, 5, 0]],
  ])('an inward corner and two corners in a row at one position (%s): still the wrong fan', async (_, points, ring) => {
    const result = await cut(points, ring);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(1);
  });

  it('counts each such face of a pass', async () => {
    const points = [...SQUARE, [0, 0], [1, 0], [2, 0], [3, 0], [5, 5], [5, 5], [5, 5], [5, 5]];
    const rings = [from(0, 4), from(0, 4).map((v) => v + 4), from(0, 4).map((v) => v + 8)];
    const indices = Uint32Array.from(fanOf(...rings));
    expect(await cutPolygons(indices, new Float32Array(points.flatMap(([x = 0, y = 0]) => [x, y, 0])), Uint32Array.of(0, 4, 2, 4, 4, 4), NONE, tick)).toBe(2);
    expect([...indices]).toEqual(fanOf(...rings));
  });
});

// Neither outcome is promised (PLAN L6b1p, Step 0.3): pinned as the pass was found to give them.
describe('io/polygon: rings that are not simple, as found', () => {
  it('a pentagram: no cut is found, its fan is written back and it is counted', async () => {
    const result = await cut([[0, 3], [2, -3], [-3, 1], [3, 1], [-2, -3]]);
    expect(result.indices).toEqual([0, 1, 2, 0, 2, 3, 0, 3, 4]);
    expect(result.fans).toBe(1);
  });

  it('a square with a square hole joined by a bridge: cut into eight triangles of its own corners', async () => {
    // The outer square 0..3, the bridge (0, 0)–(1, 1), the hole 4..7 the other way round.
    const points = [[0, 0], [4, 0], [4, 4], [0, 4], [1, 1], [1, 3], [3, 3], [3, 1]];
    const result = await cut(points, [0, 1, 2, 3, 0, 4, 5, 6, 7, 4]);
    expect(result.fans).toBe(0);
    expect(asSet(result.indices)).toEqual(['0 1 4', '0 4 3', '1 2 6', '1 6 7', '1 7 4', '2 3 5', '2 5 6', '3 4 5']);
    // Every triangle has area, and they sum to the face's 12; the fan had four with none or wound backwards.
    const twice = (t: number, of: number[]): number => {
      const [[ax = 0, ay = 0] = [], [bx = 0, by = 0] = [], [cx = 0, cy = 0] = []] = [points[of[t] ?? 0], points[of[t + 1] ?? 0], points[of[t + 2] ?? 0]];
      return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    };
    const areas = (of: number[]): number[] => Array.from({ length: 8 }, (_, t) => twice(3 * t, of) / 2);
    expect(areas(result.indices).every((area) => area > 0)).toBe(true);
    expect(areas(result.indices).reduce((sum, area) => sum + area, 0)).toBe(12);
    expect(areas(result.fan).filter((area) => !(area > 0))).toHaveLength(4);
  });
});

describe('io/polygon: pacing', () => {
  /** The paces of one cut, each awaited before the next is asked for. */
  async function paced(points: number[][]): Promise<{ paces: number; result: Cut }> {
    let paces = 0;
    let pending = false;
    const positions = new Float32Array(points.flatMap(([x = 0, y = 0]) => [x, y, 0]));
    const ring = points.map((_, i) => i);
    const fan = fanOf(ring);
    const indices = Uint32Array.from(fan);
    const fans = await cutPolygons(indices, positions, Uint32Array.of(0, ring.length), NONE, async () => {
      expect(pending).toBe(false);
      pending = true;
      await Promise.resolve();
      pending = false;
      paces++;
    });
    return { paces, result: { positions, ring, fan, indices: [...indices], fans } };
  }

  it('awaits pace before every unit whose number is a multiple of PACE_EVERY: a face on one line', async () => {
    // 12,288 corners read, and no more: units 0, 4,096 and 8,192.
    const { paces, result } = await paced(Array.from({ length: 3 * PACE_EVERY }, (_, i) => [i, 0]));
    expect(paces).toBe(3);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(1);
  });

  it('counts its units across the faces of a pass', async () => {
    // 2,048 quads on one line: 4 corners read each, 8,192 units, a pace at 0 and at 4,096.
    const count = PACE_EVERY / 2;
    let paces = 0;
    const indices = Uint32Array.from({ length: 6 * count }, (_, i) => [0, 1, 2, 0, 2, 3][i % 6] ?? 0);
    const polygons = Uint32Array.from({ length: 2 * count }, (_, i) => (i % 2 === 0 ? i : 4));
    expect(await cutPolygons(indices, new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]), polygons, NONE, async () => void paces++)).toBe(count);
    expect(paces).toBe(2);
  });

  it('cuts a 2,001-corner comb within 6n + 3·n·r units', async () => {
    const n = 2001;
    const points = comb(n);
    // r: the corners that do not turn the face's way.
    let r = 0;
    for (let k = 0; k < n; k++) {
      const [[ax = 0, ay = 0] = [], [bx = 0, by = 0] = [], [cx = 0, cy = 0] = []] = [points[(k + n - 1) % n], points[k], points[(k + 1) % n]];
      if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) <= 0) r++;
    }
    expect(r).toBe(999);
    const { paces, result } = await paced(points);
    expectCutRight(result);
    expect(paces).toBeLessThanOrEqual(Math.ceil((6 * n + 3 * n * r) / PACE_EVERY));
    // As built it takes 1,178,654 units, a fifth of the bound (0.29 n²): pinned, so that an ear test that
    // scans more than it did fails here and not only at five times the cost.
    expect(paces).toBe(Math.ceil(1178654 / PACE_EVERY));
  });

  it('a square with a corner at every whole point of its outline: every straight corner is listed, half n² units', async () => {
    // 2,047 corners on a square of side 512, the last point left out; all but the four at its corners are straight.
    const side = 512;
    const points = [
      ...Array.from({ length: side }, (_, i) => [i, 0]),
      ...Array.from({ length: side }, (_, i) => [side, i]),
      ...Array.from({ length: side }, (_, i) => [side - i, side]),
      ...Array.from({ length: side - 1 }, (_, i) => [0, side - i]),
    ];
    const { paces, result } = await paced(points);
    expectCutRight(result);
    // r = 2,043; 2,102,749 units as built, against the comb's 0.29 n².
    expect(paces).toBe(Math.ceil(2102749 / PACE_EVERY));
  });

  it('gives the same cut however pace resolves', async () => {
    const { result } = await paced(comb(2001));
    expect(result.indices).toEqual((await cut(comb(2001))).indices);
  });

  it('rejects with what pace rejects with', async () => {
    const stop = new Error('stopped');
    for (const points of [L, comb(2001)]) {
      let left = points.length > 6 ? 5 : 0;
      const positions = new Float32Array(points.flatMap(([x = 0, y = 0]) => [x, y, 0]));
      const indices = Uint32Array.from(fanOf(points.map((_, i) => i)));
      await expect(cutPolygons(indices, positions, Uint32Array.of(0, points.length), NONE, () => (left-- > 0 ? Promise.resolve() : Promise.reject(stop)))).rejects.toBe(stop);
    }
  });

  it('awaits no pace when there is no face', async () => {
    let paces = 0;
    expect(await cutPolygons(Uint32Array.of(0, 1, 2), new Float32Array(9), new Uint32Array(0), NONE, async () => void paces++)).toBe(0);
    expect(paces).toBe(0);
  });
});
