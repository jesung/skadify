// Generated fixtures (DESIGN §11.1): manifold-3d in Node, model frame, mm. Built in memory by
// each test, never committed. Only manifold-3d, node: modules and src/geom/random.ts (which
// imports nothing) are imported at run time, so Vitest and Playwright both load this file.
import Module, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import type { Body, TriMesh, Vec3 } from '../../src/geom/types';

/** The seeded generator of numbers in [0, 1) (§6: no Math.random); it lives with the analysis that samples with it. */
export { mulberry32 } from '../../src/geom/random';

let ready: Promise<ManifoldToplevel> | null = null;

// In Node the glue reads manifold.wasm beside manifold.js itself.
function wasm(): Promise<ManifoldToplevel> {
  ready ??= Module().then((m) => {
    m.setup();
    return m;
  });
  return ready;
}

/**
 * What manifold-3d makes of `mesh` (an STL's soup welded first with `merged`): its
 * status, its number of components and its volume. For the e2e checks of a downloaded file (L5a2).
 */
export async function solidOf({ positions, indices }: TriMesh): Promise<{ status: string; components: number; volume: number }> {
  const m = await wasm();
  const solid = new m.Manifold(new m.Mesh({ numProp: 3, vertProperties: Float32Array.from(positions), triVerts: Uint32Array.from(indices) }).merge());
  try {
    const parts = solid.decompose();
    for (const part of parts) part.delete();
    return { status: solid.status(), components: parts.length, volume: solid.volume() };
  } finally {
    solid.delete();
  }
}

/** The mesh of `make()`'s result; every manifold object made is deleted. */
export async function meshOf(make: (top: ManifoldToplevel, keep: (m: Manifold) => Manifold) => Manifold): Promise<TriMesh> {
  const made: Manifold[] = [];
  try {
    const result = make(await wasm(), (m) => {
      made.push(m);
      return m;
    });
    const mesh = result.getMesh();
    if (mesh.numProp !== 3) throw new Error(`expected 3 properties per vertex, got ${mesh.numProp}`);
    return { positions: Float32Array.from(mesh.vertProperties), indices: Uint32Array.from(mesh.triVerts) };
  } finally {
    for (const m of made) m.delete();
  }
}

/** Box 100 × 20 × 60, centred: 12 triangles, bbox (−50, −10, −30)–(50, 10, 30). */
export function slab(): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => keep(Manifold.cube([100, 20, 60], true)));
}

/**
 * A 120 × 4 × 120 plate and, on its front face, an open-top 80 × 60 × 70 bin with 3 mm walls
 * and floor; the outer box reaches 2 mm into the plate, so the union is one solid with no
 * coplanar faces. 44 triangles, bbox (−60, −4, −60)–(60, 60, 60), volume 125 868 mm³. Rotated
 * by `rotateDeg` (manifold's rotate), the triangle order is the same.
 */
export function binOnPlate(rotateDeg: Vec3 = [0, 0, 0]): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => {
    const box = (min: Vec3, max: Vec3): Manifold => {
      const cube = keep(Manifold.cube([max[0] - min[0], max[1] - min[1], max[2] - min[2]]));
      return keep(cube.translate(min));
    };
    const plate = box([-60, -4, -60], [60, 0, 60]);
    const outer = box([-40, -2, -50], [40, 60, 20]);
    const inner = box([-37, 3, -47], [37, 57, 21]);
    return keep(keep(plate.add(keep(outer.subtract(inner)))).rotate(rotateDeg));
  });
}

/** Box w (X) × d (Y) × h (Z), centred: its −Y face is a w × h back. `smallBack` is box(44, 12, 34). 12 triangles. */
export function box(w: number, d: number, h: number): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => keep(Manifold.cube([w, d, h], true)));
}

/**
 * `slab` with a 30 × 2 × 40 notch cut into its back (−Y face) at x ∈ [5, 35], z ∈ [−20, 20]: the contact, and the
 * placement on it, are not symmetric in x. Volume 117 600.
 */
export function notchSlab(): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => {
    const body = keep(Manifold.cube([100, 20, 60], true));
    const notch = keep(keep(Manifold.cube([30, 2, 40])).translate([5, -10.5, -20]));
    return keep(body.subtract(notch));
  });
}

/** Boxes w × 20 × h centred at (x, 0, z), unioned: the top-row repros' parts (§6.8 step 5; review 2026-12-16). */
function boxes(parts: readonly [w: number, h: number, x: number, z: number][]): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) =>
    parts.map(([w, h, x, z]) => keep(keep(Manifold.cube([w, 20, h], true)).translate([x, 0, z]))).reduce((a, b) => keep(a.add(b))),
  );
}

/** Inverted T: a 300 × 20 × 60 base at z ∈ [−60, 0] and a 60 × 20 × 60 stem on it at z ∈ [0, 60]; back n −Y, d 10. */
export const invertedT = (): Promise<TriMesh> => boxes([[300, 60, 0, -30], [60, 60, 0, 30]]);
/** A T with a wide top: a 160 × 20 × 24 bar centred at z 60 on a 50 × 20 × 130 stem centred at z −5; back n −Y, d 10. */
export const wideTopT = (): Promise<TriMesh> => boxes([[160, 24, 0, 60], [50, 130, 0, -5]]);
/** A tower: a 300 × 20 × 80 box with a 70 × 20 × 40 block on top (z ∈ [40, 80]); back n −Y, d 10. */
export const tower = (): Promise<TriMesh> => boxes([[300, 80, 0, 0], [70, 40, 0, 60]]);

