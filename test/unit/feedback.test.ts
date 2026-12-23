import { describe, expect, it } from 'vitest';
import { buildFeedback, feedbackContext, MAX_URL_LENGTH, type FeedbackInput } from '../../src/app/feedback';
import { ISSUES_URL } from '../../src/app/site';
import { SKADIS } from '../../src/systems/skadis';

const BASE: FeedbackInput = { version: 'Version 1.2.3 (abc1234)', comment: '' };

const paramsOf = (url: string): URLSearchParams => new URL(url).searchParams;

describe('buildFeedback', () => {
  it('fills exactly a title and a body on the issues URL', () => {
    const f = buildFeedback({ ...BASE, comment: 'The hook is great.\nMore please.' });
    const url = new URL(f.url);
    expect(`${url.origin}${url.pathname}`).toBe(ISSUES_URL);
    expect([...url.searchParams.keys()].sort()).toEqual(['body', 'title']);
    expect(url.searchParams.get('title')).toBe('Feedback: The hook is great.');
    expect(url.searchParams.get('body')).toBe('The hook is great.\nMore please.\n\n---\nskadify: Version 1.2.3 (abc1234)');
    expect(f.cut).toBe(false);
  });

  it('lists only what exists, in order, and no file name unless it is given', () => {
    const f = buildFeedback({
      ...BASE,
      comment: 'x',
      wallSystem: 'IKEA Skadis',
      connector: 'Hook',
      layout: 'Two hooks',
      format: '3MF',
      orientation: 'Auto',
    });
    expect(paramsOf(f.url).get('body')).toBe(
      'x\n\n---\nskadify: Version 1.2.3 (abc1234)\nWall system: IKEA Skadis\nConnector: Hook\nLayout: Two hooks\nExport format: 3MF\nOrientation: Auto',
    );
    expect(f.body).not.toContain('File name');
    const withName = buildFeedback({ ...BASE, comment: 'x', fileName: 'toilet-holder.stl' });
    expect(withName.body).toContain('File name: toilet-holder.stl');
    expect(buildFeedback(BASE).body).toBe('---\nskadify: Version 1.2.3 (abc1234)');
    expect(buildFeedback(BASE).title).toBe('Feedback');
  });

  // `boardThickness` (L4c1) is the one number about a thing: the user's board, as they typed it, never the model.
  it('has an input with no field for the model’s sizes or geometry', () => {
    const everything: Required<FeedbackInput> = {
      version: 'v',
      comment: 'c',
      wallSystem: 'w',
      connector: 'k',
      slotFit: 's',
      spacing: 'p',
      boardThickness: 'b',
      layout: 'l',
      format: 'f',
      orientation: 'o',
      hooks: 'h',
      fileName: 'n',
    };
    expect(Object.keys(everything).sort()).toEqual(['boardThickness', 'comment', 'connector', 'fileName', 'format', 'hooks', 'layout', 'orientation', 'slotFit', 'spacing', 'version', 'wallSystem']);
    const lines = buildFeedback(everything).body.split('\n---\n')[1]?.split('\n') ?? [];
    expect(lines).toHaveLength(11);
  });

  it('shortens a long comment by code point, keeps the link short and says so', () => {
    const f = buildFeedback({ ...BASE, comment: '😀'.repeat(5000) });
    expect(f.url.length).toBeLessThanOrEqual(MAX_URL_LENGTH);
    expect(f.cut).toBe(true);
    const body = paramsOf(f.url).get('body') ?? '';
    expect(body).not.toContain('�');
    expect(body.split('\n\n---\n')[0]).toMatch(/^(😀)+$/u);
    expect(f.body).toBe(body);
    // Right at the edge, an emoji is either whole or gone.
    for (let n = 1; n < 40; n++) {
      const g = buildFeedback({ ...BASE, comment: `${'a'.repeat(n)}😀`.repeat(900) });
      expect(g.cut).toBe(true);
      expect(g.url.length).toBeLessThanOrEqual(MAX_URL_LENGTH);
      expect(paramsOf(g.url).get('body')).toBe(g.body);
      expect(g.body).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    }
  });

  it('round-trips special characters in the title and body', () => {
    const f = buildFeedback({ ...BASE, comment: 'a & b = c?#% ü' });
    expect(paramsOf(f.url).get('title')).toBe('Feedback: a & b = c?#% ü');
    expect(paramsOf(f.url).get('body')).toContain('a & b = c?#% ü');
  });
});

