// The board behind the part (DESIGN §9.5): a slab at front ≤ y_W ≤ front + T in the mount frame with its holes on both faces
// (the board's own openings where the system gives them, owner decision 43: Multiboard's octagons and small holes,
// openGrid's squares), and
// the chosen layout's used slots ringed in a dark neutral on both faces (orange is for added parts only: fable-review change 10). Main computes what to draw from the systems registry (app/board.ts:
// the system's hole size and lattice, at the chosen layout's offset) and injects it; this module draws only.
import {
  BoxGeometry,
  FrontSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  Shape,
  ShapeGeometry,
} from 'three';
import type { BoardSpec } from '../app/board';
import type { BoardOpening } from '../systems/types';

export const BOARD_COLOR = 0xf1efe8; // §9.10 viewer: board
const SLOT_COLOR = 0x3a3f45;
/** The ring of a used hole: a dark neutral, darker than the holes, never the connector orange (change 10). */
export const USED_HOLE_COLOR = 0x15181b;

/** A stadium of w × h centred on the origin, in the shape's (x, y). */
function slotShape(w: number, h: number): Shape {
  const r = w / 2;
  const half = Math.max(0, h / 2 - r);
  const s = new Shape();
  s.moveTo(-r, -half);
  s.lineTo(-r, half);
  s.absarc(0, half, r, Math.PI, 0, true);
  s.lineTo(r, -half);
  s.absarc(0, -half, r, 0, Math.PI, true);
  return s;
}

