import { readFileSync } from 'node:fs';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { NO_PACE } from '../../src/geom/pace';
import { LIMITS } from '../../src/io/limits';
import { loadModel } from '../../src/io/load';
import { binaryStl, binOnPlate, boundsOf, garbage, glbOf, objFile, plyElements, plyFile, slab } from '../fixtures/gen';

const tick = async (): Promise<void> => {};
const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../fixtures/static/${name}`, import.meta.url)));
const slabMesh = await slab();
const slabStl = binaryStl(slabMesh);
// A non-finite coordinate in y or in z: the C literals, and a decimal beyond the float32 range.
const nonFinite = (['y', 'z'] as const).flatMap((axis) => ['nan', 'inf', '1e39'].map((value) => [axis, value] as const));

/** tiny.3mf with its model part replaced by one object: each vertex's and triangle's attributes. */
function oneObject3mf(vertices: string[], triangles: string[]): Uint8Array {
  const model =
    '<model unit="millimeter"><resources><object id="1"><mesh>' +
    `<vertices>${vertices.map((v) => `<vertex ${v}/>`).join('')}</vertices>` +
    `<triangles>${triangles.map((t) => `<triangle ${t}/>`).join('')}</triangles>` +
    '</mesh></object></resources><build><item objectid="1"/></build></model>';
  return zipSync({ ...unzipSync(fixture('tiny.3mf')), '3D/3dmodel.model': strToU8(model) });
}

describe('io/load', () => {
  it('loads a binary STL', async () => {
    const model = await loadModel(slabStl, 'slab.stl', tick);
    expect(model.format).toBe('stl');
    expect(model.mesh.indices.length / 3).toBe(12);
    expect(model.bodies).toMatchObject([{ name: 'Body 1', triStart: 0, triCount: 12, included: true }]);
    expect(model.bbox).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
    expect(model.unit).toMatchObject({ declared: null, applied: 'mm', scaleToMm: 1 });
    expect(model.comM).toEqual([0, 0, 0]);
    expect(model.report.nanDropped).toBe(0);
  });

  it('loads an OBJ', async () => {
    const mesh = await binOnPlate();
    const model = await loadModel(objFile(mesh), 'binOnPlate.obj', tick);
    expect(model.format).toBe('obj');
    expect(model.bbox).toEqual(boundsOf(mesh));
    expect(model.bbox).toEqual({ min: [-60, -4, -60], max: [60, 60, 60] });
  });

  it.each(['ascii', 'binary_little_endian', 'binary_big_endian'] as const)('loads a PLY: %s', async (encoding) => {
    const mesh = await binOnPlate();
    const model = await loadModel(plyFile(encoding, plyElements(mesh)), 'binOnPlate.ply', tick);
    expect(model.format).toBe('ply');
    expect(model.mesh.indices.length / 3).toBe(mesh.indices.length / 3);
    expect(model.bodies).toMatchObject([{ name: 'Body 1', triStart: 0, triCount: mesh.indices.length / 3, included: true }]);
    expect(model.bbox).toEqual(boundsOf(mesh));
    expect(model.unit).toEqual({ declared: null, applied: 'mm', scaleToMm: 1, suggestion: null });
  });

  it('loads a PLY whose lines end in a lone CR', async () => {
    const model = await loadModel(plyFile('binary_little_endian', plyElements(await slab()), '\r'), 'slab.bin', tick);
    expect(model.format).toBe('ply');
    expect(model.bbox).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
  });

  it('loads a GLB: metres and Y up in the file, mm and Z up in the model', async () => {
    const model = await loadModel(glbOf(await slab()), 'slab.glb', tick);
    expect(model.format).toBe('glb');
    expect(model.mesh.indices.length / 3).toBe(12);
    expect(model.bodies).toMatchObject([{ name: 'Body 1', triStart: 0, triCount: 12, included: true }]);
    expect(model.bbox).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
    expect(model.unit).toEqual({ declared: 'm', applied: 'm', scaleToMm: 1000, suggestion: null });
    expect(model.report.nanDropped).toBe(0);
  });

  it('loads a GLB by its content, whatever its name', async () => {
    expect((await loadModel(glbOf(await slab()), 'slab.stl', tick)).format).toBe('glb');
  });

  it('loads a 3MF', async () => {
    const model = await loadModel(fixture('tiny.3mf'), 'tiny.3mf', tick);
    expect(model.format).toBe('3mf');
    expect(model.bodies).toHaveLength(2);
    expect(model.unit).toMatchObject({ declared: 'mm', applied: 'mm', scaleToMm: 1 });
  });

  it('loads tiny-bambu.3mf', async () => {
    const model = await loadModel(fixture('tiny-bambu.3mf'), 'tiny-bambu.3mf', tick);
    expect(model.format).toBe('3mf');
    expect(model.mesh.indices.length / 3).toBe(12);
    expect(model.bbox).toEqual({ min: [118, 123, 0], max: [138, 133, 5] });
  });

  it.each([
    ['a Fusion archive', fixture('fake.f3d'), 'fake.f3d', { code: 'f3d-archive' }],
    ['garbage', garbage(), 'garbage.bin', { code: 'unsupported-format' }],
    // L6 brings the CAD readers and replaces these cases.
    ['STEP, without a reader yet', strToU8('ISO-10303-21;\n'), 'x.step', { code: 'unsupported-format', detail: { format: 'step' } }],
    ['IGES, without a reader yet', strToU8(`${' '.repeat(72)}S`), 'x.igs', { code: 'unsupported-format', detail: { format: 'iges' } }],
    ['BREP, without a reader yet', strToU8('DBRep_DrawableShape\n'), 'x.brep', { code: 'unsupported-format', detail: { format: 'brep' } }],
    ['a .gltf', strToU8('{"asset":{"version":"2.0"}}'), 'x.gltf', { code: 'unsupported-format' }],
    ['a PLY of vertices and no faces', plyFile('ascii', plyElements(slabMesh).slice(0, 1)), 'cloud.ply', { code: 'empty-model' }],
    ['a damaged PLY', strToU8('ply\nformat ascii 1.0\nelement vertex 1\n'), 'x.ply', { code: 'parse-failed' }],
    ['a GLB that requires Draco', glbOf(slabMesh, { extensionsRequired: ['KHR_draco_mesh_compression'] }), 'x.glb', { code: 'compressed-glb' }],
    ['a GLB that requires meshopt', glbOf(slabMesh, { extensionsRequired: ['EXT_meshopt_compression'] }), 'x.glb', { code: 'compressed-glb' }],
    ['a GLB cut short', glbOf(slabMesh).subarray(0, 100), 'x.glb', { code: 'parse-failed' }],
    ['a GLB of no mesh', glbOf(slabMesh, { nodes: [{}] }), 'x.glb', { code: 'empty-model' }],
    ['a binary STL of no triangles', binaryStl({ positions: new Float32Array(), indices: new Uint32Array() }), 'x.stl', { code: 'empty-model' }],
  ])('rejects %s', async (_, bytes, name, error) => {
    await expect(loadModel(bytes, name, tick)).rejects.toMatchObject(error);
  });

  it('rejects a model whose only triangle has a NaN as empty', async () => {
    const bytes = binaryStl({ positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(0, 1, 2) });
    new DataView(bytes.buffer).setFloat32(84 + 12, Number.NaN, true);
    await expect(loadModel(bytes, 'x.stl', tick)).rejects.toMatchObject({ code: 'empty-model' });
  });

  it('applies the limits', async () => {
    await expect(loadModel(slabStl, 'slab.stl', tick, { ...LIMITS, maxFileBytes: 100 })).rejects.toMatchObject({
      code: 'too-large',
      detail: { bytes: 684, limit: 100 },
    });
    await expect(loadModel(slabStl, 'slab.stl', tick, { ...LIMITS, maxTriangles: 11 })).rejects.toMatchObject({ code: 'too-large' });
    await expect(loadModel(plyFile('ascii', plyElements(slabMesh)), 'slab.ply', tick, { ...LIMITS, maxTriangles: 11 })).rejects.toMatchObject({ code: 'too-large' });
    await expect(loadModel(glbOf(slabMesh), 'slab.glb', tick, { ...LIMITS, maxTriangles: 11 })).rejects.toMatchObject({ code: 'too-large' });
  });

  it('applies the memory rule to PLY and GLB, and to no other format', async () => {
    const limits = { ...LIMITS, memory: { bytes: 1 } };
    // A rule this small refuses a PLY at its vertices, before its faces are read: no triangle is counted yet.
    const over = { code: 'too-large', detail: { memory: expect.any(Number) as number, limit: 0, triangles: 0, vertices: 8, say: 'Export it with less detail.' } };
    await expect(loadModel(plyFile('ascii', plyElements(slabMesh)), 'slab.ply', tick, limits)).rejects.toMatchObject(over);
    await expect(loadModel(plyFile('binary_little_endian', plyElements(slabMesh)), 'slab.ply', tick, limits)).rejects.toMatchObject(over);
    await expect(loadModel(glbOf(slabMesh), 'slab.glb', tick, limits)).rejects.toMatchObject({ ...over, detail: { ...over.detail, triangles: 12 } });
    // The question, and its answer, reach the readers.
    await expect(loadModel(glbOf(slabMesh), 'slab.glb', tick, { ...LIMITS, memory: { bytes: 1, ask: true } })).rejects.toMatchObject({ code: 'too-large', detail: { yes: 'Open anyway' } });
    expect((await loadModel(glbOf(slabMesh), 'slab.glb', tick, { ...LIMITS, memory: { bytes: 1, ask: true, anyway: true } })).format).toBe('glb');
    expect((await loadModel(slabStl, 'slab.stl', tick, limits)).format).toBe('stl');
    expect((await loadModel(objFile(slabMesh), 'slab.obj', tick, limits)).format).toBe('obj');
    expect((await loadModel(fixture('tiny.3mf'), 'tiny.3mf', tick, limits)).format).toBe('3mf');
    // Without a rule the readers take the floor: these load.
    expect((await loadModel(glbOf(slabMesh), 'slab.glb', tick)).format).toBe('glb');
  });

  it('bounds only the vertices that kept triangles use', async () => {
    const obj = 'v 1 1 1\nv 2 1 1\nv 2 2 2\nv 1000 1000 1000\nv nan 0 0\nf 1 2 3\nf 1 2 5\n';
    const model = await loadModel(strToU8(obj), 'x.obj', tick);
    expect(model.mesh.indices.length / 3).toBe(1);
    expect(model.bbox).toEqual({ min: [1, 1, 1], max: [2, 2, 2] });
    expect(model.report.nanDropped).toBe(1);
  });

  it.each(nonFinite.flatMap(([axis, value]) => (['obj', '3mf'] as const).map((format) => [format, axis, value] as const)))(
    'x.%s: drops a triangle whose vertex has %s %s, and bounds only the kept ones',
    async (format, axis, value) => {
      const [x, y, z] = axis === 'y' ? ['7', value, '7'] : ['7', '7', value];
      const bytes =
        format === 'obj'
          ? strToU8(`v 1 1 1\nv 2 1 1\nv 2 2 2\nv 1000 1000 1000\nv ${x} ${y} ${z}\nf 1 2 3\nf 1 2 5\n`)
          : oneObject3mf(
              ['x="1" y="1" z="1"', 'x="2" y="1" z="1"', 'x="2" y="2" z="2"', `x="${x}" y="${y}" z="${z}"`],
              ['v1="0" v2="1" v3="2"', 'v1="0" v2="1" v3="3"'],
            );
      const model = await loadModel(bytes, `x.${format}`, tick);
      expect(model.format).toBe(format);
      expect(model.mesh.indices.length / 3).toBe(1);
      expect(model.bbox).toEqual({ min: [1, 1, 1], max: [2, 2, 2] });
      expect(model.report.nanDropped).toBe(1);
    },
  );

  it('awaits the tick before and after the parse', async () => {
    let ticks = 0;
    // With the default pace, pacer(tick), a slow machine could add one.
    const tick = async (): Promise<void> => {
      ticks++;
    };
    await loadModel(slabStl, 'slab.stl', tick, LIMITS, NO_PACE);
    expect(ticks).toBe(2);
  });

  it('paces the parse and the extent with the pace it is given', async () => {
    // 8,193 copies of one triangle: the parser paces 3 times, extentOf over 24,579 indices 7.
    const mesh = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.from({ length: 3 * 8193 }, (_, i) => i % 3) };
    let paces = 0;
    await loadModel(binaryStl(mesh), 'many.stl', tick, LIMITS, async () => {
      paces++;
    });
    expect(paces).toBe(10);
  });
});
