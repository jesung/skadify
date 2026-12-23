import { BufferGeometry, DoubleSide, FrontSide, Group, InstancedMesh, Matrix4, Mesh, type MeshBasicMaterial, MeshStandardMaterial, type Object3D } from 'three';
import type { BoardSpec } from '../../src/app/board';
import { BoardLayer } from '../../src/viewer/boardLayer';
import { CONNECTOR_COLOR, ConnectorLayer } from '../../src/viewer/connectorLayer';
import { seatedInUsed } from '../../src/viewer/seat';
import { describe, expect, it } from 'vitest';
import type { Body, Vec3 } from '../../src/geom/types';
import { loadModel } from '../../src/io/load';
import { frameOf } from '../../src/analysis/mountFrame';
import { arrowOn, boardOn, exampleOn, fitView, MARK_FLAT_DEG, marksOn, markView, MODEL_VIEW, modelViewOn, outlinesOn, SIZE_VIEW_RADIUS, sizeFrame, sizeView, smallOn, viewOf, type ViewStep } from '../../src/viewer/Viewer';
import { REMOVAL_OPACITY, RemovalLayer } from '../../src/viewer/removalLayer';
import { arrowOf } from '../../src/viewer/mountLayer';
import { ATTENTION_COLOR, inchBox, ringOf } from '../../src/viewer/sizeLayer';
import { bodyGroups, MODEL_COLOR, ModelLayer } from '../../src/viewer/modelLayer';
import { binaryStl, binOnPlate, objFile, slab, TWO_BODIES, twoBodies } from '../fixtures/gen';

const tick = async (): Promise<void> => {};
const slabModel = await loadModel(binaryStl(await slab()), 'slab.stl', tick);
const binModel = await loadModel(objFile(await binOnPlate()), 'binOnPlate.obj', tick);
const twoModel = await loadModel(objFile(await twoBodies(), TWO_BODIES), 'twoBodies.obj', tick);

const SLAB_BOX = { min: [-50, -10, -30] as Vec3, max: [50, 10, 30] as Vec3 };
const rad = (deg: number): number => (deg * Math.PI) / 180;
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (v: Vec3): number => Math.hypot(...v);
const unit = (v: Vec3): Vec3 => v.map((x) => x / length(v)) as Vec3;

describe('viewer/viewOf (§5, §9.4)', () => {
  it('+Z_M up before a frame; with one, Z_W up and the iso view taken in W, from in front of the board', () => {
    expect(viewOf(null)).toBe(MODEL_VIEW);
    // Back −Y, up +Z: x_W = −X_M, so (−1, −1, 0.8) in W is (1, 1, 0.8) in M, on the part's side of the board.
    const slab = viewOf(frameOf({ n: [0, -1, 0], d: 10 }, [0, 0, 1], [0, -10, 0]));
    expect(slab.up).toEqual([0, 0, 1]);
    expect(slab.from.map((x) => x + 0)).toEqual([1, 1, 0.8]);
    // A bed-face back (−Z) with up +Y: seen from above the bed, not from below it.
    const bed = viewOf(frameOf({ n: [0, 0, -1], d: 0 }, [0, 1, 0], [0, 0, 0]));
    expect(bed.up).toEqual([0, 1, 0]);
    expect(bed.from.map((x) => x + 0)).toEqual([-1, 0.8, 1]);
    const fit = fitView(SLAB_BOX, 35, 1.6, bed.from);
    unit(sub(fit.position, fit.target)).forEach((x, i) => expect(x).toBeCloseTo(unit([-1, 0.8, 1])[i] ?? NaN, 12));
  });
});

