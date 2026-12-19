import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));

function svgsUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return svgsUnder(path);
    return entry.name.endsWith('.svg') ? [relative(root, path).split('\\').join('/')] : [];
  });
}

const svgs = [...svgsUnder(join(root, 'public')), ...svgsUnder(join(root, 'src'))];
const textOf = (name: string): string => readFileSync(join(root, name), 'utf8');

// Anything that runs, styles or loads: under img-src an SVG must be a picture and nothing more.
const BANNED: ReadonlyArray<readonly [string, RegExp]> = [
  ['<style', /<style/i],
  ['style=', /style=/i],
  ['<script', /<script/i],
  ['an on* handler', /\son\w+=/i],
  ['href=', /href=/i],
  ['<image', /<image/i],
  ['<foreignObject', /<foreignObject/i],
  ['url(', /url\(/i],
  ['@import', /@import/i],
];

describe('SVG files', () => {
  it('finds the favicon and the F3D figure', () => {
    expect(svgs).toEqual(expect.arrayContaining(['public/favicon.svg', 'src/ui/img/f3d-export.svg']));
  });

  it.each(svgs)('%s is a plain SVG picture', (name) => {
    const text = textOf(name);
    const rootTag = /<svg\b[^>]*>/.exec(text)?.[0] ?? '';
    expect(rootTag).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(rootTag).toMatch(/\sviewBox="[^"]+"/);
    for (const [what, pattern] of BANNED) expect(text, `${name} contains ${what}`).not.toMatch(pattern);
  });

  it('the F3D figure shows each caption and label', () => {
    const texts = [...textOf('src/ui/img/f3d-export.svg').matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    const expected = [
      '1  Open the File menu',
      '2  Choose 3MF',
      '3  Drop the file here',
      // frame 1: the File menu
      'File',
      'New Design',
      'Open…',
      'Save',
      'Export…',
      'Close',
      // frame 2: the Export dialog
      'Export',
      'Name',
      'model',
      'Type',
      '3MF Files (*.3mf)',
      'Cancel',
      // frame 3: the file dropped on skadify
      'model.3mf',
      'skadify',
      'Drop a 3D model here',
    ];
    for (const text of expected) expect(texts, text).toContain(text);
    expect(texts.filter((text) => text === 'Export'), 'the dialog title and its button').toHaveLength(2);
  });
});
