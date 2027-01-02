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

// Parts that already have connectors (DESIGN §8.3, §11.1): plain boxes on `slab`'s −Y face, modelled here and not by
// src/systems, so what removes them is not tested against our own hook.

/** The old connectors' boxes: two pegs 4.6 (X) × 12 (Z) at (±40, +20) reaching 10.6 past the −Y face (y = −10), and two
 *  tabs 4.6 × 8 at (±40, −20) reaching 5, each fused 0.6 into the slab. */
function oldHookBoxes(top: ManifoldToplevel, keep: (m: Manifold) => Manifold): Manifold[] {
  const piece = (x: number, z: number, h: number, reach: number): Manifold => boxAt(top, keep, [4.6, reach + 0.6, h], [x - 2.3, -10 - reach, z - h / 2]);
  return [piece(-40, 20, 12, 10.6), piece(40, 20, 12, 10.6), piece(-40, -20, 8, 5), piece(40, -20, 8, 5)];
}

/**
 * `slab` with old connectors on its back (`oldHookBoxes`), one solid: 76 triangles, bbox (−50, −20.6, −30)–(50, 10, 30),
 * volume 121 538.24. Past the wall (n = −Y, d = 10) stand 1 538.24 mm³ in four pieces on roots of 184 mm² together, so
 * the flat wall is 5 816 mm². Rotated by `rotateDeg` (manifold's rotate).
 */
export function withOldHooks(rotateDeg: Vec3 = [0, 0, 0]): Promise<TriMesh> {
  return meshOf((top, keep) => keep(oldHookBoxes(top, keep).reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([100, 20, 60], true))).rotate(rotateDeg)));
}

/**
 * `withOldHooks` without its two triangles whose three vertices are at the top `z` (30): the slab's top face is open,
 * so the part has gaps in its surface (not solid): 74 triangles, the same box. The scan still finds the four
 * connectors; nothing can be cut from the part.
 */
export async function withOldHooksOpen(): Promise<TriMesh> {
  const { positions, indices } = await withOldHooks();
  let top = -Infinity;
  for (let i = 2; i < positions.length; i += 3) top = Math.max(top, positions[i] ?? -Infinity);
  const kept: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i] ?? 0, indices[i + 1] ?? 0, indices[i + 2] ?? 0];
    if (!tri.every((v) => positions[3 * v + 2] === top)) kept.push(...tri);
  }
  return { positions, indices: Uint32Array.from(kept) };
}

/**
 * `withOldHooks` and a lip 100 (X) × 6 (Z) along the back's bottom edge (z ∈ [−30, −24]) reaching 8 past the wall: a
 * real feature a plane cut takes with the connectors. The tabs stand on the lip's top face, so past the wall there are
 * three pieces (the two pegs; the lip with both tabs), 6 338.24 mm³.
 */
export function withOldHooksLip(): Promise<TriMesh> {
  return meshOf((top, keep) =>
    [...oldHookBoxes(top, keep), boxAt(top, keep, [100, 8.6, 6], [-50, -18, -30])].reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
}

/**
 * `slab` with a raised pad on its back and old connectors on the pad: the pad 40 (X) × 30 (Z), centred, reaching 3 past
 * the wall (y = −13) and fused 0.6 in; on its top two pegs 4.6 × 12 at (±12, +3) reaching 10 past the pad (y = −23),
 * each fused 0.6 into it. One solid, bbox (−50, −23, −30)–(50, 10, 30). Past the wall (n = −Y, d = 10) stands the pad
 * with both pegs as one piece, 40 · 30 · 3 + 2 · 4.6 · 12 · 10 = 4 704 mm³, on a root of 1 200 mm² in a wall of 6 000,
 * so the cut at the wall is accepted; past the pad's top (d = 13) stand the two pegs. Both surfaces are larger than
 * the skin of what stands on them, so the card lists both: a click on the pad's top, inside what the wall's cut takes
 * off, is a click on another listed surface.
 */
export function withHooksOnPad(): Promise<TriMesh> {
  return meshOf((top, keep) =>
    [boxAt(top, keep, [40, 3.6, 30], [-20, -13, -15]), ...[-12, 12].map((x) => boxAt(top, keep, [4.6, 10.6, 12], [x - 2.3, -23, -3]))].reduce(
      (a, b) => keep(a.add(b)),
      keep(top.Manifold.cube([100, 20, 60], true)),
    ),
  );
}

/**
 * Two 40 × 20 × 60 blocks 20 apart (x ∈ [−50, −10] and [10, 50]; their common back n = −Y, d = 10) joined only by a bar
 * standing past that back: a span x ∈ [−30, 30], y ∈ [−16, −11], z ∈ [−5, 5] on two feet (y ∈ [−12, −9.4]) fused 0.6
 * into the blocks. One solid; without what stands past the back it is two.
 */
export function oldHooksBridging(): Promise<TriMesh> {
  return meshOf((top, keep) =>
    [
      boxAt(top, keep, [40, 20, 60], [-50, -10, -30]),
      boxAt(top, keep, [40, 20, 60], [10, -10, -30]),
      boxAt(top, keep, [60, 5, 10], [-30, -16, -5]),
      boxAt(top, keep, [18, 2.6, 10], [-30, -12, -5]),
      boxAt(top, keep, [18, 2.6, 10], [12, -12, -5]),
    ].reduce((a, b) => keep(a.add(b))),
  );
}

/** `oldHooksBridging` and, in the same body, a loose 10 mm cube wholly past the back (y ∈ [−40, −30]): two components,
 *  one with nothing on the kept side. */
export async function oldHooksBridgingLoose(): Promise<TriMesh> {
  return join(await oldHooksBridging(), translated(gridCube(1, 10), [0, -35, 0]));
}

/**
 * `withOldHooks`'s 76 triangles, then a 20 mm cube `gap` mm beside the slab's +X face (centred at (60 + gap, 0, 0); at
 * the default 30 it is `twoBodies`' cube at x = 90), as bodies `Slab` and `Box` (`bodies`, for objFile). At 0.01 the
 * cube is a neighbour closer to the slab than any seam a repair after the cut could close.
 */
export async function withOldHooksTwoBodies(gap = 30): Promise<{ mesh: TriMesh; bodies: Pick<Body, 'name' | 'triStart' | 'triCount'>[] }> {
  const a = await withOldHooks();
  const b = await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([20, 20, 20], true)).translate([60 + gap, 0, 0])));
  const n = a.indices.length / 3;
  return { mesh: join(a, b), bodies: [{ name: 'Slab', triStart: 0, triCount: n }, { name: 'Box', triStart: n, triCount: b.indices.length / 3 }] };
}

/**
 * `withOldHooks`'s 76 triangles as body `Slab`, then `open()` moved 100 up (z ∈ [70, 130]) as body `Open` (`bodies`,
 * for objFile): a body with gaps that a cut at the slab's wall does not cross, so Model has a notice about the file and
 * the old connectors can still be removed.
 */
export async function withOldHooksAndOpen(): Promise<{ mesh: TriMesh; bodies: Pick<Body, 'name' | 'triStart' | 'triCount'>[] }> {
  const a = await withOldHooks();
  const { positions, indices } = translated(await open(), [0, 0, 100]);
  // `open()` keeps the vertices of its missing face; the OBJ writer and the count here need only the ones used.
  const n = a.indices.length / 3;
  return { mesh: join(a, { positions, indices }), bodies: [{ name: 'Slab', triStart: 0, triCount: n }, { name: 'Open', triStart: n, triCount: indices.length / 3 }] };
}

/** `withOldHooks`'s five boxes concatenated, not unioned: one body of five closed shells, the connectors' overlapping
 *  the slab by their 0.6 (60 triangles; apply.ts's D5 case). */
export async function withOldHooksShells(): Promise<TriMesh> {
  const shells: TriMesh[] = [await slab()];
  for (const k of [0, 1, 2, 3]) shells.push(await meshOf((top, keep) => oldHookBoxes(top, keep)[k] as Manifold));
  return shells.reduce(join);
}

/** `withOldHooksRough`'s connectors as [x cell, z cell, reach]: the pegs in z ∈ [14, 26], the tabs in z ∈ [−24, −16], at
 *  x ∈ ±[37.7, 42.3]. */
const ROUGH_PIECES = [[1, 4, 10.6], [10, 4, 10.6], [1, 1, 5], [10, 1, 5]] as const;

/**
 * `withOldHooks` with a wall that is flat only to tolerance, built by hand (no manifold-3d, so the wall's triangles
 * are these): the −Y wall is a grid on the lines x = ±50, ±42.3, ±37.7, ±30, ±20, ±10, 0 and z = −30, −24, −16, 0, 14,
 * 26, 30 (the connectors' edges among them), and each grid vertex is moved along Y by ±0.03 in a fixed pattern,
 * sign(x line) · sign(z line), which changes sign only across cells 7.7 mm or wider. The connectors stand on their
 * four grid vertices: the left peg and tab on the wall's highest (y = −10.03), the right ones on a low spot (y =
 * −9.97), so a cut through the wall's highest vertices leaves a 0.06 stub of each of those two. One closed solid, 218
 * triangles, volume 121 524.38; every wall triangle is within 0.7° of −Y (0.51° at most), and the wall's mean normal
 * is −Y exactly: the pattern is the same along both edges of each pair of opposite edges and around each connector.
 * `rough` is the ± 0.03 (mm): a rougher wall for §8.1's limits, the numbers above being those of 0.03. `pieces` are the
 * connectors as [x cell, z cell, reach]; none leaves the rough slab alone.
 */