/** A prism 20 deep (y ∈ [−10, 10]) over the polygon `pts` in (x, z). */
function prism(pts: [number, number][]): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => keep(keep(keep(Manifold.extrude([pts], 20)).rotate([90, 0, 0])).translate([0, 10, 0])));
}
/** A 300 wide back whose top slopes from z 80 at x −150 to z 40 at x 150 (bottom z −40); back n −Y, d 10. */
export const slopedTop = (): Promise<TriMesh> => prism([[-150, -40], [150, -40], [150, 40], [-150, 80]]);
/** A 300 wide back with a gable top: sides to z 20, the peak at (0, 80) (bottom z −40); back n −Y, d 10. */
export const peakedTop = (): Promise<TriMesh> => prism([[-150, -40], [150, -40], [150, 20], [0, 80], [-150, 20]]);

/**
 * A 100 × 10 × 60 plate (x ∈ [−50, 50], y ∈ [−5, 5], z ∈ [−30, 30]) and a 100 × 61 × 60 block on its front, reaching
 * 1 mm into it, at y ∈ [4, 65], z ∈ [20, 80]: the back is the plate's rear (n = −Y, d = 5), and the COM (z ≈ 42.9) is
 * above every row a hook can take on the 100 × 60 contact.
 */
export function topHeavy(): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => {
    const plate = keep(keep(Manifold.cube([100, 10, 60])).translate([-50, -5, -30]));
    const block = keep(keep(Manifold.cube([100, 61, 60])).translate([-50, 4, 20]));
    return keep(plate.add(block));
  });
}

/** A box of `size` with its lowest corner at `at`. */
function boxAt({ Manifold }: ManifoldToplevel, keep: (m: Manifold) => Manifold, size: Vec3, at: Vec3 = [0, 0, 0]): Manifold {
  return keep(keep(Manifold.cube(size)).translate(at));
}

/** `mesh` with (a, b, c) moved to (x, y, z) = (c, a, b): a part built as a (y, z) profile extruded along x. Exact. */
export function profileAlongX({ positions, indices }: TriMesh): TriMesh {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < out.length; i += 3) out.set([positions[i + 2] ?? 0, positions[i] ?? 0, positions[i + 1] ?? 0], i);
  return { positions: out, indices };
}

/**
 * An open-top tray w (X) × d (Y) × h (Z) with its lowest corner at the origin, walls and floor `t`; `divider` adds a
 * wall of `t` across the middle of X. The default, 200 × 150 × 30: the floor is 30 000 mm², the long walls (±Y)
 * 6 000 and the short ones (±X) 4 500, so S_back alone picks the floor (§6.6; owner, 2026-12-18). Opens along +Z.
 */
export function tray(w = 200, d = 150, h = 30, t = 2, divider = false): Promise<TriMesh> {
  return meshOf((top, keep) => {
    const shell = keep(boxAt(top, keep, [w, d, h]).subtract(boxAt(top, keep, [w - 2 * t, d - 2 * t, h], [t, t, t])));
    return divider ? keep(shell.add(boxAt(top, keep, [t, d, h], [w / 2 - t / 2, 0, 0]))) : shell;
  });
}
/** A tray 300 × 200 × 20: its 20 mm walls take one row of connectors. */
export const trayShallow = (): Promise<TriMesh> => tray(300, 200, 20);
/** A tray 100 × 100 × 15: four equal walls. */
export const traySquare = (): Promise<TriMesh> => tray(100, 100, 15);

/**
 * A tray with drafted walls: 160 × 110 at the floor (centred on the origin, z = 0) widening to 180 × 129.8 at the rim,
 * 35 high, walls about 2 and a 2 mm floor. No wall is perpendicular to the floor: each leans out by 16°.
 */
export function trayDrafted(): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => {
    const outer = keep(Manifold.extrude([[[-80, -55], [80, -55], [80, 55], [-80, 55]]], 35, 0, 0, [1.125, 1.18]));
    const inner = keep(keep(Manifold.extrude([[[-78, -53], [78, -53], [78, 53], [-78, 53]]], 35, 0, 0, [1.128, 1.189])).translate([0, 0, 2]));
    return keep(outer.subtract(inner));
  });
}

/**
 * A shelf with a lip: a 150 × 60 × 4 floor, a 150 × 4 × 25 upstand at the rear (the back, n = −Y, d = 0) and a
 * 150 × 3 × 10 lip at the front. A channel open at both ends (±X) and upwards.
 */
export function shelfLip(): Promise<TriMesh> {
  return meshOf((top, keep) => keep(keep(boxAt(top, keep, [150, 60, 4]).add(boxAt(top, keep, [150, 4, 25]))).add(boxAt(top, keep, [150, 3, 10], [0, 57, 0]))));
}

/**
 * An open-front cubby: a 150 × 100 × 120 box with 3 mm walls, open at +Y. Its back is the closed panel at −Y, and it
 * stands as modelled (+Z up); the same solid as a deep box lying on its side, which is why §6.6 asks.
 */
export function cubby(): Promise<TriMesh> {
  return meshOf((top, keep) => keep(boxAt(top, keep, [150, 100, 120]).subtract(boxAt(top, keep, [144, 100, 114], [3, 3, 3]))));
}

/** A round dish: radius 60, 25 high, 2 mm wall and floor, 64 segments. No wall takes a connector. */
export function roundDish(): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => keep(keep(Manifold.cylinder(25, 60, 60, 64)).subtract(keep(keep(Manifold.cylinder(25, 58, 58, 64)).translate([0, 0, 2])))));
}

/** A round cup: radius 35, 90 high, 3 mm wall and floor, 64 segments; its hull keeps HULL_PLANES of the 66 it has. */
export function cup(): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => keep(keep(Manifold.cylinder(90, 35, 35, 64)).subtract(keep(keep(Manifold.cylinder(90, 32, 32, 64)).translate([0, 0, 3])))));
}

/**
 * A shelf on two gussets: a 40 (X) × 4 × 50 (Z) rear plate (the back, n = −Y, d = 0), a 40 × 90 × 4 shelf on z = 0 and
 * a triangular cheek 4 thick at each end. The cheeks (2 250 mm²) and the shelf's underside (3 600) are larger than the
 * back (2 000), and the part opens both upwards (+Z) and forwards (+Y).
 */