describe('feedbackContext', () => {
  const state = (over: Partial<Parameters<typeof feedbackContext>[0]> = {}): Parameters<typeof feedbackContext>[0] => ({
    choice: { system: 'skadis', connector: 'auto', attach: 'auto', slotPct: 0 },
    place: null,
    exportFormat: '3mf-merged',
    orientation: 'auto',
    ...over,
  });

  it('names the wall system alone before a build', () => {
    expect(feedbackContext(state())).toEqual({ wallSystem: SKADIS.name, connector: undefined, layout: undefined, format: undefined, orientation: undefined });
    expect(feedbackContext(state({ choice: { system: 'skadis', connector: 'skadis.hook', attach: 'auto', slotPct: 0 } })).connector).toBe('Skadis hook');
  });

  it('reports the Slot fit as a percent on Multiboard and openGrid when it is not 0 %, never on Skadis', () => {
    const at = (system: string, slotPct: number) => feedbackContext(state({ choice: { system, connector: 'auto', attach: 'auto', slotPct } }));
    expect(at('multiboard', -1).slotFit).toBe('−1.0%');
    expect(at('opengrid', 2.5).slotFit).toBe('+2.5%');
    expect('slotFit' in at('multiboard', 0)).toBe(false);
    expect('slotFit' in at('skadis', 2.5)).toBe(false);
    const body = buildFeedback({ version: 'v', comment: '', ...at('multiboard', -1) }).body;
    expect(body).toContain('\nSlot fit: −1.0%');
  });

  it('reports Spacing as a percent when it is not 0 % (owner decision 20), on every board', () => {
    expect('spacing' in feedbackContext(state())).toBe(false);
    expect(feedbackContext(state({ spacing: 0.3 })).spacing).toBe('+0.3%');
    expect(feedbackContext(state({ spacing: -0.2, choice: { system: 'multiboard', connector: 'auto', attach: 'auto', slotPct: 0 } })).spacing).toBe('−0.2%');
    expect(buildFeedback({ version: 'v', comment: '', ...feedbackContext(state({ spacing: 0.3 })) }).body).toContain('\nSpacing: +0.3%');
  });

  it('reports the board thickness the user set on Skadis when it is not 5 mm (L4c1), after Spacing; never on a slot board', () => {
    expect('boardThickness' in feedbackContext(state())).toBe(false);
    expect('boardThickness' in feedbackContext(state({ boardT: null }))).toBe(false);
    expect(feedbackContext(state({ boardT: 4 })).boardThickness).toBe('4 mm');
    expect(feedbackContext(state({ boardT: 4.85 })).boardThickness).toBe('4.85 mm');
    for (const system of ['multiboard', 'opengrid']) {
      expect('boardThickness' in feedbackContext(state({ boardT: 4, choice: { system, connector: 'auto', attach: 'auto', slotPct: 0 } }))).toBe(false);
    }
    const body = buildFeedback({ version: 'v', comment: '', ...feedbackContext(state({ boardT: 4, spacing: 0.3 })) }).body;
    expect(body).toContain('\nSpacing: +0.3%\nBoard thickness: 4 mm');
    expect(buildFeedback({ version: 'v', comment: '', ...feedbackContext(state()) }).body).not.toContain('Board thickness');
  });

  it('gives a layout the pattern name, with no span, and the orientation as chosen', () => {
    const pattern = SKADIS.connectors[0]?.patterns[1];
    if (!pattern) throw new Error('no pattern');
    const place = {
      selected: 0,
      result: { suggestions: [{ patternId: pattern.id, label: `${pattern.label} · 96 × 32 mm`, placement: { connectorId: 'skadis.hook' } }] },
      build: { ok: true, summary: { widthMargin: 0 } },
    } as unknown as NonNullable<Parameters<typeof feedbackContext>[0]['place']>;
    const ctx = feedbackContext(state({ place, orientation: 'on-side', exportFormat: 'stl' }));
    expect(ctx).toMatchObject({ connector: 'Skadis hook', layout: pattern.label, format: 'STL', orientation: 'On its side' });
    expect(ctx.hooks).toBeUndefined();
    expect(JSON.stringify(ctx)).not.toMatch(/\d|mm/);
    // The user's narrowing (§6.12), a setting, not a measurement of the model.
    const narrowed = feedbackContext(state({ place: { ...place, build: { ok: true, summary: { widthMargin: 0.1 } } } as typeof place, orientation: 'on-side' }));
    expect(narrowed.hooks).toBe('narrowed 0.1 mm');
    expect(buildFeedback({ ...BASE, ...narrowed }).body).toContain('Hooks: narrowed 0.1 mm');
  });
});