export function withOldHooksRough(rough = 0.03, pieces: readonly (readonly [number, number, number])[] = ROUGH_PIECES): TriMesh {
  const X = [-50, -42.3, -37.7, -30, -20, -10, 0, 10, 20, 30, 37.7, 42.3, 50];
  const Z = [-30, -24, -16, 0, 14, 26, 30];
  const SX = [1, -1, -1, 1, -1, 1, -1, 1, -1, 1, 1, 1, 1];
  const SZ = [1, 1, 1, -1, 1, 1, 1];
  const [nx, nz] = [X.length - 1, Z.length - 1];
  const positions: number[] = [];
  const indices: number[] = [];
  const vertex = (x: number, y: number, z: number): number => positions.push(x, y, z) / 3 - 1;
  const wall = X.map((x, i) => Z.map((z, j) => vertex(x, -10 + rough * (SX[i] ?? 0) * (SZ[j] ?? 0), z)));
  const w = (i: number, j: number): number => wall[i]?.[j] ?? 0;
  const tri = (a: number, b: number, c: number): void => void indices.push(a, b, c);
  const quad = (a: number, b: number, c: number, d: number): void => (tri(a, b, c), tri(a, c, d));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) if (!pieces.some(([pi, pj]) => pi === i && pj === j)) quad(w(i, j), w(i + 1, j), w(i + 1, j + 1), w(i, j + 1));
  }
  for (const [i, j, reach] of pieces) {
    const [r00, r10, r11, r01] = [w(i, j), w(i + 1, j), w(i + 1, j + 1), w(i, j + 1)];
    const tip = (ii: number, jj: number): number => vertex(X[ii] ?? 0, -10 - reach, Z[jj] ?? 0);
    const [t00, t10, t11, t01] = [tip(i, j), tip(i + 1, j), tip(i + 1, j + 1), tip(i, j + 1)];
    quad(t00, t10, t11, t01); // the tip, −Y
    quad(r00, r10, t10, t00); // −Z
    quad(r01, t01, t11, r11); // +Z
    quad(r00, t00, t01, r01); // −X
    quad(r10, r11, t11, t10); // +X
  }
  // The front, and the four sides as fans from a front corner over the wall's edge vertices.
  const [f00, f10, f11, f01] = [vertex(-50, 10, -30), vertex(50, 10, -30), vertex(50, 10, 30), vertex(-50, 10, 30)];
  quad(f00, f01, f11, f10);
  tri(f00, f10, w(nx, 0));
  for (let i = nx - 1; i >= 0; i--) tri(f00, w(i + 1, 0), w(i, 0));
  tri(f01, w(nx, nz), f11);
  for (let i = 0; i < nx; i++) tri(f01, w(i, nz), w(i + 1, nz));
  tri(f00, w(0, nz), f01);
  for (let j = 0; j < nz; j++) tri(f00, w(0, j), w(0, j + 1));
  tri(f10, f11, w(nx, nz));
  for (let j = 0; j < nz; j++) tri(f10, w(nx, j + 1), w(nx, j));
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

// Parts for finding connectors (DESIGN §8.1, §11.1): connectors of other designs, look-alikes and tolerance cases, all
// on `slab`'s −Y face (the wall n = −Y, d = 10) and none built by src/systems, so what finds them is not tested
// against our own hook alone.

/**
 * `slab` with a box `w` (X) × `h` (Z) centred at each (x, z) of `sites` on its −Y face, reaching `reach` past it and
 * fused 0.6 in; by default a peg 4.6 × 12 reaching 10. One solid of 12 + 16 triangles per site while no two boxes
 * touch and none reaches the slab's edge; volume 120 000 + w · h · reach per site.
 */
