// Back-face candidates and their scores (DESIGN §6.6). L3a's candidates are the hull support planes; L3b adds the
// plane groups of segmentation and the hard rejects. Each candidate is measured in one pass over the included
// triangles plus one raster, scored by S_back and ranked with explicit ties. A part with an opening is ordered by
// analysis/seat.ts instead (the way up first, then the side), which `backFaces` asks once the planes are measured.
// Independent of the selected mounting system: the fit term is a fixed geometric probe.
import { convexHull2, distanceToRect, hullOf, minAreaRect, type Hull, type Rect2 } from '../geom/hull';
import { PACE_EVERY, type Pace } from '../geom/pace';
import { fitsIn, maskOver, rasterise, summedArea } from '../geom/raster';
import {
  BACK_CANDIDATES,
  BACK_CONFIDENCE_SPAN,
  BACK_PREFERENCE,
  BACK_WEIGHTS,
  BED_DEG,
  BED_FILL,
  BEHIND_DIST,
  FIT_FILL,
  FIT_FULL,
  FIT_PAIR,
  FIT_SCORE,
  FIT_SOLO,
  fitCell,
  HULL_CONTACT_DEG,
  HULL_CONTACT_DIST,
  MAX_BEHIND_FRACTION,
  preferred,
  TIE_BAND,
  TWIN_DEG,
  WALL_DIST,
} from '../geom/tolerances';
import type { BackCandidate, BackTerm, Body, ModelData, Plane, TriMesh, Vec3 } from '../geom/types';
import type { BackResult } from '../rpc/protocol';
import { cross, dot, planeBasis } from '../geom/vec';
import { triData, type TriData } from '../geom/triData';
import { triNormal } from '../geom/contact';

const DEG = Math.PI / 180;

/** The model-frame axes S_back reads: the preference order and −Z_M of `bed`. Tests rotate them with the part. */
export interface BackAxes {
  preference: readonly Vec3[];
  down: Vec3;
}
export const MODEL_AXES: BackAxes = { preference: BACK_PREFERENCE, down: [0, 0, -1] };

/** One candidate's measures (§6.6 table), at the mesh's unit. */
export interface Measure {
  /** A, mm². */
  contactArea: number;
  /** b: the fraction of the included area whose centroid lies more than BEHIND_DIST beyond the plane. */
  behind: number;
  hb: number;
  dep: number;
  Lp: number;
  /** foot: the area of the hull's projection on the plane (the part's footprint seen along n), mm². */
  foot: number;
  /** Infinity when nothing is in contact. */
  cd: number;
  fit: 0 | 1 | 2 | 3;
  /** The contact's minimum-area rectangle in planeBasis(n), null when nothing is in contact. */
  contactRect: Rect2 | null;
}

/**
 * What every candidate's measure shares: the mesh, its included triangles and their total area, the hull, the COM,
 * and two per-vertex buffers each measure overwrites (signed distances, contact vertices seen).
 */
export interface BackContext {
  mesh: Pick<TriMesh, 'positions' | 'indices'>;
  tris: Uint32Array;
  data: TriData;
  totalArea: number;
  hull: Hull;
  comM: Vec3;
  S: Float64Array;
  seen: Uint8Array;
}

/**
 * One candidate's measures: a pass over the vertices for their signed distance s = n·v − d, a pass over `tris`, the
 * hull's points for Lp, and the fit probe's raster of the contact. A triangle is in contact when all three s lie in
 * [−HULL_CONTACT_DIST, HULL_CONTACT_DIST], its normal is within HULL_CONTACT_DEG of n and its area is not 0.
 */