export async function gussetShelf(): Promise<TriMesh> {
  return profileAlongX(
    await meshOf((top, keep) => {
      const cheek = (c: number): Manifold => keep(keep(top.Manifold.extrude([[[0, 0], [90, 0], [0, 50]]], 4)).translate([0, 0, c]));
      return keep(keep(keep(boxAt(top, keep, [4, 50, 40]).add(boxAt(top, keep, [90, 4, 40]))).add(cheek(0))).add(cheek(36)));
    }),
  );
}

/** holder's pieces: the back plate standing on z0 with its two screw holes, and the two arms on the bed to y = yArm. */
function holderPieces({ Manifold }: ManifoldToplevel, keep: (m: Manifold) => Manifold, plateH: number, z0: number, yArm: number): { plate: Manifold; arms: Manifold } {
  const box = (min: Vec3, max: Vec3): Manifold => keep(keep(Manifold.cube([max[0] - min[0], max[1] - min[1], max[2] - min[2]])).translate(min));
  const hole = (x: number): Manifold => keep(keep(keep(Manifold.cylinder(7, 2.25, 2.25, 48, true)).rotate([90, 0, 0])).translate([x, 92.5, z0 + plateH / 2]));
  return {
    plate: keep(keep(box([-65, 90, z0], [65, 95, z0 + plateH]).subtract(hole(-30))).subtract(hole(30))),
    arms: keep(box([-65, 0, 0], [-53, yArm, 10]).add(box([53, 0, 0], [65, yArm, 10]))),
  };
}

/**
 * A print-in-place-like holder as it prints (P1; our own numbers, no third-party geometry): a back plate 130 (X) × 5 (Y)
 * × `plateH` (Z) standing on the bed at x ∈ [−65, 65], y ∈ [90, 95], z ∈ [0, plateH], with two Ø 4.5 screw holes
 * through it along Y at x = ±30, z = plateH / 2; and two arms 12 × 91 × 10 lying on the bed at x ∈ [−65, −53] and
 * [53, 65], y ∈ [0, 91], z ∈ [0, 10], reaching 1 mm into the plate, so it is one solid. The back is the plate's outer
 * face (n = +Y, d = 95); the bed face (−Z) touches the bed with the plate's and the arms' bottoms only, about a quarter
 * of the 130 × 95 footprint.
 */
export function holder(plateH = 20): Promise<TriMesh> {
  return meshOf((top, keep) => {
    const { plate, arms } = holderPieces(top, keep, plateH, 0, 91);
    return keep(plate.add(arms));
  });
}

/**
 * `holder` as two bodies, `Arms` then `Plate` (`bodies`, for objFile): the arms end at y = 89, and the 20 mm plate stands
 * on 5 mm (z ∈ [5, 25]), so the plate's own lowest point is 5 mm above the bed (the arms' bottom).
 */
export async function holderBodies(): Promise<{ mesh: TriMesh; bodies: Pick<Body, 'name' | 'triStart' | 'triCount'>[] }> {
  const arms = await meshOf((top, keep) => holderPieces(top, keep, 20, 5, 89).arms);
  const plate = await meshOf((top, keep) => holderPieces(top, keep, 20, 5, 89).plate);
  const n = arms.indices.length / 3;
  return { mesh: join(arms, plate), bodies: [{ name: 'Arms', triStart: 0, triCount: n }, { name: 'Plate', triStart: n, triCount: plate.indices.length / 3 }] };
}

/** The mesh moved by `d` (float32). */
export function translated({ positions, indices }: TriMesh, d: Vec3): TriMesh {
  return { positions: positions.map((x, i) => x + (d[i % 3] ?? 0)), indices };
}

/** The mesh scaled by `s` about the origin (float32-rounded). */
export function scaled({ positions, indices }: TriMesh, s: number): TriMesh {
  return { positions: positions.map((x) => x * s), indices };
}

/** The mesh with each triangle's corners 1 and 2 swapped. */
export function reversed({ positions, indices }: TriMesh): TriMesh {
  return { positions, indices: indices.map((v, i) => (i % 3 === 0 ? v : (indices[i % 3 === 1 ? i + 1 : i - 1] ?? v))) };
}

/** The mesh with exactly equal vertices merged, numbered by first occurrence. */
export function merged({ positions, indices }: TriMesh): TriMesh {
  const ids = new Map<string, number>();
  const remap = Array.from({ length: positions.length / 3 }, (_, v) => {
    const key = positions.subarray(3 * v, 3 * v + 3).join();
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key) ?? 0;
  });
  const out = new Float32Array(3 * ids.size);
  remap.forEach((to, v) => out.set(positions.subarray(3 * v, 3 * v + 3), 3 * to));
  return { positions: out, indices: indices.map((v) => remap[v] ?? 0) };
}

/** The mesh as a soup: three vertices per triangle, in order. */
export function asSoup(mesh: TriMesh): TriMesh {
  const positions = Float32Array.from(flatCorners(mesh));
  return { positions, indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i) };
}

/**
 * `binOnPlate(rotateDeg)` as a soup, broken as §11.1 says: triangles 20 and 43 (the two 81 mm² rim
 * triangles at z = 20) removed, 0 and 22 reversed, and 10 degenerate triangles appended, from
 * corners A and B of triangle i: (A, A, B) for i = 0…4 and (A, B, (A + B) / 2) for i = 5…9.
 * 52 triangles.
 */
