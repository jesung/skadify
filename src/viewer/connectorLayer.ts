// The chosen layout's connectors on the part (DESIGN §9.2 F): build.preview's mesh, already in the model frame M,
// drawn in the connector orange (§9.10). The mesh's own arrays are drawn; nothing is copied.
import { BufferAttribute, BufferGeometry, EdgesGeometry, Mesh, DoubleSide, MeshBasicMaterial, MeshStandardMaterial, type Material, type Object3D } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { TriMesh, Vec3 } from '../geom/types';

export const CONNECTOR_COLOR = 0xff8a3d; // §9.10 viewer: connectors

export class ConnectorLayer {
  /** Triangles of the preview shown; 0 without one. */
  triangles = 0;
  /** The preview shown: the same object again changes nothing. */
  shown: { id: string; mesh: TriMesh } | null = null;
  private mesh: Mesh | null = null;
  private readonly parent: Object3D;
  // A little of its own colour as emission: the faces turned from the camera's lights stay orange, not brown, so a
  // connector reads against the board's dark holes from behind (§9.2 F).
  private readonly material = new MeshStandardMaterial({
    color: CONNECTOR_COLOR,
    emissive: CONNECTOR_COLOR,
    emissiveIntensity: 0.3,
    flatShading: true,
    roughness: 0.6,
    metalness: 0,
  });

  constructor(parent: Object3D) {
    this.parent = parent;
  }

  /**
   * B3b's edit view: the connectors over the part at full orange (fable-review change 10), not hidden behind it and
   * not pale through the board. They are drawn last, on a cleared depth buffer, so they hide each other as solids do.
   */
  private onTop = false;

  setOnTop(on: boolean): void {
    if (on === this.onTop) return;
    this.onTop = on;
    // Transparent only to be sorted after the board's slab; the opacity stays 1.
    this.material.transparent = on;
    this.material.needsUpdate = true;
    this.applyOnTop();
  }

  private applyOnTop(): void {
    if (!this.mesh) return;
    this.mesh.renderOrder = this.onTop ? 100 : 0;
    this.mesh.onBeforeRender = this.onTop ? (renderer) => renderer.clearDepth() : () => {};
  }

  /** The corners of the drawn preview's box, in M; none without one. */
  corners(): Vec3[] {
    const box = this.mesh?.geometry.boundingBox;
    if (!box) return [];
    const { min, max } = box;
    const out: Vec3[] = [];
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) out.push([x, y, z]);
    return out;
  }

  /** Draws `preview`; null clears. */
  set(preview: { id: string; mesh: TriMesh } | null): void {
    if (preview === this.shown) return;
    this.clear();
    this.shown = preview;
    if (!preview || preview.mesh.indices.length === 0) return;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(preview.mesh.positions, 3));
    geometry.setIndex(new BufferAttribute(preview.mesh.indices, 1));
    geometry.computeBoundingBox();
    this.mesh = new Mesh(geometry, this.material);
    this.applyOnTop();
    this.parent.add(this.mesh);
    this.triangles = preview.mesh.indices.length / 3;
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }

  private clear(): void {
    this.shown = null;
    this.triangles = 0;
    if (!this.mesh) return;
    this.parent.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh = null;
  }
}

/** The dashes of an example connector, mm along the line, and its width in CSS pixels. */
export const EXAMPLE_DASH = { dash: 2.4, gap: 1.2, px: 4 } as const;
/** How much of the connector orange an example connector's body shows: light, so the part reads through it. */
export const EXAMPLE_FILL = 0.4;
/**
 * A connector smaller than `below` mm across, seen from the front of the board (a Skadis hook: its own edges would be
 * a few pixels of noise), is drawn with a dashed frame `pad` mm around it, filled at `fill`, so it is plain where the
 * part holds on. A larger one (a slot board's backing plate) is plain by its own dashed edges.
 */
/** The guided flow's example: the bodies' opacity, and the dashes' width in CSS px. */
export const EXAMPLE_QUIET = { fill: 0.6, px: 2 } as const;
export const EXAMPLE_FRAME = { below: 40, pad: 6, fill: 0.3 } as const;
/** Faces meeting at more than this many degrees give an example connector an edge line. */
const EDGE_DEG = 35;

/** The view the frames face: the back's normal and the up, unit vectors in M. */
export interface ExampleFacing {
  n: Vec3;
  u: Vec3;
}