export async function measure({ mesh, tris, data: N, totalArea, hull, comM, S, seen }: BackContext, { n, d }: Plane, pace: Pace): Promise<Measure> {
  const { positions: P, indices: I } = mesh;
  const cos = Math.cos(HULL_CONTACT_DEG * DEG);
  const V = P.length / 3;
  seen.fill(0);
  const [nx, ny, nz] = n;
  for (let q = 0; q < V; q++) {
    if ((q & (PACE_EVERY - 1)) === 0) await pace();
    S[q] = nx * (P[3 * q] ?? 0) + ny * (P[3 * q + 1] ?? 0) + nz * (P[3 * q + 2] ?? 0) - d;
  }
  const { u, v } = planeBasis(n);
  const xy: number[] = [];
  const contact: number[] = [];
  let contactArea = 0;
  let behindArea = 0;
  let hb = 0;
  let dep = 0;
  // Plain locals in this loop: it runs once per triangle per candidate.
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    const s0 = S[I[3 * t] ?? 0] ?? 0;
    const s1 = S[I[3 * t + 1] ?? 0] ?? 0;
    const s2 = S[I[3 * t + 2] ?? 0] ?? 0;
    const hi = Math.max(s0, s1, s2);
    const lo = Math.min(s0, s1, s2);
    if (hi > hb) hb = hi;
    if (-lo > dep) dep = -lo;
    const area = N[4 * t + 3] ?? 0;
    if (s0 + s1 + s2 > 3 * BEHIND_DIST) behindArea += area;
    if (hi > HULL_CONTACT_DIST || lo < -HULL_CONTACT_DIST || area === 0) continue;
    if ((N[4 * t] ?? 0) * n[0] + (N[4 * t + 1] ?? 0) * n[1] + (N[4 * t + 2] ?? 0) * n[2] < cos) continue;
    contactArea += area;
    contact.push(t);
    for (let j = 0; j < 3; j++) {
      const q = I[3 * t + j] ?? 0;
      if (seen[q]) continue;
      seen[q] = 1;
      const x = P[3 * q] ?? 0;
      const y = P[3 * q + 1] ?? 0;
      const z = P[3 * q + 2] ?? 0;
      xy.push(x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2]);
    }
  }
  const H = hull.points;
  const hullXy = new Float64Array((2 * H.length) / 3);
  for (let i = 0; i < H.length / 3; i++) {
    const [x, y, z] = [H[3 * i] ?? 0, H[3 * i + 1] ?? 0, H[3 * i + 2] ?? 0];
    hullXy[2 * i] = x * u[0] + y * u[1] + z * u[2];
    hullXy[2 * i + 1] = x * v[0] + y * v[1] + z * v[2];
  }
  // The projection's 2D hull, once: its area is foot, and minAreaRect of it is Lp's rectangle.
  const ring = await convexHull2(hullXy, pace);
  const whole = await minAreaRect(ring, pace);
  const Lp = 2 * Math.max(whole.ha, whole.hb);
  let twice = 0;
  for (let i = 0, m = ring.length / 2; i < m; i++) {
    const j = (i + 1) % m;
    twice += (ring[2 * i] ?? 0) * (ring[2 * j + 1] ?? 0) - (ring[2 * j] ?? 0) * (ring[2 * i + 1] ?? 0);
  }
  const foot = Math.abs(twice) / 2;
  const behind = totalArea > 0 ? behindArea / totalArea : 0;
  if (contact.length === 0) return { contactArea, behind, hb, dep, Lp, foot, cd: Infinity, fit: 0, contactRect: null };
  const rect = await minAreaRect(xy, pace);
  const cd = distanceToRect(rect, [dot(comM, u), dot(comM, v)]);
  // The fit probe's mask: a cell of fitCell(longer side) in the contact rectangle's own axes.
  const ra: Vec3 = [u[0] * rect.a[0] + v[0] * rect.a[1], u[1] * rect.a[0] + v[1] * rect.a[1], u[2] * rect.a[0] + v[2] * rect.a[1]];
  const o: Vec3 = [u[0] * rect.c[0] + v[0] * rect.c[1], u[1] * rect.c[0] + v[1] * rect.c[1], u[2] * rect.c[0] + v[2] * rect.c[1]];
  const mask = maskOver([-rect.ha, -rect.hb], [rect.ha, rect.hb], fitCell(2 * Math.max(rect.ha, rect.hb)));
  await rasterise(mask, mesh, contact, { o, u: ra, v: cross(n, ra) }, pace);
  const sat = await summedArea(mask, pace);
  const fits = (r: readonly [number, number]): Promise<boolean> => fitsIn(mask, sat, r, FIT_FILL, pace);
  const fit = (await fits(FIT_FULL)) ? 3 : (await fits(FIT_PAIR)) ? 2 : (await fits(FIT_SOLO)) ? 1 : 0;
  return { contactArea, behind, hb, dep, Lp, foot, cd, fit, contactRect: rect };
}