export function withPegsAt(sites: readonly (readonly [x: number, z: number])[], { w = 4.6, h = 12, reach = 10 }: { w?: number; h?: number; reach?: number } = {}): Promise<TriMesh> {
  return meshOf((top, keep) =>
    sites.map(([x, z]) => boxAt(top, keep, [w, reach + 0.6, h], [x - w / 2, -10 - reach, z - h / 2])).reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
}

/**
 * `slab` with a headed tab at each (x, z) of `sites` on its −Y face: a stem `w` (X) × `stem` (Z) reaching `reach` past
 * the wall and fused 0.6 in, and at its tip a head `head` thick, as wide as the stem, standing `over` past the stem's
 * +Z end and `under` past its −Z end. A T seen along X when both are given, an L with one of them 0: a flanged boss, a
 * button, a tab with a head. One solid by manifold. The section higher up is `over + under` longer than the stem's,
 * and reaches the larger of the two past one end of it.
 */
export function withHeadedTabs(
  sites: readonly (readonly [x: number, z: number])[],
  { w = 5, stem = 6, reach = 10, head = 3, over = 2, under = over }: { w?: number; stem?: number; reach?: number; head?: number; over?: number; under?: number } = {},
): Promise<TriMesh> {
  return meshOf((top, keep) =>
    sites
      .flatMap(([x, z]) => [boxAt(top, keep, [w, reach + 0.6, stem], [x - w / 2, -10 - reach, z - stem / 2]), boxAt(top, keep, [w, head, stem + over + under], [x - w / 2, -10 - reach, z - stem / 2 - under])])
      .reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
}

/**
 * `withOldHooks`' four sites (±40, ±20), each with a peg 4.6 × 12 reaching 10 and, at its root, a flare 6.6 × 14 that
 * is 1 mm high: at the wall a piece is 6.6 wide, a quarter of the way up it is 4.6. One solid, 140 triangles, bbox
 * (−50, −20, −30)–(50, 10, 30), volume 122 356.8 (four times 552 + 37.2 past the wall).
 */
export function withFlaredPegs(): Promise<TriMesh> {
  return meshOf((top, keep) =>
    ([[-40, 20], [40, 20], [-40, -20], [40, -20]] as const)
      .flatMap(([x, z]) => [boxAt(top, keep, [4.6, 10.6, 12], [x - 2.3, -20, z - 6]), boxAt(top, keep, [6.6, 1.6, 14], [x - 3.3, -11, z - 7])])
      .reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
}

/** A stadium 4.6 wide (X) from z0 to z1, its two ends half circles of 8 segments, as a prism from y0 down to y1 < y0. */
function stadium({ Manifold }: ManifoldToplevel, keep: (m: Manifold) => Manifold, z0: number, z1: number, y0: number, y1: number): Manifold {
  const r = 2.3;
  const arc = (cz: number, from: number): [number, number][] => Array.from({ length: 9 }, (_, k) => [r * Math.cos(from + (k * Math.PI) / 8), cz + r * Math.sin(from + (k * Math.PI) / 8)]);
  // (x, z) as the cross-section's (x, y); extruded along its z, which the turn about X lays along −Y.
  return keep(keep(keep(Manifold.extrude([[...arc(z1 - r, 0), ...arc(z0 + r, Math.PI)]], y0 - y1)).rotate([90, 0, 0])).translate([0, y0, 0]));
}

/**
 * `slab` with two pegs of another design at (±40, +20) (§11.1; franpoli's proportions: a 4.6 × 14.4 section passing
 * 6 mm, a lip 4.6 thick, 19.2 tall in all; the shape is our reading of those three numbers, checked against no print).
 * Each peg is a stadium 4.6 × 14.4 (z ∈ [12.8, 27.2]) from the wall to y = −16, fused 0.6 in, and behind it a
 * stadium 4.6 × 19.2 hanging 4.8 lower (z ∈ [8, 27.2]) from y = −16 to −20.6; the first reaches 0.6 into the second,
 * inside its section. One solid, 228 triangles, bbox (−50, −20.6, −30)–(50, 10, 30), volume 121 502.17 (1 502.17 past
 * the wall; the half circles are 8 segments each).
 */
export function withThirdPartyPegs(): Promise<TriMesh> {
  return meshOf((top, keep) =>
    [-40, 40]
      .flatMap((x) => [stadium(top, keep, 12.8, 27.2, -9.4, -16.6), stadium(top, keep, 8, 27.2, -16, -20.6)].map((m) => keep(m.translate([x, 0, 0]))))
      .reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
}

/**
 * `slab` with two hooks of stacked tabs at (±40, +20) (§11.1; the pastebin generator's form, unverified: no dimensioned
 * source is in the tree): an upper tab 4.6 × 6 (z ∈ [20, 26]) reaching 12 over a lower tab 4.6 × 6 (z ∈ [14, 20])
 * reaching 6. One solid, 60 triangles, bbox (−50, −22, −30)–(50, 10, 30), volume 120 993.6 (993.6 past the wall).
 */
export function withStackedTabs(): Promise<TriMesh> {
  return meshOf((top, keep) =>
    [-40, 40]
      .flatMap((x) => [boxAt(top, keep, [4.6, 12.6, 6], [x - 2.3, -22, 20]), boxAt(top, keep, [4.6, 6.6, 6], [x - 2.3, -16, 14])])
      .reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
}

/**
 * `slab` with two round pins of `diameter` (`segments` sides, 48 unless given) at (±pitch / 2, 0) on its −Y face,
 * reaching `reach` past it and fused 0.6 in: one solid, 396 triangles at 48 sides. Ø 5.8 at 25.4 is §11.1's
 * third-party pegboard form; the length is our assumption, not a measured one. With 6 sides a pin is a hexagon with
 * two corners along X: `diameter` across them, 0.866 of it across the flats, along Z.
 */
export function withRoundPins(diameter: number, pitch: number, reach = 10, segments = 48): Promise<TriMesh> {
  return meshOf((top, keep) =>
    [-pitch / 2, pitch / 2]
      .map((x) => keep(keep(keep(top.Manifold.cylinder(reach + 0.6, diameter / 2, diameter / 2, segments)).rotate([90, 0, 0])).translate([x, -9.4, 0])))
      .reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
}

/**
 * A plate 84.6 × 20 × 52 with a peg 4.6 × 12 reaching 10 at each corner of its −Y face, at (±40, ±20), fused 0.6 in.
 * Each peg is flush with two of the plate's side faces, so a side face and the pegs' faces in its plane are one polygon
 * to the mesher, and some of its triangles reach from a peg's tip to the plate's front corners, 20 mm behind the wall
 * (n = −Y, d = 10). One solid, 62 triangles, bbox (−42.3, −20, −26)–(42.3, 10, 26), volume 90 192 (2 208 past the wall).
 */
export function withCornerPegs(): Promise<TriMesh> {
  return meshOf((top, keep) =>
    ([[-40, 20], [40, 20], [-40, -20], [40, -20]] as const)
      .map(([x, z]) => boxAt(top, keep, [4.6, 10.6, 12], [x - 2.3, -20, z - 6]))
      .reduce((a, b) => keep(a.add(b)), boxAt(top, keep, [84.6, 20, 52], [-42.3, -10, -26])),
  );
}

/**
 * A profile in (z, y) extruded along X from `halfX` to −`halfX`, by hand (no manifold-3d, so the triangles are these):
 * the +X face is the triangles `face` over the profile's points, the −X face the same turned over, and each edge of
 * the profile two triangles. The vertices are the profile at x = `halfX`, then at −`halfX`. Closed whatever `face`
 * is, as long as its triangles pair up over the profile's inner edges.
 */
function extruded(profile: readonly (readonly [z: number, y: number])[], face: readonly (readonly [number, number, number])[], halfX: number): TriMesh {
  const n = profile.length;
  const positions = [halfX, -halfX].flatMap((x) => profile.flatMap(([z, y]) => [x, y, z]));
  const indices: number[] = [];
  for (const [a, b, c] of face) indices.push(a, b, c, n + a, n + c, n + b);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(i, n + i, n + j, i, n + j, j);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/**
 * A bar 12 (X) × 20 × 2 · `half` (60 unless given) with two pegs 4.6 (Z) × 12 (X) reaching 4 past its −Y face (n = −Y,
 * d = 10) at z = ±`site` (±20), each flush with both of the bar's X faces. Built by hand (`extruded`): the profile in
 * (z, y) is extruded along X, and each X face is cut into triangles that all but two meet at the middle of its front
 * edge, (0, 10), as an exporter's fan may: from each peg two triangles reach that vertex, 20 mm behind the wall, so
 * the two pegs share a vertex without touching. One closed solid, 26 vertices, 48 triangles; as given, bbox
 * (−6, −14, −30)–(6, 10, 30), volume 14 841.6 (2 × 220.8 past the wall).
 *
 * Those triangles lie inside the face only while the middle of the front edge sees each peg's far tip corner through
 * the peg's own root: `site` + 2.3 under 6 · 4.6 = 27.6. Past that they fold, as a fan over an outline that is not
 * convex does: with (100, 80) the triangle from the middle to a peg's far tip corner and its near root corner is
 * turned over, and it and the one before it lie partly over the air beside the peg, where a quarter of the way up the
 * peg their shared edge is 5.69 mm outside it. The signed areas still add up to the face, so the solid's volume is
 * right (48 441.6).
 *
 * With `from`, each X face is instead the plain fan from the profile's point `from`, as a reader fans a polygon from
 * one vertex (`io/obj.ts`): 0, 11 and 12 are the bar's front corners and the middle of its front edge, behind the
 * wall; 1 and 10 the ends of the wall's face, 2, 5, 6 and 9 the pegs' root corners, all on the wall; 3, 4, 7 and 8
 * the pegs' tip corners. Every one of the thirteen folds, and the volume is 14 841.6 for each.
 */
export function withFannedPegs(half = 30, site = 20, from?: number): TriMesh {
  // The profile, counter-clockwise seen from +X: the front's right end, down the right side, the pegs, the left side,
  // and last the middle of the front edge.
  const [near, far] = [site - 2.3, site + 2.3];
  const profile = [[half, 10], [half, -10], [far, -10], [far, -14], [near, -14], [near, -10], [-near, -10], [-near, -14], [-far, -14], [-far, -10], [-half, -10], [-half, 10], [0, 10]] as const;
  const fan = Array.from({ length: 11 }, (_, k): [number, number, number] => [from ?? 0, ((from ?? 0) + k + 1) % 13, ((from ?? 0) + k + 2) % 13]);
  return extruded(profile, from === undefined ? [[12, 0, 1], [12, 1, 2], [12, 2, 3], [12, 3, 5], [3, 4, 5], [12, 5, 6], [6, 7, 8], [12, 6, 8], [12, 8, 9], [12, 9, 10], [12, 10, 11]] : fan, 6);
}

/**
 * A bar 4.6 (X) × 20 with a peg 12 (Z) × 4.6 (X) reaching 4 past its −Y face (n = −Y, d = 10) at each end, flush with
 * both X faces and with the bar's end face, which has no vertex where it passes the wall: its edges run straight from
 * a peg's tip to the bar's front corners, 20 mm behind the wall, and are the only edges through the two outer corners
 * of the peg's section. By hand (`extruded`), each X face cut into six triangles that lie inside it.
 *
 * The end faces lean by `lean`: the front edge ends `lean` further out than the pegs' tips (further in when negative),
 * so with a lean an end face is not square to the wall, and it crosses the wall |lean| / 6 from the tip's end. The
 * tips end at z = ±(46 − lean / 16), which keeps the middles of the two sections a quarter of the way up at z = ±40.
 * One closed solid, 16 vertices, 28 triangles. As given: bbox (−2.3, −14, −46)–(2.3, 10, 46), volume 8 905.6, each peg
 * 220.8 past the wall. With a lean of −12: front 69.5 long, tips to ±46.75, volume 7 718.8, each peg 202.4 past the
 * wall (4.6 · (12 + 10) / 2 · 4). With −26: front 43.25 long, tips to ±47.625, volume 6 334.2, each peg
 * 4.6 · (12 + 23 / 3) / 2 · 4 = 180.93, 12 long at its tip and 8.75 a quarter of the way up.
 */
export function withEndPegs(lean = 0): TriMesh {
  const tip = 46 - lean / 16;
  const profile = [[tip + lean, 10], [tip, -14], [tip - 12, -14], [tip - 12, -10], [12 - tip, -10], [12 - tip, -14], [-tip, -14], [-tip - lean, 10]] as const;
  return extruded(profile, [[0, 1, 3], [1, 2, 3], [0, 3, 4], [0, 4, 7], [4, 6, 7], [4, 5, 6]], 2.3);
}

/**
 * `slab` with a hook and a plain peg on its −Y face (n = −Y, d = 10), 40 apart along Z, as three closed shells (no
 * manifold-3d). The peg is `pegBox(0, −20)`, reaching 0.6 into the slab. The hook is 4.6 thick (X) and stands on the
 * slab's face without reaching into it, so none of its vertices is behind the wall: a neck 12 long (z ∈ [14, 26])
 * reaching 6, and on it a lip 4 thick that hangs 8 past the neck (z ∈ [6, 26], reaching 10 in all). Its two L-shaped
 * X faces are each fanned from the lip's free tip corner (6, −20), as a reader fans a polygon from its first vertex
 * (`io/obj.ts`): the outline is not convex, so the second triangle of each fan is turned over and lies partly over
 * the air under the lip. A quarter of the way up, the edge it shares with the third is 2 mm outside the neck.
 * 28 vertices, 44 triangles, bbox (−50, −20, −30)–(50, 10, 30); the shells' volumes are 120 000, 585.12 and
 * 4.6 · (12 · 6 + 20 · 4) = 699.2.
 */
export function withFannedHook(): TriMesh {
  const hook = extruded([[6, -20], [6, -16], [14, -16], [14, -10], [26, -10], [26, -20]], [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]], 2.3);
  return join(shells([[[-50, -10, -30], [50, 10, 30]], pegBox(0, -20)]), hook);
}

/**
 * The mesh with one more vertex on each of its edges from a vertex at `a` to one at `b` (float32-equal), `s` of the
 * way along, and each triangle on such an edge cut in two there. The surface is the same and a closed mesh stays
 * closed. On an edge inside a flat face the new vertex is a point of the face, unless the face's triangles fold over
 * each other there: then it may lie over the air beside the face.
 */
export function withVertexOn({ positions, indices }: TriMesh, a: Vec3, b: Vec3, s: number): TriMesh {
  const at = (p: Vec3): number[] => Array.from({ length: positions.length / 3 }, (_, v) => v).filter((v) => p.every((x, k) => positions[3 * v + k] === Math.fround(x)));
  const P = [...positions];
  const I: number[] = [];
  const added = new Map<number, number>();
  const [as, bs] = [at(a), at(b)];
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t] ?? 0, indices[t + 1] ?? 0, indices[t + 2] ?? 0];
    const j = [0, 1, 2].find((k) => (as.includes(tri[k] ?? -1) && bs.includes(tri[(k + 1) % 3] ?? -1)) || (bs.includes(tri[k] ?? -1) && as.includes(tri[(k + 1) % 3] ?? -1)));
    if (j === undefined) {
      I.push(...tri);
      continue;
    }
    const [p, q, r] = [tri[j] ?? 0, tri[(j + 1) % 3] ?? 0, tri[(j + 2) % 3] ?? 0];
    const [from, to] = as.includes(p) ? [p, q] : [q, p];
    let m = added.get(from);
    if (m === undefined) {
      added.set(from, (m = P.length / 3));
      for (let k = 0; k < 3; k++) P.push((P[3 * from + k] ?? 0) + s * ((P[3 * to + k] ?? 0) - (P[3 * from + k] ?? 0)));
    }
    I.push(p, m, r, m, q, r);
  }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I) };
}

/**
 * The mesh with its flat face on the plane n·v = `d` (the triangles with all three corners on it that face `n`, none
 * of the face's turned over) cut anew as the plain fan from its vertex at `from` (float32-equal), as a reader fans a
 * polygon from one vertex (`io/obj.ts`). The face must have one outline and no hole. The other triangles keep their
 * order and come first. Across an outline that is not convex the fan folds: some of its triangles are turned over and
 * lie partly outside the face, and the signed areas still add up to it.
 */
export function refanned({ positions, indices }: TriMesh, n: Vec3, d: number, from: Vec3): TriMesh {
  const on = (v: number): boolean => Math.abs(n[0] * (positions[3 * v] ?? 0) + n[1] * (positions[3 * v + 1] ?? 0) + n[2] * (positions[3 * v + 2] ?? 0) - d) < 1e-4;
  const I: number[] = [];
  const next = new Map<number, number[]>();
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t] ?? 0, indices[t + 1] ?? 0, indices[t + 2] ?? 0];
    const [a, b, c] = tri.map((v) => [positions[3 * v] ?? 0, positions[3 * v + 1] ?? 0, positions[3 * v + 2] ?? 0]) as [number[], number[], number[]];
    const [u, w] = [[0, 1, 2].map((k) => (b[k] ?? 0) - (a[k] ?? 0)), [0, 1, 2].map((k) => (c[k] ?? 0) - (a[k] ?? 0))] as [number[], number[]];
    const facing = n[0] * ((u[1] ?? 0) * (w[2] ?? 0) - (u[2] ?? 0) * (w[1] ?? 0)) + n[1] * ((u[2] ?? 0) * (w[0] ?? 0) - (u[0] ?? 0) * (w[2] ?? 0)) + n[2] * ((u[0] ?? 0) * (w[1] ?? 0) - (u[1] ?? 0) * (w[0] ?? 0));
    if (!tri.every(on) || facing <= 0) {
      I.push(...tri);
      continue;
    }
    for (let j = 0; j < 3; j++) next.set(tri[j] ?? 0, [...(next.get(tri[j] ?? 0) ?? []), tri[(j + 1) % 3] ?? 0]);
  }
  // The outline: the face's edges that no triangle of it runs back along.
  const outline = new Map<number, number>();
  for (const [p, qs] of next) for (const q of qs) if (!next.get(q)?.includes(p)) outline.set(p, q);
  const start = [...outline.keys()].find((v) => from.every((x, k) => positions[3 * v + k] === Math.fround(x)));
  if (start === undefined) throw new Error(`no vertex of the face at ${from.join()}`);
  const loop = [start];
  for (let v = outline.get(start); v !== undefined && v !== start && loop.length <= outline.size; v = outline.get(v)) loop.push(v);
  if (loop.length !== outline.size) throw new Error('the face has more than one outline');
  for (let k = 1; k + 1 < loop.length; k++) I.push(start, loop[k] ?? 0, loop[k + 1] ?? 0);
  return { positions, indices: Uint32Array.from(I) };
}

