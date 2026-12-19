// The orientation zoo (DESIGN §6.6, §11.2): the 19 generated parts × 6 file poses the opening analysis's constants
// were set on, each with the side and the up a person would choose, and the hold-out set, which no constant was set
// on. test/unit/orientationZoo.test.ts runs both through a session and pins what each case gives.
// The grader (`outcomeOf`) is not symmetric: an up within 20° of the part's true up (`upVec`, +Z: a drafted wall tilts
// it) counts, any other acceptable up (−Z, ±X where the truth allows it) only within 10°. It errs against the engine:
// the slab's and the tool holder's X and the cubby's ! in the seeded pose are a file's up 12° off −Z.
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { sampleMesh } from '../../src/app/sampleShapes';
import type { TriMesh, Vec3 } from '../../src/geom/types';
import { rigid, type M3 } from '../unit/rigid';
import { binOnPlate, cubby, cup, gussetShelf, meshOf, mulberry32, profileAlongX, shelfLip, slab, tray, trayShallow, traySquare } from './gen';
import { sampleBinMesh } from './sampleBin';

export type Grade = 'best' | 'ok' | 'bad';

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const AXIS: Record<string, Vec3> = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
const COS10 = Math.cos((10 * Math.PI) / 180);
const among = (n: Vec3, names: readonly string[]): boolean => names.some((k) => dot(n, AXIS[k] as Vec3) > COS10);
/** Grades a direction of the part as modelled: within 10° of one of `best`, of one of `ok`, or neither. */
const g = (best: readonly string[], ok: readonly string[] = []) => (n: Vec3): Grade => (among(n, best) ? 'best' : among(n, ok) ? 'ok' : 'bad');
/** Any side tangent of an upright round part, never its base or rim. */
const tangent = (n: Vec3): Grade => (Math.abs(n[2]) < 0.2 ? 'best' : 'bad');

/** A part as modelled (its natural pose) and what a person would choose for it, graded in that pose. */
export interface ZooPart {
  name: string;
  mesh: TriMesh;
  /** The side for the board, by its outward normal. */
  back: (n: Vec3) => Grade;
  /** The way up. */
  up: (u: Vec3) => Grade;
  /** The true up: a drafted wall tilts the up with it, so an up within 20° of this counts. */
  upVec: Vec3;
  /** The mirror reading of a two-leg part (its legs swapped): right, by the other leg. */
  mirror?: (n: Vec3, u: Vec3) => boolean;
  truth: string;
}

type Keep = (m: Manifold) => Manifold;
const box = ({ Manifold }: ManifoldToplevel, keep: Keep, size: Vec3, at: Vec3 = [0, 0, 0]): Manifold => keep(keep(Manifold.cube(size)).translate(at));

const Z: Vec3 = [0, 0, 1];
const upZ = g(['+Z']);
const LONG_WALLS = 'up +Z (the opening); the side is a long wall ±Y (the largest wall, the shortest reach from the board); the short walls ±X are acceptable';
/** The shelf lies on the board, the plate carries: the same shape with the leg lengths swapped. */
const legsSwapped = (n: Vec3, u: Vec3): boolean => n[2] < -0.98 && u[1] > 0.98;