/**
 * S_back's terms and score (§6.6). `openMul` is the seat's max(OPEN_MUL_MIN, 1 − |o·n|) for a part with an opening o,
 * 1 for every other part and for a picked face. bedMul: the bed face whose contact fills
 * less than BED_FILL of the part's footprint (A / foot; the part prints standing up, touching the bed with strips of
 * its walls) keeps (A / foot) / BED_FILL of its score; 1 for every other face, and for a degenerate footprint.
 */
export function scoreOf(m: Measure, n: Vec3, maxA: number, axes: BackAxes = MODEL_AXES, openMul = 1): { score: number; terms: Record<BackTerm, number> } {
  const bed = dot(n, axes.down) >= Math.cos(BED_DEG * DEG) ? 1 : 0;
  const terms: Record<BackTerm, number> = {
    a: maxA > 0 ? m.contactArea / maxA : 0,
    h: 1 - m.behind / MAX_BEHIND_FRACTION,
    dth: m.Lp > 0 ? Math.min(1, Math.max(0, 1 - m.dep / (2 * m.Lp))) : 0,
    c: m.Lp > 0 ? Math.exp(-m.cd / (0.25 * m.Lp)) : 0,
    f: FIT_SCORE[m.fit],
    bed,
    openMul,
    bedMul: bed === 1 && m.foot > 0 ? Math.min(1, m.contactArea / m.foot / BED_FILL) : 1,
  };
  const W = BACK_WEIGHTS;
  const sum = W.a * terms.a + W.h * terms.h + W.dth * terms.dth + W.c * terms.c + W.f * terms.f + W.bed * terms.bed;
  return { score: terms.openMul * terms.bedMul * sum, terms };
}

const TERMS = ['a', 'h', 'dth', 'c', 'f', 'bed'] as const;

/** The two terms with the largest weighted contributions, the larger first; equal ones in TERMS order. */
export function reasonsOf(terms: Record<BackTerm, number>): BackTerm[] {
  return [...TERMS].sort((x, y) => BACK_WEIGHTS[y] * terms[y] - BACK_WEIGHTS[x] * terms[x] || TERMS.indexOf(x) - TERMS.indexOf(y)).slice(0, 2);
}

/**
 * Ranks by score with explicit ties (§6): repeatedly, of the items left, those within TIE_BAND of the best score are a
 * tie and the preferred normal goes next; normals equal on every axis keep their input order.
 */
export function rank<T>(items: readonly T[], score: (x: T) => number, normal: (x: T) => Vec3, axes: readonly Vec3[] = BACK_PREFERENCE): T[] {
  const left = [...items];
  const out: T[] = [];
  while (left.length > 0) {
    const top = Math.max(...left.map(score));
    let best = -1;
    for (let i = 0; i < left.length; i++) {
      const x = left[i] as T;
      if (score(x) < top - TIE_BAND) continue;
      if (best < 0 || preferred(normal(x), normal(left[best] as T), axes) < 0) best = i;
    }
    out.push(...left.splice(best, 1));
  }
  return out;
}

/**
 * The twin of the winner `ranked[0]` and the confidence in it (§6.6): the twin is the first other item whose normal is
 * within TWIN_DEG of the winner's opposite and whose score is within TIE_BAND of the winner's (−1 if none); S₂ is the
 * best score of the items other than the winner and its twin, which within a tie band need not be the next in rank.
 */
export function confidenceOf<T>(ranked: readonly T[], score: (x: T) => number, normal: (x: T) => Vec3): { twin: number; confidence: number } {
  const winner = ranked[0];
  if (winner === undefined) return { twin: -1, confidence: 0 };
  const cosTwin = Math.cos(TWIN_DEG * DEG);
  const twin = ranked.findIndex((c, i) => i > 0 && dot(normal(c), normal(winner)) <= -cosTwin && score(winner) - score(c) < TIE_BAND);
  const others = ranked.filter((_, i) => i > 0 && i !== twin).map(score);
  if (others.length === 0) return { twin, confidence: 1 };
  return { twin, confidence: Math.min(1, Math.max(0, (score(winner) - Math.max(...others)) / BACK_CONFIDENCE_SPAN)) };
}

/** The included triangles' total area, mm². */
async function areaOf(tris: Uint32Array, N: TriData, pace: Pace): Promise<number> {
  let sum = 0;
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    sum += N[4 * (tris[k] ?? 0) + 3] ?? 0;
  }
  return sum;
}

/** What analyze.planeAt reuses of an analysis of the same model: the hull, the included area, the largest hull contact. */
export interface BackBasis {
  hull: Hull;
  totalArea: number;
  maxA: number;
}