/**
 * The mesh with every triangle cut in four at the middles of its edges (float32), `times` over: 4^`times` triangles
 * for one, the same surface, closed if the mesh was. A flat face whose triangles fold over each other gets vertices
 * on its inner edges, some of them over the air beside the face. Middles that fall on each other or on a vertex, as
 * they can where triangles fold, stay vertices of their own here; a reader that welds makes them one.
 */
export function quartered(mesh: TriMesh, times = 1): TriMesh {
  if (times < 1) return mesh;
  const { positions, indices } = mesh;
  const P = [...positions];
  const I: number[] = [];
  const middles = new Map<number, number>();
  const middle = (p: number, q: number): number => {
    const key = Math.min(p, q) * (positions.length / 3) + Math.max(p, q);
    let m = middles.get(key);
    if (m === undefined) {
      middles.set(key, (m = P.length / 3));
      for (let k = 0; k < 3; k++) P.push(Math.fround(((P[3 * p + k] ?? 0) + (P[3 * q + k] ?? 0)) / 2));
    }
    return m;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] ?? 0, indices[t + 1] ?? 0, indices[t + 2] ?? 0];
    const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
    I.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return quartered({ positions: Float32Array.from(P), indices: Uint32Array.from(I) }, times - 1);
}

/**
 * Closed boxes one after another, not unioned (no manifold-3d): each is `gridCube(1)` stretched from `lo` to `hi` and
 * then turned `turnDeg` about the Y axis through its middle. 8 vertices and 12 triangles a box, in the order given.
 * Boxes that overlap stay separate shells of one body, as in `withOldHooksShells`.
 */
export function shells(boxes: readonly (readonly [lo: Vec3, hi: Vec3, turnDeg?: number])[]): TriMesh {
  const unit = gridCube(1, 1);
  const positions = new Float32Array(boxes.length * unit.positions.length);
  const indices = new Uint32Array(boxes.length * unit.indices.length);
  for (const [k, [lo, hi, turnDeg = 0]] of boxes.entries()) {
    const [c, s] = [Math.cos(turnDeg * (Math.PI / 180)), Math.sin(turnDeg * (Math.PI / 180))];
    for (let i = 0; i < unit.positions.length; i += 3) {
      const [x, y, z] = [(unit.positions[i] ?? 0) * (hi[0] - lo[0]), (unit.positions[i + 1] ?? 0) * (hi[1] - lo[1]), (unit.positions[i + 2] ?? 0) * (hi[2] - lo[2])];
      positions.set([(lo[0] + hi[0]) / 2 + c * x + s * z, (lo[1] + hi[1]) / 2 + y, (lo[2] + hi[2]) / 2 - s * x + c * z], k * unit.positions.length + i);
    }
    indices.set(unit.indices.map((v) => v + 8 * k), k * unit.indices.length);
  }
  return { positions, indices };
}

/** A peg box for `shells` on the wall y = −10: `w` (X) × `h` (Z) centred at (x, z), from 0.6 inside the wall to
 *  `reach` past it; by default 4.6 × 12 reaching 10. */
export function pegBox(x: number, z: number, { w = 4.6, h = 12, reach = 10, turnDeg = 0 }: { w?: number; h?: number; reach?: number; turnDeg?: number } = {}): [lo: Vec3, hi: Vec3, turnDeg: number] {
  return [[x - w / 2, -10 - reach, z - h / 2], [x + w / 2, -9.4, z + h / 2], turnDeg];
}

/**
 * A plate 20 thick with `n` pegs 4.6 × 12 reaching 10 on Skadis lattice sites of its −Y face (n = −Y, d = 10), as
 * `shells`: the plate, then peg k at x = 40 · (k mod 50) + 20 · (row mod 2), z = 20 · row, row = ⌊k / 50⌋, the plate
 * reaching 20 past the sites on every side. 12 + 12n triangles, of which 10 a peg stand past the wall; up to 50 pegs
 * are one row.
 */
