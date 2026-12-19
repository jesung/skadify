// What the view shows while Model asks "Is this the real size?" (B1; combined spec §3): the part at its true size, a
// speck against the board, ringed in the legend's "Needs a look" red hatch so it can be found, and a dashed outline of
// the size it would be if the file was made in inches. Neutral and red only: orange is for added parts.
import {
  BoxGeometry,
  DataTexture,
  DoubleSide,
  EdgesGeometry,
  Group,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  type Object3D,
  RepeatWrapping,
  RingGeometry,
  Vector3,
} from 'three';

type Vec3 = [number, number, number];

/** The hatch's red: the light theme's --danger, the legend's "Needs a look". */
export const ATTENTION_COLOR = 0xb3361c;
/** The dashed outline: the board holes' dark neutral. */
const OUTLINE_COLOR = 0x3a3f45;
/** mm per inch. */
const INCH = 25.4;

/** The ring's inner and outer radius, mm, for a part whose box has half-diagonal `r`: clear of the part, never hairline. */
export function ringOf(r: number): { inner: number; outer: number } {
  const inner = Math.max(1.6 * r, 4);
  return { inner, outer: inner + Math.max(0.6 * inner, 3) };
}

/**
 * The box the part would fill if its numbers were inches: `bbox` scaled 25.4× about the point where it meets the
 * board (the middle of its face toward `n`), so it stands on the board where the speck does.
 */
export function inchBox(bbox: { min: Vec3; max: Vec3 }, n: Vec3): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [0, 0, 0];
  const max: Vec3 = [0, 0, 0];
  const half = [0, 1, 2].map((k) => ((bbox.max[k] ?? 0) - (bbox.min[k] ?? 0)) / 2);
  const reach = half.reduce((sum, h, k) => sum + Math.abs(n[k] ?? 0) * h, 0);
  for (let k = 0; k < 3; k++) {
    const a = ((bbox.min[k] ?? 0) + (bbox.max[k] ?? 0)) / 2 + (n[k] ?? 0) * reach;
    min[k] = a + ((bbox.min[k] ?? 0) - a) * INCH;
    max[k] = a + ((bbox.max[k] ?? 0) - a) * INCH;
  }
  return { min, max };
}

/** The hatch's ground: the legend's light surface, so the red reads as red over a dark hole as well. */
const GROUND_COLOR = 0xfbfbf7;

/** Diagonal stripes, half red and half light, as the legend's swatch: 8 × 8 texels, repeated. */
function hatch(): DataTexture {
  const N = 8;
  const data = new Uint8Array(4 * N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const on = (x + y) % N < N / 2;
      const c = on ? ATTENTION_COLOR : GROUND_COLOR;
      data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], 4 * (y * N + x));
    }
  }
  const texture = new DataTexture(data, N, N);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export class SizeLayer {
  /** The ring is drawn. */
  shown = false;
  /** The dashed inch outline is drawn. */
  outlined = false;
  private group: Group | null = null;
  private readonly parent: Object3D;
  private readonly texture = hatch();
  // Over everything, depth ignored: the ring is a mark on the view, found whatever stands in front of the speck.
  private readonly ring = new MeshBasicMaterial({ map: this.texture, side: DoubleSide, depthTest: false, depthWrite: false });
  private readonly edge = new MeshBasicMaterial({ color: ATTENTION_COLOR, side: DoubleSide, depthTest: false, depthWrite: false });
  private readonly dash = new LineDashedMaterial({ color: OUTLINE_COLOR, dashSize: 5, gapSize: 3.5 });

  constructor(parent: Object3D) {
    this.parent = parent;
  }

  /**
   * Rings the box `bbox` (M), the ring facing `facing`; `toward`, where given, is the direction from the part to the
   * board, and adds the inch outline standing on it. Null clears.
   */
  set(part: { bbox: { min: Vec3; max: Vec3 }; facing: Vec3; toward: Vec3 | null } | null): void {
    this.clear();
    if (!part) return;
    const { min, max } = part.bbox;
    const centre = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const { inner, outer } = ringOf(Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
    const group = new Group();
    const turn = new Group();
    turn.position.copy(centre);
    turn.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...part.facing).normalize());
    // The ring's uv spans its outer square once: about two stripes across the band.
    const stripes = (2 * outer) / ((outer - inner) / 2);
    this.texture.repeat.set(stripes, stripes);
    const band = new Mesh(new RingGeometry(inner, outer, 48), this.ring);
    const line = 0.12 * (outer - inner);
    const rims = [new Mesh(new RingGeometry(inner - line, inner, 48), this.edge), new Mesh(new RingGeometry(outer, outer + line, 48), this.edge)];
    for (const m of [band, ...rims]) m.renderOrder = 3;
    turn.add(band, ...rims);
    group.add(turn);
    if (part.toward) {
      const box = inchBox(part.bbox, part.toward);
      const edges = new EdgesGeometry(new BoxGeometry(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]));
      const lines = new LineSegments(edges, this.dash);
      lines.computeLineDistances();
      lines.position.set((box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2);
      group.add(lines);
      this.outlined = true;
    }
    this.parent.add(group);
    this.group = group;
    this.shown = true;
  }

  dispose(): void {
    this.clear();
    this.texture.dispose();
    this.ring.dispose();
    this.edge.dispose();
    this.dash.dispose();
  }

  private clear(): void {
    this.shown = false;
    this.outlined = false;
    if (!this.group) return;
    this.parent.remove(this.group);
    this.group.traverse((o) => {
      if (o instanceof Mesh || o instanceof LineSegments) o.geometry.dispose();
    });
    this.group = null;
  }
}
