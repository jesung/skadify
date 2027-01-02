// The marking card's group of surfaces (DESIGN §8.2, §9.8), as the style sheet has it: out of sight until the focus is
// inside it, and never taken out of the tab order or the accessibility tree on the way; Back and the answers at the
// bar's foot while it is drawn. What a browser does with these rules is the journeys' (e2e/existing-mount.spec.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const stylesDir = new URL('../../src/ui/styles/', import.meta.url);
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(readFileSync(new URL('guidedLater.css', stylesDir), 'utf8'));

/** The declarations of each rule whose selector is `selector` to the letter, as `property: value` pairs. */
function rulesOf(sheet: string, selector: string): Record<string, string>[] {
  const found: Record<string, string>[] = [];
  for (const [, head, body] of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((head ?? '').trim().replace(/\s+/g, ' ') !== selector) continue;
    found.push(Object.fromEntries((body ?? '').split(';').map((d) => d.split(':').map((part) => part.trim())).filter((d) => d.length === 2 && d[0]) as [string, string][]));
  }
  return found;
}

describe('the surfaces’ group in the style sheet', () => {
  it('is clipped to one pixel while the focus is outside it, by a rule that neither hides it from a reader nor takes it out of the tab order', () => {
    const rules = rulesOf(css, '.g-surfaces:not(:focus-within)');
    expect(rules).toHaveLength(1);
    const [hide] = rules;
    expect(hide).toMatchObject({ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', 'clip-path': 'inset(50%)' });
    for (const property of ['display', 'visibility', 'content-visibility', 'pointer-events']) expect(hide, property).not.toHaveProperty(property);
  });

  it('no other rule of any style sheet hides the group, and none hides the answers it is drawn as', () => {
    for (const name of readdirSync(stylesDir, { recursive: true }) as string[]) {
      if (!name.endsWith('.css')) continue;
      const sheet = strip(readFileSync(new URL(name, stylesDir), 'utf8'));
      for (const [, head, body] of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = (head ?? '').trim().replace(/\s+/g, ' ');
        if (selector.includes('.g-surfaces') && selector !== '.g-surfaces:not(:focus-within)') expect(body, `${name}: ${selector}`).not.toMatch(/display|visibility|clip-path|position/);
        if (/\.g-answers?(?![\w-])/.test(selector)) expect(body, `${name}: ${selector}`).not.toMatch(/clip-path|visibility\s*:\s*hidden|display\s*:\s*none/);
      }
    }
  });

  it('Back and the answers stand at the bar’s foot on the card that has the group, so they do not move when it is drawn', () => {
    expect(rulesOf(css, '.g-bar:has(.g-surfaces) > :is(.g-bar-left, .g-bar-right)')).toEqual([{ 'align-self': 'end' }]);
  });
});