/** A hull support plane and its measures. */
export interface Measured {
  plane: Plane;
  m: Measure;
}

/** What `backFaces` hands the opening analysis: the measured hull planes in the hull's order, the hull's points (xyz),
 *  the largest of the contacts, the triangle data it read them from and the axes it ranks by. */
export interface Found {
  measured: readonly Measured[];
  points: ArrayLike<number>;
  maxA: number;
  data: TriData;
  axes: BackAxes;
}

/**
 * The opening analysis `backFaces` asks once the hull planes are measured (analysis/seat.ts's `seating`): the result
 * for a part with an opening, else `today()`, the S_back ranking, as it is or with what the analysis knows on its rows.
 */
export type Seating = (found: Found, today: () => BackResult) => Promise<BackResult>;

/**
 * §6.6 end to end over the included triangles `tris`: hull support planes, measures, scores, ranking, confidence.
 * `keep` receives what analyze.planeAt can reuse. `seat` is the opening analysis; without it the result, and every
 * pace point, are the S_back ranking's.
 */
export async function backFaces(
  mesh: Pick<TriMesh, 'positions' | 'indices'>,
  tris: Uint32Array,
  comM: Vec3,
  pace: Pace,
  axes: BackAxes = MODEL_AXES,
  keep?: (basis: BackBasis) => void,
  seat?: Seating,
): Promise<BackResult> {
  const data = await triData(mesh, pace);
  const hull = await hullOf(mesh, tris, data, pace, axes.preference);
  const totalArea = await areaOf(tris, data, pace);
  const V = mesh.positions.length / 3;
  const ctx: BackContext = { mesh, tris, data, totalArea, hull, comM, S: new Float64Array(V), seen: new Uint8Array(V) };
  const measured: Measured[] = [];
  for (const { plane } of hull.planes) measured.push({ plane, m: await measure(ctx, plane, pace) });
  const maxA = Math.max(0, ...measured.map(({ m }) => m.contactArea));
  keep?.({ hull, totalArea, maxA });
  const today = (): BackResult => {
    const scored: BackCandidate[] = measured.map(({ plane, m }) => {
      const { score, terms } = scoreOf(m, plane.n, maxA, axes);
      return { source: 'hull', groupId: null, plane, score, terms, fit: m.fit, contactArea: m.contactArea, twinOf: null, padSuggested: m.fit === 0, reasons: reasonsOf(terms) };
    });
    const ranked = rank(scored, (c) => c.score, (c) => c.plane.n, axes.preference);
    const winner = ranked[0];
    if (!winner) return { candidates: [], confidence: 0 };
    const { twin, confidence } = confidenceOf(ranked, (c) => c.score, (c) => c.plane.n);
    const candidates = ranked.slice(0, BACK_CANDIDATES);
    const pair = candidates[twin];
    if (twin > 0 && pair) [winner.twinOf, pair.twinOf] = [twin, 0];
    return { candidates, confidence };
  };
  return seat && measured.length > 0 ? seat({ measured, points: hull.points, maxA, data, axes }, today) : today();
}

/**
 * The back-face candidate of a picked triangle `tri` (one of `tris`; §6.6 "a pick on a curved area uses the supporting
 * plane with the clicked triangle's normal"): its normal n, and d = max n·p over the included vertices, so the part
 * touches the plane and nothing crosses it. Measured and scored as the hull candidates are, against the largest of
 * their contacts and its own; `basis` is that analysis's, computed here when null. Null for a zero-area triangle.
 */
