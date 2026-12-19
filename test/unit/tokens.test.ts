import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const stylesDir = new URL('../../src/ui/styles/', import.meta.url);
const css = readFileSync(new URL('tokens.css', stylesDir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const COLOURS = [
  '--bg',
  '--stage',
  '--surface',
  '--surface-2',
  '--border',
  '--text',
  '--text-muted',
  '--accent',
  '--accent-hover',
  '--ok',
  '--warn',
  '--danger',
] as const;
type Colour = (typeof COLOURS)[number];

// DESIGN §9.10, spelled out so a drift in either place shows up here.
const DESIGN: Record<'dark' | 'light', Record<Colour, string>> = {
  dark: {
    '--bg': '#131517',
    '--stage': '#1c1f22',
    '--surface': '#202327',
    '--surface-2': '#282c31',
    '--border': '#363b41',
    '--text': '#e6e8ea',
    '--text-muted': '#a3a8ad',
    '--accent': '#2fb8a6',
    '--accent-hover': '#55cdbd',
    '--ok': '#4fb26e',
    '--warn': '#e2a43b',
    '--danger': '#e26b4f',
  },
  light: {
    '--bg': '#ecebe6',
    '--stage': '#dddbd4',
    '--surface': '#fbfbf8',
    '--surface-2': '#f0efea',
    '--border': '#cfcdc5',
    '--text': '#24272a',
    '--text-muted': '#5d6166',
    '--accent': '#0d7a6e',
    '--accent-hover': '#0a655b',
    '--ok': '#2e7d46',
    '--warn': '#a8660a',
    '--danger': '#b3361c',
  },
};

/** The custom properties of a block's body. */
function declarations(body: string): Map<string, string> {
  return new Map([...body.matchAll(/(--[\w-]+|color-scheme)\s*:\s*([^;]+);/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]));
}

const media = css.indexOf('@media (prefers-color-scheme: light)');
const dark = declarations(/:root\s*\{([^}]*)\}/.exec(css.slice(0, media))?.[1] ?? '');
const light = declarations(/:root\s*\{([^}]*)\}/.exec(css.slice(media))?.[1] ?? '');
const themes = { dark, light };

/** WCAG 2 relative luminance of "#rrggbb". */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const BACKGROUNDS = ['--bg', '--stage', '--surface', '--surface-2'] as const;

const appCss = readFileSync(new URL('app.css', stylesDir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// The empty stage's affordance (§9.2 A): the token of the drop card's dashed border in guided.css.
const guidedCss = readFileSync(new URL('guided.css', stylesDir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const dropBorder = /\.g-drop\s*\{[^}]*\bborder:[^;]*var\((--[\w-]+)\)/.exec(guidedCss)?.[1];
/** The token of a `color` (not `background-color`) declaration in a rule's body. */
const colorToken = (rule: string): string | undefined => /(?:^|;)\s*color:\s*var\((--[\w-]+)\)/.exec(rule)?.[1];
// The Units control's checked segment, text on a fill: the first rule, not the forced-colours one.
const checked = /\.segment input:checked \+ span\s*\{([^}]*)\}/.exec(appCss)?.[1] ?? '';
const checkedFill = /\bbackground:\s*var\((--[\w-]+)\)/.exec(checked)?.[1];
// The body list's not-solid flag: a border, and text only if it declares a colour.
const flag = /\.body-flag\s*\{([^}]*)\}/.exec(appCss)?.[1] ?? '';
const flagBorder = /\bborder:[^;]*var\((--[\w-]+)\)/.exec(flag)?.[1];
// A stale answer: dimmed by a text token, not by opacity.
const stale = /\.step-stale > \.step-answers > \* \{([^}]*)\}/.exec(appCss)?.[1] ?? '';

describe('ui/styles/tokens.css (DESIGN §9.10)', () => {
  it('finds the light block', () => {
    expect(media).toBeGreaterThan(0);
  });

  it.each(['dark', 'light'] as const)('%s: the colour tokens are §9.10’s', (theme) => {
    const values = themes[theme];
    expect(values.get('color-scheme')).toBe(theme);
    expect(Object.fromEntries(COLOURS.map((name) => [name, values.get(name)]))).toEqual(DESIGN[theme]);
  });

  it('has §9.10’s font stacks', () => {
    expect(dark.get('--font-ui')).toBe('system-ui, "Segoe UI", Roboto, sans-serif');
    expect(dark.get('--font-mono')).toBe('ui-monospace, "SF Mono", "Cascadia Mono", Menlo, monospace');
  });

  describe.each(['dark', 'light'] as const)('%s: contrast', (theme) => {
    // The shipped values; the test above holds them equal to §9.10's.
    const colour = (name: Colour): string => themes[theme].get(name) ?? '';

    it.each(BACKGROUNDS.flatMap((bg) => (['--text', '--text-muted'] as const).map((fg) => [fg, bg] as const)))(
      '%s on %s is at least 4.5 (text)',
      (fg, bg) => {
        expect(contrast(colour(fg), colour(bg))).toBeGreaterThanOrEqual(4.5);
      },
    );

    it('--danger on --surface is at least 4.5 (text)', () => {
      expect(contrast(colour('--danger'), colour('--surface'))).toBeGreaterThanOrEqual(4.5);
    });

    it.each(BACKGROUNDS)('--accent on %s is at least 3 (non-text)', (bg) => {
      expect(contrast(colour('--accent'), colour(bg))).toBeGreaterThanOrEqual(3);
    });

    it('the checked segment’s text on its fill is at least 4.5 (text)', () => {
      const text = colorToken(checked);
      expect(text, 'the checked segment’s color token').toBeDefined();
      expect(checkedFill, 'the checked segment’s background token').toBeDefined();
      expect(contrast(colour(text as Colour), colour(checkedFill as Colour))).toBeGreaterThanOrEqual(4.5);
    });

    it('the not-solid flag on --surface: its border at least 3 (non-text), its text at least 4.5', () => {
      expect(flagBorder, 'the .body-flag border token').toBeDefined();
      expect(contrast(colour(flagBorder as Colour), colour('--surface'))).toBeGreaterThanOrEqual(3);
      // Without a colour of its own the flag's text is the inherited --text, checked above.
      const text = colorToken(flag);
      if (text) expect(contrast(colour(text as Colour), colour('--surface'))).toBeGreaterThanOrEqual(4.5);
    });

    it('a stale answer’s text on --surface is at least 4.5: dimmed by a token, not by opacity', () => {
      expect(stale, 'the .step-stale rule').not.toBe('');
      expect(stale).not.toMatch(/\bopacity\s*:/);
      expect(contrast(colour(colorToken(stale) as Colour), colour('--surface'))).toBeGreaterThanOrEqual(4.5);
    });

    it('the drop card’s dashed border on --stage is at least 3 (non-text)', () => {
      expect(dropBorder, 'the .g-drop border token').toBeDefined();
      expect(contrast(colour(dropBorder as Colour), colour('--stage'))).toBeGreaterThanOrEqual(3);
    });
  });

  it('no stylesheet loads anything: no @font-face, @import or url(', () => {
    const sheets = readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
    expect(sheets).toEqual(expect.arrayContaining(['tokens.css', 'base.css', 'app.css', 'page.css']));
    for (const sheet of sheets) {
      const text = readFileSync(new URL(sheet, stylesDir), 'utf8');
      for (const banned of ['@font-face', '@import', 'url(']) expect(text, `${sheet}: ${banned}`).not.toContain(banned);
    }
  });
});