export async function soup(rotateDeg: Vec3 = [0, 0, 0]): Promise<TriMesh> {
  const { positions, indices } = await binOnPlate(rotateDeg);
  const corner = (t: number, k: number): number[] => [...positions.subarray(3 * (indices[3 * t + k] ?? 0), 3 * (indices[3 * t + k] ?? 0) + 3)];
  const triangles: number[][][] = [];
  for (let t = 0; t < 44; t++) {
    if (t === 20 || t === 43) continue;
    const [a, b, c] = [corner(t, 0), corner(t, 1), corner(t, 2)];
    triangles.push(t === 0 || t === 22 ? [a, c, b] : [a, b, c]);
  }
  for (let i = 0; i < 10; i++) {
    const [a, b] = [corner(i, 0), corner(i, 1)];
    triangles.push(i < 5 ? [a, a, b] : [a, b, a.map((x, k) => (x + (b[k] ?? 0)) / 2)]);
  }
  const flat = Float32Array.from(triangles.flat(2));
  return { positions: flat, indices: Uint32Array.from({ length: flat.length / 3 }, (_, i) => i) };
}

/**
 * `binOnPlate()` as a soup without triangle 20 (one of the two 81 mm² rim triangles at z = 20): the repair fills that
 * one hole, and does nothing else that changes the shape. 43 triangles.
 */
export async function holed(): Promise<TriMesh> {
  const { positions, indices } = await binOnPlate();
  return asSoup({ positions, indices: indices.filter((_, i) => Math.floor(i / 3) !== 20) });
}

/**
 * `slab` as a soup with one more triangle that has no area (corners A, A, B of its first triangle): the repair leaves
 * that one out, and does nothing else that changes the shape. 13 triangles.
 */
export async function sliver(): Promise<TriMesh> {
  const { positions } = asSoup(await slab());
  const more = Float32Array.of(...positions, ...positions.subarray(0, 3), ...positions.subarray(0, 3), ...positions.subarray(3, 6));
  return { positions: more, indices: Uint32Array.from({ length: more.length / 3 }, (_, i) => i) };
}

/** `slab` without its two triangles whose three vertices have z = 30: 10 triangles, one face open. */
export async function open(): Promise<TriMesh> {
  const { positions, indices } = await slab();
  const kept: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [...indices.subarray(i, i + 3)];
    if (!corners.every((v) => positions[3 * v + 2] === 30)) kept.push(...corners);
  }
  return { positions, indices: Uint32Array.from(kept) };
}

/** `slab` scaled by 1/25.4 (float32): a 100 × 20 × 60 mm part written in inches, 3.937 × 0.787 × 2.362. */
export async function inches(): Promise<TriMesh> {
  return scaled(await slab(), 1 / 25.4);
}

/** The two parts of `twoBodies()`, for objFile and the repair. */
export const TWO_BODIES: readonly Pick<Body, 'name' | 'triStart' | 'triCount'>[] = [
  { name: 'Slab', triStart: 0, triCount: 12 },
  { name: 'Box', triStart: 12, triCount: 12 },
];

/** `slab`'s 12 triangles, then a 20 mm cube centred at (90, 0, 0), 30 mm away: TWO_BODIES. */
export async function twoBodies(): Promise<TriMesh> {
  const a = await slab();
  const b = await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([20, 20, 20], true)).translate([90, 0, 0])));
  return join(a, b);
}

/** The two meshes' triangles as one mesh, `a`'s first. */
export function join(a: TriMesh, b: TriMesh): TriMesh {
  const positions = new Float32Array(a.positions.length + b.positions.length);
  positions.set(a.positions);
  positions.set(b.positions, a.positions.length);
  const offset = a.positions.length / 3;
  return { positions, indices: Uint32Array.from([...a.indices, ...[...b.indices].map((v) => v + offset)]) };
}

/**
 * A cube of edge `size` centred at 0, each face an n × n grid of squares, two CCW triangles each,
 * outward; no manifold-3d. 12n² triangles, 6n² + 2 vertices.
 */
export function gridCube(n: number, size = 100): TriMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const ids = new Map<string, number>();
  const vertex = (p: number[]): number => {
    const key = p.join();
    let v = ids.get(key);
    if (v === undefined) {
      v = positions.length / 3;
      ids.set(key, v);
      positions.push(...p);
    }
    return v;
  };
  // [axis, side, u axis, v axis]: u × v points along side·axis, so (u, v) order is CCW from outside.
  const faces = [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]] as const;
  const h = size / 2;
  for (const [axis, side, u, v] of faces) {
    const at = (i: number, j: number): number => {
      const p = [0, 0, 0];
      p[axis] = side * h;
      p[u] = -h + (size * i) / n;
      p[v] = -h + (size * j) / n;
      return vertex(p);
    };
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) indices.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/**
 * The PLY elements of `gridCube(n)` with each cell's two triangles as one quad: 6n² quads (uchar count,
 * int indices) on 6n² + 2 vertices (float x, y, z).
 */
export function gridCubeQuads(n: number, size = 100): PlyElement[] {
  const { positions, indices } = gridCube(n, size);
  const vertices: PlyRow[] = [];
  for (let i = 0; i < positions.length; i += 3) vertices.push([positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0]);
  const quads: PlyRow[] = [];
  // A cell is (a, b, c), (a, c, d).
  for (let i = 0; i < indices.length; i += 6) quads.push([[indices[i] ?? 0, indices[i + 1] ?? 0, indices[i + 2] ?? 0, indices[i + 5] ?? 0]]);
  return [
    { name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type: 'float' })), rows: vertices },
    { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: quads },
  ];
}

/** Two 10 mm cubes as one mesh sharing the edge x = y = 10, z ∈ [0, 10]: manifold-3d accepts it as solid. */
export function edgeSharingCubes(): TriMesh {
  return merged(join(translated(gridCube(1, 10), [5, 5, 5]), translated(gridCube(1, 10), [15, 15, 5])));
}

/** `Manifold.sphere(50, 200)`: 20 000 triangles, 10 002 vertices. */
export function sphere(): Promise<TriMesh> {
  return meshOf(({ Manifold }, keep) => keep(Manifold.sphere(50, 200)));
}

/**
 * A 20 mm cube with a 10 mm cubic void at (4, 0, 0), as one body: `gridCube(1, 20)`, then
 * `gridCube(1, 10)` moved there with each triangle reversed (faces into the void). 24 triangles,
 * 16 vertices; volume 7 000, COM (−4/7, 0, 0).
 */