export function pegField(n: number): TriMesh {
  const [cols, rows] = [Math.min(n, 50), Math.ceil(n / 50)];
  const plate: [Vec3, Vec3] = [[-20, -10, -20], [40 * cols - (rows > 1 ? 0 : 20), 10, 20 * rows]];
  return shells([plate, ...Array.from({ length: n }, (_, k) => pegBox(40 * (k % 50) + 20 * (Math.floor(k / 50) % 2), 20 * Math.floor(k / 50)))]);
}

// Parts with hooks that have a lip, modelled by hand (DESIGN §8.1, §11.1): the shapes the scan was widened for after
// it was tried on parts published by others. Each reproduces one measured feature (a width on a bound, a short stem,
// a hook as wide as the slot, fine fillets, two pieces on one site, a lean that is no lip) and nothing else of any
// part. As `shells`: the plate, then each hook as a closed shell of its own standing on the plate's −Y face.

/** `slab`'s box, for `shells`. */
const SLAB_BOX: readonly [Vec3, Vec3] = [[-50, -10, -30], [50, 10, 30]];

/** One hook for `lippedHook`: X from `x0` to `x1`; the stem from `z0` up, `stem` long (Z), reaching `reach` past the
 *  wall; the lip `lip` thick (Y) at the tip, hanging `hang` below the stem. */
export interface HookShape {
  x0: number;
  x1: number;
  z0: number;
  stem: number;
  reach?: number;
  lip?: number;
  hang?: number;
  /** The lip stands `hang` above the stem instead of hanging below it. */
  rise?: boolean;
}

/**
 * One closed hook on the wall y = −10: a stem x ∈ [x0, x1], z ∈ [z0, z0 + stem] reaching `reach` (10) past the wall,
 * and at its tip a lip `lip` (4) thick hanging `hang` (8) below the stem: an L seen along X. 12 vertices, 20
 * triangles, none folded. With `hang` 0 it is a plain peg (the lip's faces have no area then). With `rise` it is the
 * same hook mirrored about the middle of its stem: the lip stands above.
 */
export function lippedHook({ x0, x1, z0, stem, reach = 10, lip = 4, hang = 8, rise = false }: HookShape): TriMesh {
  const [z1, zl, tip] = [z0 + stem, z0 - hang, -10 - reach];
  const profile: [z: number, y: number][] = [[zl, tip], [zl, tip + lip], [z0, tip + lip], [z0, -10], [z1, -10], [z1, tip]];
  const face = [[0, 1, 2], [0, 2, 5], [2, 3, 4], [2, 4, 5]] as const;
  const n = profile.length;
  const positions = (rise ? [x0, x1] : [x1, x0]).flatMap((x) => profile.flatMap(([z, y]) => [x, y, rise ? 2 * z0 + stem - z : z]));
  const indices: number[] = [];
  for (const [a, b, c] of face) indices.push(a, b, c, n + a, n + c, n + b);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(i, n + i, n + j, i, n + j, j);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/** `plate` (`slab`'s box unless given) as a shell and each of `hooks` after it, each cut `fine` times by `quartered`:
 *  12 + 20 · 4^fine triangles a hook. Not unioned. */
export function withLippedHooks(hooks: readonly HookShape[], fine = 0, plate: readonly [Vec3, Vec3] = SLAB_BOX): TriMesh {
  return hooks.reduce((mesh, hook) => join(mesh, quartered(lippedHook(hook), fine)), shells([plate]));
}

/** A hook's X faces for a hook `w` wide about `x`. */
const about = (x: number, w: number): { x0: number; x1: number } => ({ x0: x - w / 2, x1: x + w / 2 });

/** Two hooks whose X faces are at ±37.9 and ±42.1: 4.2 wide as drawn, 4.1999969 as float32 stores the difference.
 *  Stem 6.3, 14.3 long with the lip (lip 8). */
export const hooksOnTheBound = (): TriMesh => withLippedHooks([{ x0: 37.9, x1: 42.1, z0: 14, stem: 6.3 }, { x0: -42.1, x1: -37.9, z0: 14, stem: 6.3 }]);

/** Two hooks 4.5 wide at x = ±40 with a stem `stem` (4) long and a lip hanging `hang` (8): 4.5 × 4 / 12 as given. */
export const hooksShortStem = (stem = 4, hang = 8): TriMesh => withLippedHooks([-40, 40].map((x) => ({ ...about(x, 4.5), z0: 20, stem, hang })));

/** Two hooks `w` (4.99) wide at x = ±40 with a stem 7.5 and a lip hanging `hang` (8): 4.9899979 × 7.5 / 15.5 as given. */
export const hooksSlotWide = (w = 4.99, hang = 8): TriMesh => withLippedHooks([-40, 40].map((x) => ({ ...about(x, w), z0: 14, stem: 7.5, hang })));

/** Three hooks 40 apart, 4.9927, 4.9927 and 4.8911 wide, stem 7.5, lip 8: widths measured on one part published by
 *  another, of which only the third is inside the plain band. Stored 4.9926987, 4.9927001 and 4.891098. */
export const hooksMeasuredWidths = (): TriMesh => withLippedHooks(([[-40, 4.9927], [0, 4.9927], [40, 4.8911]] as const).map(([x, w]) => ({ ...about(x, w), z0: 14, stem: 7.5 })));

/**
 * `n` hooks 4.8 wide (stem 6.4, lip hanging 6) on Skadis lattice sites of a plate 200 × 20, each cut into
 * 20 · 4^`fine` triangles (20 480 at the default 5): hooks with fine fillets, by their triangle count alone. Hook k is
 * at x = 40 · (k mod 4) + 20 · (row mod 2), z = 20 · row, row = ⌊k / 4⌋.
 */
export function hooksFine(n: number, fine = 5): TriMesh {
  const sites = Array.from({ length: n }, (_, k): [number, number] => [40 * (k % 4) + 20 * (Math.floor(k / 4) % 2), 20 * Math.floor(k / 4)]);
  const rows = Math.ceil(n / 4);
  return withLippedHooks(sites.map(([x, z]) => ({ ...about(x, 4.8), z0: z, stem: 6.4, hang: 6 })), fine, [[-20, -10, -20], [180, 10, 20 * rows + 10]]);
}

/** Two lipped hooks 4.6 wide 80 apart (x = ±40, stem 6) and, on each one's lattice site, a plain peg 4.6 × 6 reaching
 *  6, 0.4 higher: four slot-like pieces on two sites. */
export const hooksDoubled = (): TriMesh =>
  withLippedHooks([
    { ...about(-40, 4.6), z0: 14, stem: 6 },
    { ...about(40, 4.6), z0: 14, stem: 6 },
    { ...about(-40, 4.6), z0: 14.4, stem: 6, reach: 6, hang: 0 },
    { ...about(40, 4.6), z0: 14.4, stem: 6, reach: 6, hang: 0 },
  ]);

/**
 * A plate 160 × 20 × 80 with a round pin of `dia` (`segments` sides) at each (x, z) of `sites` on its −Y face, leaning
 * `leanDeg` degrees towards +Z and standing `reach` past the wall: one solid by manifold, as `withRoundPins`. A lean
 * makes the silhouette longer than the section and every section the same length.
 */
export function withLeaningPins(sites: readonly (readonly [x: number, z: number])[], dia: number, leanDeg: number, reach = 12, segments = 48): Promise<TriMesh> {
  return meshOf((top, keep) =>
    sites
      .map(([x, z]) => keep(keep(keep(top.Manifold.cylinder((reach + 4) / Math.cos((leanDeg * Math.PI) / 180), dia / 2, dia / 2, segments)).rotate([90 + leanDeg, 0, 0])).translate([x, -6, z])))
      .reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([160, 20, 80], true))),
  );
}

/** The same plate with bars `w` (X) × `h` leaning `leanDeg` degrees towards +Z. */
export function withLeaningBars(sites: readonly (readonly [x: number, z: number])[], w: number, h: number, leanDeg: number, reach = 12): Promise<TriMesh> {
  return meshOf((top, keep) =>
    sites
      .map(([x, z]) => keep(keep(keep(keep(top.Manifold.cube([w, h, (reach + 4) / Math.cos((leanDeg * Math.PI) / 180)], false)).translate([-w / 2, -h / 2, 0])).rotate([90 + leanDeg, 0, 0])).translate([x, -6, z])))
      .reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube([160, 20, 80], true))),
  );
}

/** A closed prism along Z from z0 to z1 whose section (x, y) is the chain `top` (left to right, facing −Y) closed by a
 *  flat bottom at y = 10. */
