import { describe, expect, it } from 'vitest';
import { PACE_EVERY } from '../../src/geom/pace';
import { cutPolygons } from '../../src/io/polygon';
import { cutProblems, fanOf, mulberry32, repeatCutProblems } from '../fixtures/gen';

// --- Fixtures. A face is a ring over `points`, its fan written first as the readers write it. ---

const NONE = { has: () => false };
const tick = async (): Promise<void> => {};

interface Cut {
  positions: Float32Array;
  ring: number[];
  /** The fan the readers write. */
  fan: number[];
  indices: number[];
  /** Faces that kept a fan not known to be right. */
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

/** A face with corners set aside: its triangles with area cut the kept ring, the others name the corners set aside. */
function expectRepeatCutRight(result: Cut): { kept: number[]; aside: number[] } {
  const { kept, aside, problems } = repeatCutProblems(result.positions, result.ring, result.indices);
  expect(problems).toEqual([]);
  expect(result.fans).toBe(0);
  return { kept, aside };
}

/** The ring from its corner `first` on. */
const from = (first: number, n: number): number[] => Array.from({ length: n }, (_, k) => (first + k) % n);

const SQUARE = [[0, 0], [1, 0], [1, 1], [0, 1]];
// Corner 1 is inward.
const ARROWHEAD = [[0, 0], [2, 1], [4, 0], [2, 4]];
// Area 3; from (2, 0) the fan lays a triangle across the notch, from (0, 0) it is right.
const L = [[2, 0], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0]];

// a, b, c with b and c near the line y = x and a far smaller: twice the triangle's area is 1.2e-4, and float64,
// which rounds b − a and c − a, gives the cross product as exactly 0.
const THIN = [[2 ** -10 * (1 + 2 ** -23), 2 ** -10], [1048576.5, 1048576.5], [2097153, 2097153]];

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

