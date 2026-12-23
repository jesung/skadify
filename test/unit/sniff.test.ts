import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { sniff, type Sniffed } from '../../src/io/sniff';
import { asciiStl, binaryStl, garbage, slab } from '../fixtures/gen';

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../fixtures/static/${name}`, import.meta.url)));
const text = (s: string): Uint8Array => strToU8(s);
const zip = (...names: string[]): Uint8Array => zipSync(Object.fromEntries(names.map((name) => [name, text('x')])));

const slabMesh = await slab();
const fakeF3d = fixture('fake.f3d');
const tiny3mf = fixture('tiny.3mf');

const cases: [label: string, bytes: Uint8Array, name: string, expected: Sniffed][] = [
  ['fake.f3d', fakeF3d, 'fake.f3d', 'f3d-archive'],
  ['fake.f3d renamed (magic first)', fakeF3d, 'renamed.zip', 'f3d-archive'],
  ['a ZIP with [Content_Types].xml and a.smb', zip('[Content_Types].xml', 'a.smb'), 'x.3mf', 'f3d-archive'],
  ['a ZIP holding model.f3d', zip('model.f3d'), 'x.f3z', 'f3d-archive'],
  ['tiny.3mf', tiny3mf, 'tiny.3mf', '3mf'],
  ['tiny.3mf renamed', tiny3mf, 'tiny.bin', '3mf'],
  ['a ZIP holding only readme.txt', zip('readme.txt'), 'x.3mf', 'unknown'],
  ['PK header and junk, .3mf', text('PK\x03\x04 not really a zip'), 'x.3mf', '3mf'],
  ['PK header and junk, .bin', text('PK\x03\x04 not really a zip'), 'x.bin', 'unknown'],
  ['binary slab', binaryStl(slabMesh), 'slab.bin', 'stl'],
  ['a binary STL whose header starts with solid', binaryStl(slabMesh, 'solid but binary'), 'x.bin', 'stl'],
  ['ASCII slab', asciiStl(slabMesh), 'slab.txt', 'stl'],
  ['an ASCII STL without facets, .stl', text('solid x\nendsolid x\n'), 'x.stl', 'stl'],
  ['an ASCII STL without facets, .txt', text('solid x\nendsolid x\n'), 'x.txt', 'unknown'],
  ['glTF magic', text('glTF\x02\x00\x00\x00'), 'x.bin', 'glb'],
  ['STEP', text('ISO-10303-21;\nHEADER;\n'), 'x.txt', 'step'],
  ['STEP after a BOM', text('\uFEFFISO-10303-21;\nHEADER;\n'), 'x.txt', 'step'],
  ['PLY, LF', text('ply\nformat ascii 1.0\n'), 'x.txt', 'ply'],
  ['PLY, CR LF', text('ply\r\nformat ascii 1.0\r\n'), 'x.txt', 'ply'],
  ['PLY, lone CR', text('ply\rformat ascii 1.0\r'), 'x.txt', 'ply'],
  ['PLY after a BOM', text('\uFEFFply\nformat ascii 1.0\n'), 'x.txt', 'ply'],
  ['ply and no line end, .txt', text('plywood'), 'x.txt', 'unknown'],
  ['PLY by extension', text('plywood'), 'x.ply', 'ply'],
  ['GLB by extension', text('not a container'), 'x.glb', 'glb'],
  ['BREP', text('DBRep_DrawableShape\n\nCASCADE Topology V1\n'), 'x.txt', 'brep'],
  ['IGES column 73, .igs', text(`${' '.repeat(72)}S`), 'x.igs', 'iges'],
  ['IGES column 73, .txt', text(`${' '.repeat(72)}S`), 'x.txt', 'unknown'],
  ['OBJ by extension', text('v 0 0 0\n'), 'x.obj', 'obj'],
  ['OBJ without an extension', text('v 0 0 0\n'), 'x', 'unknown'],
  ['garbage', garbage(), 'garbage.bin', 'unknown'],
];

describe('io/sniff (DESIGN §6.1: magic first, extension second)', () => {
  const table = cases.map(([label, bytes, name, expected]) => ({ title: `${label} as ${name}`, bytes, name, expected }));
  it.each(table)('$title → $expected', ({ bytes, name, expected }) => {
    expect(sniff(bytes, name)).toBe(expected);
  });
});
