import { describe, expect, it } from 'vitest';
import type { Measured } from '../../src/analysis/backFace';
import type { Cavity } from '../../src/analysis/cavity';
import { seating, seatOf, type SeatKept } from '../../src/analysis/seat';
import { upCandidates } from '../../src/analysis/up';
import { NO_PACE } from '../../src/geom/pace';
import { OPEN_MUL_MIN, TIE_BAND } from '../../src/geom/tolerances';
import type { BackCandidate, Vec3 } from '../../src/geom/types';
import type { BackResult } from '../../src/rpc/protocol';
import { MODEL_AXES } from '../../src/analysis/backFace';
import { dot } from '../../src/geom/vec';
import { box, cubby, cup, gussetShelf, holder, meshOf, roundDish, shelfLip, slab, tray, trayDrafted, traySquare } from '../fixtures/gen';
import { natural, POSES } from '../fixtures/zoo';
import { all, motions, opened, placed, tidy, upOf } from './openingFixtures';
import { rot } from './rigid';

const normals = (rows: readonly BackCandidate[]): number[][] => rows.map((c) => tidy(c.plane.n));
const close = (actual: Vec3 | undefined, expected: Vec3, eps: number, what = ''): void =>
  expected.forEach((x, k) => expect(Math.abs((actual?.[k] ?? NaN) - x), `${what} component ${k}`).toBeLessThanOrEqual(eps));
const Z: Vec3 = [0, 0, 1];

