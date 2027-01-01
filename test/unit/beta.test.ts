// Beta in the interface (DESIGN §7.1; owner, 2026-12-25 and 2027-01-01): the one list of what has not been printed and
// tried (app/copy/beta.ts), ids with no lines, and that a deleted id takes its tag with it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToString } from 'preact-render-to-string';
import { h } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import { BETA, BETA_WORD, betaSuffix, isBeta, type BetaId } from '../../src/app/copy/beta';
import { BOARD_BETA } from '../../src/app/copy/board';
import { fitSteps } from '../../src/app/fit';
import { BetaTag } from '../../src/ui/Beta';

const src = fileURLToPath(new URL('../../src/', import.meta.url));
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

/** The tags as they stand. A tag is removed by deleting its id from `BETA` and from here (TODO.md, "Beta until the owner prints"). */
const IDS: readonly BetaId[] = ['boardT', 'spacing', 'hookWidth', 'apart'];

describe('app/copy/beta', () => {
  it('the pill’s word is the board cards’', () => {
    expect(BETA_WORD).toBe('Beta');
    expect(BETA_WORD).toBe(BOARD_BETA);
  });

  it('exactly the four tags, ids with no line', () => {
    expect(BETA).toEqual(IDS);
    expect(new Set(BETA).size).toBe(BETA.length);
  });

  it('a deleted id takes its tag with it: no suffix, no pill', () => {
    for (const id of IDS) {
      expect(isBeta(id)).toBe(true);
      expect(betaSuffix(id)).toBe(' (Beta)');
      expect(renderToString(h(BetaTag, { id }))).toBe(`<span class="g-beta" data-testid="beta-${id}">Beta</span>`);
    }
    // The list as it stands once a 6 mm hook has been printed and `boardT` deleted.
    const rest = IDS.filter((id) => id !== 'boardT');
    expect(isBeta('boardT', rest)).toBe(false);
    expect(betaSuffix('boardT', rest)).toBe('');
    expect(betaSuffix('spacing', rest)).toBe(' (Beta)');
  });

  it('the pill draws nothing for an id that is not in the list', async () => {
    // ui/Beta.tsx as it is, over a list from which `boardT` was deleted.
    vi.resetModules();
    vi.doMock('../../src/app/copy/beta', async () => {
      const actual = await vi.importActual<typeof import('../../src/app/copy/beta')>('../../src/app/copy/beta');
      const rest = actual.BETA.filter((id) => id !== 'boardT');
      return { ...actual, BETA: rest, isBeta: (id: BetaId, list: readonly BetaId[] = rest) => actual.isBeta(id, list) };
    });
    try {
      const { BetaTag: Tag } = await import('../../src/ui/Beta');
      expect(renderToString(h(Tag, { id: 'boardT' }))).toBe('');
      expect(renderToString(h('p', null, 'a', h(Tag, { id: 'boardT' })))).toBe('<p>a</p>');
      expect(renderToString(h(Tag, { id: 'spacing' }))).toBe('<span class="g-beta" data-testid="beta-spacing">Beta</span>');
    } finally {
      vi.doUnmock('../../src/app/copy/beta');
      vi.resetModules();
    }
  });

  it('while `hookWidth` is tagged, Adjust offers a hook width wider than was printed (4.8 mm)', () => {
    // The fit test's pieces were printed 4.6, 4.7 and 4.8 mm wide; narrower goes in where 4.6 does (owner, 2027-01-01).
    const wider = [...fitSteps('skadis')].filter((w) => w > 4.8 + 1e-9);
    // The landing that ends the slider at 4.7 deletes `hookWidth` from `BETA` and from `IDS`, and this test with it
    // (TODO.md, "Beta until the owner prints"): both assertions below fail once no wider width is offered.
    expect(isBeta('hookWidth')).toBe(wider.length > 0);
    expect(wider).toEqual([4.9]);
  });

  it('TODO.md’s removal recipe names every e2e file whose assertions name a tag', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const recipe = readFileSync(join(root, 'TODO.md'), 'utf8')
      .split('\n')
      .find((l) => l.startsWith('**Removing a tag is deleting its id'));
    expect(recipe).toBeDefined();
    const naming = sources(join(root, 'e2e'))
      .filter((f) => /beta-[a-zA-Z]|\(Beta\)/.test(readFileSync(f, 'utf8')))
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
