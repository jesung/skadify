import { readFileSync } from 'node:fs';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { NO_PACE } from '../../src/geom/pace';
import { LIMITS } from '../../src/io/limits';
import { loadModel } from '../../src/io/load';
import { binaryStl, binOnPlate, boundsOf, garbage, glbFile, glbOf, objFile, plyElements, plyFile, slab, type PlyElement } from '../fixtures/gen';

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

  it.each(['triangle', 'faces', 'polygon'])('loads a PLY whose faces are in an element named %s, as the same file with face', async (name) => {
    const elements = plyElements(slabMesh);
    const asFace = await loadModel(plyFile('binary_little_endian', elements), 'slab.ply', tick);
    const model = await loadModel(plyFile('binary_little_endian', elements.map((element) => (element.name === 'face' ? { ...element, name } : element))), 'slab.ply', tick);
    expect(model.mesh).toEqual(asFace.mesh);
    expect(model.bodies).toEqual(asFace.bodies);
    expect(model.bodies).toMatchObject([{ name: 'Body 1', triStart: 0, triCount: 12, included: true }]);
    expect(model.bbox).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
    expect(model.notes).toEqual([]);
  });

  it('loads a GLB whose index accessor is sparse, as the same file with a plain one', async () => {
    const plain = await loadModel(glbOf(slabMesh), 'slab.glb', tick);
    // glbOf: bufferView 0 holds the positions, 1 the 36 uint indices. The first two indices are entries over the list itself.
    const [first = 0, second = 0] = slabMesh.indices;
    const entries = new Uint8Array(16);
    new DataView(entries.buffer).setUint32(4, 1, true);
    new DataView(entries.buffer).setUint32(8, first, true);
    new DataView(entries.buffer).setUint32(12, second, true);
    const bin = new Uint8Array(240 + 16);
    // The chunk of the plain file, from its end: positions in glTF's frame, then the indices.
    const plainFile = glbOf(slabMesh);
    bin.set(plainFile.subarray(plainFile.length - 240));
    const wrong = slabMesh.indices.slice();
    wrong.set([second, first]);
    bin.set(new Uint8Array(wrong.buffer), 96);
    bin.set(entries, 240);
    const json = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3' },
        { bufferView: 1, componentType: 5125, count: 36, type: 'SCALAR', sparse: { count: 2, indices: { bufferView: 2, componentType: 5125 }, values: { bufferView: 3 } } },
      ],
      bufferViews: [{ buffer: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 144 }, { buffer: 0, byteOffset: 240, byteLength: 8 }, { buffer: 0, byteOffset: 248, byteLength: 8 }],
      buffers: [{ byteLength: 256 }],
    };
    const model = await loadModel(glbFile(json, bin), 'slab.glb', tick);
    expect(first).not.toBe(second);
    expect(model.mesh).toEqual(plain.mesh);
    expect(model.bodies).toEqual(plain.bodies);
    expect(model.mesh.indices.length / 3).toBe(12);
    expect(model.notes).toEqual([]);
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

  it('says why a file gave no triangle where the reader knows, and keeps the code (io/refusals.ts)', async () => {
    const cloud = plyFile('ascii', plyElements(slabMesh).slice(0, 1));
    await expect(loadModel(cloud, 'cloud.ply', tick)).rejects.toMatchObject({
      code: 'empty-model',
      message: 'This file is a point cloud: it has points but no surface.',
      detail: { say: expect.stringContaining('point cloud to mesh') as string },
    });
    // No cause is known of a GLB with no mesh: the error is the one it was, with no detail.
    const none: unknown = await loadModel(glbOf(slabMesh, { nodes: [{}] }), 'x.glb', tick).catch((e: unknown) => e);
    expect(none).toMatchObject({ code: 'empty-model', message: 'The file contains no triangles.' });
    expect((none as { detail?: unknown }).detail).toBeUndefined();
  });

  it('tells a .gltf by its name and its first character, and refuses it as any unknown file', async () => {
    const gltf = { code: 'unsupported-format', message: expect.stringContaining('glTF file in its text form (.gltf)') as string, detail: { say: 'Export it as binary glTF (.glb) and drop that.' } };
    await expect(loadModel(strToU8('{"asset":{"version":"2.0"}}'), 'x.GLTF', tick)).rejects.toMatchObject(gltf);
    await expect(loadModel(garbage(), 'x.gltf', tick)).rejects.toMatchObject({ code: 'unsupported-format', message: 'The file type is not recognised.' });
    // By content first: an STL named .gltf is an STL.
    expect((await loadModel(slabStl, 'slab.gltf', tick)).format).toBe('stl');
  });

  describe('notes (io/notes.ts)', () => {
    const N1 = 'A triangle with a corner that has no valid position was left out.';
    const N2 = 'A face or strip in the file has fewer than 3 corners. It has no surface and was left out.';
    const N3 = 'skadify could not find a right way to cut a face with 4 or more corners into triangles. It was cut from its first corner, which may be wrong.';
    const N4 = 'This file also has lines, which have no surface. They were left out.';

    it('says an STL triangle with a corner that has no valid position', async () => {
      const bytes = binaryStl({ positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(0, 1, 2, 0, 1, 2) });
      new DataView(bytes.buffer).setFloat32(84 + 50 + 12, Number.NaN, true);
      const model = await loadModel(bytes, 'x.stl', tick);
      expect(model.mesh.indices.length / 3).toBe(1);
      expect(model.report.nanDropped).toBe(1);
      expect(model.notes).toEqual([N1]);
    });

    it('says the same of an OBJ, a PLY, a GLB and a 3MF, by the count every reader returns', async () => {
      const obj = await loadModel(strToU8('v 1 1 1\nv 2 1 1\nv 2 2 2\nv nan 0 0\nf 1 2 3\nf 1 2 4\nf 2 3 4\n'), 'x.obj', tick);
      expect(obj.notes).toEqual(['2 triangles with a corner that has no valid position were left out.']);
      const [vertices, faces] = plyElements(slabMesh) as [PlyElement, PlyElement];
      const ply = await loadModel(plyFile('ascii', [{ ...vertices, rows: [...vertices.rows, [Number.NaN, 0, 0]] }, { ...faces, rows: [...faces.rows, [[0, 1, 8]]] }]), 'x.ply', tick);
      expect(ply.report.nanDropped).toBe(1);
      expect(ply.notes).toEqual([N1]);
      const positions = Float32Array.of(...slabMesh.positions, Number.NaN, 0, 0);
      const glb = await loadModel(glbOf({ positions, indices: Uint32Array.of(...slabMesh.indices, 0, 1, 8) }), 'x.glb', tick);
      expect(glb.report.nanDropped).toBe(1);
      expect(glb.notes).toEqual([N1]);
      const threemf = await loadModel(oneObject3mf(['x="0" y="0" z="0"', 'x="1" y="0" z="0"', 'x="0" y="1" z="0"', 'x="NaN" y="1" z="0"'], ['v1="0" v2="1" v3="2"', 'v1="0" v2="1" v3="3"']), 'x.3mf', tick);
      expect(threemf.report.nanDropped).toBe(1);
      expect(threemf.notes).toEqual([N1]);
    });

    it('says a PLY face of two indices, an edge element, and both after the dropped triangle', async () => {
      const [vertices, faces] = plyElements(slabMesh) as [PlyElement, PlyElement];
      const short = { ...faces, rows: [...faces.rows, [[0, 1]]] };
      expect((await loadModel(plyFile('binary_little_endian', [vertices, short]), 'x.ply', tick)).notes).toEqual([N2]);
      const edges: PlyElement = { name: 'edge', properties: [{ name: 'vertex1', type: 'int' }, { name: 'vertex2', type: 'int' }], rows: [[0, 1]] };
      expect((await loadModel(plyFile('ascii', [vertices, faces, edges]), 'x.ply', tick)).notes).toEqual([N4]);
      const bad = { ...vertices, rows: [...vertices.rows, [Number.NaN, 0, 0]] };
      const all = await loadModel(plyFile('ascii', [edges, bad, { ...faces, rows: [...faces.rows, [[0, 1]], [[0, 1, 8]]] }]), 'x.ply', tick);
      expect(all.notes).toEqual([N1, N2, N4]);
    });

    it('says an OBJ face left as a fan that no cut was found for', async () => {
      const star = 'v 0 4 50\nv 4 1 50\nv 2 -4 50\nv -2 -4 50\nv -4 1 50\nf 9 11 13 10 12\n';
      const model = await loadModel(strToU8(`${new TextDecoder().decode(objFile(slabMesh))}${star}`), 'x.obj', tick);
      expect(model.mesh.indices.length / 3).toBe(15);
      expect(model.notes).toEqual([N3]);
    });

    it('says what a GLB reader left out or did not apply, after the dropped triangle', async () => {
      const lines = { attributes: { POSITION: 0 }, mode: 1 };
      const points = { attributes: { POSITION: 0 }, mode: 0 };
      const triangles = { attributes: { POSITION: 0 }, indices: 1 };
      const withLines = await loadModel(glbOf(slabMesh, { meshes: [{ primitives: [triangles, lines] }] }), 'x.glb', tick);
      expect(withLines.mesh.indices.length / 3).toBe(12);
      expect(withLines.notes).toEqual([N4]);
      const withBoth = await loadModel(glbOf(slabMesh, { meshes: [{ primitives: [points, triangles, lines] }] }), 'x.glb', tick);
      expect(withBoth.notes).toEqual(['This file also has lines and points, which have no surface. They were left out.']);
      // A ninth vertex with no valid position and a triangle at it, a strip on the index accessor's bytes read as one
      // of two corners, and a skin.
      const positions = Float32Array.of(...slabMesh.positions, Number.NaN, 0, 0);
      const indices = Uint32Array.of(...slabMesh.indices, 0, 1, 8);
      const bytes = glbOf({ positions, indices }, {
        nodes: [{ mesh: 0, skin: 0 }],
        meshes: [{ primitives: [triangles, { attributes: { POSITION: 0 }, indices: 2, mode: 5 }] }],
        accessors: [
          { bufferView: 0, componentType: 5126, count: 9, type: 'VEC3' },
          { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' },
          { bufferView: 1, componentType: 5125, count: 2, type: 'SCALAR' },
        ],
      });
      const all = await loadModel(bytes, 'x.glb', tick);
      expect(all.report.nanDropped).toBe(1);
      expect(all.mesh.indices.length / 3).toBe(12);
      expect(all.notes).toEqual([
        N1,
        N2,
        'This file has a rig (a skeleton that poses the model). skadify does not apply it: the part is read as it was modelled, and its size or pose may differ from what other programs show.',
      ]);
    });

    it('says nothing of a clean file of each format', async () => {
      const clean: [Uint8Array, string][] = [
        [slabStl, 'slab.stl'],
        [objFile(slabMesh), 'slab.obj'],
        [plyFile('binary_big_endian', plyElements(slabMesh)), 'slab.ply'],
        [glbOf(slabMesh), 'slab.glb'],
        [fixture('tiny.3mf'), 'tiny.3mf'],
      ];
      for (const [bytes, name] of clean) expect((await loadModel(bytes, name, tick)).notes, name).toEqual([]);
    });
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