function stripPrism(top: readonly (readonly [number, number])[], z0: number, z1: number): TriMesh {
  const [first, last] = [top[0] ?? [0, 0], top[top.length - 1] ?? [0, 0]];
  const section: (readonly [number, number])[] = [...top, [last[0], 10], [first[0], 10]];
  const n = section.length;
  const positions: number[] = [];
  for (const z of [z0, z1]) for (const [x, y] of section) positions.push(x, y, z);
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(i, n + i, n + j, i, n + j, j);
  }
  for (let i = 1; i + 1 < n; i++) indices.push(0, i, i + 1, n, n + i + 1, n + i);
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/** A closed ball of radius `r` about `c`, of about `tris` triangles (bands of latitude and longitude). */
function ballOf(c: Vec3, r: number, tris: number): TriMesh {
  const lat = Math.max(3, Math.round(Math.sqrt(tris / 4)));
  const lon = Math.max(3, Math.floor(tris / (2 * (lat - 1))));
  const positions: number[] = [c[0], c[1] - r, c[2]];
  for (let i = 1; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const [a, b] = [(Math.PI * i) / lat, (2 * Math.PI * j) / lon];
      positions.push(c[0] + r * Math.sin(a) * Math.cos(b), c[1] - r * Math.cos(a), c[2] + r * Math.sin(a) * Math.sin(b));
    }
  }
  positions.push(c[0], c[1] + r, c[2]);
  const indices: number[] = [];
  const at = (i: number, j: number): number => 1 + (i - 1) * lon + (j % lon);
  const last = 1 + (lat - 1) * lon;
  for (let j = 0; j < lon; j++) {
    indices.push(0, at(1, j), at(1, j + 1));
    for (let i = 1; i < lat - 1; i++) indices.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
    indices.push(last, at(lat - 1, j + 1), at(lat - 1, j));
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/**
 * A faceted back with a fine ball on it, for the scan's work bound: 12 flat strips 1.5° apart (convex towards −Y, 120
 * wide, the middle at y = −10) in two tiers along Z, the second 1 mm lower, each a closed prism, and a ball of radius 5
 * and about `tris` triangles with its centre 3 mm outside the first tier (so 2 mm of it is sunk in). Many candidate
 * walls, each with most of the ball standing on it. 94 972 triangles at the default.
 */
export function facetedWithBall(tris = 95_000): TriMesh {
  const half = (12 * 1.5 * Math.PI) / 360;
  const R = 60 / Math.sin(half);
  const chain = (drop: number): [number, number][] =>
    Array.from({ length: 13 }, (_, i) => {
      const a = -half + (2 * half * i) / 12;
      return [R * Math.sin(a), -10 + drop + R * (1 - Math.cos(a))];
    });
  return join(join(stripPrism(chain(0), 0, 60), stripPrism(chain(1), 60, 120)), ballOf([0, -13, 30], 5, tris));
}

/** Two lipped hooks 4.5 wide 40 apart, stem 6.3, at z = `z0`: the pair the three parts below hang by. */
const hookPair = (z0: number, shape: Partial<HookShape> = {}): HookShape[] => [-20, 20].map((x) => ({ ...about(x, 4.5), z0, stem: 6.3, ...shape }));

/** A shelf 100 × 80 × 40 (the box (−50, −10, −20)–(50, 70, 20)) with two lipped hooks on its 100 × 40 wall y = −10:
 *  the hooked wall is not the part's largest side. */
export const hooksOnSmallSide = (): TriMesh => withLippedHooks(hookPair(4), 0, [[-50, -10, -20], [50, 70, 20]]);

/** A bar 100 × 80 × 12 (the box (−50, −10, −6)–(50, 70, 6)) with two hooks (stem 4, lip hanging 4) on its 100 × 12
 *  wall y = −10: once the hooks are cut off, no hook of ours fits that wall. */
export const hooksOnThinSide = (): TriMesh => withLippedHooks(hookPair(-2, { stem: 4, hang: 4 }), 0, [[-50, -10, -6], [50, 70, 6]]);

/** A plate 100 × 10 × 60 (the box (−50, −10, −30)–(50, 0, 30)) with two lipped hooks on its back y = −10 and a peg
 *  6 × 25 × 6 standing on the middle of its front, as a shell of its own: before the hooks are cut off, the first side
 *  the analysis gives (the 100 × 10 edge z = 30, up +Y) takes no hook. Its 10 × 60 ends x = ±50 take three layouts
 *  standing up (Z up) and none lying down, which is how a click on one leaves it: a pick keeps the way up. With the
 *  hooks cut off the back takes three. */
export const hooksNoSeat = (): TriMesh => join(withLippedHooks(hookPair(10), 0, [[-50, -10, -30], [50, 0, 30]]), shells([[[-3, 0, -3], [3, 25, 3]]]));

/** `slab` with two lipped hooks 80 apart whose lips point opposite ways, one hanging below its stem and one standing
 *  above it: hooks that cannot hang. They are found; their lips say no way down. */
export const hooksOpposed = (): TriMesh => withLippedHooks([{ ...about(-40, 4.6), z0: 14, stem: 6.3 }, { ...about(40, 4.6), z0: 14, stem: 6.3, rise: true }]);

/** `hooksOnSmallSide` hooked upside down against its file: both lips stand above their stems (to z 18.3 on a wall to
 *  20), so the way down on the board is the file's +Z. */
export const hooksRisen = (): TriMesh => withLippedHooks(hookPair(4).map((h) => ({ ...h, rise: true })), 0, [[-50, -10, -20], [50, 70, 20]]);

/**
 * `slab` (as a shell) and a closed ridge through its −Y face as a shell of its own: a prism along Z, 20 long, with a
 * triangular section whose base (12 wide) is 5 behind the wall and whose ridge is 6 past it. 6 vertices, 8 triangles,
 * and every triangle has a vertex behind the wall: something crosses the wall, nothing stands wholly beyond it.
 */
export function withRidge(): TriMesh {
  const section: [number, number][] = [[-6, -5], [6, -5], [0, -16]];
  const positions = [10, -10].flatMap((z) => section.flatMap(([x, y]) => [x, y, z]));
  const indices = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5];
  return join(shells([SLAB_BOX]), { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) });
}

// Parts with a slot to hang by (DESIGN §8.1, §11.1): a recess of the Multiconnect slot's published profile cut into a
// plate's −Y face, its look-alikes, and plain pockets and holes. Every number is a literal here and nothing is built
// by src/systems, so what finds a slot is not tested against our own cut alone.

/** A slot's half-profile in (x, e): x from the centre line, e the depth behind the wall; from (0, 0) out along the
 *  mouth, down the side and back along the floor to (0, depth). */
export type HalfProfile = readonly (readonly [x: number, e: number])[];

/**
 * The Multiconnect slot's half-profile as published (§7.3's numbers, written out): a mouth 7.65 from the centre line
 * to 0.438 deep, a 45° undercut out to 10.15 at 2.938, and the floor at 4.15. Scaled by `across` in x and by `deep`
 * in e: (0.9) and (1.2) are the profile outside the scales a slot is made at, (1, 0.5) the profile at half depth,
 * (1.075, 1) the widest slot with its depth left as it was.
 */
export const slotHalf = (across = 1, deep = across): HalfProfile =>
  ([[0, 0], [7.65, 0], [7.65, 0.438], [10.15, 2.938], [10.15, 4.15], [0, 4.15]] as const).map(([x, e]) => [x * across, e * deep] as const);

/** A T-slot of the same mouth, floor and depth: the side steps out square at 2.938 where the published one slopes. */
export const T_SLOT_HALF: HalfProfile = [[0, 0], [7.65, 0], [7.65, 2.938], [10.15, 2.938], [10.15, 4.15], [0, 4.15]];

/** A straight channel `w` wide and `depth` deep: no undercut. 20.3 is the published slot's floor, 15.3 its mouth. */
export const channelHalf = (w: number, depth = 4.15): HalfProfile => [[0, 0], [w / 2, 0], [w / 2, depth], [0, depth]];

/** `withProfileSlot`'s choices. */
export interface ProfileSlot {
  /** From the seat (the round top's centre) down to the lower end: to its flat face, or to the centre of a ramp or of
   *  a second round end (mm). Not read when the slot is `open` or a `rail`. */
  length?: number;
  /** The channel runs out of the plate's lower edge (−Z). */
  open?: boolean;
  /** Segments per full turn of a round end, of the ramp and of a detent. */
  segments?: number;
  /** The lower end is an on-ramp: a frustum about the end's centre, as wide as the floor at the floor and 11.9 / 10.15
   *  of that at the mouth. */
  ramp?: boolean;
  /** The lower end is a second round end, the first one's mirror image. */
  round?: boolean;
  /** No round end at all: the channel runs out of the plate's upper and lower edges. */
  rail?: boolean;
  /** Detent cones standing on the floor on the centre line: 1 at the seat, 2 with a second 10 below it. */
  detents?: 0 | 1 | 2;
  /** A detent's radius at the floor; it is 1.5 tall. */
  detentR?: number;
  /** The seat, (x, z) on the plate's −Y face. */
  at?: readonly [x: number, z: number];
  /** The plate, centred: X × Y × Z. */
  plate?: Vec3;
  /** Boxes (lo, hi) unioned to the plate before the slot is cut. */
  add?: readonly (readonly [lo: Vec3, hi: Vec3])[];
  /** The plate's lower edge is a chevron: a prism under it that falls from the edge's two ends to a point under
   *  x = 0, at this angle to the edge (degrees). An `open` slot, or a `rail`, runs out past the point. 0: none. */
  point?: number;
  /** A plate this thick over the slot's mouth, standing on the wall and reaching 0.2 into it, from 3 above the slot's
   *  tip to 1 past the plate's lower edge and 3 wider than the slot's floor on each side. 0: none. */
  cover?: number;
}