export function hollowCube(): TriMesh {
  return join(gridCube(1, 20), translated(reversed(gridCube(1, 10)), [4, 0, 0]));
}

export function boundsOf({ positions }: TriMesh): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (const k of [0, 1, 2] as const) {
      const value = positions[i + k] ?? Number.NaN;
      min[k] = Math.min(min[k], value);
      max[k] = Math.max(max[k], value);
    }
  }
  return { min, max };
}

/** Each array of the mesh that does not own exactly its buffer (a view would clone its whole buffer). */
export function bufferProblems(mesh: TriMesh): string[] {
  return Object.entries(mesh)
    .filter(([, array]: [string, ArrayBufferView]) => array.byteOffset !== 0 || array.buffer.byteLength !== array.byteLength)
    .map(([name]) => name);
}

/** The indices of the faces `rings`, each fanned from its first corner as the readers write it. */
export function fanOf(...rings: number[][]): number[] {
  return rings.flatMap((ring) => ring.slice(2).flatMap((corner, k) => [ring[0] ?? 0, ring[k + 1] ?? 0, corner]));
}

/**
 * What keeps `triangles` (a flat index list) from being a right cut of the face `ring`: corners − 2 triangles, each
 * of three of the ring's corners in its cyclic order, each of area > 0 in the face's sense and with its centroid
 * inside the face, their areas summing to the face's. Empty for a right cut. The ring names no vertex twice.
 */
export function cutProblems(positions: ArrayLike<number>, ring: number[], triangles: ArrayLike<number>): string[] {
  const n = ring.length;
  const problems: string[] = [];
  if (triangles.length !== 3 * (n - 2)) problems.push(`${triangles.length / 3} triangles for ${n} corners`);
  const point = (v: number): Vec3 => [positions[3 * v] ?? 0, positions[3 * v + 1] ?? 0, positions[3 * v + 2] ?? 0];
  // Twice the area of a, b, c, as a vector.
  const cross = (a: Vec3, b: Vec3, c: Vec3): Vec3 => [
    (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
    (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
  ];
  const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // Twice the face's area, as a vector: the fan's sum, whatever its triangles' signs.
  const normal: Vec3 = [0, 0, 0];
  for (let k = 2; k < n; k++) cross(point(ring[0] ?? 0), point(ring[k - 1] ?? 0), point(ring[k] ?? 0)).forEach((c, i) => (normal[i as 0 | 1 | 2] += c));
  const drop = [0, 1, 2].reduce((best, k) => (Math.abs(normal[k as 0 | 1 | 2]) > Math.abs(normal[best as 0 | 1 | 2]) ? k : best), 0);
  const [u, v] = [(drop + 1) % 3, (drop + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2];
  const at = new Map(ring.map((vertex, k) => [vertex, k]));
  let sum = 0;
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const corners = [triangles[t] ?? 0, triangles[t + 1] ?? 0, triangles[t + 2] ?? 0];
    const name = corners.join(' ');
    const [i, j, k] = corners.map((corner) => at.get(corner) ?? -1) as [number, number, number];
    if (i < 0 || j < 0 || k < 0) problems.push(`${name}: not of the ring`);
    else if (!((i < j && j < k) || (j < k && k < i) || (k < i && i < j))) problems.push(`${name}: not in the ring's order`);
    const [a, b, c] = corners.map(point) as [Vec3, Vec3, Vec3];
    const area = dot(cross(a, b, c), normal);
    if (!(area > 0)) problems.push(`${name}: no area the face's way`);
    sum += area;
    // The centroid against the ring, both along the dropped axis: an even-odd count of the edges a ray crosses.
    const [x, y] = [(a[u] + b[u] + c[u]) / 3, (a[v] + b[v] + c[v]) / 3];
    let inside = false;
    for (let e = 0; e < n; e++) {
      const [p, q] = [point(ring[e] ?? 0), point(ring[(e + 1) % n] ?? 0)];
      if (p[v] > y !== q[v] > y && x < p[u] + ((y - p[v]) * (q[u] - p[u])) / (q[v] - p[v])) inside = !inside;
    }
    if (!inside) problems.push(`${name}: centroid outside the face`);
  }
  const whole = dot(normal, normal);
  if (!(Math.abs(sum - whole) <= 1e-9 * whole)) problems.push(`areas sum to ${sum / Math.sqrt(whole) / 2}, the face has ${Math.sqrt(whole) / 2}`);
  return problems;
}

/**
 * `cutProblems` for a face with corners in a row at one position (and a last corner at its first's), which the
 * pass reads as one corner. `kept` is the ring without them and `aside` the vertices set aside. The triangles with
 * area, each set-aside vertex read as the kept vertex it repeats, must be a right cut of `kept`; the others must be
 * as many as the corners set aside and name each of those; every vertex of the ring must be named. Area is exact.
 */
export function repeatCutProblems(positions: ArrayLike<number>, ring: number[], triangles: ArrayLike<number>): { kept: number[]; aside: number[]; problems: string[] } {
  const same = (a: number, b: number): boolean => [0, 1, 2].every((k) => positions[3 * a + k] === positions[3 * b + k]);
  const kept: number[] = [];
  const aside: number[] = [];
  const read = new Map<number, number>();
  for (const vertex of ring) {
    const last = kept.at(-1);
    if (last === undefined || !same(vertex, last)) kept.push(vertex);
    else {
      aside.push(vertex);
      read.set(vertex, last);
    }
  }
  while (kept.length > 1 && same(kept.at(-1) ?? 0, kept[0] ?? 0)) {
    const closing = kept.pop() ?? 0;
    aside.push(closing);
    read.set(closing, kept[0] ?? 0);
    // Those set aside as repeats of it repeat the first corner too.
    for (const [vertex, as] of read) if (as === closing) read.set(vertex, kept[0] ?? 0);
  }
  for (const vertex of kept) read.set(vertex, vertex);
  const withArea: number[] = [];
  const without: number[] = [];
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const [a = 0, b = 0, c = 0] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    // In whole numbers (a float32 times 2^149 is one): float64 rounds the differences of coordinates far apart in size.
    const at = (v: number, k: number): bigint => BigInt((positions[3 * v + k] ?? 0) * 2 ** 149);
    const edge = (v: number): [bigint, bigint, bigint] => [at(v, 0) - at(a, 0), at(v, 1) - at(a, 1), at(v, 2) - at(a, 2)];
    const [p, q] = [edge(b), edge(c)];
    const flat = p[1] * q[2] === p[2] * q[1] && p[2] * q[0] === p[0] * q[2] && p[0] * q[1] === p[1] * q[0];
    (flat ? without : withArea).push(a, b, c);
  }
  const problems = cutProblems(positions, kept, withArea.map((vertex) => read.get(vertex) ?? vertex));
  if (triangles.length !== 3 * (ring.length - 2)) problems.push(`${triangles.length / 3} triangles for ${ring.length} corners`);
  if (without.length !== 3 * aside.length) problems.push(`${without.length / 3} triangles with no area for ${aside.length} corners set aside`);
  for (const vertex of aside) if (!without.includes(vertex)) problems.push(`${vertex}: set aside and in no triangle with no area`);
  for (const vertex of ring) if (!Array.prototype.includes.call(triangles, vertex)) problems.push(`${vertex}: not named`);
  return { kept, aside, problems };
}

/**
 * An L-shaped prism of area 3 and height `depth`, as polygons: its two caps (six corners each, both written from
 * (2, 0), where a fan lays a triangle across the notch), the top one first, then its six side quads; all outward.
 */
export function lPrism(depth: number): { vertices: number[][]; faces: number[][] } {
  const outline = [[2, 0], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0]];
  const vertices = [0, depth].flatMap((z) => outline.map(([x = 0, y = 0]) => [x, y, z]));
  const sides = outline.map((_, i) => [i, (i + 1) % 6, 6 + ((i + 1) % 6), 6 + i]);
  return { vertices, faces: [[6, 7, 8, 9, 10, 11], [0, 5, 4, 3, 2, 1], ...sides] };
}

