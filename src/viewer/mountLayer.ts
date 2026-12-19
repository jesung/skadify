// What Side and Hangs show on the part (B2; combined spec §4, §5): each candidate side outlined, never filled, the
// selected and the pointed-at one thick, a thin outline for the face a click would choose, and an up arrow beside the
// part. The outlines are built from the model's full mesh, never its proxy, whose vertices lie up to a cell off it
// (TODO, L3b's proxy note).
import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, type Object3D } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { MountContext, TriMesh, Vec3 } from '../geom/types';

export const BACK_COLOR = 0x2fb8a6; // §9.10 viewer: the side against the board; never the connector orange
const HOVER_COLOR = 0x55cdbd; // the accent's hover
const ARROW_COLOR = 0x2fb8a6;
/** The guided flow's tint on the side against the board: light, so the part's own shape still reads through it. */
export const FILL_OPACITY = 0.22;
/** Outline widths in CSS pixels: a candidate, and the selected or pointed-at one. */
export const OUTLINE_PX = { thin: 2, thick: 5 } as const;
/** The outline is lifted off its face by this, mm along the side's normal, so it does not fight the face for depth. */
const LIFT = 0.05;

/**
 * The outline of a set of the mesh's triangles: the edges that belong to exactly one of them, as segment end points
 * (x, y, z per point, two points per edge), each moved by `lift`. Edges are matched by vertex index: the loader welds.
 */