describe('the size question\'s view (B1; combined spec §3)', () => {
  const SPECK = { min: [-2, -0.4, -1.2] as Vec3, max: [2, 0.4, 1.2] as Vec3 };

  it('looks from in front of the board, nearly square to it', () => {
    const frame = frameOf({ n: [0, -1, 0], d: 10 }, [0, 0, 1], [0, -10, 0]);
    const v = sizeView(frame);
    expect(v.up).toEqual([0, 0, 1]);
    const from = unit(v.from);
    // The part's side of the board is −n; the view is within about 25° of square-on.
    expect(-(from[0] * 0 + from[1] * -1 + from[2] * 0)).toBeGreaterThan(0.9);
    expect(from[2]).toBeGreaterThan(0);
  });

  it('frames the board, not the part: a little more than its half diagonal, grown to the inch outline', () => {
    const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1] as unknown as BoardSpec['T_MW'];
    const board = { T_MW: I, rect: { x0: -40, z0: -30, x1: 40, z1: 30 }, front: 0 };
    const radius = (b: { min: Vec3; max: Vec3 }): number => length(sub(b.max, b.min)) / 2;
    const framed = sizeFrame(SPECK, board, []);
    expect(radius(framed)).toBeCloseTo(1.12 * 50, 9);
    expect(framed.min.map((x, k) => (x + (framed.max[k] ?? 0)) / 2)).toEqual([5, 0, 0]);
    expect(radius(sizeFrame(SPECK, board, [[5, 0, 80]]))).toBeCloseTo(80, 9);
    // No board yet: a board's piece round the part, never the part's own few mm.
    expect(radius(sizeFrame(SPECK, null, []))).toBeCloseTo(SIZE_VIEW_RADIUS, 9);
  });

  it('the inch box is 25.4× the part, standing where the part meets the board', () => {
    const box = inchBox(SPECK, [0, -1, 0]);
    expect(sub(box.max, box.min).map((x) => Math.round(x * 10) / 10)).toEqual([101.6, 20.3, 61]);
    // The face toward the board (−Y) stays in place; the box grows away from it.
    expect(box.min[1]).toBeCloseTo(-0.4, 9);
    expect((box.min[0] + box.max[0]) / 2).toBeCloseTo(0, 9);
  });

  it('a part smaller than one hole of its board is framed on the board in every step that draws it', () => {
    const skadis = { holeW: 5, holeH: 15 };
    expect(smallOn(SPECK, skadis)).toBe(true);
    expect(smallOn({ min: [0, 0, 0], max: [17, 6, 6] }, skadis)).toBe(false);
    expect(smallOn({ min: [0, 0, 0], max: [17, 6, 6] }, { holeW: 20, holeH: 20 })).toBe(true);
  });

  it('the up arrow is never longer than the part is wide or tall; a part of ordinary size keeps its arrow', () => {
    const of = (w: number, h: number) => arrowOf({ silhouette: { x0: 0, z0: 0, cell: 0.1, w: w * 10, h: h * 10 }, size: { depth: 1 } } as never).length;
    // The speck after "No, it really is this small": 3.9 × 2.4 mm had a 10 mm arrow.
    expect(of(3.9, 2.4)).toBeCloseTo(3.9, 9);
    expect(of(100, 60)).toBeCloseTo(24, 9);
    expect(of(100, 20)).toBeCloseTo(10, 9);
    expect(of(12, 12)).toBeCloseTo(10, 9);
  });

  it('the ring clears the part and is never a hairline', () => {
    expect(ringOf(1).inner).toBe(4);
    expect(ringOf(1).outer).toBe(7);
    const big = ringOf(10);
    expect(big.inner).toBeGreaterThan(10);
    expect(big.outer - big.inner).toBeGreaterThanOrEqual(3);
  });
});

describe('viewer/fitView', () => {
  it('frames the box from front-left and above, the sphere inside the vertical angle', () => {
    const fit = fitView(SLAB_BOX, 35, 1.6);
    expect(fit.target).toEqual([0, 0, 0]);
    const offset = sub(fit.position, fit.target);
    expect(length(offset)).toBeCloseTo((1.1 * Math.sqrt(14000)) / 2 / Math.sin(rad(17.5)), 9);
    unit(offset).forEach((x, i) => expect(x).toBeCloseTo(unit([-1, -1, 0.8])[i] ?? NaN, 12));
    expect(fit.near).toBeLessThan(fit.far);
  });

  it('uses the horizontal angle when it is the narrower one', () => {
    const wide = fitView(SLAB_BOX, 35, 1.6);
    const tall = fitView(SLAB_BOX, 35, 0.5);
    const half = Math.atan(Math.tan(rad(17.5)) * 0.5);
    const distance = length(sub(tall.position, tall.target));
    expect(distance).toBeCloseTo((1.1 * Math.sqrt(14000)) / 2 / Math.sin(half), 9);
    expect(distance).toBeGreaterThan(length(sub(wide.position, wide.target)));
    expect(tall.near).toBeLessThan(tall.far);
  });

  it('gives a point a radius of 1 mm', () => {
    const fit = fitView({ min: [5, 5, 5], max: [5, 5, 5] }, 35, 1);
    expect(fit.target).toEqual([5, 5, 5]);
    expect(length(sub(fit.position, fit.target))).toBeCloseTo(1.1 / Math.sin(rad(17.5)), 9);
    expect(fit.near).toBeLessThan(fit.far);
  });
});

