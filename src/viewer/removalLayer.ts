// What "Remove them" would take off the part (DESIGN §8.2, §9.10): build.removal's solid, already in the model frame
// M, drawn translucent in the viewer's red. The mesh's own arrays are drawn; nothing is copied. Orange is for added
// parts and stays theirs.
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, type Object3D } from 'three';
import type { TriMesh } from '../geom/types';
import { ATTENTION_COLOR } from './sizeLayer';

/** How much of the red covers the part's grey under it. */
export const REMOVAL_OPACITY = 0.55;

export class RemovalLayer {
  /** Triangles of the solid shown; 0 without one. */
  triangles = 0;
  /** The solid shown: the same object again changes nothing. */
  shown: TriMesh | null = null;
  private mesh: Mesh | null = null;
  private readonly parent: Object3D;
  // The solid's outer faces are the part's own faces: the offset toward the camera keeps the two from fighting. Its cap
  // lies inside the part and is hidden by the part's surface. Nothing is written to the depth buffer.
  private readonly material = new MeshBasicMaterial({
    color: ATTENTION_COLOR,
    transparent: true,
    opacity: REMOVAL_OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });

  constructor(parent: Object3D) {
    this.parent = parent;
  }

  /**
   * Draws `solid`; null clears. `through`: the part is drawn by its proxy (above 2 M triangles), which can lie up to a
   * proxy cell off the exact solid, so the solid is drawn with the depth test off and the proxy cannot hide it; the
   * red then shows through the part as well.
   */
  set(solid: TriMesh | null, through = false): void {
    if (solid === this.shown && through === !this.material.depthTest) return;
    this.clear();
    this.shown = solid;
    this.material.depthTest = !through;
    if (!solid || solid.indices.length === 0) return;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(solid.positions, 3));
    geometry.setIndex(new BufferAttribute(solid.indices, 1));
    this.mesh = new Mesh(geometry, this.material);
    // After the model, with which it blends.
    this.mesh.renderOrder = 2;
    this.parent.add(this.mesh);
    this.triangles = solid.indices.length / 3;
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