/** The triangles of `mesh` by connected piece (vertices at one place are one vertex): each piece's triangle indices. */
export function pieces(mesh: TriMesh): number[][] {
  const { positions, indices } = mesh;
  const parent = new Int32Array(positions.length / 3).map((_, i) => i);
  const find = (a: number): number => {
    let r = a;
    while (parent[r] !== r) r = parent[r] ?? r;
    while (parent[a] !== r) [a, parent[a]] = [parent[a] ?? r, r];
    return r;
  };
  const join = (a: number, b: number): void => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent[ra] = rb;
  };
  // A mesh may repeat a vertex per triangle: vertices within a micron are joined first.
  const at = new Map<string, number>();
  for (let v = 0; v < parent.length; v++) {
    const key = `${Math.round((positions[3 * v] ?? 0) * 1e3)},${Math.round((positions[3 * v + 1] ?? 0) * 1e3)},${Math.round((positions[3 * v + 2] ?? 0) * 1e3)}`;
    const first = at.get(key);
    if (first === undefined) at.set(key, v);
    else join(v, first);
  }
  for (let t = 0; t < indices.length; t += 3) {
    join(indices[t] ?? 0, indices[t + 1] ?? 0);
    join(indices[t] ?? 0, indices[t + 2] ?? 0);
  }
  const byRoot = new Map<number, number[]>();
  for (let t = 0; t < indices.length / 3; t++) {
    const root = find(indices[3 * t] ?? 0);
    const list = byRoot.get(root);
    if (list) list.push(t);
    else byRoot.set(root, [t]);
  }
  return [...byRoot.values()];
}

/**
 * Hangs' example connectors (B2; combined spec §5): build.preview's mesh drawn as a light translucent body, in the
 * connector orange, over everything (no depth test), so the part never hides it from the front of the board. A slot
 * board's backing plate has its edges dashed and bold; a small connector (a Skadis hook) a dashed, lightly filled
 * frame around it, facing the front, so it is a plain orange mark at the part's top edge. Dashed says "example only"
 * (the legend).
 */
export class ExampleLayer {
  /** Triangles of the preview drawn; 0 without one. */
  triangles = 0;
  /** Small connectors drawn with a frame around them. */
  frames = 0;
  /** The preview shown: the same object again changes nothing. */
  shown: { id: string; mesh: TriMesh } | null = null;
  private drawn: Array<Mesh | LineSegments2> = [];
  private box: { min: Vec3; max: Vec3 } | null = null;
  private readonly parent: Object3D;
  private readonly material: LineMaterial;
  // Unlit, so the body is the same orange from every side; front faces only, so it is laid over the part once.
  private readonly fillMaterial = new MeshBasicMaterial({ color: CONNECTOR_COLOR, transparent: true, opacity: EXAMPLE_FILL, depthTest: false, depthWrite: false });
  private readonly frameMaterial = new MeshBasicMaterial({ color: CONNECTOR_COLOR, transparent: true, opacity: EXAMPLE_FRAME.fill, depthTest: false, depthWrite: false, side: DoubleSide });

  /**
   * `quiet` (the guided flow; owner, 2026-12-18: "all of the yellow highlighting ... makes it hard to see what's actually
   * going on"): a small connector is its own body and nothing round it, and a large piece's dashes are thin.
   */
  constructor(parent: Object3D, private readonly quiet = false) {
    this.parent = parent;
    if (quiet) this.fillMaterial.opacity = EXAMPLE_QUIET.fill;
    this.material = new LineMaterial({
      color: CONNECTOR_COLOR,
      // CSS pixels: three sets a fat line's resolution from the renderer's viewport.
      linewidth: quiet ? EXAMPLE_QUIET.px : EXAMPLE_DASH.px,
      dashed: true,
      dashSize: EXAMPLE_DASH.dash,
      gapSize: EXAMPLE_DASH.gap,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });
  }

  /** The corners of the drawn example's box (the connectors' own, without frames), in M; none without one. */
  corners(): Vec3[] {
    if (!this.box) return [];
    const { min, max } = this.box;
    const out: Vec3[] = [];
    for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push([x, y, z]);
    return out;
  }

  /** The centre of the drawn example's box, in M; null without one. */
  centre(): Vec3 | null {
    if (!this.box) return null;
    const { min, max } = this.box;
    return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  }