/** The layer's one mesh; fails the test unless the group holds exactly that. */
function onlyMesh(group: Object3D): Mesh<BufferGeometry, MeshStandardMaterial[]> {
  expect(group.children).toHaveLength(1);
  const mesh = group.children[0];
  if (!(mesh instanceof Mesh)) throw new Error('the child is not a Mesh');
  return mesh as Mesh<BufferGeometry, MeshStandardMaterial[]>;
}

/** Bodies of 12 triangles each, one after the other. */
const bodiesOf = (included: readonly boolean[]): Body[] =>
  included.map((inc, i) => ({ name: `B${i}`, triStart: 12 * i, triCount: 12, solid: true, included: inc }));

/** How often each object's `dispose` event fired. */
function disposals(target: BufferGeometry | MeshStandardMaterial): { count: number } {
  const seen = { count: 0 };
  target.addEventListener('dispose', () => seen.count++);
  return seen;
}

describe('viewer/ModelLayer', () => {
  it('draws the store’s own arrays with the model material, and excluded bodies with a faint one', () => {
    const group = new Group();
    const layer = new ModelLayer(group);
    layer.set(slabModel);
    const mesh = onlyMesh(group);
    expect(mesh.geometry.getAttribute('position').array).toBe(slabModel.mesh.positions);
    expect(mesh.geometry.getIndex()?.array).toBe(slabModel.mesh.indices);
    expect(mesh.geometry.getAttribute('normal')).toBeUndefined();
    expect(mesh.material).toHaveLength(2);
    const [model, excluded] = mesh.material;
    expect(model?.color.getHex()).toBe(MODEL_COLOR);
    expect(MODEL_COLOR).toBe(0xb9c0c7);
    expect(model?.flatShading).toBe(true);
    expect(model?.transparent).toBe(false);
    expect(excluded?.color.getHex()).toBe(MODEL_COLOR);
    // One pass: otherwise three draws a transparent DoubleSide material twice, and the e2e counts 36.
    expect(excluded).toMatchObject({ flatShading: true, transparent: true, opacity: 0.25, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    // A material array draws only its groups.
    expect(mesh.geometry.groups).toEqual([{ start: 0, count: 36, materialIndex: 0 }]);
    expect(layer.excludedTriangles).toBe(0);
  });

  it.each([
    [[true, false], [{ start: 0, count: 36, materialIndex: 0 }, { start: 36, count: 36, materialIndex: 1 }]],
    [[true, true], [{ start: 0, count: 72, materialIndex: 0 }]],
    [[true, false, false], [{ start: 0, count: 36, materialIndex: 0 }, { start: 36, count: 72, materialIndex: 1 }]],
    [
      [false, true, false],
      [
        { start: 0, count: 36, materialIndex: 1 },
        { start: 36, count: 36, materialIndex: 0 },
        { start: 72, count: 36, materialIndex: 1 },
      ],
    ],
  ])('groups the bodies %j into runs, in indices', (included, groups) => {
    expect(bodyGroups(bodiesOf(included))).toEqual(groups);
  });

  it.each([
    [
      [true, false, true],
      [{ triStart: 0, triCount: 5 }, { triStart: 5, triCount: 3 }, { triStart: 8, triCount: 4 }],
      [
        { start: 0, count: 15, materialIndex: 0 },
        { start: 15, count: 9, materialIndex: 1 },
        { start: 24, count: 12, materialIndex: 0 },
      ],
    ],
    [
      [true, false, true],
      [{ triStart: 0, triCount: 5 }, { triStart: 5, triCount: 0 }, { triStart: 5, triCount: 7 }],
      [{ start: 0, count: 36, materialIndex: 0 }],
    ],
  ])('groups the bodies %j through a proxy’s ranges %j', (included, ranges, groups) => {
    expect(bodyGroups(bodiesOf(included), ranges)).toEqual(groups);
  });

  it('draws a model’s proxy in place of its mesh, and dims a body through the proxy’s ranges', () => {
    const group = new Group();
    const layer = new ModelLayer(group);
    // Its own positions: drawing the proxy's indices over the mesh's positions would look the same here.
    const proxy = {
      positions: twoModel.mesh.positions.slice(),
      indices: twoModel.mesh.indices.slice(0, 3 * 20),
      ranges: [{ triStart: 0, triCount: 12 }, { triStart: 12, triCount: 8 }],
    };
    layer.set({ ...twoModel, proxy });
    const geometry = onlyMesh(group).geometry;
    expect(geometry.getAttribute('position').array).toBe(proxy.positions);
    expect(geometry.getIndex()?.array).toBe(proxy.indices);
    layer.setIncluded(twoModel.bodies.map((body, i) => ({ ...body, included: i === 0 })));
    expect(geometry.groups).toEqual([
      { start: 0, count: 36, materialIndex: 0 },
      { start: 36, count: 24, materialIndex: 1 },
    ]);
    expect(layer.excludedTriangles).toBe(8);
    layer.set(twoModel);
    layer.setIncluded(twoModel.bodies.map((body, i) => ({ ...body, included: i === 0 })));
    expect(layer.excludedTriangles).toBe(12);
  });

  it('redraws which bodies are included on the same geometry', () => {
    const group = new Group();
    const layer = new ModelLayer(group);
    layer.set(twoModel);
    const geometry = onlyMesh(group).geometry;
    layer.setIncluded(twoModel.bodies.map((body, i) => ({ ...body, included: i === 0 })));
    expect(onlyMesh(group).geometry).toBe(geometry);
    expect(layer.liveGeometries).toBe(1);
    expect(geometry.groups).toEqual([
      { start: 0, count: 36, materialIndex: 0 },
      { start: 36, count: 36, materialIndex: 1 },
    ]);
    expect(layer.excludedTriangles).toBe(12);
    layer.setIncluded(twoModel.bodies);
    expect(geometry.groups).toEqual([{ start: 0, count: 72, materialIndex: 0 }]);
    expect(layer.excludedTriangles).toBe(0);
  });

  it('disposes each geometry it replaces or clears, and keeps the materials', () => {
    const group = new Group();
    const layer = new ModelLayer(group);
    layer.set(slabModel);
    expect(layer.liveGeometries).toBe(1);
    const first = onlyMesh(group);
    const firstDisposed = disposals(first.geometry);

    layer.set(binModel);
    expect(firstDisposed.count).toBe(1);
    const second = onlyMesh(group);
    expect(second.material).toHaveLength(first.material.length);
    second.material.forEach((material, k) => expect(material).toBe(first.material[k]));
    expect(layer.liveGeometries).toBe(1);

    const secondDisposed = disposals(second.geometry);
    layer.set(null);
    expect(group.children).toHaveLength(0);
    expect(secondDisposed.count).toBe(1);
    expect(firstDisposed.count).toBe(1);
    expect(layer.liveGeometries).toBe(0);

    const materialsDisposed = first.material.map(disposals);
    layer.dispose();
    expect(materialsDisposed.map((seen) => seen.count)).toEqual([1, 1]);
  });

  it('counts the triangles its mesh drew, from the renderer’s counter around the draw', () => {
    const group = new Group();
    const layer = new ModelLayer(group);
    layer.set(slabModel);
    const mesh = onlyMesh(group);
    // Only the renderer is read; three passes scene, camera, geometry, material and group too.
    const renderer = { info: { render: { triangles: 5 } } };
    Reflect.apply(mesh.onBeforeRender, mesh, [renderer]);
    renderer.info.render.triangles = 17;
    Reflect.apply(mesh.onAfterRender, mesh, [renderer]);
    expect(layer.drawnTriangles).toBe(12);
  });
});

describe('viewer/BoardLayer and ConnectorLayer (L4b-lite)', () => {
  const spec = (used: number[]): BoardSpec => ({
    T_MW: Float64Array.from([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 5, 6, 7, 1]),
    rect: { x0: -90, z0: -70, x1: 90, z1: 70 },
    front: 0,
    thickness: 5,
    holeW: 5,
    holeH: 15,
    opening: null,
    holes: Float32Array.from([0, 0, 40, 0, 20, 20]),
    small: new Float32Array(0),
    used: Float32Array.from(used),
    usedInHoles: true,
  });

  it('draws a spec: the group at T_MW, the slab, holes on both faces (the back without the used ones), a ring per used slot on each face; the same spec rebuilds nothing', () => {
    const parent = new Group();
    const layer = new BoardLayer(parent);
    const s = spec([40, 0]);
    layer.set(s);
    expect([layer.slots, layer.used]).toEqual([3, 1]);
    const group = parent.children[0] as Group;
    expect(Array.from(group.matrix.elements)).toEqual(Array.from(s.T_MW));
    const instanced = group.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh);
    // Front holes, back holes without the used one, the front ring, the back ring.
    expect(instanced.map((m) => m.count)).toEqual([3, 2, 1, 1]);
    const at = new Matrix4();
    const ys = instanced.map((m) => {
      m.getMatrixAt(0, at);
      return at.elements[13];
    });
    [-0.05, 5.05, -0.1, 5.1].forEach((y, k) => expect(ys[k]).toBeCloseTo(y, 6));
    instanced[1]?.getMatrixAt(0, at);
    expect([at.elements[12], at.elements[14]]).toEqual([0, 0]);
    instanced[3]?.getMatrixAt(0, at);
    expect([at.elements[12], at.elements[14]]).toEqual([40, 0]);
    // Each face from its own side: the front decals face −Y_W, the back ones +Y_W.
    const normalY = (m: InstancedMesh): number => m.geometry.getAttribute('normal').getY(0);
    expect(instanced.map(normalY).map((y) => Math.round(y))).toEqual([-1, 1, -1, 1]);
    expect(instanced.every((m) => (m.material as MeshStandardMaterial).side === FrontSide)).toBe(true);
    layer.set(s);
    expect(parent.children[0]).toBe(group);
    layer.set(spec([]));
    expect(parent.children[0]).not.toBe(group);
    expect([layer.slots, layer.used]).toEqual([3, 0]);
    layer.set(null);
    expect(parent.children).toHaveLength(0);
    expect([layer.slots, layer.used]).toEqual([0, 0]);
  });

  it('draws the board’s own openings where the system gives them (owner decision 43): octagons with small holes, rounded squares; their rings', () => {
    const extent = (m: InstancedMesh): [number, number] => {
      m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox;
      return b ? [Math.round((b.max.x - b.min.x) * 100) / 100, Math.round((b.max.z - b.min.z) * 100) / 100] : [NaN, NaN];
    };
    const vertsOf = (m: InstancedMesh): number => m.geometry.getAttribute('position').count;
    const parent = new Group();
    const layer = new BoardLayer(parent);
    // Multiboard: octagons 16.25 across flats; two small holes Ø 5 on each face; the used site's ring 3.2 wider.
    layer.set({ ...spec([40, 0]), opening: { shape: 'octagon', size: 16.25, small: 5 }, small: Float32Array.from([20, 10, 60, 10]) });
    expect([layer.slots, layer.used, layer.small]).toEqual([3, 1, 2]);
    let meshes = (parent.children[0] as Group).children.filter((o): o is InstancedMesh => o instanceof InstancedMesh);
    // Front holes, back holes without the used one, front small holes, back small holes, the two rings.
    expect(meshes.map((m) => m.count)).toEqual([3, 2, 2, 2, 1, 1]);
    expect(extent(meshes[0] as InstancedMesh)).toEqual([16.25, 16.25]);
    expect(vertsOf(meshes[0] as InstancedMesh)).toBe(8);
    expect(extent(meshes[2] as InstancedMesh)).toEqual([5, 5]);
    expect(extent(meshes[4] as InstancedMesh)).toEqual([19.45, 19.45]);
    // Small holes on both faces, each from its own side.
    expect(meshes.slice(2, 4).map((m) => Math.round(m.geometry.getAttribute('normal').getY(0)))).toEqual([-1, 1]);
    // openGrid: a 25 mm square, rounded corners, no small holes.
    layer.set({ ...spec([]), opening: { shape: 'square', size: 25, round: 3.75 } });
    expect([layer.slots, layer.used, layer.small]).toEqual([3, 0, 0]);
    meshes = (parent.children[0] as Group).children.filter((o): o is InstancedMesh => o instanceof InstancedMesh);
    expect(extent(meshes[0] as InstancedMesh)).toEqual([25, 25]);
    expect(vertsOf(meshes[0] as InstancedMesh)).toBeGreaterThan(8);
    // Without an opening the hole is the stadium, as before.
    layer.set(spec([]));
    meshes = (parent.children[0] as Group).children.filter((o): o is InstancedMesh => o instanceof InstancedMesh);
    expect(extent(meshes[0] as InstancedMesh)).toEqual([5, 15]);
    layer.set(null);
    expect(layer.small).toBe(0);
  });

  it('seatedInUsed: material crossing the board mid-plane lies only in used slots, and every used slot has some', () => {
    // T_MW of spec(): x_M = x_W + 5, y_M = −z_W + 6, z_M = y_W + 7 (column-major).
    const s = spec([40, 0, 0, 0]);
    const toM = ([x, y, z]: Vec3): number[] => [x + 5, -z + 6, y + 7];
    // A neck through the slot at (x, z) in W: a quad in the plane z_W = z from y_W = −2 to 8, 2 mm wide, no vertex
    // inside the board's thickness.
    const neck = (x: number, z: number): number[] => [[x - 1, -2, z], [x + 1, -2, z], [x + 1, 8, z], [x - 1, 8, z]].flatMap((p) => toM(p as Vec3));
    const quads = (at: Array<[number, number]>) => ({
      positions: Float32Array.from(at.flatMap(([x, z]) => neck(x, z))),
      indices: Uint32Array.from(at.flatMap((_, k) => [0, 1, 2, 0, 2, 3].map((i) => 4 * k + i))),
    });
    expect(seatedInUsed(s, quads([[40, 0], [0, 6]]))).toBe(true);
    // A used slot with nothing through it, a neck outside every used slot, an offset the board does not share.
    expect(seatedInUsed(s, quads([[40, 0]]))).toBe(false);
    expect(seatedInUsed(s, quads([[40, 0], [0, 0], [20, 20]]))).toBe(false);
    expect(seatedInUsed(s, quads([[43, 0], [3, 0]]))).toBe(false);
    // Nothing to check: no board, no used slots, no mesh.
    expect(seatedInUsed(null, quads([[40, 0]]))).toBeNull();
    expect(seatedInUsed(spec([]), quads([[40, 0]]))).toBeNull();
    expect(seatedInUsed(s, null)).toBeNull();
  });

  it("draws the preview's own arrays in the connector colour, counts its triangles and disposes on replace and clear", () => {
    const parent = new Group();
    const layer = new ConnectorLayer(parent);
    const mesh = { positions: new Float32Array(18), indices: Uint32Array.of(0, 1, 2, 3, 4, 5) };
    const preview = { id: 's0', mesh };
    layer.set(preview);
    const drawn = parent.children[0] as Mesh;
    expect(drawn.geometry.getAttribute('position').array).toBe(mesh.positions);
    expect(drawn.geometry.getIndex()?.array).toBe(mesh.indices);
    expect((drawn.material as MeshStandardMaterial).color.getHex()).toBe(CONNECTOR_COLOR);
    expect(CONNECTOR_COLOR).toBe(0xff8a3d);
    expect([layer.triangles, layer.shown?.id]).toEqual([2, 's0']);
    let disposed = 0;
    drawn.geometry.addEventListener('dispose', () => disposed++);
    layer.set(preview);
    expect(disposed).toBe(0);
    layer.set({ id: 's1', mesh });
    expect(disposed).toBe(1);
    const second = parent.children[0] as Mesh;
    second.geometry.addEventListener('dispose', () => disposed++);
    layer.set(null);
    expect([disposed, layer.triangles, parent.children.length]).toEqual([2, 0, 0]);
  });
});

describe('the marking card’s view (DESIGN §8.2)', () => {
  it('draws the part alone: no outlines, arrow, board, hole marks or example, and never the model frame’s view', () => {
    for (const on of [outlinesOn, arrowOn, boardOn, marksOn, exampleOn]) expect(on('mark')).toBe(false);
    // The card's list and previews take no busy: the no-mount clause would turn the camera back at every status line.
    expect(modelViewOn('mark', null)).toBe(false);
    expect(modelViewOn('mark', {} as never)).toBe(false);
    for (const step of ['side', 'hangs', 'size', 'start', 'edit', 'other'] as ViewStep[]) {
      expect(modelViewOn(step, null)).toBe(true);
      expect(modelViewOn(step, {} as never)).toBe(false);
    }
  });

  it('markView faces the surface from a little above and to the side; the same plane gives the same axes', () => {
    const angle = (a: Vec3, b: Vec3): number => (Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (length(a) * length(b)))) * 180) / Math.PI;
    for (const n of [[0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1], unit([1, 1, 0]), unit([0, -0.8, 0.6]), unit([0.3, 0.2, 0.93])] as Vec3[]) {
      const view = markView({ n });
      // By value, so a store update that leaves the plane leaves the camera (turnTo compares the axes).
      expect(markView({ n: [...n] })).toEqual(view);
      const off = angle(view.from, n);
      expect(off).toBeGreaterThan(20);
      expect(off).toBeLessThan(35);
      // +Z_M up, or +Y_M for a surface that faces up or down.
      expect(view.up).toEqual(angle(n, [0, 0, 1]) < MARK_FLAT_DEG || angle(n, [0, 0, -1]) < MARK_FLAT_DEG ? [0, 1, 0] : [0, 0, 1]);
      // From above: the neighbouring faces stay in sight.
      expect(view.from[0] * view.up[0] + view.from[1] * view.up[1] + view.from[2] * view.up[2]).toBeGreaterThan(0);
      expect(view.from.every(Number.isFinite)).toBe(true);
    }
    // Either side of the limit, for a surface that leans away from straight up.
    expect(markView({ n: unit([0, Math.sin(rad(MARK_FLAT_DEG + 5)), Math.cos(rad(MARK_FLAT_DEG + 5))]) }).up).toEqual([0, 0, 1]);
    expect(markView({ n: unit([0, Math.sin(rad(MARK_FLAT_DEG - 5)), Math.cos(rad(MARK_FLAT_DEG - 5))]) }).up).toEqual([0, 1, 0]);
  });
});