/** The 19 parts the constants were set on (in-sample: §6.6 says so). */
export async function zooParts(): Promise<ZooPart[]> {
  const out: ZooPart[] = [];
  const add = (name: string, mesh: TriMesh, back: ZooPart['back'], up: ZooPart['up'], truth: string, more: Partial<ZooPart> = {}): void => {
    out.push({ name, mesh, back, up, upVec: Z, truth, ...more });
  };
  add('tray200x150x30', await tray(), g(['-Y', '+Y'], ['-X', '+X']), upZ, LONG_WALLS);
  add('tray300x200x20', await trayShallow(), g(['-Y', '+Y'], ['-X', '+X']), upZ, LONG_WALLS);
  add('tray100x100x15', await traySquare(), g(['-Y', '+Y', '-X', '+X']), upZ, 'up +Z; any of the 4 walls');
  add('tray120x40x25', await tray(120, 40, 25), g(['-Y', '+Y'], ['-X', '+X']), upZ, LONG_WALLS);
  add('deepBin60x60x80', await tray(60, 60, 80), g(['-Y', '+Y', '-X', '+X']), upZ, 'up +Z; any of the 4 walls');
  add('sampleBin', sampleBinMesh(), g(['-Y']), upZ, 'up +Z; the side is the tall back wall −Y');
  add('binOnPlate', await binOnPlate(), g(['-Y']), upZ, "up +Z; the side is the plate's rear −Y");
  add('cupR35h90', await cup(), tangent, upZ, 'up +Z; any side tangent (needs a pad), never the base');
  add('cubbyOpenFront', await cubby(), g(['-Y']), g(['+Z'], ['-Z', '+X', '-X']), 'the side is the closed panel −Y opposite the opening (+Y); up +Z as modelled (the roll is by intent only)');
  add(
    'Lbracket',
    await meshOf((top, keep) => keep(box(top, keep, [120, 4, 60]).add(box(top, keep, [120, 80, 4])))),
    g(['-Y']),
    upZ,
    'the side is the upright leg −Y, up +Z (the shelf leg carries). Ambiguous by shape: the mirror reading (side −Z, up +Y) is the same part with the leg lengths swapped',
    { mirror: legsSwapped },
  );
  add('shelfLip', await shelfLip(), g(['-Y']), upZ, 'the side is the rear upstand −Y (150 × 25), up +Z');
  add(
    'pegPlate',
    await meshOf((top, keep) => {
      let m = box(top, keep, [120, 5, 80]);
      for (const x of [30, 60, 90]) for (const z of [25, 55]) m = keep(m.add(keep(keep(keep(top.Manifold.cylinder(40, 4, 4, 32)).rotate([-80, 0, 0])).translate([x, 3, z]))));
      return m;
    }),
    g(['-Y']),
    upZ,
    "the side is the plate's rear −Y; up +Z (the pegs tilt 10° up)",
  );
  add(
    'toolHolder',
    await meshOf((top, keep) => {
      let m = keep(box(top, keep, [150, 4, 40]).add(box(top, keep, [150, 50, 6], [0, 0, 25])));
      for (const x of [25, 50, 75, 100, 125]) m = keep(m.subtract(keep(keep(top.Manifold.cylinder(10, 6, 6, 32)).translate([x, 30, 23]))));
      return m;
    }),
    g(['-Y']),
    g(['+Z'], ['-Z']),
    'the side is the rear plate −Y (150 × 40); up +Z as modelled (−Z also works: the holes go through)',
  );
  add(
    'phoneWedge',
    profileAlongX(await meshOf(({ Manifold }, keep) => keep(Manifold.extrude([[[0, 0], [50, 0], [50, 12], [44, 12], [10, 80], [0, 80]]], 70)))),
    g(['-Y']),
    upZ,
    'the side is the vertical face −Y (70 × 80); up +Z (the lip is at the bottom front)',
  );
  add(
    'solidBox80x50x30',
    await meshOf((top, keep) => box(top, keep, [80, 50, 30])),
    g(['-Z', '+Z'], ['-Y', '+Y']),
    () => 'best',
    'no answer by shape: the largest face ±Z is the sensible side (the control for the area rule); any up',
    { upVec: [0, 1, 0] },
  );
  add('slab100x20x60', await slab(), g(['-Y', '+Y']), g(['+Z', '-Z'], ['+X', '-X']), 'the side is a large face ±Y; up ±Z (wide), ±X acceptable');
  add('trayDivider200x150x30', await tray(200, 150, 30, 2, true), g(['-Y', '+Y'], ['-X', '+X']), upZ, LONG_WALLS);
  add(
    'scoopBin',
    profileAlongX(
      await meshOf((top, keep) => {
        const shell = keep(box(top, keep, [80, 70, 100]).subtract(box(top, keep, [74, 70, 94], [3, 3, 3])));
        const cut = keep(keep(top.Manifold.extrude([[[25, 70], [81, 30], [81, 71], [25, 71]]], 102)).translate([0, 0, -1]));
        return keep(shell.subtract(cut));
      }),
    ),
    g(['-Y']),
    upZ,
    'the side is the tall rear wall −Y (100 × 70); up +Z; the front slopes down to 30',
  );
  add(
    'gussetShelf',
    await gussetShelf(),
    g(['-Y']),
    upZ,
    'the side is the rear plate −Y (40 × 50 = 2 000); up +Z. Adversarial: each cheek ±X (2 250) and the underside of the shelf (3 600) are larger than the back',
    { mirror: legsSwapped },
  );
  return out;
}

/**
 * The hold-out set: the three shipped samples (src/app/sampleShapes.ts) and three shapes made after the constants were
 * fixed. No constant was set on any of them; what they give is recorded as it comes. They are not equally new:
 * `magazineFile` and `trayHandle` are re-dimensioned variants of two shapes the prototype's runs held while the
 * constants were swept (both read right there), and the magazine file's truth accepts all four walls. `penCupThick` is
 * the one shape never seen before.
 */
