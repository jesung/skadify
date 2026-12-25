import { describe, expect, it } from 'vitest';
import { backFaces, confidenceOf, cutPlaneOf, measure, MODEL_AXES, preferCut, rank, reasonsOf, scoreOf, type BackAxes, type Measure } from '../../src/analysis/backFace';
import { hullOf } from '../../src/geom/hull';
import { NO_PACE } from '../../src/geom/pace';
import { triData } from '../../src/geom/triData';
import { WALL_DIST } from '../../src/geom/tolerances';
import type { BackCandidate, Plane, TriMesh, Vec3 } from '../../src/geom/types';
import type { BackResult } from '../../src/rpc/protocol';
import { binOnPlate, edgeSharingCubes, gridCube, holder, join, meshOf, mulberry32, slab, translated } from '../fixtures/gen';
import { moved, rigid, rot } from './rigid';

const all = (m: Pick<TriMesh, 'indices'>): Uint32Array => Uint32Array.from({ length: m.indices.length / 3 }, (_, i) => i);
const run = (m: Pick<TriMesh, 'positions' | 'indices'>, comM: Vec3 = [0, 0, 0], axes?: BackAxes) => backFaces(m, all(m), comM, NO_PACE, axes);
/** binOnPlate's volume centroid (§11.1, the soup row). */
const BIN_COM: Vec3 = [0, 15.3561, -11.3263];
/** holder()'s volume centroid, near enough for c (the arms' 21,840 mm³ at y 45.5, z 5, the plate's ~12,800 at y 92.5, z 10). */
const HOLDER_COM: Vec3 = [0, 63, 6.8];
const box = (x: number, y: number, z: number): Promise<TriMesh> => meshOf(({ Manifold }, keep) => keep(Manifold.cube([x, y, z], true)));
/** `mesh` under rigid motion `k` of mulberry32(1), with its COM and the axes moved along. */
function motions(mesh: Pick<TriMesh, 'positions' | 'indices'>, comM: Vec3, count = 20): { mesh: Pick<TriMesh, 'positions' | 'indices'>; comM: Vec3; axes: BackAxes; R: ReturnType<typeof rigid>['R'] }[] {
  const r = mulberry32(1);
  return Array.from({ length: count }, () => {
    const { R, t } = rigid(r);
    const positions = new Float32Array(mesh.positions.length);
    for (let i = 0; i < positions.length; i += 3) positions.set(moved(R, t, [mesh.positions[i] ?? 0, mesh.positions[i + 1] ?? 0, mesh.positions[i + 2] ?? 0]), i);
    const axes: BackAxes = { preference: MODEL_AXES.preference.map((a) => rot(R, a)), down: rot(R, MODEL_AXES.down) };
    return { mesh: { positions, indices: mesh.indices }, comM: moved(R, t, comM), axes, R };
  });
}
const close = (actual: Vec3 | undefined, expected: Vec3, eps: number, what = ''): void =>
  expected.forEach((x, k) => expect(Math.abs((actual?.[k] ?? NaN) - x), `${what} component ${k}`).toBeLessThanOrEqual(eps));

