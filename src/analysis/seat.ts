// The seat of a part with an opening (DESIGN §6.6): the way up first, then the side for the board. A tray, a cup or a
// bin hangs with its opening up, by a wall of that opening; S_back alone ranks sides before anything knows which way is
// up and picks a tray's floor. `seatOf` reads the opening analysis (analysis/cavity.ts) and the measured hull planes
// and orders the sides; a part with no usable opening keeps the S_back ranking, unchanged. Pure but for `seating`,
// which awaits the cavity.
import { BACK_CANDIDATES, CAVITY_CLOSED, CUBBY_DEEP, CUBBY_SHARE, FIT_SOLO, HULL_AREA_TIE, OPEN_BOTTOM, OPEN_MIN, OPEN_MUL_MIN, OPEN_SAME_DEG, OPEN_SIDE_DEG, OPEN_TIE, PREFERENCE_EPS, preferred, TIE_BAND, TWIN_DEG } from '../geom/tolerances';
import type { TriData } from '../geom/triData';
import type { BackCandidate, Vec3 } from '../geom/types';
import type { BackResult } from '../rpc/protocol';
import { dot } from '../geom/vec';
import { MODEL_AXES, reasonsOf, scoreOf, type BackAxes, type Found, type Measured, type Seating } from './backFace';
import { dirIndex, type Cavity } from './cavity';
import { UP_AXES, type UpAxes } from './up';

const DEG = Math.PI / 180;
const SIDE_SIN = Math.sin(OPEN_SIDE_DEG * DEG);
const SIDE_COS = Math.cos(OPEN_SIDE_DEG * DEG);

/** What `seatOf` makes of a part (§6.6). */
export interface Seated {
  /**
   * The openings a side can keep up, the first the part's up; tied openings in their order, neighbouring directions of
   * one opening once. One direction for a dish whose walls take no connector (`candidates` is null then); empty for a
   * part with no opening.
   */
  openings: Vec3[];
  /** The sides in the opening regime, best first, each with its `seat`; null: the S_back ranking stands. */
  candidates: BackCandidate[] | null;
  /** Whether candidate 0 is a suggestion; false with no candidates. */
  sure: boolean;
}

interface Opening {
  d: Vec3;
  open: number;
  enclosed: boolean;
  walls: Measured[];
}

const areasEqual = (a: number, b: number): boolean => Math.abs(a - b) <= HULL_AREA_TIE * Math.max(a, b);

/**
 * §6.6's wall order, given the up: the larger fit first, then the larger contact area (areas within HULL_AREA_TIE are
 * equal), then the preference order. No weights: given the true up this order picked an acceptable side in every case
 * of the zoo (§11.2), and it prefers a tray's long wall.
 */
function ordered(walls: readonly Measured[], preference: readonly Vec3[]): Measured[] {
  const left = [...walls];
  const out: Measured[] = [];
  while (left.length > 0) {
    const fit = Math.max(...left.map((w) => w.m.fit));
    const area = Math.max(...left.filter((w) => w.m.fit === fit).map((w) => w.m.contactArea));
    let best = -1;
    for (let i = 0; i < left.length; i++) {
      const w = left[i] as Measured;
      if (w.m.fit !== fit || !areasEqual(w.m.contactArea, area)) continue;
      if (best < 0 || preferred(w.plane.n, (left[best] as Measured).plane.n, preference) < 0) best = i;
    }
    out.push(...left.splice(best, 1));
  }
  return out;
}

/**
 * §6.6, up then the side, over the measured hull planes and the cavity. `back` and `up` are the model-frame axes it
 * reads (the preference orders and the file's +Z); tests rotate them with the part.
 *
 * An opening is a direction d of the cavity with open(d) ≥ OPEN_MIN. It is enclosed when no direction within
 * OPEN_SIDE_DEG of perpendicular to it has E above CAVITY_CLOSED. Its walls are the hull planes with |n·d| ≤ sin
 * OPEN_SIDE_DEG, a contact, E(n) ≤ CAVITY_CLOSED and fit ≥ 1 (enclosed) or ≥ 2 (a channel); an opening with no wall is
 * not usable. Usable openings within OPEN_TIE of the best are tied, ordered by d·(file +Z), then UP_PREFERENCE; tied
 * directions within OPEN_SAME_DEG are one opening. Up is the first.
 *
 * The list, cut at BACK_CANDIDATES: up to three walls in `ordered`'s order, then the bottom (n·o < OPEN_BOTTOM: "the
 * opening faces out" stays one click away; of several the one facing most squarely away, then the larger contact, then
 * the preference order), then the walls left. Cannot tell (`sure` false; the wall first, the other reading second): (a)
 * two distinct tied openings, unless exactly one is within OPEN_SIDE_DEG of the file's +Z: the second row is the other
 * opening's best wall that is not yet a row (two openings can share their walls); (b) the cubby rule: the file stands
 * with the opening sideways (|o·Z| ≤ sin OPEN_SIDE_DEG), enclosed and deep (the extent along o, over the hull's points,
 * at least CUBBY_DEEP × the shorter side of the bottom's contact rectangle), and the bottom has fit ≥ 2, fit ≥ the best
 * wall's and at least CUBBY_SHARE of its area: a deep box lying down and an open-front cubby are the same solid, and
 * the second row is the bottom.
 *
 * Every row carries `seat`. `terms` are S_back's with openMul = max(OPEN_MUL_MIN, 1 − |o·n|) for the row's own
 * opening o, and `reasons` are theirs. `score` keeps the list sorted: a wall of the first opening has
 * (fit + A / maxA) / 4; any other row, and a wall that follows one, the smaller of S_back · openMul and the row
 * above's score less TIE_BAND. Nothing reads it but the order, and a picked face's plain S_back is on another scale.
 * The twin of the first row is the opposite wall of the same fit and an equal area, when it is in the list.
 *
 * No usable opening: `candidates` is null. One case still has an opening to report: an enclosed opening at least
 * FIT_SOLO's longer side deep whose walls take no connector (a round dish); `seating` withholds the suggestion when
 * the S_back winner is its bottom.
 */