  /** Draws `preview`; null clears. `facing`: the front of the board, for the frames of small connectors (none without it). */
  set(preview: { id: string; mesh: TriMesh } | null, facing: ExampleFacing | null = null): void {
    if (preview === this.shown) return;
    this.clear();
    this.shown = preview;
    if (!preview || preview.mesh.indices.length === 0) return;
    const { positions, indices } = preview.mesh;
    const solid = new BufferGeometry();
    solid.setAttribute('position', new BufferAttribute(positions, 3));
    solid.setIndex(new BufferAttribute(indices, 1));
    solid.computeBoundingBox();
    const bb = solid.boundingBox;
    if (bb) this.box = { min: [bb.min.x, bb.min.y, bb.min.z], max: [bb.max.x, bb.max.y, bb.max.z] };

    // The line's segments (the large pieces' edges, the small pieces' frames), and the frames' own fill.
    const segments: number[] = [];
    const frameTris: number[] = [];
    const large: number[] = [];
    const x: Vec3 | null = facing ? cross3(facing.n, facing.u) : null;
    for (const tris of facing && x ? pieces(preview.mesh) : [[...Array(indices.length / 3).keys()]]) {
      // The piece's extent across (x), up (u) and off the board (n), as seen from the front.
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      if (facing && x) {
        for (const t of tris) {
          for (let c = 0; c < 3; c++) {
            const v = 3 * (indices[3 * t + c] ?? 0);
            const p: Vec3 = [positions[v] ?? 0, positions[v + 1] ?? 0, positions[v + 2] ?? 0];
            [x, facing.u, facing.n].forEach((axis, k) => {
              const d = p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2];
              lo[k] = Math.min(lo[k] ?? d, d);
              hi[k] = Math.max(hi[k] ?? d, d);
            });
          }
        }
      }
      const small = facing !== null && x !== null && Math.max((hi[0] ?? 0) - (lo[0] ?? 0), (hi[1] ?? 0) - (lo[1] ?? 0)) < EXAMPLE_FRAME.below;
      if (!small || !facing || !x) {
        for (const t of tris) large.push(indices[3 * t] ?? 0, indices[3 * t + 1] ?? 0, indices[3 * t + 2] ?? 0);
        continue;
      }
      if (this.quiet) continue;
      const { pad } = EXAMPLE_FRAME;
      const mid = ((lo[2] ?? 0) + (hi[2] ?? 0)) / 2;
      const corner = (a: number, b: number): Vec3 => [0, 1, 2].map((k) => a * (x[k] ?? 0) + b * (facing.u[k] ?? 0) + mid * (facing.n[k] ?? 0)) as Vec3;
      const [a0, a1, b0, b1] = [(lo[0] ?? 0) - pad, (hi[0] ?? 0) + pad, (lo[1] ?? 0) - pad, (hi[1] ?? 0) + pad];
      const ring = [corner(a0, b0), corner(a1, b0), corner(a1, b1), corner(a0, b1)] as const;
      ring.forEach((p, i) => segments.push(...p, ...(ring[(i + 1) % 4] ?? p)));
      frameTris.push(...ring[0], ...ring[1], ...ring[2], ...ring[0], ...ring[2], ...ring[3]);
      this.frames++;
    }
    if (large.length > 0) {
      const part = new BufferGeometry();
      part.setAttribute('position', new BufferAttribute(positions, 3));
      part.setIndex(large);
      const edges = new EdgesGeometry(part, EDGE_DEG);
      segments.push(...(edges.getAttribute('position').array as Float32Array));
      edges.dispose();
      part.dispose();
    }

    // The frames' fill, the connectors' bodies, then the dashed lines: all after the part and the board.
    if (frameTris.length > 0) {
      const frames = new BufferGeometry();
      frames.setAttribute('position', new BufferAttribute(Float32Array.from(frameTris), 3));
      this.add(new Mesh(frames, this.frameMaterial), 8);
    }
    this.add(new Mesh(solid, this.fillMaterial), 9);
    if (segments.length > 0) {
      const line = new LineSegments2(new LineSegmentsGeometry().setPositions(segments), this.material);
      // The dashes run along each segment's length.
      line.computeLineDistances();
      this.add(line, 10);
    }
    this.triangles = indices.length / 3;
  }

  dispose(): void {
    this.clear();
    for (const material of [this.material, this.fillMaterial, this.frameMaterial] as Material[]) material.dispose();
  }

  private add(object: Mesh | LineSegments2, renderOrder: number): void {
    object.renderOrder = renderOrder;
    this.drawn.push(object);
    this.parent.add(object);
  }

  private clear(): void {
    this.shown = null;
    this.triangles = 0;
    this.frames = 0;
    this.box = null;
    for (const object of this.drawn) {
      this.parent.remove(object);
      object.geometry.dispose();
    }
    this.drawn = [];
  }
}

const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