describe('analysis/seat (§6.6): the way up first, then the side', () => {
  it('tray: a long wall first, its twin second, the floor last at openMul 0.05, and it is sure', async () => {
    const mesh = await tray();
    const o = await opened(mesh);
    const rows = o.back.candidates;
    // S_back alone picks the floor, 30 000 mm² against a long wall's 6 000, at confidence 1.
    expect(o.today.candidates[0]).toMatchObject({ plane: { n: [0, 0, -1] }, contactArea: 30000 });
    expect(o.today.confidence).toBe(1);
    expect(normals(rows)).toEqual([[0, -1, 0], [0, 1, 0], [-1, 0, 0], [0, 0, -1]]);
    expect(rows.map((c) => c.seat)).toEqual([true, true, true, false].map((wall) => ({ opening: [0, 0, 1], sure: true, wall })));
    expect(o.back.confidence).toBe(1);
    expect(o.kept.openings).toEqual([[0, 0, 1]]);
    expect(rows.map((c) => c.twinOf)).toEqual([1, 0, null, null]);
    expect(rows.map((c) => [c.fit, c.contactArea])).toEqual([[2, 6000], [2, 6000], [2, 4500], [3, 30000]]);
    // Walls: (fit + A / maxA) / 4. The floor: S_back · openMul.
    expect(rows.map((c) => c.score).slice(0, 3)).toEqual([(2 + 0.2) / 4, (2 + 0.2) / 4, (2 + 0.15) / 4]);
    const floor = rows[3] as BackCandidate;
    expect(floor.terms.openMul).toBe(OPEN_MUL_MIN);
    expect(floor.score).toBeCloseTo(0.05 * (o.today.candidates[0]?.score ?? NaN), 12);
    expect(rows.slice(0, 3).every((c) => c.terms.openMul === 1)).toBe(true);
    // Every other term is S_back's as measured, and the reasons are theirs.
    const before = o.today.candidates.find((c) => c.plane.n[1] === -1) as BackCandidate;
    expect(rows[0]).toMatchObject({ source: 'hull', groupId: null, padSuggested: false, terms: before.terms, reasons: before.reasons, plane: before.plane });
  });

  it('tray: up on a wall is the opening, first by construction at confidence 1; on the floor it is the file’s', async () => {
    const mesh = await tray();
    const o = await opened(mesh);
    const [wall, , , floor] = o.back.candidates;
    const up = await upOf(mesh, o, wall);
    expect(up.opening).toBe(true);
    expect(up.confidence).toBe(1);
    expect(up.candidates.map((c) => tidy(c.u))).toEqual([[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1]]);
    expect(up.candidates.map((c) => c.terms.gOpen + 0)).toEqual([1, 0, 0, -1]);
    // The opening has no projection on its own bottom: the candidates and scores without it.
    const flat = await upOf(mesh, o, floor);
    expect(flat.opening).toBeUndefined();
    expect(flat).toEqual(await upCandidates(mesh, all(mesh), (floor as BackCandidate).plane, o.comM, NO_PACE));
    expect(flat.candidates.every((c) => c.terms.gOpen === 0)).toBe(true);
  });

  it('the opening is candidate 0 by construction, not by score: where S_up puts the file’s +Z first, it is second', async () => {
    // A slab upside-down in the file, its cavity seeing out by 0.3 only: gPrior and gWide (0.4) outvote gOpen (0.135).
    const mesh = await slab();
    const open = { opening: [0, 0, -1] as Vec3, openAt: async (u: Vec3) => 0.3 * dot(u, [0, 0, -1]) };
    const up = await upCandidates(mesh, all(mesh), { n: [0, -1, 0], d: 10 }, [0, 0, 0], NO_PACE, undefined, open);
    expect(up.candidates.map((c) => tidy(c.u))).toEqual([[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0]]);
    expect(up.candidates.map((c) => Math.round(c.score * 1e6) / 1e6)).toEqual([-0.065, 0.265, 0, 0]);
    expect(up.candidates.map((c) => Math.round(c.terms.gOpen * 1e6) / 1e6 + 0)).toEqual([0.3, -0.3, 0, 0]);
    expect(up).toMatchObject({ confidence: 1, opening: true });
    // An opening along the side's own normal has no projection: the result without it.
    const along = await upCandidates(mesh, all(mesh), { n: [0, -1, 0], d: 10 }, [0, 0, 0], NO_PACE, undefined, { ...open, opening: [0, 1, 0] });
    expect(along).toEqual(await upCandidates(mesh, all(mesh), { n: [0, -1, 0], d: 10 }, [0, 0, 0], NO_PACE));
  });

  it('tray: the same wall and up = the opening under 20 rigid motions, the axes moved along', async () => {
    const mesh = await tray();
    const base = await opened(mesh);
    for (const [k, m] of motions(mesh).entries()) {
      const got = await opened(m.mesh, m.back, m.up);
      expect(got.back.candidates.map((c) => [c.fit, c.twinOf, c.seat?.sure, c.seat?.wall]), `motion ${k}`).toEqual(base.back.candidates.map((c) => [c.fit, c.twinOf, c.seat?.sure, c.seat?.wall]));
      for (const [i, c] of base.back.candidates.entries()) {
        close(got.back.candidates[i]?.plane.n, rot(m.R, c.plane.n), 1e-5, `motion ${k} row ${i}`);
        close(got.back.candidates[i]?.seat?.opening, rot(m.R, Z), 1e-5, `motion ${k} row ${i} opening`);
        expect(Math.abs((got.back.candidates[i]?.score ?? NaN) - c.score), `motion ${k} row ${i}`).toBeLessThan(1e-4);
      }
      const up = await upOf(m.mesh, got, got.back.candidates[0], m.up);
      close(up.candidates[0]?.u, rot(m.R, Z), 1e-5, `motion ${k} up`);
      expect(up.opening, `motion ${k}`).toBe(true);
    }
  });

  it('tray, cup and drafted tray: a wall of the opening and up = the opening in every file pose, the file’s axes fixed', async () => {
    for (const [name, mesh, wall] of [
      ['tray', await tray(), (n: Vec3) => Math.abs(n[1]) > 0.999],
      ['cup', await cup(), (n: Vec3) => Math.abs(n[2]) < 1e-3],
      ['trayDrafted', await trayDrafted(), (n: Vec3) => Math.abs(n[1]) > 0.96],
    ] as const) {
      for (const pose of POSES) {
        const posed = placed(mesh, pose.R, pose.t);
        const o = await opened(posed);
        const first = o.back.candidates[0];
        const what = `${name} ${pose.name}`;
        expect(wall(natural(pose.R, first?.plane.n ?? [0, 0, 0])), what).toBe(true);
        expect(first?.seat?.wall, what).toBe(true);
        close(natural(pose.R, first?.seat?.opening ?? [0, 0, 0]), Z, 1e-5, what);
        const up = await upOf(posed, o, first);
        expect(up.opening, what).toBe(true);
        // A drafted wall tilts the up with it: the opening's projection on a wall leaning 16°.
        expect(dot(natural(pose.R, up.candidates[0]?.u ?? [0, 0, 0]), Z), what).toBeGreaterThan(name === 'trayDrafted' ? 0.96 : 1 - 1e-9);
        // The tray is sure in every pose. The cup lying down in the file is a deep box lying down: the cubby rule asks.
        if (name !== 'cup') expect(first?.seat?.sure, what).toBe(true);
      }
    }
  });

  it('the wall order is fit, then area, then the preference order: no weights', async () => {
    // traySquare: four equal walls, in the preference order; the first's opposite is not among the three listed, so no
    // twin is named.
    const square = (await opened(await traySquare())).back;
    expect(normals(square.candidates)).toEqual([[0, -1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, -1]]);
    expect(square.candidates.map((c) => c.seat?.sure)).toEqual([true, true, true, true]);
    expect(square.candidates.map((c) => c.twinOf)).toEqual([null, null, null, null]);
    expect(square.confidence).toBe(1);
    // gussetShelf: the rear plate (fit 3, 2 000 mm²) before the larger cheeks (fit 2, 2 269).
    const gusset = (await opened(await gussetShelf())).back.candidates;
    expect(gusset.map((c) => [tidy(c.plane.n), c.fit, Math.round(c.contactArea)])).toEqual([[[0, -1, 0], 3, 2000], [[0, 0, -1], 3, 3600], [[-1, 0, 0], 2, 2269], [[1, 0, 0], 2, 2269]]);
    // shelfLip: a channel (open at both ends) takes a wall of fit 2 or more: the upstand, then the bottom.
    const lip = (await opened(await shelfLip())).back;
    expect(normals(lip.candidates)).toEqual([[0, -1, 0], [0, 0, -1]]);
    expect(lip.candidates.map((c) => c.seat)).toEqual([{ opening: [0, 0, 1], sure: true, wall: true }, { opening: [0, 0, 1], sure: true, wall: false }]);
  });

  it('the list is sorted by score: a row after the walls has S_back · openMul or the row above’s less TIE_BAND', async () => {
    for (const mesh of [await tray(), await cubby(), await gussetShelf(), await cup(), await trayDrafted()]) {
      const { candidates } = (await opened(mesh)).back;
      const scores = candidates.map((c) => c.score);
      expect(scores).toEqual([...scores].sort((a, b) => b - a));
    }
    const rows = (await opened(await cubby())).back.candidates;
    expect(rows[2]?.score).toBeCloseTo((rows[1]?.score ?? NaN) - TIE_BAND, 12);
  });

  it('cubby as modelled: the opening lies sideways in the file, so it cannot tell: a wall, then the bottom', async () => {
    const o = await opened(await cubby());
    expect(normals(o.back.candidates)).toEqual([[0, 0, -1], [0, -1, 0], [0, 0, 1], [-1, 0, 0]]);
    expect(o.back.candidates.map((c) => c.seat)).toEqual([true, false, true, true].map((wall) => ({ opening: [0, 1, 0], sure: false, wall })));
    expect(o.back.confidence).toBe(0);
    expect(o.back.candidates[1]?.terms.openMul).toBe(OPEN_MUL_MIN);
    // Printed on its back the opening is the file's +Z: the same solid as a bin, and it is sure (§6.6's known limit).
    const pose = POSES[1] as (typeof POSES)[number];
    const lying = (await opened(placed(await cubby(), pose.R))).back;
    expect(lying.candidates.map((c) => c.seat?.sure)).toEqual([true, true, true, true]);
    expect(lying.candidates.map((c) => c.seat?.wall)).toEqual([true, true, true, false]);
    expect(tidy(natural(pose.R, lying.candidates[3]?.plane.n ?? [0, 0, 0]))).toEqual([0, -1, 0]);
  });

  it('gussetShelf: two openings, sure only when exactly one is the file’s +Z; the second row is the other opening’s wall', async () => {
    const mesh = await gussetShelf();
    // Three directions see out: +Z, +Y and the hull's plane over the cheeks' slope, 28° off +Z. Standing as modelled
    // the slope is +Z's neighbour and the openings are +Z and +Y; in any other pose +Y sorts first and they are +Y and
    // the slope, whose walls are the cheeks.
    const SLOPE = [0, 0.471652, 0.881785];
    const sure: Record<string, boolean> = { natural: true, 'onBack(up+Y)': true, 'onBack(up-Y)': true, upsideDown: false, 'onSide(up+X)': false, arbitrary: false };
    for (const pose of POSES) {
      const posed = placed(mesh, pose.R, pose.t);
      const o = await opened(posed);
      const back = (v: Vec3 | undefined): number[] => tidy(natural(pose.R, v ?? [0, 0, 0]));
      const [first, second] = o.back.candidates;
      expect(o.back.candidates.map((c) => c.seat?.sure), pose.name).toEqual([0, 0, 0, 0].map(() => sure[pose.name]));
      expect(o.back.confidence, pose.name).toBe(sure[pose.name] ? 1 : 0);
      const got = [first, second].map((c) => [back(c?.plane.n), back(c?.seat?.opening), c?.seat?.wall]);
      if (pose.name === 'natural') {
        expect(o.kept.openings.map(back)).toEqual([[0, 0, 1], [0, 1, 0]]);
        expect(got).toEqual([[[0, -1, 0], [0, 0, 1], true], [[0, 0, -1], [0, 1, 0], true]]);
      } else {
        expect(o.kept.openings.map(back), pose.name).toEqual([[0, 1, 0], SLOPE]);
        expect(got[0], pose.name).toEqual([[0, 0, -1], [0, 1, 0], true]);
        expect([Math.abs(back(second?.plane.n)[0] ?? 0), got[1]?.[1], got[1]?.[2]], pose.name).toEqual([1, SLOPE, true]);
      }
      // Each row's up is its own opening.
      for (const row of [first, second]) close((await upOf(posed, o, row)).candidates[0]?.u, row?.seat?.opening ?? [0, 0, 0], 1e-5, pose.name);
    }
  });

  it('a part with no opening keeps the S_back ranking, untouched: holder, slab, a lying box, a cube', async () => {
    for (const mesh of [await holder(), await slab(), await box(100, 60, 20), await box(40, 40, 40)]) {
      const o = await opened(mesh);
      expect(o.back).toEqual(o.today);
      expect(o.back.candidates.some((c) => 'seat' in c)).toBe(false);
      expect(o.kept.openings).toEqual([]);
      expect(seatOf(o.found, o.cavity)).toEqual({ openings: [], candidates: null, sure: false });
    }
  });

  it('roundDish: its walls take no connector and the S_back winner is its bottom: every row says it cannot tell', async () => {
    const o = await opened(await roundDish());
    expect(seatOf(o.found, o.cavity)).toEqual({ openings: [[0, 0, 1]], candidates: null, sure: false });
    // The S_back ranking with `seat` on every row, and nothing else changed.
    expect(o.back.candidates.map((c) => c.seat)).toEqual(o.today.candidates.map(() => ({ opening: [0, 0, 1], sure: false, wall: false })));
    expect(o.back.candidates.map(({ seat: _, ...c }) => c)).toEqual(o.today.candidates);
    expect(o.back.confidence).toBe(o.today.confidence);
    expect(tidy(o.back.candidates[0]?.plane.n)).toEqual([0, 0, -1]);
    expect(o.kept.openings).toEqual([[0, 0, 1]]);
  });

  it('two openings that share their walls: the second row is the other wall, kept up the other way', async () => {
    // A scoop: a floor, a back and two full cheeks; it opens +Z and +Y, and both cheeks are walls of both openings.
    const scoop = await meshOf(({ Manifold }, keep) => {
      const b = (size: Vec3, at: Vec3 = [0, 0, 0]) => keep(keep(Manifold.cube(size)).translate(at));
      return keep(Manifold.union([b([40, 90, 4]), b([40, 4, 90]), b([4, 90, 90]), b([4, 90, 90], [36, 0, 0])]));
    });
    for (const pose of POSES) {
      const posed = placed(scoop, pose.R, pose.t);
      const o = await opened(posed);
      const back = (v: Vec3 | undefined): number[] => tidy(natural(pose.R, v ?? [0, 0, 0]));
      const [first, second] = o.back.candidates;
      const openings = o.kept.openings.map(back);
      expect([...openings].sort(), pose.name).toEqual([[0, 0, 1], [0, 1, 0]]);
      // Each cheek once, each with its own opening: no row is dropped for sharing its plane with the first.
      expect([first, second].map((c) => Math.abs(back(c?.plane.n)[0] ?? 0)), pose.name).toEqual([1, 1]);
      expect(dot(first?.plane.n ?? Z, second?.plane.n ?? Z), pose.name).toBeCloseTo(-1, 6);
      expect([first, second].map((c) => [back(c?.seat?.opening), c?.seat?.wall]), pose.name).toEqual(openings.map((d) => [d, true]));
      // The other cheek is the other reading, not the first's twin.
      expect(o.back.candidates.map((c) => c.twinOf), pose.name).toEqual([null, null, null, null]);
      for (const row of [first, second]) close((await upOf(posed, o, row)).candidates[0]?.u, row?.seat?.opening ?? [0, 0, 0], 1e-5, pose.name);
    }
  });
});