export function seatOf({ measured, points }: Pick<Found, 'measured' | 'points'>, cavity: Cavity, back: BackAxes = MODEL_AXES, up: Pick<UpAxes, 'z' | 'preference'> = UP_AXES): Seated {
  const flat: Seated = { openings: [], candidates: null, sure: false };
  const { dirs, E, open } = cavity;
  const eOf = (d: Vec3): number => E[dirIndex(dirs, d)] ?? 0;
  const found: Opening[] = [];
  dirs.forEach((d, i) => {
    if ((open[i] ?? 0) < OPEN_MIN) return;
    const enclosed = Math.max(0, ...dirs.map((e, j) => (Math.abs(dot(e, d)) <= SIDE_SIN ? (E[j] ?? 0) : 0))) <= CAVITY_CLOSED;
    const walls = measured.filter(({ plane, m }) => Math.abs(dot(plane.n, d)) <= SIDE_SIN && m.contactArea > 0 && eOf(plane.n) <= CAVITY_CLOSED && m.fit >= (enclosed ? 1 : 2));
    found.push({ d, open: open[i] ?? 0, enclosed, walls });
  });
  if (found.length === 0) return flat;
  /** The part's extent along v, over the hull's points: the same wherever the part sits in its file. */
  const along = (v: Vec3): number => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i + 2 < points.length; i += 3) {
      const x = (points[i] ?? 0) * v[0] + (points[i + 1] ?? 0) * v[1] + (points[i + 2] ?? 0) * v[2];
      [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
    }
    return hi - lo;
  };
  const usable = found.filter((c) => c.walls.length > 0);
  if (usable.length === 0) {
    const dish = found.filter((c) => c.enclosed && along(c.d) >= FIT_SOLO[1]).sort((x, y) => y.open - x.open)[0];
    return dish ? { ...flat, openings: [dish.d] } : flat;
  }
  const top = Math.max(...usable.map((c) => c.open));
  const tied = usable
    .filter((c) => c.open >= top - OPEN_TIE)
    .sort((x, y) => {
      const diff = dot(y.d, up.z) - dot(x.d, up.z);
      return Math.abs(diff) > PREFERENCE_EPS ? diff : preferred(x.d, y.d, up.preference);
    });
  const sameCos = Math.cos(OPEN_SAME_DEG * DEG);
  const distinct = tied.filter((c, i) => !tied.slice(0, i).some((e) => dot(e.d, c.d) > sameCos));
  const first = distinct[0] as Opening;
  const walls = ordered(first.walls, back.preference);
  const best = walls[0] as Measured;
  // The bottom: the plane facing most squarely away from the opening, then the larger contact, then the preference
  // order; never the first found, which is the hull's order.
  let bottom: Measured | undefined;
  for (const at of measured) {
    const k = dot(at.plane.n, first.d);
    if (k >= OPEN_BOTTOM || !(at.m.contactArea > 0)) continue;
    const diff = bottom ? k - dot(bottom.plane.n, first.d) : -1;
    const closer = Math.abs(diff) > PREFERENCE_EPS ? diff < 0 : !!bottom && (areasEqual(at.m.contactArea, bottom.m.contactArea) ? preferred(at.plane.n, bottom.plane.n, back.preference) < 0 : at.m.contactArea > bottom.m.contactArea);
    if (closer) bottom = at;
  }

  const two = distinct.length > 1;
  const byFile = dot(first.d, up.z) >= SIDE_COS && distinct.slice(1).every((c) => dot(c.d, up.z) < SIDE_COS);
  const sideways = Math.abs(dot(first.d, up.z)) <= SIDE_SIN;
  const rect = bottom?.m.contactRect;
  const cubby =
    sideways && first.enclosed && !!bottom && !!rect && along(first.d) >= CUBBY_DEEP * 2 * Math.min(rect.ha, rect.hb) &&
    bottom.m.fit >= 2 && bottom.m.fit >= best.m.fit && bottom.m.contactArea >= CUBBY_SHARE * best.m.contactArea;
  const sure = (!two || byFile) && !cubby;

  // The rows: a measured plane and the opening its reading keeps up.
  const rows: { at: Measured; of: Opening; wall: boolean }[] = [];
  const add = (at: Measured | undefined, of: Opening, wall: boolean): void => {
    if (at && !rows.some((r) => r.at === at)) rows.push({ at, of, wall });
  };
  const wallsFrom = (k: number, end?: number): void => walls.slice(k, end).forEach((w) => add(w, first, true));
  if (cubby) {
    add(best, first, true);
    add(bottom, first, false);
    wallsFrom(1);
  } else if (two) {
    add(best, first, true);
    // Another opening's row is its best wall not yet a row: two openings can share their walls (a scoop lying on a
    // cheek), and the other reading is then the next wall, kept up the other way.
    for (const c of distinct.slice(1)) add(ordered(c.walls, back.preference).find((w) => !rows.some((r) => r.at === w)), c, true);
    wallsFrom(1);
    add(bottom, first, false);
  } else {
    wallsFrom(0, BACK_CANDIDATES - 1);
    add(bottom, first, false);
    wallsFrom(BACK_CANDIDATES - 1);
  }

  const maxA = Math.max(0, ...measured.map(({ m }) => m.contactArea));
  const candidates: BackCandidate[] = [];
  let above: { score: number; wall: boolean } | null = null;
  for (const { at, of, wall } of rows.slice(0, BACK_CANDIDATES)) {
    const { plane, m } = at;
    const { score: sBack, terms } = scoreOf(m, plane.n, maxA, back, Math.max(OPEN_MUL_MIN, 1 - Math.abs(dot(of.d, plane.n))));
    const ofFirst = wall && of === first;
    const own = ofFirst ? (m.fit + (maxA > 0 ? m.contactArea / maxA : 0)) / 4 : sBack;
    const score: number = !above ? own : Math.min(own, ofFirst && above.wall ? above.score : above.score - TIE_BAND);
    above = { score, wall: ofFirst };
    candidates.push({
      source: 'hull', groupId: null, plane, score, terms, fit: m.fit, contactArea: m.contactArea, twinOf: null, padSuggested: m.fit === 0, reasons: reasonsOf(terms),
      seat: { opening: of.d, sure, wall },
    });
  }
  const cosTwin = Math.cos(TWIN_DEG * DEG);
  const twin = rows.slice(0, BACK_CANDIDATES).findIndex(
    ({ at, of, wall }, i) => i > 0 && wall && of === first && dot(at.plane.n, best.plane.n) <= -cosTwin && at.m.fit === best.m.fit && areasEqual(at.m.contactArea, best.m.contactArea),
  );
  const [winner, pair] = [candidates[0], candidates[twin]];
  if (twin > 0 && winner && pair) [winner.twinOf, pair.twinOf] = [twin, 0];
  return { openings: distinct.map((c) => c.d), candidates, sure };
}