/** 1000 bytes that are no known format: byte i is (i · 151 + 7) & 0xff. */
export function garbage(): Uint8Array {
  return Uint8Array.from({ length: 1000 }, (_, i) => (i * 151 + 7) & 0xff);
}

/** The xyz of each triangle corner in order: 9 values per triangle, as stored (float32). */
function flatCorners({ positions, indices }: TriMesh): number[] {
  return [...indices].flatMap((v) => [...positions.subarray(3 * v, 3 * v + 3)]);
}

/** Binary STL: header zero-padded to 80 bytes, normals 0 0 0, attribute 0. */
export function binaryStl(mesh: TriMesh, header = 'skadify test fixture'): Uint8Array {
  const n = mesh.indices.length / 3;
  const bytes = new Uint8Array(84 + 50 * n);
  bytes.set(new TextEncoder().encode(header).subarray(0, 80));
  const view = new DataView(bytes.buffer);
  view.setUint32(80, n, true);
  flatCorners(mesh).forEach((value, i) => {
    const triangle = Math.floor(i / 9);
    view.setFloat32(84 + 50 * triangle + 12 + 4 * (i % 9), value, true);
  });
  return bytes;
}

/** ASCII STL. String() of a float32 value reads back as the same float32. */
export function asciiStl(mesh: TriMesh, name = 'fixture'): Uint8Array {
  const values = flatCorners(mesh);
  const lines = [`solid ${name}`];
  for (let i = 0; i < values.length; i += 9) {
    lines.push('facet normal 0 0 0', '  outer loop');
    for (let c = i; c < i + 9; c += 3) lines.push(`    vertex ${values.slice(c, c + 3).map(String).join(' ')}`);
    lines.push('  endloop', 'endfacet');
  }
  lines.push(`endsolid ${name}`, '');
  return new TextEncoder().encode(lines.join('\n'));
}

/** OBJ: `v` lines as asciiStl writes coordinates, `f` lines 1-based, and `o <name>` before each part's faces. */
export function objFile({ positions, indices }: TriMesh, parts: readonly Pick<Body, 'name' | 'triStart'>[] = []): Uint8Array {
  const lines: string[] = [];
  for (let i = 0; i < positions.length; i += 3) lines.push(`v ${[...positions.subarray(i, i + 3)].map(String).join(' ')}`);
  for (let i = 0; i < indices.length; i += 3) {
    const part = parts.find((p) => 3 * p.triStart === i);
    if (part) lines.push(`o ${part.name}`);
    lines.push(`f ${[...indices.subarray(i, i + 3)].map((v) => v + 1).join(' ')}`);
  }
  lines.push('');
  return new TextEncoder().encode(lines.join('\n'));
}

export type PlyFormat = 'ascii' | 'binary_little_endian' | 'binary_big_endian';
export type PlyProperty = { name: string; type: string } | { name: string; count: string; item: string };
/** A row holds one value per property: a number for a scalar, the items for a list. */
export type PlyRow = (number | number[])[];
export interface PlyElement {
  name: string;
  properties: PlyProperty[];
  rows: PlyRow[];
  /** The count the header declares, when it is not the number of rows. */
  declared?: number | string;
}

/** The bytes of each PLY scalar type, under both of its names. */
export const PLY_SIZES: Record<string, number> = {
  char: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, float: 4, double: 8,
  int8: 1, uint8: 1, int16: 2, uint16: 2, int32: 4, uint32: 4, float32: 4, float64: 8,
};