describe('viewer/RemovalLayer (DESIGN §8.2, §9.10)', () => {
  const solid = () => ({ positions: new Float32Array(18), indices: Uint32Array.of(0, 1, 2, 3, 4, 5) });

  it('draws the solid’s own arrays in the viewer’s red, translucent, over the part’s own faces', () => {
    const parent = new Group();
    const layer = new RemovalLayer(parent);
    const mesh = solid();
    layer.set(mesh);
    const drawn = parent.children[0] as Mesh<BufferGeometry, MeshBasicMaterial>;
    expect(drawn.geometry.getAttribute('position').array).toBe(mesh.positions);
    expect(drawn.geometry.getIndex()?.array).toBe(mesh.indices);
    const { material } = drawn;
    expect([material.color.getHex(), ATTENTION_COLOR]).toEqual([0xb3361c, 0xb3361c]);
    expect([material.opacity, REMOVAL_OPACITY]).toEqual([0.55, 0.55]);
    expect([material.transparent, material.depthWrite, material.depthTest, material.polygonOffset]).toEqual([true, false, true, true]);
    // Toward the camera, so the solid's outer faces win over the part's own, which they lie on.
    expect(material.polygonOffsetFactor).toBeLessThan(0);
    expect(material.polygonOffsetUnits).toBeLessThan(0);
    expect(drawn.renderOrder).toBeGreaterThan(0);
    expect([layer.triangles, layer.shown]).toEqual([2, mesh]);
  });

  it('a part drawn by its proxy: the depth test is off, so the proxy cannot hide what comes off', () => {
    const parent = new Group();
    const layer = new RemovalLayer(parent);
    const mesh = solid();
    layer.set(mesh, true);
    expect(((parent.children[0] as Mesh).material as MeshBasicMaterial).depthTest).toBe(false);
    // The same solid on a part that is drawn whole again.
    layer.set(mesh, false);
    expect(((parent.children[0] as Mesh).material as MeshBasicMaterial).depthTest).toBe(true);
    expect(parent.children).toHaveLength(1);
  });

  it('disposes the geometry it replaces, on clear and on dispose; the same solid again rebuilds nothing', () => {
    const parent = new Group();
    const layer = new RemovalLayer(parent);
    const mesh = solid();
    let disposed = 0;
    const watch = (): void => void (parent.children[0] as Mesh).geometry.addEventListener('dispose', () => disposed++);
    layer.set(mesh);
    watch();
    layer.set(mesh);
    expect(disposed).toBe(0);
    layer.set(solid());
    expect(disposed).toBe(1);
    watch();
    layer.set(null);
    expect([disposed, layer.triangles, layer.shown, parent.children.length]).toEqual([2, 0, null, 0]);
    // A refused preview has no solid; one with no triangle draws nothing.
    layer.set({ positions: new Float32Array(), indices: new Uint32Array() });
    expect([layer.triangles, parent.children.length]).toEqual([0, 0]);
    layer.set(mesh);
    watch();
    layer.dispose();
    expect([disposed, parent.children.length]).toEqual([3, 0]);
  });
});