/** What a session keeps of the opening analysis for analyze.up: the cavity and the openings, in `seatOf`'s order. */
export interface SeatKept {
  cavity: Cavity;
  openings: Vec3[];
}

/**
 * The opening analysis as `backFaces` asks for it (§6.6): `cavity` is given the hull plane normals and the triangle
 * data once the planes are measured. With a usable opening the result is the seat's list, confidence 1 when sure, else
 * 0 (nothing reads it; the gate is `seat.sure`). Otherwise it is the S_back ranking, untouched, but for a dish whose
 * walls take no connector when the winner is its bottom: every row then carries `seat` with `sure` and `wall` false,
 * so nothing is suggested. `keep` receives what analyze.up reads.
 */
export function seating(
  cavity: (normals: Vec3[], data: TriData) => Promise<Cavity>,
  up: Pick<UpAxes, 'z' | 'preference'> = UP_AXES,
  keep?: (kept: SeatKept) => void,
): Seating {
  return async ({ measured, points, data, axes }, today): Promise<BackResult> => {
    const found = await cavity(measured.map(({ plane }) => plane.n), data);
    const { openings, candidates, sure } = seatOf({ measured, points }, found, axes, up);
    if (candidates) {
      keep?.({ cavity: found, openings });
      return { candidates, confidence: sure ? 1 : 0 };
    }
    const result = today();
    const [dish] = openings;
    const winner = result.candidates[0];
    if (!dish || !winner || dot(winner.plane.n, dish) >= OPEN_BOTTOM) {
      keep?.({ cavity: found, openings: [] });
      return result;
    }
    keep?.({ cavity: found, openings });
    return { ...result, candidates: result.candidates.map((c) => ({ ...c, seat: { opening: dish, sure: false, wall: false } })) };
  };
}