describe('io/polygon: a face with no area keeps its fan and is not counted; one whose fan is not known to be right is counted', () => {
  it.each([
    ['five corners on a line', [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], 0],
    ['five corners at one point', [[3, 3], [3, 3], [3, 3], [3, 3], [3, 3]], 0],
    ['the bow-tie, whose lobes cancel', [[0, 0], [1, 0], [0, 1], [1, 1]], 1],
    ['a quad with a corner written twice in a row', [[0, 0], [1, 0], [1, 1], [1, 1]], 0],
  ])('%s', async (_, points, counted) => {
    const result = await cut(points);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(counted);
  });

  it.each([
    ['four corners at one position, as four vertices', [[3, 3], [3, 3], [3, 3], [3, 3]], undefined],
    ['four corners at one position, as one vertex', [[3, 3]], [0, 0, 0, 0]],
    ['two positions, two corners at each', [[0, 0], [0, 0], [1, 2], [1, 2]], undefined],
    ['two positions, closed on the first', [[0, 0], [1, 2], [1, 2], [0, 0]], undefined],
    ['two positions, there and back twice', [[0, 0], [1, 2]], [0, 1, 0, 1]],
    ['a line and back along it', [[0, 0], [1, 0], [3, 0]], [0, 1, 2, 1]],
    ['a ring a, b, a, c: both fan triangles have no area', [[0, 0], [1, 0], [0, 1]], [0, 1, 0, 2]],
    ['six corners on an axis-aligned line in space', [[1, 5, 2], [1, 5, 3], [1, 5, 7], [1, 5, 4], [1, 5, -1], [1, 5, 0]], undefined],
  ])('no area (%s): fan unchanged, not counted', async (_, points, ring) => {
    const result = await cut(points, ring);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(0);
  });

  it.each([
    ['a quad written in Z-order', [[0, 0], [1, 0], [0, 1], [1, 1]], undefined],
    ['a ring a, b, c, b', [[0, 0], [2, 0], [1, 3]], [0, 1, 2, 1]],
    // Each plane's own component of the cross product decides.
    ['a quad written in Z-order in the yz plane', [[0, 0, 0], [0, 1, 0], [0, 0, 1], [0, 1, 1]], undefined],
    ['a quad written in Z-order in the xz plane', [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], undefined],
    ['a ring a, b, c, b in the yz plane', [[5, 0, 0], [5, 2, 0], [5, 1, 3]], [0, 1, 2, 1]],
    ['a ring a, b, c, b in the xz plane', [[0, 5, 0], [2, 5, 0], [1, 5, 3]], [0, 1, 2, 1]],
    // Twice its area is 1.2e-4 where float64, rounding the differences from a, gives exactly 0.
    ['a ring a, b, c, b whose area float64 rounds away', THIN, [0, 1, 2, 1]],
    ['a ring a, b, c, a, c, b whose area float64 rounds away', THIN, [0, 1, 2, 0, 2, 1]],
  ])('corners that cancel out though a fan triangle has area (%s): fan unchanged, counted', async (_, points, ring) => {
    const result = await cut(points, ring);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(1);
  });

  // Found, not promised (and as before this rule): float32 puts these corners a little off the line y = 3x, so the
  // face is not seen to have no area and goes on to the cut.
  it('corners on a diagonal that float32 does not keep on a line: as found', async () => {
    const [x2, y2, x3, y3] = [0.2, 0.6, 0.3, 0.9].map(Math.fround) as [number, number, number, number];
    expect(x2 * y3 - y2 * x3).toBe(-1.639127766850379e-8);
    // Five of them: no cut is found, the fan is written back and counted.
    const five = await cut([0, 1, 2, 3, 4].map((i) => [0.1 * i, 0.3 * i]));
    expect(five.indices).toEqual(five.fan);
    expect(five.fans).toBe(1);
    // The first four: a cut is found in the rounding, and nothing is counted.
    const four = await cut([0, 1, 2, 3].map((i) => [0.1 * i, 0.3 * i]));
    expect(four.indices).toEqual([3, 0, 1, 3, 1, 2]);
    expect(four.fans).toBe(0);
  });

  it('five corners on a diagonal that float32 keeps on a line: fan unchanged, not counted', async () => {
    const result = await cut([0, 1, 2, 3, 4].map((i) => [i, 3 * i, -2 * i]));
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(0);
  });

  it('"exactly no area" is exact where float64 is not', async () => {
    const [[ax = 0, ay = 0] = [], [bx = 0, by = 0] = [], [cx = 0, cy = 0] = []] = THIN.map((point) => point.map(Math.fround));
    expect((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)).toBe(0);
    const whole = (value: number): bigint => BigInt(value * 2 ** 149);
    const twice = (whole(bx) - whole(ax)) * (whole(cy) - whole(ay)) - (whole(by) - whole(ay)) * (whole(cx) - whole(ax));
    expect(Number(twice) / 2 ** 298).toBeCloseTo(-1.2207e-4, 8);
  });

  // Found, not promised: the corners are exactly on the line y = 3x and far apart in size, so the face is seen to
  // have no area; float64's rounding still sends it to the cut, which finds none, and the fan written back is not counted.
  it('corners exactly on a diagonal, far apart in size: no cut is found, fan unchanged, not counted', async () => {
    const result = await cut([3 * 2 ** -20, 2 ** 20, 2 ** -20, 2 ** -40].map((x) => [x, 3 * x]));
    expect([...result.positions]).toEqual([3 * 2 ** -20, 2 ** 20, 2 ** -20, 2 ** -40].flatMap((x) => [x, 3 * x, 0]));
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(0);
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

  it('a bad corner after two corners at one position: fan unchanged, counted', async () => {
    const result = await cut([...L.slice(0, 2), [2, 1], ...L.slice(2)], undefined, { has: (vertex) => vertex === 5 });
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(1);
  });

  it('counts each such face of a pass', async () => {
    // A square (its fan is right), a pentagram (no cut found), five corners on a line (no area), a Z-order quad.
    const points = [...SQUARE, [0, 3], [2, -3], [-3, 1], [3, 1], [-2, -3], [0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [0, 0], [1, 0], [0, 1], [1, 1]];
    const rings = [from(0, 4), from(0, 5).map((v) => v + 4), from(0, 5).map((v) => v + 9), from(0, 4).map((v) => v + 14)];
    const indices = Uint32Array.from(fanOf(...rings));
    expect(await cutPolygons(indices, new Float32Array(points.flatMap(([x = 0, y = 0]) => [x, y, 0])), Uint32Array.of(0, 4, 2, 5, 5, 5, 8, 4), NONE, tick)).toBe(2);
    expect([...indices]).toEqual(fanOf(...rings));
  });
});

describe('io/polygon: corners in a row at one position are read as one corner', () => {
  /** `points` with a copy of point `at` put in after it. */
  const doubled = (points: number[][], at: number): number[][] => [...points.slice(0, at + 1), points[at] ?? [], ...points.slice(at + 1)];

  // The fan of each lays a triangle across the L's notch (queued by L6b1p, and pinned there as the wrong fan).
  it.each([
    ['two vertices at one position, one after the other', doubled(L, 3), undefined, [[3, 4, 5]]],
    ['the same vertex named twice in a row', L, [0, 1, 2, 3, 3, 4, 5], [[3, 3, 4]]],
    ['its first corner named again to close it', L, [0, 1, 2, 3, 4, 5, 0], [[5, 0, 0]]],
  ])('an inward corner and two corners in a row at one position (%s): cut right', async (_, points, ring, fillers) => {
    const result = await cut(points, ring);
    expect(result.indices).not.toEqual(result.fan);
    const { kept, aside } = expectRepeatCutRight(result);
    expect(kept).toHaveLength(6);
    expect(aside).toHaveLength(1);
    // The cut takes the first four slots; the corner set aside takes the last: the corner before it, itself, the next kept.
    expect(cutProblems(result.positions, kept, result.indices.slice(0, 12))).toEqual([]);
    expect(result.indices.slice(12)).toEqual(fillers.flat());
  });

  it('the same cut, as positions, as the L without the repeat', async () => {
    const plain = await cut(L);
    const result = await cut(doubled(L, 3));
    // Vertex 4 is the copy of 3; those after it are one on.
    expect(result.indices.slice(0, 12)).toEqual(plain.indices.map((v) => (v > 3 ? v + 1 : v)));
  });

  it.each([
    ['two in a row at the start', [0, 0, 1, 2, 3, 4, 5], [[0, 0, 1]]],
    ['three in a row at the start', [0, 0, 0, 1, 2, 3, 4, 5], [[0, 0, 1], [0, 0, 1]]],
    ['three in a row in the middle', [0, 1, 2, 2, 2, 3, 4, 5], [[2, 2, 3], [2, 2, 3]]],
    ['two in a row at the end', [0, 1, 2, 3, 4, 5, 5], [[5, 5, 0]]],
    ['three in a row at the end', [0, 1, 2, 3, 4, 5, 5, 5], [[5, 5, 0], [5, 5, 0]]],
    ['its last two corners both its first', [0, 1, 2, 3, 4, 5, 0, 0], [[5, 0, 0], [0, 0, 0]]],
    ['repeats at the start, the middle and the end, and closed', [0, 0, 1, 2, 2, 3, 4, 5, 5, 0], [[0, 0, 1], [2, 2, 3], [5, 5, 0], [5, 0, 0]]],
  ])('the L from (2, 0) with %s: cut right, a triangle with no area for each corner set aside', async (_, ring, fillers) => {
    const result = await cut(L, ring);
    const plain = await cut(L);
    expect(result.fans).toBe(0);
    expect(result.indices).toHaveLength(3 * (ring.length - 2));
    expect(result.indices.slice(0, 12)).toEqual(plain.indices);
    expect(result.indices.slice(12)).toEqual(fillers.flat());
  });

  it('runs of two and three as vertices of their own, and a closing copy: each set aside is named, in the face\'s order', async () => {
    // The L's corners 0..5 as vertices 0, 1 (1' = 2), 3 (3' = 4, 3'' = 5), 6, 7, 8, then 9 at corner 0's position.
    const points = [L[0], L[1], L[1], L[2], L[2], L[2], L[3], L[4], L[5], L[0]].map((p) => p ?? []);
    const result = await cut(points);
    const { kept, aside } = expectRepeatCutRight(result);
    expect(kept).toEqual([0, 1, 3, 6, 7, 8]);
    expect(aside).toEqual([2, 4, 5, 9]);
    expect(result.indices.slice(12)).toEqual([1, 2, 3, 3, 4, 6, 4, 5, 6, 8, 9, 0]);
    const plain = await cut(L);
    expect(result.indices.slice(0, 12)).toEqual(plain.indices.map((v) => kept[v]));
  });

  it('−0 is 0: a corner at (−0, 2) after one at (0, 2) is set aside', async () => {
    const points = [...L.slice(0, 5), [-0, 2, -0], L[5] ?? []];
    const result = await cut(points);
    expect(Object.is(result.positions[15], -0)).toBe(true);
    const { aside } = expectRepeatCutRight(result);
    expect(aside).toEqual([5]);
    expect(result.indices.slice(12)).toEqual([4, 5, 6]);
  });

  it('a closing copy at −0 of a first corner at 0', async () => {
    const points = [[0, 0], [2, 1], [4, 0], [2, 4], [-0, -0]];
    const result = await cut(points);
    expectRepeatCutRight(result);
    expect(asSet(result.indices)).toEqual(['0 1 3', '0 3 4', '1 2 3']);
  });

  it.each([
    ['f 1 2 3 3', [0, 1, 2, 2]],
    ['f 1 1 2 3', [0, 0, 1, 2]],
    ['f 1 2 2 3', [0, 1, 1, 2]],
    ['f 1 2 3 1', [0, 1, 2, 0]],
  ])('a triangle written as a quad (%s): its fan as it is, not counted', async (_, ring) => {
    const result = await cut([[0, 0], [1, 0], [1, 1]], ring);
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(0);
  });

  it('a convex ring closed on its first corner (f 1 2 3 4 1), and one with a corner doubled: fans as they are, not counted', async () => {
    for (const result of [await cut(SQUARE, [0, 1, 2, 3, 0]), await cut(doubled(SQUARE, 2)), await cut(L, [5, 0, 1, 1, 2, 3, 4, 5])]) {
      expect(result.indices).toEqual(result.fan);
      expectRepeatCutRight(result);
    }
  });

  it('the arrowhead with its inward corner doubled: the two triangles that stay inside it, and one with no area', async () => {
    const result = await cut(doubled(ARROWHEAD, 1));
    expect(asSet(result.indices)).toEqual(['0 1 4', '1 2 3', '1 3 4']);
    expect(result.indices.slice(6)).toEqual([1, 2, 3]);
    expectRepeatCutRight(result);
  });

  it('a pentagram with a corner doubled: no cut is found, the face\'s own fan is written back and it is counted', async () => {
    const result = await cut(doubled([[0, 3], [2, -3], [-3, 1], [3, 1], [-2, -3]], 2));
    expect(result.indices).toEqual(result.fan);
    expect(result.fans).toBe(1);
  });

  it('two faces with repeats and triangles between them: only the faces\' slots change', async () => {
    const points = [...L, ...ARROWHEAD.map(([x = 0, y = 0]) => [x + 10, y])];
    const positions = new Float32Array(points.flatMap(([x = 0, y = 0]) => [x, y, 0]));
    const [first, second] = [[0, 1, 2, 2, 3, 4, 5], [6, 7, 7, 8, 9, 6]];
    const loose = [0, 1, 2, 7, 6, 9];
    const before = [5, 0, 4, ...fanOf(first), ...loose, ...fanOf(second), 8, 7, 6];
    const indices = Uint32Array.from(before);
    expect(await cutPolygons(indices, positions, Uint32Array.of(1, 7, 8, 6), NONE, tick)).toBe(0);
    const after = [...indices];
    expect(after.slice(0, 3)).toEqual([5, 0, 4]);
    expect(after.slice(18, 24)).toEqual(loose);
    expect(after.slice(36)).toEqual([8, 7, 6]);
    expect(repeatCutProblems(positions, first, after.slice(3, 18)).problems).toEqual([]);
    expect(repeatCutProblems(positions, second, after.slice(24, 36)).problems).toEqual([]);
    expect(after.slice(15, 18)).toEqual([2, 2, 3]);
    expect(after.slice(30, 36)).toEqual([7, 7, 8, 9, 6, 6]);
  });

  it('300 seeded polygons of 4 to 60 corners with corners doubled: the cut of the polygon without them, and a triangle for each', async () => {
    const rnd = mulberry32(6);
    const whole = (below: number): number => Math.floor(rnd() * below);
    let [cuts, rightFans, closed] = [0, 0, 0];
    for (let trial = 0; trial < 300; trial++) {
      // Star-shaped about the origin, so simple: one corner in each of n equal sectors, at a radius of 200 to 1,000,
      // on whole coordinates (exact in float32). Every fifth is convex: its corners on one circle.
      const n = 4 + whole(57);
      const points = Array.from({ length: n }, (_, i) => {
        const angle = (2 * Math.PI * (i + 0.2 + 0.6 * rnd())) / n;
        const radius = trial % 5 === 0 ? 1000 : 200 + 800 * rnd();
        return [Math.round(radius * Math.cos(angle)), Math.round(radius * Math.sin(angle)), 0];
      });
      const plain = await cut(points);
      expectCutRight(plain);
      // Each corner once, or as a run of two or three: a new vertex at the same position, or the same index again.
      const doubledPoints = points.map((point) => [...point]);
      const ring: number[] = [];
      for (let i = 0; i < n; i++) {
        ring.push(i);
        let last = i;
        for (let copies = rnd() < 0.25 ? 1 + whole(2) : 0; copies > 0; copies--) {
          if (rnd() < 0.5) {
            last = doubledPoints.length;
            doubledPoints.push([...(points[i] ?? [])]);
          }
          ring.push(last);
        }
      }
      // A third are closed on a new vertex at the first corner's position.
      if (trial % 3 === 0) {
        ring.push(doubledPoints.length);
        doubledPoints.push([...(points[0] ?? [])]);
        closed++;
      }
      const result = await cut(doubledPoints, ring);
      const { kept, aside, problems } = repeatCutProblems(result.positions, result.ring, result.indices);
      expect(problems).toEqual([]);
      expect(result.fans).toBe(0);
      expect(kept).toEqual(from(0, n));
      expect(aside).toHaveLength(ring.length - n);
      // The triangles with area, as positions, against the plain cut's.
      const named = (indices: number[], of: number[][]): string[] => {
        const names: string[] = [];
        for (let t = 0; t < indices.length; t += 3) {
          const [a = [], b = [], c = []] = [of[indices[t] ?? 0], of[indices[t + 1] ?? 0], of[indices[t + 2] ?? 0]];
          const [ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0] = [a[0], a[1], b[0], b[1], c[0], c[1]];
          if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) !== 0) names.push([a, b, c].map((p) => p.join(',')).join(' '));
        }
        return names.sort();
      };
      expect(named(result.indices, doubledPoints)).toEqual(named(plain.indices, points));
      if (plain.indices.join() === plain.fan.join()) {
        rightFans++;
        expect(result.indices).toEqual(result.fan);
      } else cuts++;
    }
    // Both ways are met: kept rings whose fan is right, and kept rings that are cut.
    expect(rightFans).toBeGreaterThan(20);
    expect(cuts).toBeGreaterThan(200);
    expect(closed).toBe(100);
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
    expect(result.fans).toBe(0);
  });

  it('counts its units across the faces of a pass', async () => {
    // 2,048 quads on one line: 4 corners read each, 8,192 units, a pace at 0 and at 4,096.
    const count = PACE_EVERY / 2;
    let paces = 0;
    const indices = Uint32Array.from({ length: 6 * count }, (_, i) => [0, 1, 2, 0, 2, 3][i % 6] ?? 0);
    const polygons = Uint32Array.from({ length: 2 * count }, (_, i) => (i % 2 === 0 ? i : 4));
    expect(await cutPolygons(indices, new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]), polygons, NONE, async () => void paces++)).toBe(0);
    expect(paces).toBe(2);
  });

  it('counts a unit for each triangle written for a corner set aside', async () => {
    // The L with each corner written 500 times: 3,000 corners read, 4 fan triangles tested and a cut of six corners
    // stay under 4,096 units; the 2,994 triangles written for the corners set aside take the pass over it.
    const { paces, result } = await paced(L.flatMap((point) => Array.from({ length: 500 }, () => point)));
    const { kept, aside } = expectRepeatCutRight(result);
    expect([kept.length, aside.length]).toEqual([6, 2994]);
    expect(paces).toBe(2);
    // Without the copies it is one pace.
    expect((await paced(L)).paces).toBe(1);
  });

  it('cuts a 2,001-corner comb within 7n + 3·n·r units', async () => {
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
    expect(paces).toBeLessThanOrEqual(Math.ceil((7 * n + 3 * n * r) / PACE_EVERY));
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