/**
 * The slot's void in the part's frame: the wall at y = `yBack` facing −Y, the seat at (at[0], yBack, at[1]), the
 * channel running down −Z between the plate's edges `zLow` and `zHigh`. The mouth is carried 0.01 past the wall, so
 * no face of the cut lies on it.
 */
function slotVoid(
  { Manifold }: ManifoldToplevel,
  keep: (m: Manifold) => Manifold,
  half: HalfProfile,
  { length = 25, open = false, segments = 32, ramp = false, round = false, rail = false, detents = 0, detentR = 1.5, at = [0, 20] }: ProfileSlot,
  yBack: number,
  zLow: number,
  zHigh: number,
): Manifold {
  const mouth = 0.01;
  const depth = Math.max(...half.map(([, e]) => e));
  const R = Math.max(...half.map(([x]) => x));
  // In (x, e): up the right side from the mouth to the floor, then the left side back; counter-clockwise.
  const side = half.filter(([x]) => x > 0).map(([x, e]): [number, number] => [x, e === 0 ? -mouth : e]);
  const section: [number, number][] = [...side, ...[...side].reverse().map(([x, e]): [number, number] => [-x, e])];
  const turn: [number, number][] = [[0, -mouth], ...side, [0, depth]];
  // About the seat: x across, y = e, z along the slot.
  const z1 = rail ? zHigh - at[1] + 1 : 0;
  const z0 = rail || open ? zLow - at[1] - 1 : -length;
  let cut = keep(keep(Manifold.extrude([section], z1 - z0)).translate([0, 0, z0]));
  // revolve: (X, Y) → (X cos θ, X sin θ, Y), θ ∈ [0°, 180°]; then (X, Y, Z) → (−X, Z, Y), a rotation: the axis is the
  // depth through the seat and the half turn lies at z ≥ 0.
  const end = (): Manifold => keep(keep(Manifold.revolve([turn], segments, 180)).transform([-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1]));
  if (!rail) cut = keep(cut.add(end()));
  if (!rail && !open && round) cut = keep(cut.add(keep(keep(end().rotate([0, 180, 0])).translate([0, 0, -length]))));
  if (!rail && !open && ramp) {
    // A cylinder along Z turned to run along +y from the mouth (the wider end) to the floor.
    const grow = (R * (11.9 / 10.15) - R) / depth;
    const frustum = keep(Manifold.cylinder(depth + mouth, R + grow * (depth + mouth), R, segments));
    cut = keep(cut.add(keep(keep(frustum.rotate([-90, 0, 0])).translate([0, -mouth, -length]))));
  }
  for (let k = 0; k < detents; k++) {
    // A cone 1.5 tall on the floor, its base carried 0.5 under the floor at the same slope, its tip towards the mouth.
    const cone = keep(Manifold.cylinder(2, (detentR * 2) / 1.5, 0, segments));
    cut = keep(cut.subtract(keep(keep(cone.rotate([90, 0, 0])).translate([0, depth + 0.5, -10 * k]))));
  }
  return keep(cut.translate([at[0], yBack, at[1]]));
}

/**
 * A plate 60 × 8 × 80 (centred, unless `plate` is given) with one slot of the half-profile `half` cut into its −Y
 * face (the wall n = −Y, d = plate[1] / 2): the profile extruded from the seat `at` (0, 20) down −Z for `length` (25)
 * and, above the seat, the half-profile revolved a half turn of `segments` (32) a full turn, the round top. The lower
 * end is flat as given; `open` runs the channel out of the plate's lower edge, `round` closes it with a second round
 * end and `ramp` with an on-ramp, each centred `length` below the seat; `rail` has no round end and runs out of both
 * edges. With `point` the plate's lower edge is a chevron, and an open slot runs out of its point. With `slotHalf()`
 * it is a slot as another maker would cut it; with the other profiles it is a look-alike.
 *
 * The on-ramp (a frustum of radius 11.9 at the mouth and 10.15 at the floor) is a reading of the published
 * generator's numbers that was not checked against it. The detents are cones of radius `detentR` (1.5; one published
 * version has 1.0) and height 1.5 left standing on the floor on the centre line, at the seat and 10 below it: their
 * place is unverified too. One solid by manifold.
 */
export function withProfileSlot(half: HalfProfile, shape: ProfileSlot = {}): Promise<TriMesh> {
  const { plate = [60, 8, 80], add = [], cover = 0, at = [0, 20], point = 0 } = shape;
  const [yBack, zLow, zHigh] = [-plate[1] / 2, -plate[2] / 2, plate[2] / 2];
  // How far the chevron's point lies under the plate's lower edge.
  const tip = point > 0 ? (plate[0] / 2) * Math.tan((point * Math.PI) / 180) : 0;
  return meshOf((top, keep) => {
    let body = add.map(([lo, hi]) => boxAt(top, keep, [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], lo)).reduce((a, b) => keep(a.add(b)), keep(top.Manifold.cube(plate, true)));
    if (tip > 0) {
      // In (x, z), from 1 inside the plate; extruded along +Z and turned so that it runs along −Y from the plate's +Y face.
      const under: [number, number][] = [[-plate[0] / 2, zLow + 1], [-plate[0] / 2, zLow], [0, zLow - tip], [plate[0] / 2, zLow], [plate[0] / 2, zLow + 1]];
      body = keep(body.add(keep(keep(top.Manifold.extrude([under], plate[1])).rotate([90, 0, 0])).translate([0, plate[1] / 2, 0])));
    }
    const cut = keep(body.subtract(slotVoid(top, keep, half, shape, yBack, zLow - tip, zHigh)));
    if (cover <= 0) return cut;
    const R = Math.max(...half.map(([x]) => x));
    return keep(cut.add(boxAt(top, keep, [2 * R + 6, cover + 0.2, at[1] + R + 3 - (zLow - 1)], [at[0] - R - 3, yBack - cover, zLow - 1])));
  });
}

/** A slot of the published profile, open to the lower edge, in a plate 23 × 8 × 40: the floor (730 mm²) is larger
 *  than what the slot leaves of the face it is cut into (400 mm²). */
export const slotFloorHeavier = (): Promise<TriMesh> => withProfileSlot(slotHalf(), { open: true, at: [0, 8], plate: [23, 8, 40] });

/** A closed slot of the published profile with a peg 4.6 × 12 standing 10 past the slot's wall at (20, −20), fused 0.6 in. */
export const slotWithPeg = (): Promise<TriMesh> => withProfileSlot(slotHalf(), { add: [[[17.7, -14, -26], [22.3, -3.4, -14]]] });

/** A closed slot of the published profile under a flange 60 × 6 along the wall's top edge (z ∈ [34, 40]) that reaches
 *  8 past the wall, fused 0.6 in. */
export const slotWithFlange = (): Promise<TriMesh> => withProfileSlot(slotHalf(), { add: [[[-30, -12, 34], [30, -3.4, 40]]] });

/**
 * A slot of the published profile, open to the lower edge, in the face of a boss 30 × 60 (y = −4) on a body with two
 * larger faces the same way round: a step 60 × 60 at y = −1 (x ∈ [−80, −20]) and the body's own face at y = 2, 70 × 60
 * of it bare. The slot's wall is the outermost of the three and the smallest: 1 800 mm² less the mouth.
 */
export const slotWallThird = (): Promise<TriMesh> =>
  withProfileSlot(slotHalf(), { open: true, at: [0, 10], plate: [30, 8, 60], add: [[[-80, 2, -30], [80, 14, 30]], [[-80, -1, -30], [-20, 14, 30]]] });

/**
 * `withProfileSlot(slotHalf(), shape)` with a wall that is flat only to tolerance, after `withOldHooksRough`'s way:
 * the part is made by manifold with a flat wall, and then every vertex on the wall's plane (the plate's four corners
 * there and the vertices of the mouth's rim) is moved along Y by hand, by `rough` · cos(πx / 30) · cos(πz / 20): the
 * corners of the default plate by −`rough` (0.03), the rim by up to ±`rough`. Each moved vertex stays in its other
 * faces' planes (the plate's sides and the mouth's sides run along Y), so the solid stays closed and the slot's sides
 * and floor are as they were; only the wall's triangles lean, and the rim follows them.
 */
export async function withProfileSlotRough(rough = 0.03, shape: ProfileSlot = {}): Promise<TriMesh> {
  const { positions, indices } = await withProfileSlot(slotHalf(), shape);
  const yBack = -(shape.plate?.[1] ?? 8) / 2;
  const out = Float32Array.from(positions);
  for (let i = 0; i < out.length; i += 3) {
    if (Math.abs((out[i + 1] ?? 0) - yBack) > 1e-4) continue;
    out[i + 1] = yBack + rough * Math.cos((Math.PI * (out[i] ?? 0)) / 30) * Math.cos((Math.PI * (out[i + 2] ?? 0)) / 20);
  }
  return { positions: out, indices };
}

