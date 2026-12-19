// Raised block letters for the fit-test plates (DESIGN §7.7; owner, 2026-12-16: "Raised letters"). Drawn in code from
// rectangles, slanted strokes and annular sectors, so no font is fetched or bundled. Each letter is a set of
// counter-clockwise polygons in (u, v), u to the right and v up, in a box LETTER.w × LETTER.h from the origin; the
// CrossSection's Positive fill unions them.
import type { Manifold } from 'manifold-3d';
import { fromBasis } from '../geom/mat4';
import type { Vec2, Vec3 } from '../geom/types';
import type { ManifoldApi } from '../systems/types';

/** The letter box and stroke (mm): 7 tall (≥ 6), strokes 1.2 (three 0.4 mm perimeters), raised 0.6 (three 0.2 layers). */
export const LETTER = { w: 5, h: 7, s: 1.2, raise: 0.6 } as const;
/** The letter is extruded from this far inside the face, so none of its faces lies on the plate's. */
export const LETTER_SINK = 0.2;
/** Segments per half turn of a bowl: the inscribed polygon's area is within 0.2 % of the true sector's. */
const ARC_SEGMENTS = 48;

export type Letter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';

type Poly = Vec2[];

const rect = (u0: number, u1: number, v0: number, v1: number): Poly => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

/** An annular sector about (cu, cv), radii r..R, from a0 to a1 degrees counter-clockwise; counter-clockwise itself. */
function sector(cu: number, cv: number, r: number, R: number, a0: number, a1: number): Poly {
  const n = Math.max(2, Math.ceil(((a1 - a0) / 180) * ARC_SEGMENTS));
  const at = (rad: number, k: number): Vec2 => {
    const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180;
    return [cu + rad * Math.cos(a), cv + rad * Math.sin(a)];
  };
  const outer = Array.from({ length: n + 1 }, (_, k) => at(R, k));
  const inner = Array.from({ length: n + 1 }, (_, k) => at(r, n - k));
  return [...outer, ...inner];
}

const { w: W, h: H, s: S } = LETTER;
/** C and G: a stadium ring, half-rings of radius W/2 about (W/2, W/2) and (W/2, H − W/2), joined on the left. */
const RO = W / 2;
const RI = RO - S;
const LO = RO;
const HI = H - RO;

/**
 * The letters' outlines. Areas by hand (mm², the true arcs; the 48-gon's inscribed arcs are within 0.2 %):
 * A 19.190: two legs 1.35 × 7 = 9.45 each, less their overlap under the flat top, a triangle ½ · 1.1 · 2.265 = 1.246,
 *   plus the crossbar between the legs' inner edges over v 1.5..2.7, 2.3 · 1.2 − (3.4/7)(2.7² − 1.5²)/2 = 1.536.
 * B bounded: its bowls overlap at the middle bar; between 22 and 25.
 * C 14.338: two 150° rings (5/12) π (2.5² − 1.3²) = 5.969 each, the left side 1.2 × 2.
 * D 20.053: the stem 8.4, two 0.3 × 1.2 bar stubs 0.72, the half-ring π (3.5² − 2.3²)/2 = 10.933.
 * E 21.360: the stem 8.4, bars 3.8 × 1.2 = 4.56 twice and 3.2 × 1.2 = 3.84.
 * F 16.800: E less its bottom bar.
 * G 19.012: C's top ring 5.969, a 180° bottom ring 7.163, the left side 2.4, the right side 1.2 × 1.7 = 2.04, the bar's
 *   part left of it 1.2 × 1.2 = 1.44.
 * H 19.920: two stems 8.4 each, the bar 2.6 × 1.2 = 3.12 between them.
 */
export const LETTER_AREA: Readonly<Record<Exclude<Letter, 'B'>, number>> = {
  A: 19.19,
  C: 14.338,
  D: 20.053,
  E: 21.36,
  F: 16.8,
  G: 19.012,
  H: 19.92,
};

const SHAPES: Readonly<Record<Letter, readonly Poly[]>> = {
  // Legs 1.35 across from the bottom corners to a flat top 1.7..3.3; the crossbar low, so the counter above it is
  // 1.0 wide at its base.
  A: [
    [
      [0, 0],
      [1.35, 0],
      [3.05, H],
      [1.7, H],
    ],
    [
      [3.65, 0],
      [W, 0],
      [3.3, H],
      [1.95, H],
    ],
    rect(1.3, 3.7, 1.5, 2.7),
  ],
  // Stem, three bars, an upper bowl about (3.0, 5.0) r 0.8..2.0 and a lower one about (2.9, 2.1) r 0.9..2.1.
  B: [rect(0, S, 0, H), rect(S, 3.0, H - S, H), rect(S, 3.0, 3.0, 4.2), rect(S, 2.9, 0, S), sector(3.0, 5.0, 0.8, 2.0, -90, 90), sector(2.9, 2.1, 0.9, 2.1, -90, 90)],
  C: [sector(RO, HI, RI, RO, 30, 180), rect(0, S, LO, HI), sector(RO, LO, RI, RO, 180, 330)],
  // Stem, bar stubs to u 1.5, the half-ring about (1.5, 3.5) r 2.3..3.5.
  D: [rect(0, S, 0, H), rect(S, 1.5, 0, S), rect(S, 1.5, H - S, H), sector(1.5, H / 2, H / 2 - S, H / 2, -90, 90)],
  E: [rect(0, S, 0, H), rect(S, W, 0, S), rect(S, 4.4, 2.9, 4.1), rect(S, W, H - S, H)],
  F: [rect(0, S, 0, H), rect(S, 4.4, 2.9, 4.1), rect(S, W, H - S, H)],
  G: [sector(RO, HI, RI, RO, 30, 180), rect(0, S, LO, HI), sector(RO, LO, RI, RO, 180, 360), rect(W - S, W, LO, 4.2), rect(2.6, W - S, 3.0, 4.2)],
  H: [rect(0, S, 0, H), rect(W - S, W, 0, H), rect(S, W - S, 2.9, 4.1)],
};

/**
 * Letter `ch` raised from a face: `origin` is the letter box's lower-left corner on the face, `u` and `v` its right and
 * up directions and `n` the face's outward normal (u × v = n, so it reads from outside). The solid runs from
 * LETTER_SINK inside the face to LETTER.raise outside it. The caller owns the handle.
 */
export function letterSolid(m: ManifoldApi, ch: Letter, origin: Vec3, u: Vec3, v: Vec3, n: Vec3): Manifold {
  const cs = new m.CrossSection(SHAPES[ch].map((p) => p.map(([a, b]) => [a, b] as [number, number])));
  const flat = cs.extrude(LETTER.raise + LETTER_SINK);
  cs.delete();
  const o: Vec3 = [origin[0] - n[0] * LETTER_SINK, origin[1] - n[1] * LETTER_SINK, origin[2] - n[2] * LETTER_SINK];
  const placed = flat.transform(Array.from(fromBasis(u, v, n, o)) as Parameters<Manifold['transform']>[0]);
  flat.delete();
  return placed;
}

/** The letter's area (mm²) as built, for the tests. */
export function letterArea(m: ManifoldApi, ch: Letter): number {
  const cs = new m.CrossSection(SHAPES[ch].map((p) => p.map(([a, b]) => [a, b] as [number, number])));
  const a = cs.area();
  cs.delete();
  return a;
}
