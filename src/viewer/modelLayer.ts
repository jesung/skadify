// The model mesh in the 3D view (DESIGN §9.10). It draws from the store's own arrays: no copy
// on the main thread.
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import type { Body, ModelData, Proxy } from '../geom/types';

export const MODEL_COLOR = 0xb9c0c7; // §9.10 viewer: model

type BodyGroup = { start: number; count: number; materialIndex: 0 | 1 };

/**
 * Groups covering every triangle drawn, in order: runs of bodies with the same `included` merged; material
 * 0 included, 1 excluded. `start` and `count` are in indices (3 per triangle). With `ranges` (a proxy's), body
 * i's triangles are ranges[i]; a body with none drawn makes no group.
 */
export function bodyGroups(bodies: readonly Body[], ranges: Proxy['ranges'] | null = null): BodyGroup[] {
  const groups: BodyGroup[] = [];
  for (const [i, body] of bodies.entries()) {
    const { triStart, triCount } = ranges?.[i] ?? body;
    if (triCount === 0) continue;
    const materialIndex = body.included ? 0 : 1;
    const last = groups[groups.length - 1];
    if (last && last.materialIndex === materialIndex) last.count += 3 * triCount;
    else groups.push({ start: 3 * triStart, count: 3 * triCount, materialIndex });
  }
  return groups;
}

export class ModelLayer {
  /** Triangles the model mesh submitted since the viewer last set this to 0. */
  drawnTriangles = 0;
  private live = 0;
  private mesh: Mesh | null = null;
  private readonly parent: Object3D;
  // The materials last the layer's life. DoubleSide: a body may be open (not solid).
  private readonly material = new MeshStandardMaterial({
    color: MODEL_COLOR,
    flatShading: true,
    roughness: 0.7,
    metalness: 0,
    side: DoubleSide,
  });
  /** A body the user left out (§9.2 C): the same colour, faint. */
  private readonly excluded = new MeshStandardMaterial({
    color: MODEL_COLOR,
    flatShading: true,
    roughness: 0.7,
    metalness: 0,
    side: DoubleSide,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
    // Otherwise three draws a transparent DoubleSide material in two passes, back faces then front.
    forceSinglePass: true,
  });
  private excludedCount = 0;
  /** The drawn proxy's ranges; null when the mesh itself is drawn. */
  private ranges: Proxy['ranges'] | null = null;

  constructor(parent: Object3D) {
    this.parent = parent;
  }

  /** Triangles in the excluded groups; 0 without a model. */
  get excludedTriangles(): number {
    return this.excludedCount;
  }

  /** Geometries this layer created whose `dispose` event has not fired. */
  get liveGeometries(): number {
    return this.live;
  }

  set(model: ModelData | null): void {
    this.clear();
    if (!model) return;
    // Over PROXY_ABOVE triangles the model's proxy is drawn in place of its mesh (§6.3).
    const drawn = model.proxy ?? model.mesh;
    this.ranges = model.proxy?.ranges ?? null;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(drawn.positions, 3));
    geometry.setIndex(new BufferAttribute(drawn.indices, 1));
    this.live++;
    geometry.addEventListener('dispose', () => this.live--);
    const mesh = new Mesh(geometry, [this.material, this.excluded]);
    // three calls these around this mesh's own draw calls, so the increase is its triangles, and
    // only when it was drawn: a count of the model alone, whatever else the scene holds.
    let before = 0;
    mesh.onBeforeRender = (renderer) => {
      before = renderer.info.render.triangles;
    };
    mesh.onAfterRender = (renderer) => {
      this.drawnTriangles += renderer.info.render.triangles - before;
    };
    this.parent.add(mesh);
    this.mesh = mesh;
    this.setIncluded(model.bodies);
  }

  /** Redraws which bodies are included: new groups on the same geometry, nothing uploaded. */
  setIncluded(bodies: readonly Body[]): void {
    const geometry = this.mesh?.geometry;
    if (!geometry) return;
    geometry.clearGroups();
    // A material array draws only its groups, so every triangle is in one.
    const groups = bodyGroups(bodies, this.ranges);
    for (const g of groups) geometry.addGroup(g.start, g.count, g.materialIndex);
    this.excludedCount = groups.reduce((sum, g) => sum + (g.materialIndex === 1 ? g.count / 3 : 0), 0);
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
    this.excluded.dispose();
  }

  /** Removes the mesh and frees its GPU buffers; the store still owns the arrays. */
  private clear(): void {
    if (!this.mesh) return;
    this.parent.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh = null;
    this.ranges = null;
    this.excludedCount = 0;
  }
}