/**
 * `slab` with a box pocket `w` (X) × `h` (Z) centred at each (x, z) of `sites` cut `depth` into its −Y face; by default
 * a pocket 4.6 × 12, 6 deep: `withPegsAt`'s peg as a hole. One solid of 12 + 16 triangles per site while no two
 * pockets touch and none reaches the slab's edge; volume 120 000 − w · h · depth per site.
 */
export function withPocketsAt(sites: readonly (readonly [x: number, z: number])[], { w = 4.6, h = 12, depth = 6 }: { w?: number; h?: number; depth?: number } = {}): Promise<TriMesh> {
  return meshOf((top, keep) =>
    sites.map(([x, z]) => boxAt(top, keep, [w, depth + 0.6, h], [x - w / 2, -10.6, z - h / 2])).reduce((a, b) => keep(a.subtract(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
}

/**
 * `slab` with a round hole of `dia` (`segments` sides, 48 unless given) through it along Y at each (x, z) of `sites`:
 * a screw hole, or a board's own hole. One solid while no two holes touch and none reaches the slab's edge.
 */
export function withThroughHoles(sites: readonly (readonly [x: number, z: number])[], dia: number, segments = 48): Promise<TriMesh> {
  return meshOf((top, keep) =>
    sites
      .map(([x, z]) => keep(keep(keep(top.Manifold.cylinder(22, dia / 2, dia / 2, segments, true)).rotate([90, 0, 0])).translate([x, 0, z])))
      .reduce((a, b) => keep(a.subtract(b)), keep(top.Manifold.cube([100, 20, 60], true))),
  );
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

/**
 * A binary STL's bytes with every normal and vertex turned by R (rows): the 84-byte head as it is, 50 bytes a triangle,
 * float32 in and float32 out. For a file whose bytes are at hand and whose mesh is not (a committed part in a browser
 * journey).
 */
export function stlTurned(bytes: Uint8Array, R: readonly (readonly number[])[]): Uint8Array {
  const out = bytes.slice();
  const view = new DataView(out.buffer);
  const n = view.getUint32(80, true);
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 4; k++) {
      const at = 84 + 50 * t + 12 * k;
      const p = [view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true)];
      for (let c = 0; c < 3; c++) view.setFloat32(at + 4 * c, R[c]![0]! * p[0]! + R[c]![1]! * p[1]! + R[c]![2]! * p[2]!, true);
    }
  }
  return out;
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
  return bigStl(await bigMesh(n), 'skadify big(n)');
}

/**
 * `bigMesh(n − 48)` and four pegs 4.6 × 12 on the plate's back (y = −4) at (±40, ±40) reaching 10 past it, each a
 * closed 12-triangle box 0.6 into the plate, concatenated and not unioned (surface.test's `binWithPegs`, refined): a
 * part of `n` triangles with old connectors, as a binary STL. It reads as one body of five shells. At 752 its list
 * has four surfaces (the bin's bottom, the hooked back, the bin's two sides).
 */
export async function bigWithPegs(n: number): Promise<Uint8Array> {
  let mesh = await bigMesh(n - 48);
  for (const [x, z] of [[-40, 40], [40, 40], [-40, -40], [40, -40]] as const) mesh = join(mesh, await meshOf((top, keep) => boxAt(top, keep, [4.6, 10.6, 12], [x - 2.3, -14, z - 6])));
  return bigStl(mesh, 'skadify bigWithPegs(n)');
}

/** A mesh as a binary STL, written straight into its 84 + 50n bytes. */
function bigStl({ positions, indices }: TriMesh, header: string): Uint8Array {
  const n = indices.length / 3;
  const bytes = new Uint8Array(84 + 50 * n);
  bytes.set(new TextEncoder().encode(header));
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

/** [by hand] `slab` with one lipped hook `w` (4.6) wide about x = 0 on its −Y face: z0 0, stem 6.3, the rest `lippedHook`'s. */
export function hookAlone(shape: Partial<HookShape> & { w?: number } = {}): TriMesh {
  const { w = 4.6, ...rest } = shape;
  return withLippedHooks([{ x0: -w / 2, x1: w / 2, z0: 0, stem: 6.3, ...rest }]);
}

/** [by hand] `slab` with one such hook, 4.6 wide, about each x of `xs` (none: the bare slab); `shape(k)` changes the k-th. */
export function hooksApart(xs: readonly number[], shape: (k: number) => Partial<HookShape> = () => ({})): TriMesh {
  return withLippedHooks(xs.map((x, k) => ({ x0: x - 2.3, x1: x + 2.3, z0: 0, stem: 6.3, ...shape(k) })));
}

/** [by hand] One lipped hook 4.6 wide, stem 6.3, turned `deg` about the wall's normal through (x, 0), the middle of its
 *  stem: a shell on y = −10. */
function hookTurned(x: number, deg: number): TriMesh {
  const h = lippedHook({ x0: -2.3, x1: 2.3, z0: -3.15, stem: 6.3 });
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const positions = Float32Array.from(h.positions);
  for (let i = 0; i < positions.length; i += 3) {
    const [px, pz] = [h.positions[i] as number, h.positions[i + 2] as number];
    positions[i] = x + c * px - s * pz;
    positions[i + 2] = s * px + c * pz;
  }
  return { positions, indices: h.indices };
}

/** [by hand] `slab` with two lipped hooks 33 apart on −Y, 4.6 wide, stem 6.3, the second turned `deg` about the wall's normal. */
export function hooksTurned(deg: number): TriMesh {
  return join(join(shells([SLAB_BOX]), hookTurned(-16.5, 0)), hookTurned(16.5, deg));
}

/** [by hand] A look-alike: `slab` with a row of three prongs on −Y, 5.0 wide, 30 apart, reaching 15, their tips rising 5:
 *  a key rack's, no connector. */
export function prongRow(): TriMesh {
  return withLippedHooks([-30, 0, 30].map((x) => ({ x0: x - 2.5, x1: x + 2.5, z0: 0, stem: 5, reach: 15, lip: 3, hang: 5, rise: true })));
}

/** [by hand] A back in two coplanar regions: two feet 42 × 20 × 60, 16 apart, on a bar behind them (y ∈ [10, 20]), with
 *  one lipped hook 4.6 wide, stem 6.3, on each foot's −Y face, 33 apart: a spread pair that fits one board. */
export function hooksOnTwoFeet(): TriMesh {
  const feet = shells([[[-50, -10, -30], [-8, 10, 30]], [[8, -10, -30], [50, 10, 30]], [[-50, 10, -30], [50, 20, 30]]]);
  return [-16.5, 16.5].reduce((mesh, x) => join(mesh, lippedHook({ x0: x - 2.3, x1: x + 2.3, z0: 0, stem: 6.3 })), feet);
}

/** [by hand] `withOldHooksRough`'s slab without its connectors, its −Y wall rough by ± 0.1 (one level of 138 mm² to the
 *  scan, and a click on it marks no surface), with one lipped hook 4.6 wide on that wall and two plain pegs 4.6 × 12,
 *  40 apart, on its +X face, their long sides along Y so that their own −Y faces are the lighter level. 230 triangles. */
export function hookOnRoughWall(): TriMesh {
  const hook = lippedHook({ x0: -2.3, x1: 2.3, z0: 0, stem: 6.3 });
  return join(join(withOldHooksRough(0.1, []), hook), shells([[[49.4, -6, 17.7], [60, 6, 22.3]], [[49.4, -6, -22.3], [60, 6, -17.7]]]));
}

/** [by hand] skadify's own hook and tab by their measures and nothing of `src/systems`: `hooksApart([-20])` with the
 *  hook reaching 9.8 on its stem of 6.3 (lip 4.5 thick, hanging 5), unless `hook` says otherwise, and one plain piece
 *  beside it: `w` (4.1) wide, `h` (5.8) long and reaching `reach` (4.5) about (`x`, `z`), (20, 3.15) unless given: one
 *  lattice step across from the hook, level with its section. */
export function hookAndRib(rib: { w?: number; x?: number; z?: number; h?: number; reach?: number } = {}, hook: Partial<HookShape> = {}): TriMesh {
  const { w = 4.1, x = 20, z = 3.15, h = 5.8, reach = 4.5 } = rib;
  return join(hooksApart([-20], () => ({ reach: 9.8, lip: 4.5, hang: 5, ...hook })), shells([pegBox(x, z, { w, h, reach })]));
}

/** [by hand] `slab` with plain pieces on its −Y face, each `w` (4.6) wide about (x, z), `shape.h` (12) long and
 *  reaching `shape.reach` (10): no hook. */
export function ribsAt(at: readonly (readonly [x: number, z: number, w?: number])[], shape: { h?: number; reach?: number } = {}): TriMesh {
  return shells([SLAB_BOX, ...at.map(([x, z, w]) => pegBox(x, z, { ...shape, ...(w === undefined ? {} : { w }) }))]);
}