export function boundaryEdges({ positions: P, indices: I }: Pick<TriMesh, 'positions' | 'indices'>, tris: Uint32Array, lift: Vec3 = [0, 0, 0]): Float32Array {
  const V = P.length / 3;
  const count = new Map<number, number>();
  for (let k = 0; k < tris.length; k++) {
    const t = tris[k] ?? 0;
    for (let e = 0; e < 3; e++) {
      const a = I[3 * t + e] ?? 0;
      const b = I[3 * t + ((e + 1) % 3)] ?? 0;
      const key = Math.min(a, b) * V + Math.max(a, b);
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  const out: number[] = [];
  for (const [key, n] of count) {
    if (n !== 1) continue;
    const b = key % V;
    const a = (key - b) / V;
    for (const q of [a, b]) out.push((P[3 * q] ?? 0) + lift[0], (P[3 * q + 1] ?? 0) + lift[1], (P[3 * q + 2] ?? 0) + lift[2]);
  }
  return Float32Array.from(out);
}

/** A side to outline: its contact triangles (full-mesh ids) and its outward normal. */
export interface SideTris {
  tris: Uint32Array;
  n: Vec3;
}

/**
 * The candidate sides' outlines and the hover's (B2): fat lines (three's LineSegments2), depth-tested, so a side
 * turned away is hidden by the part. `set` builds the outlines; `mark` only says which are thick.
 */
export class OutlineLayer {
  /** Sides outlined; 0 without any. */
  sides = 0;
  /** The contact triangles of the side marked selected; 0 without one. */
  selectedTris = 0;
  /** The contact triangles of the hover's side; 0 without one. */
  hoverTris = 0;
  /** The indices marked thick, for tests: the selected and the pointed-at side. */
  thick: number[] = [];
  /** One entry per side given to `set`, by its index there; `line` is null for a side with no edge to draw. */
  private lines: { line: LineSegments2 | null; tris: number }[] = [];
  private hover: LineSegments2 | null = null;
  private readonly parent: Object3D;
  private readonly thin: LineMaterial;
  private readonly bold: LineMaterial;
  private readonly light: LineMaterial;

  constructor(parent: Object3D) {
    this.parent = parent;
    // three sets a fat line's resolution from the renderer's viewport, in CSS pixels: so is `linewidth`.
    const material = (color: number, px: number): LineMaterial =>
      new LineMaterial({ color, linewidth: px, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.thin = material(BACK_COLOR, OUTLINE_PX.thin);
    this.bold = material(BACK_COLOR, OUTLINE_PX.thick);
    this.light = material(HOVER_COLOR, OUTLINE_PX.thin);
  }

  private lineOf(source: Pick<TriMesh, 'positions' | 'indices'>, { tris, n }: SideTris, material: LineMaterial): LineSegments2 | null {
    const edges = boundaryEdges(source, tris, [n[0] * LIFT, n[1] * LIFT, n[2] * LIFT]);
    if (edges.length === 0) return null;
    const line = new LineSegments2(new LineSegmentsGeometry().setPositions(edges), material);
    // After the model, so the lifted outline is drawn over the model's own face.
    line.renderOrder = 2;
    return line;
  }

  /** Outlines `sides` of `source`; null or none clears. Nothing is marked until `mark`. */
  set(source: Pick<TriMesh, 'positions' | 'indices'> | null, sides: readonly SideTris[]): void {
    this.clearSides();
    if (!source) return;
    for (const side of sides) {
      // A side without an edge keeps its place, so `mark`'s indices stay those of `sides`.
      const line = this.lineOf(source, side, this.thin);
      if (line) this.parent.add(line);
      this.lines.push({ line, tris: side.tris.length });
    }
    this.sides = this.lines.filter(({ line }) => line !== null).length;
  }

  /** Draws sides `selected` and `focused` thick (−1 for none) and the others thin. */
  mark(selected: number, focused: number): void {
    this.thick = [];
    this.lines.forEach(({ line }, i) => {
      if (!line) return;
      const thick = i === selected || i === focused;
      line.material = thick ? this.bold : this.thin;
      // A thick outline over a thin one where two sides share an edge.
      line.renderOrder = thick ? 3 : 2;
      if (thick) this.thick.push(i);
    });
    this.selectedTris = this.lines[selected]?.tris ?? 0;
  }

  /** The side a click would choose; null clears. */
  setHover(source: Pick<TriMesh, 'positions' | 'indices'> | null, side: SideTris | null): void {
    if (this.hover) {
      this.parent.remove(this.hover);
      this.hover.geometry.dispose();
      this.hover = null;
    }
    this.hoverTris = 0;
    if (!source || !side) return;
    this.hover = this.lineOf(source, side, this.light);
    if (!this.hover) return;
    this.hover.renderOrder = 4;
    this.parent.add(this.hover);
    this.hoverTris = side.tris.length;
  }

  dispose(): void {
    this.clearSides();
    this.setHover(null, null);
    this.thin.dispose();
    this.bold.dispose();
    this.light.dispose();
  }

  private clearSides(): void {
    for (const { line } of this.lines) {
      if (!line) continue;
      this.parent.remove(line);
      line.geometry.dispose();
    }
    this.lines = [];
    this.sides = 0;
    this.selectedTris = 0;
    this.thick = [];
  }
}

/**
 * Where the up arrow stands in W: right of the silhouette, centred in z, halfway into the part's depth. At least 10 mm
 * long, but never longer than the part is wide or tall (B1: a part of a few mm gets an arrow of its own size).
 */
export function arrowOf({ silhouette: s, size }: Pick<MountContext, 'silhouette' | 'size'>): { base: Vec3; length: number } {
  const [x1, z0, z1] = [s.x0 + s.w * s.cell, s.z0, s.z0 + s.h * s.cell];
  const length = Math.max(0.4 * (z1 - z0), Math.min(10, Math.max(s.w * s.cell, z1 - z0)));
  return { base: [x1 + 0.1 * Math.max(s.w * s.cell, z1 - z0), -size.depth / 2, (z0 + z1) / 2 - length / 2], length };
}

/** The up arrow, a gravity cue: a shaft and a head along +Z_W. */
export class ArrowLayer {
  private group: Group | null = null;
  private readonly parent: Object3D;
  private readonly material = new MeshBasicMaterial({ color: ARROW_COLOR });

  constructor(parent: Object3D) {
    this.parent = parent;
  }

  /** The arrow's two ends in M, for the view's fit; empty without one. */
  ends(mount: MountContext | null): Vec3[] {
    if (!mount) return [];
    const { base, length } = arrowOf(mount);
    const T = mount.frame.T_MW;
    const toM = ([x, y, z]: Vec3): Vec3 => [
      (T[0] ?? 0) * x + (T[4] ?? 0) * y + (T[8] ?? 0) * z + (T[12] ?? 0),
      (T[1] ?? 0) * x + (T[5] ?? 0) * y + (T[9] ?? 0) * z + (T[13] ?? 0),
      (T[2] ?? 0) * x + (T[6] ?? 0) * y + (T[10] ?? 0) * z + (T[14] ?? 0),
    ];
    return [toM(base), toM([base[0], base[1], base[2] + length])];
  }

  set(mount: MountContext | null): void {
    this.clear();
    if (!mount) return;
    const { base, length } = arrowOf(mount);
    const group = new Group();
    group.matrixAutoUpdate = false;
    group.matrix.fromArray(mount.frame.T_MW);
    const [shaftL, headL] = [0.7 * length, 0.3 * length];
    // Three's cylinder and cone stand along +Y: turned to +Z.
    const shaft = new CylinderGeometry(0.05 * length, 0.05 * length, shaftL, 12).rotateX(Math.PI / 2);
    const head = new ConeGeometry(0.14 * length, headL, 16).rotateX(Math.PI / 2);
    const a = new Mesh(shaft, this.material);
    a.position.set(base[0], base[1], base[2] + shaftL / 2);
    const b = new Mesh(head, this.material);
    b.position.set(base[0], base[1], base[2] + shaftL + headL / 2);
    group.add(a, b);
    this.parent.add(group);
    this.group = group;
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }

  private clear(): void {
    if (!this.group) return;
    this.parent.remove(this.group);
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
    this.group = null;
  }
}

/**
 * The side against the board, filled (the guided flow; owner, 2026-12-18: "I don't understand why we removed the
 * highlighting"): the side's contact triangles in the back's colour, drawn through the part, so the side shows as a
 * teal tint from in front of the board, where the part itself hides it.
 */
export class FillLayer {
  /** Triangles drawn; 0 when none. */
  count = 0;
  private mesh: Mesh | null = null;
  private readonly material = new MeshBasicMaterial({ color: BACK_COLOR, side: DoubleSide, transparent: true, opacity: FILL_OPACITY, depthWrite: false, depthTest: false });

  constructor(private readonly parent: Object3D) {}

  set(source: Pick<TriMesh, 'positions' | 'indices'> | null, tris: Uint32Array | null): void {
    this.clear();
    if (!source || !tris || tris.length === 0) return;
    const { positions: P, indices: I } = source;
    const out = new Float32Array(9 * tris.length);
    for (let k = 0; k < tris.length; k++) {
      const t = tris[k] ?? 0;
      for (let j = 0; j < 3; j++) {
        const q = 3 * (I[3 * t + j] ?? 0);
        out.set([P[q] ?? 0, P[q + 1] ?? 0, P[q + 2] ?? 0], 9 * k + 3 * j);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(out, 3));
    this.mesh = new Mesh(geometry, this.material);
    this.mesh.renderOrder = 3;
    this.parent.add(this.mesh);
    this.count = tris.length;
  }

  private clear(): void {
    if (!this.mesh) return;
    this.parent.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh = null;
    this.count = 0;
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }
}
