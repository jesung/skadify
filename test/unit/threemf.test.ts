import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { det3, from3mf, multiply, scale, transformPoints } from '../../src/geom/mat4';
import type { Mat4, TriMesh, Vec3 } from '../../src/geom/types';
import { MAX_BODIES } from '../../src/io/common';
import { LIMITS } from '../../src/io/limits';
import { parse3mf } from '../../src/io/threemf/read';
import { boundsOf, bufferProblems, mulberry32 } from '../fixtures/gen';

// Pass-through spies, so a test can count the reader's inflates and place its paces between
// the end of a part's scan and the bake's transforms.
vi.mock('fflate', async (importOriginal) => {
  const real = await importOriginal<typeof import('fflate')>();
  return { ...real, unzipSync: vi.fn(real.unzipSync) };
});
const scanned = vi.hoisted(() => vi.fn());
vi.mock('../../src/io/threemf/xmlscan', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/io/threemf/xmlscan')>();
  return {
    ...real,
    scanXml: async (...args: Parameters<typeof real.scanXml>): Promise<void> => {
      await real.scanXml(...args);
      scanned();
    },
  };
});
vi.mock('../../src/geom/mat4', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/geom/mat4')>();
  return { ...real, transformPoints: vi.fn(real.transformPoints) };
});

