// The virtual fit harness (DESIGN §7.1 "Install paths", §11.2): a modelled board with true obround slots, and the
// swept install-path test, the substitute for physical prints. Not a test file: skadis.fit.test.ts and L5's coupon
// tests import it.
import type { Manifold } from 'manifold-3d';
import { stadium } from '../../../src/systems/profile';
import type { Vec2 } from '../../../src/geom/types';
import type { InstallPose, ManifoldApi } from '../../../src/systems/types';

/** Segments per full turn of a slot's round ends: inscribed, so the modelled hole is smaller than the true one by a
 *  sagitta of 2.5·(1 − cos 0.25°) ≈ 2.4e-5 mm, and a piece that clears it clears the true slot. */
export const SLOT_SEGMENTS = 720;
/** §11.2: clean below this intersection volume (mm³), retained above RETAINED. */
export const CLEAN = 1e-3;
export const RETAINED = 0.1;

/**
 * A square of board, x, z ∈ [−half, half], y ∈ [0, boardT], with one slot centred on each site (x, z) of `sites`,
 * by default only S's origin.
 */
export function skadisBoard(
  m: ManifoldApi,
  o: { boardT: number; slotW: number; slotH: number; half?: number; sites?: readonly Vec2[] },
): Manifold {
  const half = o.half ?? 20;
  const plate = m.Manifold.cube([2 * half, o.boardT, 2 * half]).translate([-half, 0, -half]);
  const section = stadium(m, o.slotW, o.slotH, SLOT_SEGMENTS);
  const along = section.extrude(o.boardT + 2);
  // The stadium is in (X, Y) = (x, z), symmetric in X, extruded along Z: (X, Y, Z) → (x = −X, y = Z − 1, z = Y), a
  // rotation (determinant +1).
  const slot = along.transform([-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, -1, 0, 1]);
  const slots = (o.sites ?? [[0, 0]]).map(([x, z]) => slot.translate([x, 0, z]));
  const cut = m.Manifold.union(slots);
  try {
    return plate.subtract(cut);
  } finally {
    for (const h of [section, along, slot, ...slots, cut]) h.delete();
    plate.delete();
  }
}

/** `piece` moved to `pose`; only untilted poses (no v1 connector tilts). */
export function posed(piece: Manifold, pose: InstallPose): Manifold {
  if (pose.tiltDeg !== 0) throw new Error('fit harness: tilted install poses are not supported');
  return piece.translate([0, pose.dy, pose.dz]);
}

/** The volume of a ∩ b. */
export function interference(a: Manifold, b: Manifold): number {
  const both = a.intersect(b);
  try {
    return both.volume();
  } finally {
    both.delete();
  }
}

/** The worst interference of `pieces` with `board` along `path`, `samples` steps per segment, both ends included. */
export function sweep(pieces: Manifold[], board: Manifold, path: InstallPose[], samples = 40): { worst: number; segment: number; step: number } {
  let worst = { worst: 0, segment: 0, step: 0 };
  for (let s = 0; s + 1 < path.length; s++) {
    const a = path[s] as InstallPose;
    const b = path[s + 1] as InstallPose;
    for (let k = s === 0 ? 0 : 1; k <= samples; k++) {
      const f = k / samples;
      const pose: InstallPose = {
        dy: a.dy + (b.dy - a.dy) * f,
        dz: a.dz + (b.dz - a.dz) * f,
        tiltDeg: a.tiltDeg + (b.tiltDeg - a.tiltDeg) * f,
        pivot: a.pivot,
      };
      for (const piece of pieces) {
        const moved = posed(piece, pose);
        try {
          const v = interference(moved, board);
          if (v > worst.worst) worst = { worst: v, segment: s, step: k };
        } finally {
          moved.delete();
        }
      }
    }
  }
  return worst;
}

/**
 * Multiconnect's snap head (§7.3), MS 2.1's `connectorStandardPath` (b) in (r, e), e from the board front toward the
 * part: a 7.5 mm stem for 0.5 mm, the 45° flare to r 10 at e 3, flat to the crown at e 4.
 */
export const SNAP_HEAD: readonly Vec2[] = [
  [0, 0],
  [7.5, 0],
  [7.5, 0.5],
  [10, 3],
  [10, 4],
  [0, 4],
];

/**
 * A square of Multiconnect board, x, z ∈ [−half, half], y ∈ [front, front + 6.8], with a snap head on each site (x, z)
 * of `sites` (by default S's origin), its crown at y = front − 4. The heads are circumscribed polygons (each true
 * radius r becomes r / cos(π / SLOT_SEGMENTS)), so a slot that clears them clears the true round head. Kinematic only:
 * the heads are rigid, where a printed snap flexes a little.
 */
export function multiconnectBoard(m: ManifoldApi, o: { front: number; half?: number; sites?: readonly Vec2[] }): Manifold {
  const half = o.half ?? 30;
  const plate = m.Manifold.cube([2 * half, 6.8, 2 * half]).translate([-half, o.front, -half]);
  const grow = 1 / Math.cos(Math.PI / SLOT_SEGMENTS);
  // (X, Y) = (r, y), the stem carried 1 mm into the board, counter-clockwise for the positive fill rule.
  const profile = SNAP_HEAD.map(([r, e]): [number, number] => [r * grow, e === 0 ? o.front + 1 : o.front - e]).reverse();
  const cs = new m.CrossSection([profile]);
  const turned = cs.revolve(SLOT_SEGMENTS, 360);
  // revolve: (X, Y) → (X cos θ, X sin θ, Y); then (X, Y, Z) → (x = X, y = Z, z = −Y), a rotation: the axis is W's y.
  const head = turned.transform([1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1]);
  const heads = (o.sites ?? [[0, 0]]).map(([x, z]) => head.translate([x, 0, z]));
  try {
    return m.Manifold.union([plate, ...heads]);
  } finally {
    for (const h of [cs, turned, head, ...heads]) h.delete();
    plate.delete();
  }
}