export async function holdOutParts(): Promise<ZooPart[]> {
  const out: ZooPart[] = [];
  const add = (name: string, mesh: TriMesh, back: ZooPart['back'], up: ZooPart['up'], truth: string): void => {
    out.push({ name, mesh, back, up, upVec: Z, truth });
  };
  const byBack = 'the side is the back at y = 0 (−Y); up +Z';
  add('sample:planter', sampleMesh('planter'), g(['-Y']), upZ, byBack);
  add('sample:headphone-hanger', sampleMesh('headphone-hanger'), g(['-Y']), upZ, byBack);
  add('sample:tray', sampleMesh('tray'), g(['-Y']), upZ, byBack);
  add(
    'penCupThick',
    // Radius 40 outside and 30 inside (a 10 mm wall), 100 high, an 8 mm floor, 48 segments.
    await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cylinder(100, 40, 40, 48)).subtract(keep(keep(Manifold.cylinder(100, 30, 30, 48)).translate([0, 0, 8]))))),
    tangent,
    upZ,
    'up +Z; any side tangent, never the base',
  );
  add(
    'magazineFile',
    // 100 (X) × 250 (Y) × 320 (Z), 4 mm walls and floor, open at the top; the front (+Y) is 90 high, and the two big
    // sides fall from the full height at y = 110 to it at the front.
    await meshOf((top, keep) => {
      const shell = keep(box(top, keep, [100, 250, 320]).subtract(box(top, keep, [92, 242, 320], [4, 4, 4])));
      const wedge = keep(top.Manifold.extrude([[[110, 321], [251, 90], [251, 321]]], 104));
      // The profile is (y, z); extruded along its own z, which becomes x.
      return keep(shell.subtract(keep(keep(wedge.rotate([90, 0, 90])).translate([-2, 0, 0]))));
    }),
    g(['-Y', '-X', '+X'], ['+Y']),
    upZ,
    'up +Z; hangs by a big side ±X or by the tall rear −Y; the low front +Y is acceptable',
  );
  add(
    'trayHandle',
    // 240 × 160 × 45, 3 mm walls and floor, with a 90 × 18 hand slot through the −X short wall, closed above.
    await meshOf((top, keep) => keep(keep(box(top, keep, [240, 160, 45]).subtract(box(top, keep, [234, 154, 45], [3, 3, 3]))).subtract(box(top, keep, [10, 90, 18], [-3, 35, 18])))),
    g(['-Y', '+Y'], ['-X', '+X']),
    upZ,
    LONG_WALLS,
  );
  return out;
}

const ARBITRARY = rigid(mulberry32(7));
/** The six file poses: as modelled, on its back both ways, upside-down, on its side, and one seeded rigid motion. */
export const POSES: readonly { name: string; R: M3; t: Vec3 }[] = [
  { name: 'natural', R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] },
  { name: 'onBack(up+Y)', R: [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], t: [0, 0, 0] },
  { name: 'onBack(up-Y)', R: [[1, 0, 0], [0, 0, -1], [0, 1, 0]], t: [0, 0, 0] },
  { name: 'upsideDown', R: [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], t: [0, 0, 0] },
  { name: 'onSide(up+X)', R: [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], t: [0, 0, 0] },
  { name: 'arbitrary', R: ARBITRARY.R, t: ARBITRARY.t },
];

/** `mesh` moved by R, then t (float32, as a file would hold it). */
export function posed({ positions, indices }: TriMesh, R: M3, t: Vec3): TriMesh {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < out.length; i += 3) {
    const v: Vec3 = [positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0];
    out.set([dot(R[0], v) + t[0], dot(R[1], v) + t[1], dot(R[2], v) + t[2]], i);
  }
  return { positions: out, indices };
}

/** A direction of the posed part, back in the part's natural pose: Rᵀ·v. */
export const natural = (R: M3, v: Vec3): Vec3 => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];

/**
 * What a case gives: 'R' the first row is suggested and right, 'r' it is suggested and is the mirror reading, 'X' it is
 * suggested and wrong, '?' nothing is suggested and a right reading is among the first two rows, '!' nothing is
 * suggested and none is.
 */
export type Outcome = 'R' | 'r' | 'X' | '?' | '!';

/** Grades a case: `rows` are the first two rows' side normal and up, in the file's pose R. */
export function outcomeOf(part: ZooPart, R: M3, suggested: boolean, rows: readonly { n: Vec3; u: Vec3 }[]): Outcome {
  const grade = ({ n, u }: { n: Vec3; u: Vec3 }): 'ok' | 'mirror' | 'bad' => {
    const [b, up] = [natural(R, n), natural(R, u)];
    if (part.back(b) === 'bad') return part.mirror?.(b, up) ? 'mirror' : 'bad';
    if (part.up(up) !== 'bad' || (dot(up, part.upVec) > 0.94 && part.up(part.upVec) !== 'bad')) return 'ok';
    return part.mirror?.(b, up) ? 'mirror' : 'bad';
  };
  const first = rows[0] ? grade(rows[0]) : 'bad';
  if (suggested) return first === 'ok' ? 'R' : first === 'mirror' ? 'r' : 'X';
  return rows.slice(0, 2).some((p) => grade(p) !== 'bad') ? '?' : '!';
}