const tick = async (): Promise<void> => {};
const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../fixtures/static/${name}`, import.meta.url)));
const tiny = fixture('tiny.3mf');
const tinyEntries = unzipSync(tiny);
const tinyModel = strFromU8(tinyEntries['3D/3dmodel.model'] ?? new Uint8Array());
const read = (bytes: Uint8Array, limits: Partial<typeof LIMITS> = {}) => parse3mf(bytes, { ...LIMITS, ...limits }, tick);

const bambu = fixture('tiny-bambu.3mf');
const bambuEntries = unzipSync(bambu);
const ROOT = '3D/3dmodel.model';
const PART = '3D/Objects/object_1.model';
const bambuRoot = strFromU8(bambuEntries[ROOT] ?? new Uint8Array());
const bambuPart = strFromU8(bambuEntries[PART] ?? new Uint8Array());
const PROD = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';
/** tiny-bambu.3mf's box at (128, 128, 2.5). */
const BAMBU_BOUNDS = { min: [118, 123, 0], max: [138, 133, 5] };

/** tiny.3mf, or another archive's entries, with entries replaced or removed (undefined). */
function variant(entries: Record<string, string | undefined>, base = tinyEntries): Uint8Array {
  const files: Record<string, Uint8Array> = { ...base };
  for (const [name, text] of Object.entries(entries)) {
    if (text === undefined) delete files[name];
    else files[name] = strToU8(text);
  }
  return zipSync(files);
}
const withModel = (model: string): Uint8Array => variant({ '3D/3dmodel.model': model });
/** tiny's model with one replacement, which must apply. */
function edited(from: string, to: string): Uint8Array {
  expect(tinyModel).toContain(from);
  return withModel(tinyModel.replace(from, to));
}

/** tiny-bambu.3mf with entries replaced or removed (undefined). */
const bambuWith = (entries: Record<string, string | undefined>): Uint8Array => variant(entries, bambuEntries);
/** The text with every `from` replaced; there must be one. */
function swapped(text: string, ...pairs: [string, string][]): string {
  return pairs.reduce((t, [from, to]) => {
    expect(t).toContain(from);
    return t.replaceAll(from, to);
  }, text);
}
/** tiny-bambu's root object 2 with these components. */
const rootWith = (components: string): string => bambuRoot.replace(/<components>[\s\S]*<\/components>/, `<components>${components}</components>`);
/** A component naming object 1 of the given part, moved by x. */
const partComponent = (part: string, x = 0): string => `<component p:path="/${part}" objectid="1" transform="1 0 0 0 1 0 0 0 1 ${x} 0 0"/>`;
/** tiny-bambu.3mf whose root names three parts, each a copy of the object part. */
const threeParts = (): Uint8Array =>
  bambuWith({
    [ROOT]: rootWith([1, 2, 3].map((k) => partComponent(`3D/Objects/object_${k}.model`)).join('')),
    '3D/Objects/object_2.model': bambuPart,
    '3D/Objects/object_3.model': bambuPart,
  });
/** The paces a counting pace sees while the bytes are read. */
async function pacesOf(bytes: Uint8Array): Promise<number> {
  let paces = 0;
  await parse3mf(bytes, LIMITS, async () => {
    paces++;
  });
  return paces;
}

/** A model of object 1 (tiny's box) alone, built by the given items. */
const boxOnly = (items: string): string =>
  tinyModel
    .replace(/<object id="2"[\s\S]*?<\/object>/, '')
    .replace(/<build>[\s\S]*<\/build>/, `<build>${items}</build>`);

/** A one-triangle mesh object. */
const triangleObject = (id: number): string =>
  `<object id="${id}"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices>` +
  '<triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>';

// A non-finite coordinate in y or in z: the C literals, and a decimal beyond the float32 range.
const nonFinite = (['y', 'z'] as const).flatMap((axis) => ['nan', 'inf', '1e39'].map((value) => [axis, value] as const));

/** A ZIP's bytes with every occurrence of one entry name replaced by another of the same length. */
function renamed(zip: Uint8Array, from: string, to: string): Uint8Array {
  const [a, b] = [strToU8(from), strToU8(to)];
  const out = zip.slice();
  for (let i = 0; i + a.length <= out.length; i++) {
    if (a.every((byte, k) => out[i + k] === byte)) out.set(b, i);
  }
  return out;
}

/** A ZIP's bytes whose central directory declares the entry `name` empty. */
function declaredEmpty(zip: Uint8Array, name: string): Uint8Array {
  const out = zip.slice();
  const view = new DataView(out.buffer);
  for (let i = 0; i + 46 <= out.length; i++) {
    if (view.getUint32(i, true) !== 0x02014b50) continue;
    const length = view.getUint16(i + 28, true);
    if (strFromU8(out.subarray(i + 46, i + 46 + length)) === name) view.setUint32(i + 24, 0, true);
  }
  return out;
}

function signedVolume({ positions, indices }: TriMesh): number {
  const p = (v: number): Vec3 => [positions[3 * v] ?? 0, positions[3 * v + 1] ?? 0, positions[3 * v + 2] ?? 0];
  let sum = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [p(indices[i] ?? 0), p(indices[i + 1] ?? 0), p(indices[i + 2] ?? 0)];
    sum += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return sum / 6;
}

/** The bounds of the vertices one body's triangles use. */
function bodyBounds({ positions, indices }: TriMesh, triStart: number, triCount: number): { min: Vec3; max: Vec3 } {
  const used = [...indices.subarray(3 * triStart, 3 * (triStart + triCount))].flatMap((v) => [...positions.subarray(3 * v, 3 * v + 3)]);
  return boundsOf({ positions: Float32Array.from(used), indices: new Uint32Array() });
}

describe('io/threemf/read', () => {
  it('reads tiny.3mf: two build items, the second through a component transform', async () => {
    const { mesh, bodies, declaredUnit, scaleToMm, nanDropped } = await read(tiny);
    expect(bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([
      { name: 'Block', triStart: 0, triCount: 12 },
      { name: 'Turned block', triStart: 12, triCount: 12 },
    ]);
    expect([...(mesh.bodyOfTri ?? [])]).toEqual([...Array<number>(12).fill(0), ...Array<number>(12).fill(1)]);
    expect(bodyBounds(mesh, 0, 12)).toEqual({ min: [0, 0, 0], max: [20, 10, 5] });
    expect(bodyBounds(mesh, 12, 12)).toEqual({ min: [20, 40, 0], max: [30, 60, 5] });
    expect(boundsOf(mesh)).toEqual({ min: [0, 0, 0], max: [30, 60, 5] });
    expect({ declaredUnit, scaleToMm, nanDropped }).toEqual({ declaredUnit: 'mm', scaleToMm: 1, nanDropped: 0 });
    expect(signedVolume(mesh)).toBeCloseTo(2 * 20 * 10 * 5, 6);
    expect(bufferProblems(mesh)).toEqual([]);
  });

  it('scales by the declared unit', async () => {
    const { mesh, declaredUnit, scaleToMm } = await read(edited('unit="millimeter"', 'unit="inch"'));
    const { mesh: mm } = await read(tiny);
    expect({ declaredUnit, scaleToMm }).toEqual({ declaredUnit: 'inch', scaleToMm: 25.4 });
    mesh.positions.forEach((value, i) => expect(value).toBeCloseTo((mm.positions[i] ?? Number.NaN) * 25.4, 4));
  });

  it('keeps the winding of a mirrored instance', async () => {
    const plain = await read(withModel(boxOnly('<item objectid="1"/>')));
    const mirrored = await read(withModel(boxOnly('<item objectid="1" transform="-1 0 0 0 1 0 0 0 1 0 0 0"/>')));
    expect(boundsOf(mirrored.mesh)).toEqual({ min: [-20, 0, 0], max: [0, 10, 5] });
    expect(signedVolume(plain.mesh)).toBeCloseTo(1000, 6);
    expect(signedVolume(mirrored.mesh)).toBeCloseTo(1000, 6);
  });

  it('drops and counts a triangle that uses a nan vertex', async () => {
    const { mesh, nanDropped } = await read(withModel(boxOnly('<item objectid="1"/>').replace('<vertex x="0" y="0" z="0"/>', '<vertex x="nan" y="0" z="0"/>')));
    // Vertex 0 is a corner of 6 of the box's 12 triangles.
    expect(mesh.indices.length / 3).toBe(6);
    expect(nanDropped).toBe(6);
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(bufferProblems(mesh)).toEqual([]);
  });

  it.each(nonFinite)('drops and counts a triangle that uses a vertex whose %s is %s', async (axis, value) => {
    const bad = axis === 'y' ? `x="7" y="${value}" z="7"` : `x="7" y="7" z="${value}"`;
    const vertices = `<vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex ${bad}/>`;
    const triangles = '<triangle v1="0" v2="1" v3="2"/><triangle v1="0" v2="1" v3="3"/>';
    const model = boxOnly('<item objectid="1"/>').replace(
      /<object id="1"[\s\S]*?<\/object>/,
      `<object id="1"><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object>`,
    );
    const { mesh, nanDropped } = await read(withModel(model));
    expect({ triangles: mesh.indices.length / 3, nanDropped }).toEqual({ triangles: 1, nanDropped: 1 });
    expect(bodyBounds(mesh, 0, 1)).toEqual({ min: [0, 0, 0], max: [1, 1, 0] });
    // The instance copies the dropped triangle's vertex too, the non-finite coordinate stored as 0.
    expect([...mesh.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0, ...(axis === 'y' ? [7, 0, 7] : [7, 7, 0])]);
    expect(bufferProblems(mesh)).toEqual([]);
  });

  it.each([
    ['an unknown unit', () => edited('unit="millimeter"', 'unit="furlong"')],
    ['a triangle index out of range', () => edited('v3="1"/>', 'v3="8"/>')],
    ['a component cycle', () => edited('<component objectid="1"', '<component objectid="2"')],
    ['an item naming a missing object', () => edited('<item objectid="1"/>', '<item objectid="3"/>')],
    ['an empty coordinate', () => edited('<vertex x="20" y="0" z="0"/>', '<vertex x="" y="0" z="0"/>')],
    ['a transform of eleven numbers', () => edited('transform="1 0 0 0 1 0 0 0 1 0 40 0"', 'transform="1 0 0 0 1 0 0 0 1 0 40"')],
    ['a transform of thirteen numbers', () => edited('transform="1 0 0 0 1 0 0 0 1 0 40 0"', 'transform="1 0 0 0 1 0 0 0 1 0 40 0 0"')],
    ['a vertex outside an object', () => edited('<build>', '<vertex x="0" y="0" z="0"/><build>')],
    ['an item outside the build', () => edited('<build>', '<item objectid="1"/><build>')],
    ['a missing _rels/.rels', () => variant({ '_rels/.rels': undefined })],
    [
      'rels without a 3D model relationship',
      () => variant({ '_rels/.rels': strFromU8(tinyEntries['_rels/.rels'] ?? new Uint8Array()).replace('/3dmodel"', '/thumbnail"') }),
    ],
    ['a missing target part', () => variant({ '3D/3dmodel.model': undefined })],
    ['bytes that are not a ZIP', () => strToU8('PK\x03\x04 not a zip')],
    ['a component with p:path naming no part', () => edited('<component objectid="1"', '<component p:path="/3D/other.model" objectid="1"')],
    ['an item with p:path naming no part', () => edited('<item objectid="1"/>', '<item p:path="/3D/other.model" objectid="1"/>')],
    // tiny's root has no p:path of its own, so only the rule refuses it: read as a part, it would read.
    ['an item with p:path naming the root part', () => edited('<item objectid="1"/>', '<item p:path="/3D/3dmodel.model" objectid="1"/>')],
  ])('fails on %s', async (_, bytes) => {
    await expect(read(bytes())).rejects.toMatchObject({ code: 'parse-failed' });
  });

  it('fails on an object with both a mesh and components', async () => {
    // Object 3 leads nowhere back, so the conflict is the only fault (object 2 would make a cycle).
    const model = boxOnly('<item objectid="1"/>')
      .replace('</mesh>', '</mesh><components><component objectid="3"/></components>')
      .replace('</resources>', `${triangleObject(3)}</resources>`);
    await expect(read(withModel(model))).rejects.toMatchObject({ code: 'parse-failed', detail: { object: 1 } });
  });

  it.each([
    ['requiredextensions', () => edited('<model ', '<model xmlns:x="urn:example:unknown" requiredextensions="x" '), 'x'],
    [
      'an extension other than production',
      () =>
        bambuWith({
          [ROOT]: swapped(bambuRoot, [
            'requiredextensions="p"',
            'xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" requiredextensions="p m"',
          ]),
        }),
      'm',
    ],
  ])('refuses %s', async (_, bytes, extensions) => {
    await expect(read(bytes())).rejects.toMatchObject({ code: 'threemf-required-extension', detail: { extensions } });
  });

  it('copies only the vertices its triangles use into each instance', async () => {
    // Object 1: a thousand unused vertices, then a triangle and one using a nan vertex; fifty instances.
    const vertices =
      '<vertex x="5" y="5" z="5"/>'.repeat(1000) +
      '<vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="nan" y="7" z="7"/>';
    const triangles = '<triangle v1="1000" v2="1001" v3="1002"/><triangle v1="1000" v2="1001" v3="1003"/>';
    const model = boxOnly('<item objectid="2"/>').replace(
      /<object id="1"[\s\S]*?<\/object>/,
      `<object id="1"><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object>` +
        `<object id="2"><components>${'<component objectid="1"/>'.repeat(50)}</components></object>`,
    );
    const { mesh, nanDropped } = await read(withModel(model));
    expect({ triangles: mesh.indices.length / 3, nanDropped }).toEqual({ triangles: 50, nanDropped: 50 });
    expect(bodyBounds(mesh, 0, 50)).toEqual({ min: [0, 0, 0], max: [1, 1, 0] });
    expect(mesh.positions.length).toBeLessThanOrEqual(50 * 4 * 3); // four used vertices per instance
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(bufferProblems(mesh)).toEqual([]);
  });

  it('inflates only the first _rels/.rels, whatever its case, and only the first entry of the root part\'s name', async () => {
    // A second entry over maxUnzippedBytes is refused if it is inflated at all.
    const limit = Math.max(...Object.values(tinyEntries).map((data) => data.length));
    const big = ' '.repeat(limit + 1);
    const twoRels = variant({ '_RELS/.RELS': big });
    const twoModels = renamed(variant({ '3D/3dmodel.modeX': big }), '3D/3dmodel.modeX', '3D/3dmodel.model');
    const listed: string[] = [];
    unzipSync(twoModels, {
      filter: ({ name }) => {
        listed.push(name);
        return false;
      },
    });
    expect(listed.filter((name) => name === '3D/3dmodel.model')).toHaveLength(2);
    for (const bytes of [twoRels, twoModels]) {
      const { mesh } = await read(bytes, { maxUnzippedBytes: limit });
      expect(mesh.indices.length / 3).toBe(24);
    }
  });

  it('stops at the first build item past MAX_BODIES and the first component past maxTriangles', async () => {
    // The malformed reference after the one too many is never read.
    const items = '<item objectid="1"/>'.repeat(MAX_BODIES + 1) + '<item objectid="x"/>';
    await expect(read(withModel(boxOnly(items)))).rejects.toMatchObject({
      code: 'too-large',
      detail: { bodies: MAX_BODIES + 1, limit: MAX_BODIES },
    });
    // With maxTriangles 12, object 1's 8 vertices and 12 triangles fit: the 13th component is the first past.
    const components = '<component objectid="1"/>'.repeat(13) + '<component objectid="x"/>';
    await expect(read(edited('<component objectid="1" transform="0 1 0 -1 0 0 0 0 1 30 0 0"/>', components), { maxTriangles: 12 })).rejects.toMatchObject({
      code: 'too-large',
      detail: { components: 13, limit: 12 },
    });
  });

  it('refuses more than maxTriangles before allocating, and a model part over maxUnzippedBytes', async () => {
    await expect(read(tiny, { maxTriangles: 23 })).rejects.toMatchObject({ code: 'too-large', detail: { triangles: 24, limit: 23 } });
    const size = tinyEntries['3D/3dmodel.model']?.length ?? 0;
    await expect(read(tiny, { maxUnzippedBytes: size - 1 })).rejects.toMatchObject({
      code: 'too-large',
      detail: { bytes: size, limit: size - 1 },
    });
  });

  it('counts a stored entry at its stored size, whatever its declared size', async () => {
    const size = tinyEntries['3D/3dmodel.model']?.length ?? 0;
    const stored = declaredEmpty(zipSync(tinyEntries, { level: 0 }), '3D/3dmodel.model');
    await expect(read(stored, { maxUnzippedBytes: size - 1 })).rejects.toMatchObject({ code: 'too-large', detail: { bytes: size, limit: size - 1 } });
    expect((await read(stored, { maxUnzippedBytes: size })).mesh.indices.length / 3).toBe(24);
  });

  it("reads tiny-bambu.3mf: the root's component resolves p:path in the object part", async () => {
    const { mesh, bodies, declaredUnit } = await read(bambu);
    expect(mesh.indices.length / 3).toBe(12);
    expect(boundsOf(mesh)).toEqual(BAMBU_BOUNDS);
    expect(bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([{ name: 'Object 2', triStart: 0, triCount: 12 }]);
    expect(declaredUnit).toBe('mm');
    expect(bufferProblems(mesh)).toEqual([]);
  });

  const prod: [string, string][] = [
    ['xmlns:p=', 'xmlns:prod='],
    ['p:path', 'prod:path'],
    ['p:UUID', 'prod:UUID'],
  ];
  it.each([
    ['the part name in another case', { [ROOT]: swapped(bambuRoot, ['/3D/Objects/object_1.model', '/3d/objects/OBJECT_1.model']) }, 'Object 2'],
    ['a percent-encoded part name', { [ROOT]: swapped(bambuRoot, ['object_1.model"', 'object%5F1.model"']) }, 'Object 2'],
    ['the prefix prod, declared and required', { [ROOT]: swapped(bambuRoot, ...prod, ['requiredextensions="p"', 'requiredextensions="prod"']) }, 'Object 2'],
    [
      "an item whose p:path names the part's object 1",
      { [ROOT]: swapped(bambuRoot, ['<item objectid="2"', '<item p:path="/3D/Objects/object_1.model" objectid="1"']) },
      'Object 1',
    ],
    ['the extension p required 64 times', { [ROOT]: swapped(bambuRoot, ['requiredextensions="p"', `requiredextensions="${' p'.repeat(64)} "`]) }, 'Object 2'],
    ['the prefix prod declared for production but not required', { [ROOT]: swapped(bambuRoot, ...prod, [' requiredextensions="p"', '']) }, 'Object 2'],
    [
      'the object part without requiredextensions and xmlns:p',
      { [PART]: swapped(bambuPart, [` xmlns:p="${PROD}"`, ''], [' requiredextensions="p"', '']) },
      'Object 2',
    ],
    ['root and part objects both with id 1', { [ROOT]: swapped(bambuRoot, ['id="2"', 'id="1"']) }, 'Object 1'],
    ["the object part's own build item", { [PART]: swapped(bambuPart, ['<build/>', '<build><item objectid="1"/></build>']) }, 'Object 2'],
  ])('reads %s', async (_, entries, name) => {
    const { mesh, bodies } = await read(bambuWith(entries));
    expect(mesh.indices.length / 3).toBe(12);
    expect(boundsOf(mesh)).toEqual(BAMBU_BOUNDS);
    expect(bodies.map((b) => b.name)).toEqual([name]);
  });

  // The `..` and backslash names are also archive entries, so only the name rules refuse them.
  it.each([
    ['a relative part name', { [ROOT]: swapped(bambuRoot, ['p:path="/3D/', 'p:path="3D/']) }],
    [
      'a .. segment',
      { [ROOT]: swapped(bambuRoot, ['/3D/Objects/object_1.model', '/3D/Objects/../Objects/object_1.model']), '3D/Objects/../Objects/object_1.model': bambuPart },
    ],
    ['a backslash', { [ROOT]: swapped(bambuRoot, ['/3D/Objects/object_1.model', '/3D/Objects\\object_1.model']), '3D/Objects\\object_1.model': bambuPart }],
    ['a malformed escape', { [ROOT]: swapped(bambuRoot, ['/3D/Objects/object_1.model', '/3D/Objects/object%E0%A4.model']) }],
    ['the part removed', { [PART]: undefined }],
    ['the extension p required 65 times', { [ROOT]: swapped(bambuRoot, ['requiredextensions="p"', `requiredextensions="${' p'.repeat(65)} "`]) }],
    ['object 9 in the part', { [ROOT]: swapped(bambuRoot, ['objectid="1"', 'objectid="9"']) }],
    [
      'a p:path in the object part',
      {
        [PART]: swapped(bambuPart, [
          '</resources>',
          '<object id="5" type="model"><components><component p:path="/3D/3dmodel.model" objectid="2"/></components></object></resources>',
        ]),
      },
    ],
    [
      'a component with both p:path and prod:path',
      {
        [ROOT]: swapped(
          bambuRoot,
          [' xmlns:p=', ` xmlns:prod="${PROD}" xmlns:p=`],
          ['p:path="/3D/Objects/object_1.model"', 'p:path="/3D/Objects/object_1.model" prod:path="/3D/Objects/object_1.model"'],
        ),
      },
    ],
  ])('fails on %s', async (_, entries) => {
    await expect(read(bambuWith(entries))).rejects.toMatchObject({ code: 'parse-failed' });
  });

  it('reads a part name as long as an entry name can be, and refuses a longer one before decoding it', async () => {
    // An entry name of 65,535 bytes, each written as %XX.
    const name = 'a'.repeat(0xffff);
    const longest = `/${'%61'.repeat(0xffff)}`;
    const withPath = (path: string): Uint8Array => bambuWith({ [ROOT]: swapped(bambuRoot, [`/${PART}`, path]), [name]: bambuPart });
    expect((await read(withPath(longest))).mesh.indices.length / 3).toBe(12);
    const decode = vi.spyOn(globalThis, 'decodeURIComponent');
    try {
      await expect(read(withPath(`${longest}a`))).rejects.toMatchObject({ code: 'parse-failed' });
      expect(decode).not.toHaveBeenCalledWith(`${longest}a`);
    } finally {
      decode.mockRestore();
    }
  });

  it('budgets components, triangles, vertices and inflated bytes across the parts, while reading', async () => {
    const withObject = (object: string): Uint8Array => bambuWith({ [PART]: swapped(bambuPart, ['</resources>', `${object}</resources>`]) });
    // A per-part budget reads it: 1 and 12; and the bake emits only object 1's 12 triangles.
    const twelve = withObject(`<object id="3"><components>${'<component objectid="1"/>'.repeat(12)}</components></object>`);
    await expect(read(twelve, { maxTriangles: 12 })).rejects.toMatchObject({ code: 'too-large', detail: { components: 13, limit: 12 } });
    // Object 4, a copy of object 1 that nothing uses: 12 baked, and 12 in each object.
    const unused = withObject(/<object id="1"[\s\S]*?<\/object>/.exec(bambuPart)?.[0].replace('id="1"', 'id="4"') ?? '');
    await expect(read(unused, { maxTriangles: 20 })).rejects.toMatchObject({ code: 'too-large', detail: { triangles: 21, limit: 20 } });
    // Object 1's 8 vertices come before its triangles.
    await expect(read(bambu, { maxTriangles: 2 })).rejects.toMatchObject({ code: 'too-large', detail: { vertices: 7, limit: 6 } });
    const bytes = (bambuEntries[ROOT]?.length ?? 0) + (bambuEntries[PART]?.length ?? 0);
    await expect(read(bambu, { maxUnzippedBytes: bytes - 1 })).rejects.toMatchObject({ code: 'too-large', detail: { bytes, limit: bytes - 1 } });
    expect((await read(bambu, { maxUnzippedBytes: bytes })).mesh.indices.length / 3).toBe(12);
  });

  it('fails at the first p:path naming no part', async () => {
    // Were the part looked up only after the root is read, the second component would fail first, as too-large.
    const root = rootWith(`${partComponent('3D/Objects/missing.model')}<component objectid="1"/>`);
    await expect(read(bambuWith({ [ROOT]: root }), { maxTriangles: 1 })).rejects.toMatchObject({ code: 'parse-failed' });
  });

  it("keeps each part's objects apart, whatever their ids", async () => {
    // Keyed as part · 2^32 + id, the root's object 2^32 + 1 and the part's object 1 would share a memoised size:
    // the first item, the part's object, sizes it as 12 triangles and no children, so the second emits nothing.
    const first = `<item p:path="/${PART}" objectid="1" transform="1 0 0 0 1 0 0 0 1 128 128 2.5"/>`;
    const root = swapped(rootWith([0, 30, 60].map((x) => partComponent(PART, x)).join('')), ['id="2"', 'id="4294967297"'], ['<item ', `${first}<item `]);
    const { mesh, bodies, nanDropped } = await read(bambuWith({ [ROOT]: root }));
    expect(mesh.indices.length / 3).toBe(48);
    expect(boundsOf(mesh)).toEqual({ min: [118, 123, 0], max: [198, 133, 5] });
    expect(bodies.map(({ name, triCount }) => [name, triCount])).toEqual([
      ['Object 1', 12],
      ['Object 4294967297', 36],
    ]);
    expect(nanDropped).toBe(0);
  });

  it("sizes each part's objects apart, as the same id in the root and a part", async () => {
    // An item naming the part's object 1, then one naming the root's object 1, whose component is the part's
    // object 1. With one memo for all parts, the root's object 1 would take the part's: one body, not two.
    const first = `<item p:path="/${PART}" objectid="1" transform="1 0 0 0 1 0 0 0 1 128 128 2.5"/>`;
    const { mesh, bodies } = await read(bambuWith({ [ROOT]: swapped(bambuRoot, ['id="2"', 'id="1"'], ['<item ', `${first}<item `]) }));
    expect(mesh.indices.length / 3).toBe(24);
    expect(boundsOf(mesh)).toEqual(BAMBU_BOUNDS);
    expect(bodies.map(({ name, triCount }) => [name, triCount])).toEqual([
      ['Object 1', 12],
      ['Object 1', 12],
    ]);
  });

  it('reads the path attributes in one walk over each element, however many prefixes the model declares', async () => {
    // 20,000 production prefixes and 2,048 components of 200 attributes: a lookup per prefix would make 8·10⁹ comparisons.
    const prefixes = Array.from({ length: 20_000 }, (_, k) => ` xmlns:p${k}="${PROD}"`).join('');
    const junk = Array.from({ length: 200 }, (_, k) => ` j${k}=""`).join('');
    const model =
      `<model unit="millimeter"${prefixes}><resources>${triangleObject(1)}` +
      `<object id="2"><components>${`<component objectid="1"${junk}/>`.repeat(2048)}</components></object>` +
      '</resources><build><item objectid="2"/></build></model>';
    expect((await read(withModel(model))).mesh.indices.length / 3).toBe(2048);
  });

  it('inflates the archive three times, whatever its parts', async () => {
    const spy = vi.mocked(unzipSync);
    const inflates = async (bytes: Uint8Array): Promise<[number, number]> => {
      const before = spy.mock.calls.length;
      const { mesh } = await read(bytes);
      return [mesh.indices.length / 3, spy.mock.calls.length - before];
    };
    expect(await inflates(threeParts())).toEqual([36, 3]);
    expect(await inflates(bambu)).toEqual([12, 3]);
    expect(await inflates(tiny)).toEqual([24, 2]);
  });

  it("paces each part's scan", async () => {
    expect(await pacesOf(threeParts())).toBe((await pacesOf(bambu)) + 2);
  });

  it('bakes a three-level tree as composing the transforms does', async () => {
    const rnd = mulberry32(3);
    const number = (): string => ((rnd() - 0.5) * 200).toFixed(3);
    const transform = (): string[] => Array.from({ length: 12 }, number);
    const corners = Array.from({ length: 9 }, number);
    // Objects 2 and 3, three components each; the two items.
    const tree = [0, 1].map(() => [transform(), transform(), transform()]);
    const items = [transform(), transform()];
    const mirrors = [...tree.flat(), ...items].map((t) => det3(from3mf(t.map(Number))) < 0);
    expect(mirrors).toContain(true);
    expect(mirrors).toContain(false);
    const references = (ts: string[][], objectId: number, tag: string): string =>
      ts.map((t) => `<${tag} objectid="${objectId}" transform="${t.join(' ')}"/>`).join('');
    const vertices = [0, 3, 6].map((i) => `<vertex x="${corners[i]}" y="${corners[i + 1]}" z="${corners[i + 2]}"/>`).join('');
    const model =
      '<model unit="millimeter"><resources>' +
      `<object id="1"><mesh><vertices>${vertices}</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>` +
      tree.map((ts, k) => `<object id="${k + 2}"><components>${references(ts, k + 1, 'component')}</components></object>`).join('') +
      `</resources><build>${references(items, 3, 'item')}</build></model>`;
    const { mesh } = await read(withModel(model));

    const positions = Float32Array.from(corners.map(Number));
    const expected: number[] = [];
    const emit = (m: Mat4, id: number): void => {
      if (id === 1) {
        const out = new Float32Array(9);
        transformPoints(m, positions, out, 0);
        expected.push(...out);
        return;
      }
      for (const t of tree[id - 2] ?? []) emit(multiply(m, from3mf(t.map(Number))), id - 1);
    };
    for (const t of items) emit(multiply(scale(1), from3mf(t.map(Number))), 3);
    expect(expected).toHaveLength(2 * 9 * 9);
    expect([...mesh.positions]).toEqual(expected);
  });

  it('awaits pace through the scan, the size pass and the bake', async () => {
    // Scans 1 + 5 (8,215 constructs and 8,209 attributes), size pass 3 (8,193 visits), bake 4 (16,385 instances and triangles).
    const model =
      '<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>' +
      triangleObject(1) +
      `<object id="2"><components>${'<component objectid="1"/>'.repeat(8192)}</components></object>` +
      '</resources><build><item objectid="2"/></build></model>';
    expect(await pacesOf(withModel(model))).toBeGreaterThanOrEqual(10);
  });

  it('paces the compaction of a large object and the bake inside its instance', async () => {
    // 4,096 triangles over 12,288 vertices, and one vertex no triangle uses.
    const vertex = (v: number): string => `<vertex x="${v}" y="${v % 7}" z="${v % 5}"/>`;
    const triangle = (t: number): string => `<triangle v1="${3 * t}" v2="${3 * t + 1}" v3="${3 * t + 2}"/>`;
    const model =
      '<model unit="millimeter"><resources><object id="1"><mesh>' +
      `<vertices>${Array.from({ length: 12_289 }, (_, v) => vertex(v)).join('')}</vertices>` +
      `<triangles>${Array.from({ length: 4096 }, (_, t) => triangle(t)).join('')}</triangles>` +
      '</mesh></object></resources><build><item objectid="1"/></build></model>';
    const pace = vi.fn(async () => {});
    const transforms = vi.mocked(transformPoints);
    transforms.mockClear();
    const { mesh } = await parse3mf(withModel(model), LIMITS, pace);
    expect(mesh.indices.length / 3).toBe(4096);
    const between = (from = 0, to = 0): number => pace.mock.invocationCallOrder.filter((n) => n > from && n < to).length;
    const [first, , last] = transforms.mock.invocationCallOrder;
    // From the scan's end to the first transform: the compaction's 49,154 steps (12 paces), then the size pass's 1.
    expect(between(scanned.mock.invocationCallOrder.at(-1), first)).toBe(13);
    // The instance's vertices in three steps of 4,096, a pace after each.
    expect(transforms).toHaveBeenCalledTimes(3);
    expect(between(first, last)).toBe(2);
  });
});