export async function planeAt(
  mesh: Pick<TriMesh, 'positions' | 'indices'>,
  tris: Uint32Array,
  comM: Vec3,
  tri: number,
  pace: Pace,
  basis: BackBasis | null = null,
  axes: BackAxes = MODEL_AXES,
): Promise<BackCandidate | null> {
  const n = triNormal(mesh, tri);
  if (!n) return null;
  const { positions: P, indices: I } = mesh;
  // geom/contact.ts's supportPlane, paced: the view's hover previews the plane this finds.
  let d = -Infinity;
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    for (let j = 0; j < 3; j++) {
      const q = 3 * (I[3 * t + j] ?? 0);
      const s = n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0);
      if (s > d) d = s;
    }
  }
  const plane: Plane = { n, d };
  const data = await triData(mesh, pace);
  const V = P.length / 3;
  let found = basis;
  if (!found) {
    const hull = await hullOf(mesh, tris, data, pace, axes.preference);
    const totalArea = await areaOf(tris, data, pace);
    const ctx: BackContext = { mesh, tris, data, totalArea, hull, comM, S: new Float64Array(V), seen: new Uint8Array(V) };
    let maxA = 0;
    for (const h of hull.planes) maxA = Math.max(maxA, (await measure(ctx, h.plane, pace)).contactArea);
    found = { hull, totalArea, maxA };
  }
  const { hull, totalArea, maxA } = found;
  const ctx: BackContext = { mesh, tris, data, totalArea, hull, comM, S: new Float64Array(V), seen: new Uint8Array(V) };
  const m = await measure(ctx, plane, pace);
  const { score, terms } = scoreOf(m, n, Math.max(maxA, m.contactArea), axes);
  return { source: 'picked', groupId: null, plane, score, terms, fit: m.fit, contactArea: m.contactArea, twinOf: null, padSuggested: m.fit === 0, reasons: reasonsOf(terms) };
}

/**
 * The plane `preferCut` is asked with (§6.6): `removed.plane`, while a body that was cut and is included still has a
 * face on it, else undefined. The cut leaves that body flat at the plane, so the side there is the wall its connectors
 * stood on. With every cut body left out, a side on the same plane belongs to a body that never had a connector, and
 * the analysis's own order stands. A face is a triangle with area, its normal within TWIN_DEG of the plane's and its
 * three vertices within WALL_DIST of it, which is how `preferCut` matches the candidate.
 */
export function cutPlaneOf(mesh: Pick<TriMesh, 'positions' | 'indices'>, bodies: readonly Pick<Body, 'included' | 'triStart' | 'triCount'>[], removed: ModelData['removed']): Plane | undefined {
  if (!removed) return undefined;
  const { positions: P, indices: I } = mesh;
  const { n, d } = removed.plane;
  const cos = Math.cos(TWIN_DEG * DEG);
  const on = (t: number): boolean => {
    for (let j = 0; j < 3; j++) {
      const q = 3 * (I[3 * t + j] ?? 0);
      if (Math.abs(n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0) - d) > WALL_DIST) return false;
    }
    const m = triNormal(mesh, t);
    return m !== null && dot(m, n) >= cos;
  };
  for (const k of removed.bodies) {
    const body = bodies[k];
    if (!body?.included) continue;
    for (let t = body.triStart; t < body.triStart + body.triCount; t++) if (on(t)) return removed.plane;
  }
  return undefined;
}

/**
 * §6.6 after a removal: the candidate on `plane`, the plane old connectors were last cut at, goes first, since that is
 * where the part hung before. It is the candidate with its normal within TWIN_DEG of the plane's and its offset within
 * WALL_DIST, and it is moved only when it can take a connector by the analysis's own probe (`fit` ≥ 1) and has contact
 * area, as a suggested side must (`suggestedSide`): whether hooks of the chosen board really fit it is the example's
 * question, asked by the analysis in main before it keeps the side (`controller.analyse`). The moved candidate carries
 * `cut`, the place the analysis gave it, so that `withoutCut` (app/side.ts) can put it back; the others keep their
 * order, `twinOf` is renumbered and `confidence` is left as it was. A candidate that is first anyway carries `cut: 0`.
 * No plane, no candidate on it, or one that fails the test: `result` itself. The session passes `cutPlaneOf`'s plane,
 * which is none once every body that was cut is left out.
 */
export function preferCut(result: BackResult, plane: Plane | undefined): BackResult {
  if (!plane) return result;
  const cos = Math.cos(TWIN_DEG * DEG);
  const at = result.candidates.findIndex((c) => dot(c.plane.n, plane.n) >= cos && Math.abs(c.plane.d - plane.d) <= WALL_DIST);
  const side = result.candidates[at];
  if (!side || side.fit < 1 || !(side.contactArea > 0)) return result;
  const order = [at, ...result.candidates.map((_, k) => k).filter((k) => k !== at)];
  const candidates = order.map((k, place): BackCandidate => {
    const c = result.candidates[k] as BackCandidate;
    return { ...c, twinOf: c.twinOf === null ? null : order.indexOf(c.twinOf), ...(place === 0 ? { cut: at } : {}) };
  });
  return { ...result, candidates };
}