// The clauses of §6.6 no generated part isolates, on measures and a cavity written out: a box 100 (X) × 60 (Y) × 40
// (Z) at `t`, each side with the fit and the contact area the case gives it, and E per direction.
const AXES: Record<string, Vec3> = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
type Side = { n: Vec3; fit: 0 | 1 | 2 | 3; A: number; E: number };
function written(sides: readonly Side[], size: Vec3 = [100, 60, 40], t: Vec3 = [0, 0, 0]): { found: { measured: Measured[]; points: number[] }; cavity: Cavity } {
  const points: number[] = [];
  for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) points.push(t[0] + i * size[0], t[1] + j * size[1], t[2] + k * size[2]);
  const support = (n: Vec3): number => Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((q) => dot(n, [points[3 * q] ?? 0, points[3 * q + 1] ?? 0, points[3 * q + 2] ?? 0])));
  const measured: Measured[] = sides.map(({ n, fit, A }) => ({
    plane: { n, d: support(n) },
    // The contact rectangle is 2 · ha × 2 · hb: here 40 × its length.
    m: { contactArea: A, behind: 0, hb: 0, dep: 0, Lp: 10, foot: A, cd: 0, fit, contactRect: A > 0 ? { c: [0, 0], a: [1, 0], ha: A / 80, hb: 20 } : null },
  }));
  const dirs: Vec3[] = [];
  const E: number[] = [];
  const eOf = (d: Vec3): number => sides.find((s) => dot(s.n, d) > 1 - 1e-9)?.E ?? 0;
  for (const { n } of sides) for (const d of [n, n.map((x) => -x + 0) as Vec3]) if (!dirs.some((e) => dot(e, d) > 1 - 1e-9)) dirs.push(d), E.push(eOf(d));
  const open = dirs.map((d, i) => (E[i] ?? 0) - eOf(d.map((x) => -x + 0) as Vec3));
  return { found: { measured, points }, cavity: { K: 0.2, dirs, E, open, openAt: async () => 0 } };
}
const side = (axis: string, fit: Side['fit'], A: number, E = 0.05): Side => ({ n: AXES[axis] as Vec3, fit, A, E });