/** The header: `declared` replaces an element's row count, `extra` lines follow the comment. */
export function plyHeader(format: string, elements: PlyElement[], eol = '\n', extra: string[] = []): string {
  const lines = ['ply', `format ${format} 1.0`, 'comment made by a test', ...extra];
  for (const element of elements) {
    lines.push(`element ${element.name} ${element.declared ?? element.rows.length}`);
    for (const p of element.properties) lines.push('type' in p ? `property ${p.type} ${p.name}` : `property list ${p.count} ${p.item} ${p.name}`);
  }
  lines.push('end_header');
  return lines.map((line) => line + eol).join('');
}

/** Writes one scalar of a PLY type at `offset`; the offset after it. */
export function putPlyScalar(view: DataView, offset: number, type: string, value: number, littleEndian: boolean): number {
  switch (type) {
    case 'char':
    case 'int8':
      view.setInt8(offset, value);
      break;
    case 'uchar':
    case 'uint8':
      view.setUint8(offset, value);
      break;
    case 'short':
    case 'int16':
      view.setInt16(offset, value, littleEndian);
      break;
    case 'ushort':
    case 'uint16':
      view.setUint16(offset, value, littleEndian);
      break;
    case 'int':
    case 'int32':
      view.setInt32(offset, value, littleEndian);
      break;
    case 'uint':
    case 'uint32':
      view.setUint32(offset, value, littleEndian);
      break;
    case 'float':
    case 'float32':
      view.setFloat32(offset, value, littleEndian);
      break;
    default:
      view.setFloat64(offset, value, littleEndian);
  }
  return offset + (PLY_SIZES[type] ?? 8);
}

/** The data of `elements`; a list is written with its items' length as its count. */
function plyData(format: PlyFormat, elements: PlyElement[], eol = '\n'): Uint8Array {
  if (format === 'ascii') {
    const lines = elements.flatMap((element) => element.rows.map((row) => row.flatMap((value) => (typeof value === 'number' ? [value] : [value.length, ...value])).join(' ')));
    return new TextEncoder().encode(lines.map((line) => line + eol).join(''));
  }
  const littleEndian = format === 'binary_little_endian';
  let size = 0;
  for (const { properties, rows } of elements) {
    for (const row of rows) {
      properties.forEach((p, i) => {
        const value = row[i] ?? 0;
        size += 'type' in p ? (PLY_SIZES[p.type] ?? 8) : (PLY_SIZES[p.count] ?? 8) + (PLY_SIZES[p.item] ?? 8) * (value as number[]).length;
      });
    }
  }
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let offset = 0;
  for (const { properties, rows } of elements) {
    for (const row of rows) {
      properties.forEach((p, i) => {
        const value = row[i] ?? 0;
        if ('type' in p) offset = putPlyScalar(view, offset, p.type, value as number, littleEndian);
        else {
          const items = value as number[];
          offset = putPlyScalar(view, offset, p.count, items.length, littleEndian);
          for (const item of items) offset = putPlyScalar(view, offset, p.item, item, littleEndian);
        }
      });
    }
  }
  return out;
}

export const concatBytes = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

/** A PLY file of any elements: ASCII, little or big endian, with `eol` ending each header (and ASCII data) line. */
export function plyFile(format: PlyFormat, elements: PlyElement[], eol = '\n'): Uint8Array {
  return concatBytes(new TextEncoder().encode(plyHeader(format, elements, eol)), plyData(format, elements, eol));
}

/** The mesh as a PLY `vertex` (float x, y, z) and `face` (uchar count, int indices) element. */
export function plyElements({ positions, indices }: TriMesh): PlyElement[] {
  const vertices: PlyRow[] = [];
  for (let i = 0; i < positions.length; i += 3) vertices.push([...positions.subarray(i, i + 3)]);
  const faces: PlyRow[] = [];
  for (let i = 0; i < indices.length; i += 3) faces.push([[...indices.subarray(i, i + 3)]]);
  return [
    { name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type: 'float' })), rows: vertices },
    { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: faces },
  ];
}

/** The chunk's bytes padded to a multiple of 4 with `pad`. */
export function glbChunk(data: Uint8Array, pad: number): Uint8Array {
  const out = new Uint8Array(4 * Math.ceil(data.length / 4)).fill(pad);
  out.set(data);
  return out;
}

/** A GLB container: the JSON chunk (an object, or its text as written), then each further chunk. */
export function glbFile(json: unknown, bin?: Uint8Array, extra: readonly (readonly [type: number, data: Uint8Array])[] = []): Uint8Array {
  const text = typeof json === 'string' ? json : JSON.stringify(json);
  const chunks: (readonly [number, Uint8Array])[] = [[0x4e4f534a, glbChunk(new TextEncoder().encode(text), 0x20)]];
  if (bin) chunks.push([0x004e4942, glbChunk(bin, 0)]);
  chunks.push(...extra);
  const length = 12 + chunks.reduce((sum, [, data]) => sum + 8 + data.length, 0);
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true);
  view.setUint32(8, length, true);
  let offset = 12;
  for (const [type, data] of chunks) {
    view.setUint32(offset, data.length, true);
    view.setUint32(offset + 4, type, true);
    bytes.set(data, offset + 8);
    offset += 8 + data.length;
  }
  return bytes;
}

/**
 * The mesh (model frame, mm) as a GLB of one node, written in glTF's frame (metres, Y up: x, z, −y, each ÷ 1000):
 * float32 POSITION and uint32 indices in one BIN chunk. `root` is merged over the document (`extensionsRequired`).
 */
export function glbOf(mesh: TriMesh, root: Record<string, unknown> = {}): Uint8Array {
  const { indices } = mesh;
  const positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    positions.set([(mesh.positions[i] ?? 0) / 1000, (mesh.positions[i + 2] ?? 0) / 1000, -(mesh.positions[i + 1] ?? 0) / 1000], i);
  }
  const bin = new Uint8Array(positions.byteLength + indices.byteLength);
  bin.set(new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength));
  bin.set(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength), positions.byteLength);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
    ],
    buffers: [{ byteLength: bin.length }],
    ...root,
  };
  return glbFile(json, bin);
}