describe('analysis/backFace (§6.6)', () => {
  it('slab: −Y, d 10, confidence 1, its +Y twin excluded from S₂', async () => {
    const { candidates, confidence } = await run(await slab());
    const [first, second] = candidates;
    expect(first).toMatchObject({ source: 'hull', groupId: null, plane: { n: [0, -1, 0], d: 10 }, fit: 3, contactArea: 6000, twinOf: 1, padSuggested: false, reasons: ['a', 'f'] });
    expect(first?.terms).toEqual({ a: 1, h: 1, dth: 0.9, c: 1, f: 1, bed: 0, openMul: 1, bedMul: 1 });
    expect(first?.score).toBeCloseTo(0.885, 9);
    expect(second).toMatchObject({ plane: { n: [0, 1, 0], d: 10 }, twinOf: 0 });
    expect(candidates.map((c) => c.plane.n.map((x) => x + 0))).toEqual([[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]]);
    expect(candidates[2]).toMatchObject({ fit: 2, terms: { bed: 1, dth: 0.7 } });
    expect(candidates[2]?.score).toBeCloseTo(0.6557, 4);
    expect(confidence).toBe(1); // (0.885 − 0.656) / 0.15 ≥ 1
  });

  it('binOnPlate: the plate’s back, by 0.214, and c read from the COM', async () => {
    const { candidates, confidence } = await run(await binOnPlate(), BIN_COM);
    expect(candidates[0]).toMatchObject({ plane: { n: [0, -1, 0], d: 4 }, contactArea: 14400, fit: 3, twinOf: null });
    expect(candidates[0]?.score).toBeCloseTo(0.86, 3);
    expect((candidates[0]?.score ?? 0) - (candidates[1]?.score ?? 0)).toBeGreaterThan(0.2);
    expect(confidence).toBe(1);
    // The plate's −X edge, 4 × 120: the COM projects 15.356 off its contact rectangle, Lp is 120: c = e^(−15.356/30).
    // (The −Z edge, the same 480 mm², was third until P1: of its 120 × 54 footprint it fills 0.074, so bedMul 0.148
    // takes it out of the top 4.)
    expect(candidates[2]).toMatchObject({ plane: { n: [-1, 0, 0], d: 60 }, contactArea: 480, fit: 0, padSuggested: true });
    expect(candidates[2]?.terms.c).toBeCloseTo(Math.exp(-15.3561 / 30), 4);
    expect(candidates.some((c) => c.plane.n[2] === -1)).toBe(false);
  });

  it('a flat sheet has no candidate, which is not an error', async () => {
    const sheet = { positions: Float32Array.of(0, 0, 0, 10, 0, 0, 10, 0, 10, 0, 0, 10), indices: Uint32Array.of(0, 1, 2, 0, 2, 3) };
    expect(await run(sheet)).toEqual({ candidates: [], confidence: 0 });
  });

  it('a zero-area needle on the back changes nothing (TODO L3 sub-note 7)', async () => {
    // A regression check for L3b's readers of triData: no L3a path reads a needle's normal (its area 0 keeps it out of
    // the contact, the whole triangles and b), so no mutant of L3a reaches it; triData's tests carry the sub-note.
    const s = await slab();
    // Three collinear vertices on the −Y face's bottom edge, and a triangle through them.
    const positions = Float32Array.from([...s.positions, -20, -10, -30, 0, -10, -30, 20, -10, -30]);
    const V = s.positions.length / 3;
    const needled = { positions, indices: Uint32Array.from([...s.indices, V, V + 1, V + 2]) };
    expect(await run(needled)).toEqual(await run(s));
  });

  it('paces each loop (§4.4): 495 pace points on slab, 452 of them rows of its six contact masks', async () => {
    // triData 1; the hull 7 and a support pass per plane 6; the included area 1; per plane: vertices, triangles,
    // raster 18; mask rows 452; fitsIn rows 10.
    let paces = 0;
    const s = await slab();
    await backFaces(s, all(s), [0, 0, 0], async () => void paces++);
    expect(paces).toBe(495);
  });

  it('measures b, hb and dep against any plane: the slab cut through its middle', async () => {
    const s = await slab();
    const data = await triData(s, NO_PACE);
    const tris = all(s);
    const hull = await hullOf(s, tris, data, NO_PACE);
    const V = s.positions.length / 3;
    const m = await measure({ mesh: s, tris, data, totalArea: 2 * (6000 + 2000 + 1200), hull, comM: [0, 0, 0], S: new Float64Array(V), seen: new Uint8Array(V) }, { n: [0, -1, 0], d: 0 }, NO_PACE);
    expect(m).toMatchObject({ hb: 10, dep: 10, contactArea: 0, fit: 0, cd: Infinity, contactRect: null });
    // Behind: the −Y face and the halves of the four sides on its side whose centroids pass 0.2.
    expect(m.behind).toBeGreaterThan(0.3);
    expect(m.behind).toBeLessThan(0.7);
  });

  it('counts as contact only the triangles that face the plane: a 0.4 mm plate’s −Y contact is its −Y face', async () => {
    // The +Y face and the edges lie within 0.5 mm of the −Y plane too (12,128 mm² with them).
    const plate = await run(await box(100, 0.4, 60));
    expect(plate.candidates[0]).toMatchObject({ plane: { n: [0, -1, 0] }, contactArea: 6000 });
    expect(plate.candidates[0]?.plane.d).toBeCloseTo(0.2, 6);
  });

  it('fits at the probe’s thresholds as §6.6 states them, in any pose', async () => {
    // A 48 mm back holds 98.8 % of a 48.6 × 32 rectangle: room for two supports and a row.
    expect((await run(await box(48, 20, 32))).candidates[0]).toMatchObject({ plane: { n: [0, -1, 0] }, fit: 3 });
    // 100 × 31.5 holds 98.4 % of 48.6 × 32 only with the row of cell centres on its far edge; 48.5 × 20 holds 48.6 ×
    // 10.5 with a column to spare; 46 × 30 holds it in a mask one cell narrower than its window. None may change with
    // the pose.
    for (const [mesh, fit] of [[await box(100, 20, 31.5), 3], [await box(48.5, 20, 20), 2], [await box(46, 20, 30), 2]] as const) {
      const base = await run(mesh);
      expect(base.candidates.map((c) => c.fit)[0]).toBe(fit);
      for (const [k, m] of motions(mesh, [0, 0, 0]).entries()) {
        const got = await run(m.mesh, m.comM, m.axes);
        expect(got.candidates.map((c) => c.fit), `motion ${k}`).toEqual(base.candidates.map((c) => c.fit));
        close(got.candidates[0]?.plane.n, rot(m.R, base.candidates[0]?.plane.n ?? [0, 0, 0]), 1e-5);
        expect(Math.abs(got.confidence - base.confidence), `motion ${k}`).toBeLessThan(1e-4);
      }
    }
  });

  it('scores the six terms with the weights of §6.6', () => {
    const m: Measure = { contactArea: 50, behind: 0.03, hb: 0, dep: 20, Lp: 100, foot: 100, cd: 5, fit: 2, contactRect: null };
    const { score, terms } = scoreOf(m, [0, 0, -1], 100);
    expect(terms).toEqual({ a: 0.5, h: 0.8, dth: 0.9, c: Math.exp(-0.2), f: 0.67, bed: 1, openMul: 1, bedMul: 1 });
    expect(score).toBeCloseTo(0.35 * 0.5 + 0.15 * 0.8 + 0.15 * 0.9 + 0.05 * Math.exp(-0.2) + 0.2 * 0.67 + 0.1, 12);
    expect(scoreOf(m, [0, Math.sin(0.09), -Math.cos(0.09)], 100).terms.bed).toBe(0); // 5.2° from −Z
    expect(reasonsOf(terms)).toEqual(['a', 'dth']);
  });

  it('bedMul (P1): a bed face filling less than half its footprint keeps fill / 0.5 of its score; other faces keep all', () => {
    const m: Measure = { contactArea: 25, behind: 0, hb: 0, dep: 20, Lp: 100, foot: 100, cd: 0, fit: 1, contactRect: null };
    const full = scoreOf({ ...m, foot: 50 }, [0, 0, -1], 100);
    const quarter = scoreOf(m, [0, 0, -1], 100);
    expect(full.terms.bedMul).toBe(1);
    expect(quarter.terms.bedMul).toBe(0.5);
    expect(quarter.score).toBeCloseTo(full.score / 2, 12);
    expect(scoreOf(m, [0, 1, 0], 100).terms.bedMul).toBe(1);
    expect(scoreOf({ ...m, foot: 0 }, [0, 0, -1], 100).terms.bedMul).toBe(1); // a degenerate footprint
  });

  it('holder (P1): the plate’s outer face, not the bed face the part prints on; the same under 20 rigid motions', async () => {
    const mesh = await holder();
    const { candidates } = await run(mesh, HOLDER_COM);
    const [first] = candidates;
    const bed = candidates.find((c) => c.plane.n[2] === -1);
    expect(first).toMatchObject({ plane: { n: [0, 1, 0], d: 95 }, fit: 2 });
    // The bed face: the arms' and the plate's bottoms, about a quarter of the 130 × 95 footprint.
    expect(bed?.terms.bed).toBe(1);
    expect(bed?.terms.bedMul).toBeCloseTo((bed?.contactArea ?? 0) / (130 * 95) / 0.5, 6);
    expect(bed?.terms.bedMul).toBeLessThan(0.5);
    // Without bedMul the bed face would win; with it the plate leads by more than the confidence span.
    expect((bed?.score ?? 0) / (bed?.terms.bedMul ?? 1)).toBeGreaterThan(first?.score ?? 1);
    expect((first?.score ?? 0) - (bed?.score ?? 0)).toBeGreaterThan(0.15);
    for (const [k, m] of motions(mesh, HOLDER_COM).entries()) {
      const got = await run(m.mesh, m.comM, m.axes);
      close(got.candidates[0]?.plane.n, rot(m.R, [0, 1, 0]), 1e-5, `motion ${k}`);
    }
  });

  it('a plate printed back-down keeps its bed face (P1): slab lying on its 100 × 60 side', async () => {
    const lying = await meshOf(({ Manifold }, keep) => keep(Manifold.cube([100, 60, 20], true)));
    const { candidates } = await run(lying);
    expect(candidates[0]).toMatchObject({ plane: { n: [0, 0, -1], d: 10 }, terms: { bed: 1, bedMul: 1 } });
  });

  it('ranks scores within the tie band by the preference order, equal normals in input order', () => {
    // −Y's dot decides first: +X (0) comes before +Y (−1).
    const items: { s: number; n: Vec3; id: string }[] = [
      { s: 0.5, n: [1, 0, 0], id: '+X' },
      { s: 0.5004, n: [0, 1, 0], id: '+Y' },
      { s: 0.4995, n: [0, -1, 0], id: '−Y' },
      { s: 0.6, n: [0, 0, 1], id: '+Z' },
      { s: 0.5, n: [1, 0, 0], id: '+X again' },
    ];
    expect(rank(items, (x) => x.s, (x) => x.n).map((x) => x.id)).toEqual(['+Z', '−Y', '+X', '+X again', '+Y']);
  });

  it('takes S₂ as the best score other than the winner and its twin, not the next in rank', () => {
    // Within the tie band −X ranks before +X, but +X scores higher; +Y is the twin.
    const items: { s: number; n: Vec3 }[] = [
      { s: 0.8, n: [0, -1, 0] },
      { s: 0.7995, n: [0, 1, 0] },
      { s: 0.7, n: [-1, 0, 0] },
      { s: 0.7005, n: [1, 0, 0] },
    ];
    const ranked = rank(items, (x) => x.s, (x) => x.n);
    expect(ranked.map((x) => x.s)).toEqual([0.8, 0.7995, 0.7, 0.7005]);
    const { twin, confidence } = confidenceOf(ranked, (x) => x.s, (x) => x.n);
    expect(twin).toBe(1);
    expect(confidence).toBeCloseTo((0.8 - 0.7005) / 0.15, 12);
    // The winner of a tie band can score below another face (sphere()'s facets): S₂ > S₁, confidence 0.
    const tied: { s: number; n: Vec3 }[] = [
      { s: 0.8008, n: [1, 0, 0] },
      { s: 0.8, n: [0, -1, 0] },
    ];
    const order = rank(tied, (x) => x.s, (x) => x.n);
    expect(order.map((x) => x.s)).toEqual([0.8, 0.8008]);
    expect(confidenceOf(order, (x) => x.s, (x) => x.n)).toEqual({ twin: -1, confidence: 0 });
  });

  it('edgeSharingCubes: confidence 2/3, from the +Z face 0.1 below the −Z winner', async () => {
    const { candidates, confidence } = await run(edgeSharingCubes(), [10, 10, 5]);
    expect(candidates.slice(0, 2).map((c) => c.plane.n.map((x) => x + 0))).toEqual([[0, 0, -1], [0, 0, 1]]);
    expect(candidates[0]?.score).toBeCloseTo(0.8225, 9);
    expect(candidates[1]?.score).toBeCloseTo(0.7225, 9);
    expect(confidence).toBeCloseTo(2 / 3, 9);
  });

  it('the same answer under 20 seeded rigid motions, the axes moved with the part', async () => {
    for (const [name, mesh, comM] of [
      ['slab', await slab(), [0, 0, 0]],
      ['binOnPlate', await binOnPlate(), BIN_COM],
      ['a 48-sided prism', await meshOf(({ Manifold }, keep) => keep(Manifold.cylinder(120, 30, 30, 48, true))), [0, 0, 0]],
      ['edgeSharingCubes', edgeSharingCubes(), [10, 10, 5]],
    ] as const) {
      const base = await run(mesh, [...comM]);
      for (const [k, m] of motions(mesh, [...comM]).entries()) {
        const got = await run(m.mesh, m.comM, m.axes);
        expect(got.candidates.length, `${name} #${k}`).toBe(base.candidates.length);
        got.candidates.forEach((c, i) => {
          const b = base.candidates[i];
          close(c.plane.n, rot(m.R, b?.plane.n ?? [0, 0, 0]), 1e-5, `${name} #${k} candidate ${i}`);
          expect(Math.abs(c.score - (b?.score ?? 0)), `${name} #${k} candidate ${i}`).toBeLessThan(1e-5);
          expect(c.fit, `${name} #${k} candidate ${i}`).toBe(b?.fit);
        });
        expect(Math.abs(got.confidence - base.confidence), `${name} #${k}`).toBeLessThan(1e-4);
      }
    }
  }, 60_000);

  it('preferCut: the side on the cut plane goes first and remembers its place', () => {
    const side = (n: Vec3, d: number, score: number, over: Partial<BackCandidate> = {}): BackCandidate => ({
      source: 'hull',
      groupId: null,
      plane: { n, d },
      score,
      terms: { a: 0, h: 0, dth: 0, c: 0, f: 0, bed: 0, openMul: 1, bedMul: 1 },
      fit: 3,
      contactArea: 4000,
      twinOf: null,
      padSuggested: false,
      reasons: ['a', 'f'],
      ...over,
    });
    // Four sides as the analysis ranks them: a twin pair first, then the wall the old connectors stood on, then its
    // opposite.
    const result: BackResult = {
      candidates: [side([0, 0, -1], 20, 0.97, { twinOf: 1 }), side([0, 0, 1], 20, 0.87, { twinOf: 0 }), side([0, -1, 0], 10, 0.665), side([0, 1, 0], 70, 0.665)],
      confidence: 0.4,
    };
    const cut: Plane = { n: [0, -1, 0], d: 10 };
    const planes = (r: BackResult): Plane[] => r.candidates.map((c) => c.plane);

    const moved = preferCut(result, cut);
    expect(planes(moved)).toEqual([result.candidates[2], result.candidates[0], result.candidates[1], result.candidates[3]].map((c) => c?.plane));
    expect(moved.candidates.map((c) => c.cut)).toEqual([2, undefined, undefined, undefined]);
    // The twins are the same two sides, by their new places; the confidence is the analysis's own.
    expect(moved.candidates.map((c) => c.twinOf)).toEqual([null, 2, 1, null]);
    expect(moved.confidence).toBe(0.4);
    // Nothing else of a candidate changes, and the input is left as it was.
    expect(moved.candidates.map(({ cut: _cut, twinOf: _twin, ...rest }) => rest)).toEqual([2, 0, 1, 3].map((k) => (({ twinOf: _twin, ...rest }) => rest)(result.candidates[k] as BackCandidate)));
    expect(result.candidates.map((c) => [c.cut, c.twinOf])).toEqual([[undefined, 1], [undefined, 0], [undefined, null], [undefined, null]]);

    // The plane is matched as sides are: normals within TWIN_DEG, offsets within WALL_DIST.
    const tilt = (deg: number): Vec3 => [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180), 0];
    expect(preferCut(result, { n: tilt(0.9), d: 10 + 0.9 * WALL_DIST }).candidates[0]?.cut).toBe(2);
    expect(preferCut(result, { n: tilt(1.1), d: 10 })).toBe(result);
    expect(preferCut(result, { n: [0, -1, 0], d: 10 + 1.1 * WALL_DIST })).toBe(result);
    // No removal, no candidate on the plane, a candidate no connector fits, one with no contact: as it was.
    expect(preferCut(result, undefined)).toBe(result);
    expect(preferCut(result, { n: [1, 0, 0], d: 50 })).toBe(result);
    const with2 = (over: Partial<BackCandidate>): BackResult => ({ ...result, candidates: result.candidates.map((c, k) => (k === 2 ? { ...c, ...over } : c)) });
    for (const refused of [with2({ fit: 0 }), with2({ contactArea: 0 })]) expect(preferCut(refused, cut)).toBe(refused);
    expect(preferCut(with2({ fit: 1 }), cut).candidates[0]?.cut).toBe(2);

    // A first candidate on the plane is marked and nothing moves.
    const first = preferCut(result, { n: [0, 0, -1], d: 20 });
    expect(planes(first)).toEqual(planes(result));
    expect(first.candidates.map((c) => [c.cut, c.twinOf])).toEqual([[0, 1], [undefined, 0], [undefined, null], [undefined, null]]);
  });
  it('cutPlaneOf: the cut plane, while a body that was cut and is included has a face on it', () => {
    // Two 20 mm cubes side by side, their −Y faces both on y = −10: body 0 was cut there, body 1 never was.
    const mesh = join(gridCube(1, 20), translated(gridCube(1, 20), [30, 0, 0]));
    const bodies = (a: boolean, b: boolean) => [{ included: a, triStart: 0, triCount: 12 }, { included: b, triStart: 12, triCount: 12 }];
    const plane: Plane = { n: [0, -1, 0], d: 10 };
    const removed = { bodies: [0], plane };
    expect(cutPlaneOf(mesh, bodies(true, true), removed)).toBe(plane);
    expect(cutPlaneOf(mesh, bodies(true, false), removed)).toBe(plane);
    // The cut body left out: the other body's face on the plane is no cut side.
    expect(cutPlaneOf(mesh, bodies(false, true), removed)).toBeUndefined();
    expect(cutPlaneOf(mesh, bodies(false, true), { bodies: [0, 1], plane })).toBe(plane);
    expect(cutPlaneOf(mesh, bodies(true, true), undefined)).toBeUndefined();
    // A face is matched as preferCut matches a side: offsets within WALL_DIST, the normal the plane's own.
    expect(cutPlaneOf(mesh, bodies(true, true), { bodies: [0], plane: { n: [0, -1, 0], d: 10 + 0.9 * WALL_DIST } })).toBeDefined();
    expect(cutPlaneOf(mesh, bodies(true, true), { bodies: [0], plane: { n: [0, -1, 0], d: 10 + 1.1 * WALL_DIST } })).toBeUndefined();
    // The cube's +Y face is at y = 10, facing the other way: its vertices are on the plane (0, −1, 0)·p = −10, its normal is not.
    expect(cutPlaneOf(mesh, bodies(true, true), { bodies: [0], plane: { n: [0, -1, 0], d: -10 } })).toBeUndefined();
    // A body index the model does not have names nothing.
    expect(cutPlaneOf(mesh, bodies(true, true), { bodies: [7], plane })).toBeUndefined();
  });
});