describe('analysis/seat (§6.6): the rules’ clauses, on written measures', () => {
  // Opens +Y, sideways in the file, 60 deep; the bottom −Y (fit 3, 4 100 mm²) rivals the best wall −Z (fit 3, 6 000).
  const cubbyLike = (over: Partial<Record<string, Side>> = {}): Side[] =>
    Object.values({ '+Y': side('+Y', 0, 0, 0.9), '-Y': side('-Y', 3, 4100), '-Z': side('-Z', 3, 6000), '+Z': side('+Z', 3, 6000), '-X': side('-X', 2, 2400), '+X': side('+X', 2, 2400), ...over }) as Side[];
  const seat = (sides: readonly Side[], size?: Vec3, t?: Vec3) => {
    const { found, cavity } = written(sides, size, t);
    return seatOf(found, cavity);
  };

  it('the cubby rule asks, the wall first and the bottom second', () => {
    const got = seat(cubbyLike());
    expect(got.sure).toBe(false);
    expect(got.candidates?.map((c) => [c.plane.n, c.seat?.wall])).toEqual([[[0, 0, -1], true], [[0, -1, 0], false], [[0, 0, 1], true], [[-1, 0, 0], true]]);
  });

  it('the cubby rule needs an enclosed opening: a channel lying sideways is suggested', () => {
    // Open at both ends along X: no opening there (E(+X) = E(−X)), and the opening +Y is not enclosed.
    const got = seat(cubbyLike({ '-X': side('-X', 2, 2400, 0.5), '+X': side('+X', 2, 2400, 0.5) }));
    expect([got.openings, got.sure]).toEqual([[[0, 1, 0]], true]);
    expect(got.candidates?.map((c) => c.plane.n)).toEqual([[0, 0, -1], [0, 0, 1], [0, -1, 0]]);
  });

  it('the cubby rule needs a bottom of fit 2 or more, and of the best wall’s fit or more', () => {
    const low = Object.fromEntries(['-Z', '+Z', '-X', '+X'].map((k) => [k, side(k, 1, k.endsWith('Z') ? 6000 : 2400)]));
    expect(seat(cubbyLike({ ...low, '-Y': side('-Y', 1, 4100) })).sure).toBe(true);
    expect(seat(cubbyLike({ ...low, '-Y': side('-Y', 2, 4100) })).sure).toBe(false);
    expect(seat(cubbyLike({ '-Y': side('-Y', 2, 4100) })).sure).toBe(true);
  });

  it('the twin is the opposite wall of the same fit and an equal area', () => {
    // The opening is the file's +Z here, so nothing asks.
    const upright = (top: Side['fit']): Side[] => [side('+Z', 0, 0, 0.9), side('-Z', 3, 6000), side('-Y', 3, 4000), side('+Y', top, 4000), side('-X', 2, 2400), side('+X', 2, 2400)];
    expect(seat(upright(3)).candidates?.map((c) => [c.plane.n, c.twinOf])).toEqual([[[0, -1, 0], 1], [[0, 1, 0], 0], [[-1, 0, 0], null], [[0, 0, -1], null]]);
    expect(seat(upright(2)).candidates?.map((c) => [c.plane.n, c.twinOf])).toEqual([[[0, -1, 0], null], [[0, 1, 0], null], [[-1, 0, 0], null], [[0, 0, -1], null]]);
  });

  it('two tied openings both within 20° of the file’s +Z: it cannot tell (exactly one must be)', () => {
    const [s, c] = [Math.sin((19 * Math.PI) / 180), Math.cos((19 * Math.PI) / 180)];
    const sides: Side[] = [{ n: [s, 0, c], fit: 0, A: 0, E: 0.9 }, { n: [-s, 0, c], fit: 0, A: 0, E: 0.9 }, side('-Y', 2, 4000), side('+Y', 2, 4000), side('-Z', 3, 6000)];
    const got = seat(sides);
    expect(got.openings).toEqual([[s, 0, c], [-s, 0, c]]);
    expect(got.sure).toBe(false);
    // One of them alone (the other sees out less) is the up, and it is sure.
    expect(seat([{ ...(sides[0] as Side) }, { ...(sides[1] as Side), E: 0.6 }, ...sides.slice(2)]).sure).toBe(true);
  });

  // A dish: it opens +Z, enclosed, and no side takes a connector (fit 0): two bottom facets 8° off −Z, meeting low.
  const dish = (depth: number, t: Vec3 = [0, 0, 0]) => {
    const [s, c] = [Math.sin((8 * Math.PI) / 180), Math.cos((8 * Math.PI) / 180)];
    return written([side('+Z', 0, 100, 0.9), { n: [s, 0, -c], fit: 0, A: 100, E: 0.05 }, { n: [-s, 0, -c], fit: 0, A: 100, E: 0.05 }], [100, 60, depth], t);
  };

  it('a dish whose walls take no connector is one at FIT_SOLO’s longer side deep (10.5 mm), wherever it sits in its file', () => {
    for (const t of [[0, 0, 0], [1000, 0, 0], [-1000, 0, 0], [300, -700, 55]] as Vec3[]) {
      const deep = dish(30, t);
      expect(seatOf(deep.found, deep.cavity), `at ${t.join(' ')}`).toEqual({ openings: [[0, 0, 1]], candidates: null, sure: false });
      const edge = dish(10.5, t);
      expect(seatOf(edge.found, edge.cavity).openings, `at ${t.join(' ')}`).toEqual([[0, 0, 1]]);
      const shallow = dish(10.4, t);
      expect(seatOf(shallow.found, shallow.cavity), `at ${t.join(' ')}`).toEqual({ openings: [], candidates: null, sure: false });
    }
  });

  it('the dish withholds the suggestion only when the S_back winner is its bottom', async () => {
    const { found, cavity } = dish(30);
    const row = (n: Vec3): BackCandidate => ({ source: 'hull', groupId: null, plane: { n, d: 0 }, score: 0.5, terms: {} as BackCandidate['terms'], fit: 0, contactArea: 100, twinOf: null, padSuggested: true, reasons: [] });
    const run = async (winner: Vec3): Promise<{ result: BackResult; today: BackResult; kept: SeatKept | undefined }> => {
      const today: BackResult = { candidates: [row(winner), row([0, 1, 0])], confidence: 0.4 };
      let kept: SeatKept | undefined;
      const result = await seating(async () => cavity, undefined, (k) => (kept = k))({ ...found, maxA: 100, data: new Float64Array(0) as never, axes: MODEL_AXES }, () => today);
      return { result, today, kept };
    };
    const bottom = await run([0, 0, -1]);
    expect(bottom.result.candidates.map((c) => c.seat)).toEqual([0, 0].map(() => ({ opening: [0, 0, 1], sure: false, wall: false })));
    expect(bottom.kept?.openings).toEqual([[0, 0, 1]]);
    // Its winner a side (or the rim): the S_back result itself, no `seat`, no opening kept.
    for (const n of [[1, 0, 0], [0, 0, 1]] as Vec3[]) {
      const other = await run(n);
      expect(other.result).toBe(other.today);
      expect(other.kept?.openings).toEqual([]);
    }
  });

  it('the bottom is the side facing most squarely away from the opening, whatever the hull’s order', () => {
    const [s, c] = [Math.sin((15 * Math.PI) / 180), Math.cos((15 * Math.PI) / 180)];
    const tilted: Side = { n: [s, 0, -c], fit: 3, A: 3000, E: 0.05 };
    const rest = [side('+Z', 0, 0, 0.9), side('-Y', 3, 4000), side('+Y', 3, 4000)];
    for (const sides of [[...rest, tilted, side('-Z', 3, 6000)], [...rest, side('-Z', 3, 6000), tilted]]) expect(seat(sides).candidates?.at(-1)?.plane.n).toEqual([0, 0, -1]);
  });
});