/**
 * `binOnPlate` refined to exactly `n` triangles (§11.1): n even and at least 704, else it throws. Each of its 44
 * triangles is cut into a k × k grid, k = ⌊√(n / 44)⌋; an edge's inner points are computed from its endpoints in
 * (lower id, higher id) order, so both triangles on it get the same float32 values (conforming: closed, no
 * T-junction). The other n − 44k² triangles come from bisecting the diagonal shared by an up and a down grid
 * triangle (+2 each), in grid order. Repairs to one solid body of volume 125 868.
 */
export async function bigMesh(n: number): Promise<TriMesh> {
  if (!Number.isInteger(n) || n % 2 !== 0 || n < 704) throw new Error(`bigMesh: n must be even and at least 704, got ${n}`);
  const { positions: P, indices: I } = await binOnPlate();
  const [V, T] = [P.length / 3, I.length / 3];
  const k = Math.floor(Math.sqrt(n / T));
  let bisect = (n - T * k * k) / 2;
  // Vertices: binOnPlate's, then (k − 1) per edge, then the inner ones; an upper bound to size the array.
  const out = new Uint32Array(3 * n);
  const pos = new Float32Array(3 * (V + (k + 1) * (k + 1) * T + bisect));
  let count = 0;
  const add = (x: number, y: number, z: number): number => {
    pos[3 * count] = x;
    pos[3 * count + 1] = y;
    pos[3 * count + 2] = z;
    return count++;
  };
  const p = (v: number, c: number): number => P[3 * v + c] ?? 0;
  const q = (v: number, c: number): number => pos[3 * v + c] ?? 0;
  const corner = new Int32Array(V).fill(-1);
  const cornerOf = (v: number): number => (corner[v] ?? -1) >= 0 ? (corner[v] ?? 0) : (corner[v] = add(p(v, 0), p(v, 1), p(v, 2)));
  const edges = new Map<number, Int32Array>();
  /** The k − 1 inner points of edge (a, b), from a to b. */
  const edgePoint = (a: number, b: number, i: number): number => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    let ids = edges.get(lo * V + hi);
    if (!ids) {
      ids = new Int32Array(k - 1);
      for (let s = 1; s < k; s++) {
        const [wl, wh] = [(k - s) / k, s / k];
        ids[s - 1] = add(p(lo, 0) * wl + p(hi, 0) * wh, p(lo, 1) * wl + p(hi, 1) * wh, p(lo, 2) * wl + p(hi, 2) * wh);
      }
      edges.set(lo * V + hi, ids);
    }
    return ids[a < b ? i - 1 : k - 1 - i] ?? 0;
  };
  let o = 0;
  const tri = (a: number, b: number, c: number): void => {
    out[o++] = a;
    out[o++] = b;
    out[o++] = c;
  };
  const grid = new Int32Array((k + 1) * (k + 1));
  for (let t = 0; t < T; t++) {
    const [a, b, c] = [I[3 * t] ?? 0, I[3 * t + 1] ?? 0, I[3 * t + 2] ?? 0];
    grid.fill(-1);
    // V(i, j): weights a (k − i − j)/k, b i/k, c j/k.
    const at = (i: number, j: number): number => {
      const g = i * (k + 1) + j;
      const known = grid[g] ?? -1;
      if (known >= 0) return known;
      let id: number;
      if (i === 0 && j === 0) id = cornerOf(a);
      else if (i === k && j === 0) id = cornerOf(b);
      else if (i === 0 && j === k) id = cornerOf(c);
      else if (j === 0) id = edgePoint(a, b, i);
      else if (i === 0) id = edgePoint(a, c, j);
      else if (i + j === k) id = edgePoint(b, c, j);
      else {
        const [wa, wb, wc] = [(k - i - j) / k, i / k, j / k];
        id = add(
          p(a, 0) * wa + p(b, 0) * wb + p(c, 0) * wc,
          p(a, 1) * wa + p(b, 1) * wb + p(c, 1) * wc,
          p(a, 2) * wa + p(b, 2) * wb + p(c, 2) * wc,
        );
      }
      grid[g] = id;
      return id;
    };
    for (let i = 0; i < k; i++) {
      for (let j = 0; i + j < k; j++) {
        const [u, v, w] = [at(i, j), at(i + 1, j), at(i, j + 1)];
        if (i + j > k - 2) {
          tri(u, v, w);
          continue;
        }
        const s = at(i + 1, j + 1);
        if (bisect > 0) {
          bisect--;
          const m = add((q(v, 0) + q(w, 0)) / 2, (q(v, 1) + q(w, 1)) / 2, (q(v, 2) + q(w, 2)) / 2);
          tri(u, v, m);
          tri(u, m, w);
          tri(v, s, m);
          tri(m, s, w);
        } else {
          tri(u, v, w);
          tri(v, s, w);
        }
      }
    }
  }
  if (o !== 3 * n || bisect !== 0) throw new Error(`bigMesh: made ${o / 3} triangles for ${n}`);
  return { positions: pos.slice(0, 3 * count), indices: out };
}

/** `bigMesh(n)` as a binary STL, written straight into its 84 + 50n bytes (binaryStl goes through a JS array). */
export async function big(n: number): Promise<Uint8Array> {
  const { positions, indices } = await bigMesh(n);
  const bytes = new Uint8Array(84 + 50 * n);
  bytes.set(new TextEncoder().encode('skadify big(n)'));
  const view = new DataView(bytes.buffer);
  view.setUint32(80, n, true);
  for (let t = 0; t < n; t++) {
    for (let c = 0; c < 3; c++) {
      const v = 3 * (indices[3 * t + c] ?? 0);
      const at = 84 + 50 * t + 12 + 12 * c;
      view.setFloat32(at, positions[v] ?? 0, true);
      view.setFloat32(at + 4, positions[v + 1] ?? 0, true);
      view.setFloat32(at + 8, positions[v + 2] ?? 0, true);
    }
  }
  return bytes;
}