/** A regular octagon `size` across flats, flats along the axes, centred on the origin. */
function octagonShape(size: number): Shape {
  const r = size / 2;
  const c = r * Math.tan(Math.PI / 8);
  const pts: [number, number][] = [[-c, -r], [c, -r], [r, -c], [r, c], [c, r], [-c, r], [-r, c], [-r, -c]];
  const s = new Shape();
  pts.forEach(([x, y], k) => (k === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  s.closePath();
  return s;
}

/** A square of side `size` with corners of radius `round`, centred on the origin. */
function squareShape(size: number, round: number): Shape {
  const h = size / 2;
  const r = Math.min(Math.max(round, 0), h);
  const s = new Shape();
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.absarc(h - r, -h + r, r, -Math.PI / 2, 0, false);
  s.lineTo(h, h - r);
  s.absarc(h - r, h - r, r, 0, Math.PI / 2, false);
  s.lineTo(-h + r, h);
  s.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-h, -h + r);
  s.absarc(-h + r, -h + r, r, Math.PI, (3 * Math.PI) / 2, false);
  return s;
}

/** A circle of diameter `d`. */
function circleShape(d: number): Shape {
  const s = new Shape();
  s.absarc(0, 0, d / 2, 0, 2 * Math.PI, false);
  return s;
}

/** The ring drawn round a used slot: the hole's shape RING mm wider and taller, minus the hole. */
export const RING = 3.2;

/** The hole as drawn, `grow` mm wider and taller: the board's opening where there is one, else the stadium. */
function holeShape(holeW: number, holeH: number, opening: BoardOpening | null, grow = 0): Shape {
  if (opening?.shape === 'octagon') return octagonShape(opening.size + grow);
  if (opening?.shape === 'square') return squareShape(opening.size + grow, (opening.round ?? 0) + grow / 2);
  return slotShape(holeW + grow, holeH + grow);
}

function ringShape(holeW: number, holeH: number, opening: BoardOpening | null): Shape {
  const s = holeShape(holeW, holeH, opening, RING);
  s.holes.push(holeShape(holeW, holeH, opening));
  return s;
}

/**
 * Instances of one slot shape at (x, z) pairs at y_W = y, facing −Y_W (the board's front) or +Y_W (its back). Each
 * face is drawn from its own side only, so the far face's decals do not show through the translucent slab.
 */
function slots(shape: Shape, material: MeshBasicMaterial, at: Float32Array, y: number, facing: -1 | 1): InstancedMesh {
  const geometry = new ShapeGeometry(shape, 6);
  // The shape's (x, y) becomes (x_W, ±z_W), its normal −Y_W or +Y_W; every shape here is symmetric in z.
  geometry.rotateX((-facing * Math.PI) / 2);
  const mesh = new InstancedMesh(geometry, material, at.length / 2);
  const m = new Matrix4();
  for (let k = 0; k < at.length / 2; k++) mesh.setMatrixAt(k, m.makeTranslation(at[2 * k] ?? 0, y, at[2 * k + 1] ?? 0));
  return mesh;
}

/** The (x, z) pairs of `holes` that are not (within 1 µm) one of `used`. */
function unused(holes: Float32Array, used: Float32Array): Float32Array {
  const out: number[] = [];
  for (let k = 0; k < holes.length; k += 2) {
    const [x, z] = [holes[k] ?? 0, holes[k + 1] ?? 0];
    let hit = false;
    for (let u = 0; u < used.length && !hit; u += 2) hit = Math.abs((used[u] ?? 0) - x) < 1e-3 && Math.abs((used[u + 1] ?? 0) - z) < 1e-3;
    if (!hit) out.push(x, z);
  }
  return Float32Array.from(out);
}

export class BoardLayer {
  /** Holes drawn; 0 without a board. */
  slots = 0;
  /** Used slots drawn; 0 without a layout. */
  used = 0;
  /** The opening's small holes drawn (Multiboard's); 0 without them. */
  small = 0;
  /** The spec drawn: the same object again rebuilds nothing. */
  spec: BoardSpec | null = null;
  private group: Group | null = null;
  private readonly parent: Object3D;
  // 0.35: the part and its tinted back show through it from behind (§9.5, MVP2); it writes no depth.
  private readonly slab = new MeshStandardMaterial({ color: BOARD_COLOR, transparent: true, opacity: 0.35, depthWrite: false, roughness: 0.9, metalness: 0 });
  private readonly hole = new MeshBasicMaterial({ color: SLOT_COLOR, side: FrontSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  private readonly lit = new MeshBasicMaterial({ color: USED_HOLE_COLOR, side: FrontSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  constructor(parent: Object3D) {
    this.parent = parent;
  }

  get shown(): boolean {
    return this.group !== null;
  }

  /** Draws `spec`; null clears. The same object as the one drawn changes nothing. */
  set(spec: BoardSpec | null): void {
    if (spec === this.spec) return;
    this.clear();
    this.spec = spec;
    if (!spec) return;
    const group = new Group();
    group.matrixAutoUpdate = false;
    group.matrix.fromArray(spec.T_MW);
    const { rect: r, thickness: T, front: f } = spec;
    const slab = new Mesh(new BoxGeometry(r.x1 - r.x0, T, r.z1 - r.z0), this.slab);
    slab.position.set((r.x0 + r.x1) / 2, f + T / 2, (r.z0 + r.z1) / 2);
    group.add(slab);
    const opening = spec.opening ?? null;
    const shape = holeShape(spec.holeW, spec.holeH, opening);
    if (spec.holes.length > 0) {
      // The front face's holes, all of them; the back face's without the used ones, whose dark decal would cover a
      // tab ending inside the board (its ring says where it is).
      group.add(slots(shape, this.hole, spec.holes, f - 0.05, -1));
      const free = unused(spec.holes, spec.used);
      if (free.length > 0) group.add(slots(shape, this.hole, free, f + T + 0.05, 1));
      this.slots = spec.holes.length / 2;
    }
    if (spec.small.length > 0 && opening?.small) {
      // Never a connector's: on both faces, all of them.
      const dot = circleShape(opening.small);
      group.add(slots(dot, this.hole, spec.small, f - 0.05, -1), slots(dot, this.hole, spec.small, f + T + 0.05, 1));
      this.small = spec.small.length / 2;
    }
    if (spec.used.length > 0) {
      const ring = ringShape(spec.holeW, spec.holeH, opening);
      group.add(slots(ring, this.lit, spec.used, f - 0.1, -1), slots(ring, this.lit, spec.used, f + T + 0.1, 1));
      this.used = spec.used.length / 2;
    }
    this.parent.add(group);
    this.group = group;
  }

  dispose(): void {
    this.clear();
    this.slab.dispose();
    this.hole.dispose();
    this.lit.dispose();
  }

  private clear(): void {
    if (!this.group) return;
    this.parent.remove(this.group);
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
      // Releases the instance matrices' GPU buffer as well.
      if (o instanceof InstancedMesh) o.dispose();
    });
    this.group = null;
    this.spec = null;
    this.slots = 0;
    this.used = 0;
    this.small = 0;
  }
}
