// Beta in the interface (DESIGN §7.1; owner, 2026-12-25): the one list of what has not been printed and tried
// (app/copy/beta.ts), its words letter for letter, and that a deleted line takes its tag with it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BETA, BETA_APART_LISTED, BETA_WORD, betaLine, betaSuffix, type BetaId } from '../../src/app/copy/beta';
import { BOARD_BETA } from '../../src/app/copy/board';
import { FIT_UNTESTED } from '../../src/app/copy/fitPanel';
import { fitSteps } from '../../src/app/fit';

const src = fileURLToPath(new URL('../../src/', import.meta.url));
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

/**
 * The words as the owner is asked to approve them (PLAN.md's W3 to W8). `Partial`, as `BETA` is: a tag is removed by
 * deleting its line there and here, and `BetaId` keeps the id (TODO.md, "Beta until the owner prints").
 */
const WORDS: Readonly<Partial<Record<BetaId, string>>> = {
  boardT: 'Beta: only hooks for a 5 mm board have been printed and tried. Other thicknesses were checked on a computer model.',
  spacing: 'Beta: no part built with a Spacing has been printed and tried yet.',
  hookWidth: 'Beta: fit test pieces A, B and C have only been printed 4.6, 4.7 and 4.8 mm wide.',
  apart: 'Beta: only two hooks 40 mm apart have been printed and tried. Here hooks or tabs are further apart than that.',
  multiboard: 'Beta: Multiboard’s slot test pieces were printed once. No part has been hung on a board yet.',
  opengrid: 'Beta: nothing has been printed for openGrid yet.',
};
/** The hook widths Adjust offers other than the three the `hookWidth` line names. */
const REST = [4.4, 4.5, 4.9];
const LISTED = 'Beta: only two hooks 40 mm apart have been printed and tried. In a layout marked Beta, hooks or tabs are further apart than that.';

describe('app/copy/beta', () => {
  it('the pill’s word is the board cards’', () => {
    expect(BETA_WORD).toBe('Beta');
    expect(BETA_WORD).toBe(BOARD_BETA);
  });

  it('exactly the six tags, each line letter for letter', () => {
    expect(BETA).toEqual(WORDS);
    expect(BETA_APART_LISTED).toBe(LISTED);
  });

  it('every line reads alone and keeps to what was printed: no weight, no print position, no "coupon" or "plate"', () => {
    for (const line of [...Object.values(BETA), BETA_APART_LISTED]) {
      expect(line).toMatch(/^Beta: /);
      expect(line).not.toMatch(/coupon|plate|weight|load|strong|strength|on its side|upright|supports/i);
      expect(line).not.toBe(FIT_UNTESTED);
      expect(line).not.toContain(FIT_UNTESTED);
    }
  });

  it('a deleted line takes its tag with it: no suffix, no line', () => {
    for (const id of Object.keys(WORDS) as BetaId[]) {
      expect(betaSuffix(id)).toBe(' (Beta)');
      expect(betaLine(id)).toBe(WORDS[id]);
    }
    // The table as it stands once `boardT` has been printed and its line deleted.
    const { boardT: _gone, ...rest } = WORDS;
    expect(betaSuffix('boardT', rest)).toBe('');
    expect(betaLine('boardT', rest)).toBeUndefined();
    expect(betaSuffix('spacing', rest)).toBe(' (Beta)');
  });

  it('a board without a line has none: Skadis, an unknown id, and no name of Object’s own', () => {
    for (const id of ['skadis', 'pegboard', '', 'toString', 'constructor', '__proto__']) expect(betaLine(id), id).toBeUndefined();
  });

  it('the hook widths the line names are ones Adjust offers; the others are TODO.md’s row for this tag', () => {
    const offered = [...fitSteps('skadis')].sort();
    for (const w of [4.6, 4.7, 4.8]) {
      expect(offered).toContain(w);
      expect(WORDS.hookWidth).toContain(w.toFixed(1));
    }
    // What Adjust offers and the line does not name: the widths TODO.md's `hookWidth` row asks to be printed.
    expect(offered.filter((w) => w < 4.6 || w > 4.8)).toEqual(REST);
  });

  it('TODO.md’s removal recipe names every e2e file whose assertions name a tag', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const recipe = readFileSync(join(root, 'TODO.md'), 'utf8')
      .split('\n')
      .find((l) => l.startsWith('**Removing a tag is deleting its line'));
    expect(recipe).toBeDefined();
    const naming = sources(join(root, 'e2e'))
      .filter((f) => /beta-(line-)?[a-zA-Z]|\(Beta\)/.test(readFileSync(f, 'utf8')))
      .map((f) => f.slice(root.length).split('\\').join('/'))
      .sort();
    // The files as they stand; a new one that names a tag must join the recipe.
    expect(naming).toEqual(['e2e/fit.spec.ts', 'e2e/flowA/fit.ts', 'e2e/guided.spec.ts', 'e2e/hooks-compare.spec.ts', 'e2e/hooks-edit.spec.ts']);
    for (const f of naming) expect(recipe, f).toContain(`\`${f}\``);
  });

  it('the dead lines of strings.ts stay dead: UNPRINTED is there, and nothing imports it', () => {
    const strings = join(src, 'app/strings.ts');
    expect(readFileSync(strings, 'utf8')).toMatch(/^export const UNPRINTED\b/m);
    const users = sources(src).filter((f) => f !== strings && /\bUNPRINTED\b/.test(readFileSync(f, 'utf8')));
    expect(users).toEqual([]);
  });
});
