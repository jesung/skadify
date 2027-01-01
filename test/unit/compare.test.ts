// The layout comparison's columns (B3a): the engine's layouts, the suggested one first, the styles not built greyed at
// the end; every cell the facts module's output; and the connectors' volume from the preview mesh without the engine.
import { beforeAll, describe, expect, it } from 'vitest';
import { mountContext } from '../../src/analysis/mountFrame';
import { comparison, kindOf, layoutName, narrowTop, pickedFacts, pickedSuggestion, volumeBehind, warningWords } from '../../src/app/compare';
import { NOT_ON_CARDS, WARNING_TEXT } from '../../src/app/strings';
import { LAYOUT_NAME, NARROW_TOP, SLOTS_NAME, UNFIT_REASON, USE_SUGGESTS } from '../../src/app/copy/hooks';
import { beyondPrinted, FACT_LABELS, layoutFacts, lockRoomLine, styleFacts } from '../../src/app/layoutFacts';
import { spreadWarningText } from '../../src/app/copy/spacing';
import { spreadWarning, withSpacing } from '../../src/app/spacing';
import type { PlaceState } from '../../src/app/store';
import { filamentText } from '../../src/build/filament';
import type { BuildSummary } from '../../src/build/apply';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Plane, TriMesh, Vec3 } from '../../src/geom/types';
import { suggest, type SearchInput } from '../../src/placement/search';
import { siteAt, type Points } from '../../src/systems/lattice';
import { HOOK, SKADIS } from '../../src/systems/skadis';
import type { Placement, SuggestResult, Suggestion } from '../../src/systems/types';
import { binOnPlate, box, invertedT, slab } from '../fixtures/gen';

const BACK10: Plane = { n: [0, -1, 0], d: 10 };

async function inputOf(mesh: TriMesh, plane: Plane, up: Vec3 = [0, 0, 1]): Promise<SearchInput> {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, plane, up, props.com ?? [0, 0, 0], props.volume, NO_PACE);
  return { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
}
const resultOf = async (systemId: string, input: SearchInput): Promise<SuggestResult> => {
  const { suggestions, failure, ...rest } = await suggest({ systemId, connectorId: 'auto', attach: 'auto', params: {} }, input, NO_PACE);
  const first = suggestions[0];
  return { connectorId: first?.placement.connectorId ?? '', attach: first?.placement.attach ?? 'fused', suggestions, failure, ...(rest as object) } as SuggestResult;
};
const none = (): undefined => undefined;
/** The wide-spacing warning's words for a placement built at Spacing `pct` and narrowing `margin`, as Fit and Review word it. */
const spreadText = (placement: Placement, pct = 0, margin = 0): string | null => {
  const w = spreadWarning(withSpacing(placement, pct), margin);
  return w ? spreadWarningText(w) : null;
};

let wide: SuggestResult;
let wideInput: SearchInput;
beforeAll(async () => {
  wideInput = await inputOf(await box(200, 20, 160), BACK10);
  wide = await resultOf('skadis', wideInput);
}, 60_000);

describe('app/compare: the columns', () => {
  it('one column per layout the engine returned, in its order, nothing suggested without a Use answer', () => {
    for (const use of [null, 'unsure'] as const) {
      const view = comparison(wide, 'skadis', use, none);
      expect(view.slots).toBe(false);
      expect(view.columns.map((c) => c.id)).toEqual(wide.suggestions.map((s) => s.id));
      expect(view.columns.map((c) => c.index)).toEqual(wide.suggestions.map((_, i) => i));
      expect(view.columns.every((c) => c.suggested === null && c.unfit === null)).toBe(true);
      expect(view.others).toEqual([]);
    }
  });

  it('the plain names, by style; a style without one shows the registry’s label', () => {
    const view = comparison(wide, 'skadis', null, none);
    // Whichever styles the engine returned for this part (no fixed set): each under its plain name, none twice.
    expect(view.columns.map((c) => c.kind)).toEqual(wide.suggestions.map((s) => s.style));
    expect(new Set(view.columns.map((c) => c.name)).size).toBe(view.columns.length);
    for (const c of view.columns) expect(c.name).toBe(LAYOUT_NAME[c.kind]);
    const s = wide.suggestions[0] as Suggestion;
    const renamed: SuggestResult = { ...wide, suggestions: [{ ...s, style: 'a-new-style' }] };
    expect(layoutName(renamed, 'skadis', renamed.suggestions[0] as Suggestion)).toBe(s.label);
    expect(layoutName(wide, 'skadis', { ...s, style: undefined } as unknown as Suggestion)).toBe(s.label);
  });

  it.each([
    ['often', 'balanced'],
    ['rarely', 'balanced'],
    ['light', 'top'],
  ] as const)('Use %s: the %s column comes first with the one Suggested mark and its reason; the rest keep the engine’s order', (use, style) => {
    const view = comparison(wide, 'skadis', use, none);
    expect(view.columns[0]).toMatchObject({ kind: style, suggested: USE_SUGGESTS[use]?.reason });
    expect(view.columns.filter((c) => c.suggested !== null)).toHaveLength(1);
    expect(view.columns.slice(1).map((c) => c.id)).toEqual(wide.suggestions.filter((s) => s.style !== style).map((s) => s.id));
    // The index is still the engine's, whatever the column order.
    for (const c of view.columns) expect(wide.suggestions[c.index as number]?.id).toBe(c.id);
  });

  it('every cell is layoutFacts’ output for that layout, with the volume its preview gave', () => {
    const volumes = new Map(wide.suggestions.map((s, i) => [s.id, 2000 + 700 * i]));
    const view = comparison(wide, 'skadis', 'often', (id) => volumes.get(id));
    for (const c of view.columns) {
      const s = wide.suggestions[c.index as number] as Suggestion;
      expect(c.rows).toEqual(layoutFacts({ placement: s.placement, addedMm3: volumes.get(s.id) as number, spread: spreadText(s.placement) }));
      expect(c.rows.map((r) => r.label)).toEqual([FACT_LABELS.lifts, FACT_LABELS.swings, FACT_LABELS.filament, FACT_LABELS.pieces, FACT_LABELS.fits]);
      expect(c.rows[2]).toMatchObject({ value: filamentText(volumes.get(s.id) as number), small: 'PLA, connectors only' });
    }
    // Before a preview arrives the filament cell is the module's unknown.
    expect(comparison(wide, 'skadis', null, none).columns.every((c) => c.rows[2]?.value === '—')).toBe(true);
  });

  it('the wide-spacing warning (owner decision 19) is kept per column, as the "Fits your part?" row’s small print, at the Spacing set', () => {
    // Which layouts are wide enough to warn is the engine's and app/spacing.ts's to say: this part has some of each.
    const warned = wide.suggestions.filter((s) => spreadText(s.placement) !== null);
    expect(warned.length).toBeGreaterThan(0);
    for (const pct of [0, 0.3]) {
      const view = comparison(wide, 'skadis', null, none, pct);
      for (const c of view.columns) {
        const s = wide.suggestions[c.index as number] as Suggestion;
        const text = spreadText(s.placement, pct);
        expect(c.rows[4]).toEqual(text === null ? { key: 'fits', label: FACT_LABELS.fits, value: 'Yes' } : { key: 'fits', label: FACT_LABELS.fits, value: 'Yes', small: text });
      }
    }
    const first = warned[0] as Suggestion;
    const at = (pct: number): string | undefined => comparison(wide, 'skadis', null, none, pct).columns.find((c) => c.id === first.id)?.rows[4]?.small;
    expect(at(0)).toMatch(/apart: the outer ones may not go in if your print shrinks more than/);
    // Without the argument, Spacing is 0.
    expect(comparison(wide, 'skadis', null, none).columns.find((c) => c.id === first.id)?.rows[4]?.small).toBe(at(0));
    expect(at(0.3)).not.toBe(at(0));
  });

  it('every column whose top hooks leave room for a lock plug carries the room line; the rows say the layout as built (GF14)', () => {
    const view = comparison(wide, 'skadis', null, none);
    // Every layout on this part has room: each column says so under it, and none of them has a Lock-plug ready kind.
    expect(view.columns.map((c) => c.kind)).not.toContain('lock');
    expect(view.columns.filter((c) => c.lockLine !== null)).toHaveLength(wide.suggestions.length);
    for (const c of view.columns) {
      const s = wide.suggestions[c.index as number] as Suggestion;
      expect(c.lockLine, c.kind).toBe(lockRoomLine(s.lockFree as number));
      expect(c.lockLine, c.kind).toMatch(/^Room for a lock plug: about \d+\.\d mm is free above each top hook\.$/);
      // Option A (owner decision 68): the plug is said under the column, never in the rows.
      expect(c.rows[0]?.value, c.kind).toBe('Yes');
      expect(c.rows[3]?.value, c.kind).toBe('1');
    }
    // A layout without room has no line.
    const [first, ...rest] = wide.suggestions as [Suggestion, ...Suggestion[]];
    const { lockFree: _, ...noRoom } = first;
    const without = comparison({ ...wide, suggestions: [noRoom, ...rest] }, 'skadis', null, none);
    expect(without.columns.find((c) => c.id === first.id)?.lockLine).toBeNull();
    expect(without.columns.filter((c) => c.lockLine !== null)).toHaveLength(rest.length);
  });

  it('Use often: the reason and the mark sit on Balanced while its top hooks leave room; without room, neither (GF14)', () => {
    const balanced = wide.suggestions.find((s) => s.style === 'balanced') as Suggestion;
    expect(balanced.lockFree).toBeDefined();
    const view = comparison(wide, 'skadis', 'often', none);
    expect(view.columns[0]).toMatchObject({ id: balanced.id, kind: 'balanced', suggested: 'only a lock plug stops it lifting off when you pull things out' });
    expect(view.columns.filter((c) => c.suggested !== null)).toHaveLength(1);
    // The same layout without room: the reason names a lock plug, so it does not hold; no column carries the mark, and
    // the columns keep the engine's order.
    const { lockFree: _, ...noRoom } = balanced;
    const without: SuggestResult = { ...wide, suggestions: wide.suggestions.map((s) => (s === balanced ? noRoom : s)) };
    const bare = comparison(without, 'skadis', 'often', none);
    expect(bare.columns.every((c) => c.suggested === null)).toBe(true);
    expect(bare.columns.map((c) => c.id)).toEqual(wide.suggestions.map((s) => s.id));
  });

  it('a layout keeps the engine’s warnings in plain words, but the one its rows say and the one Print says', () => {
    const s = wide.suggestions[0] as Suggestion;
    const warned: Suggestion = {
      ...s,
      warnings: [
        { code: 'com-above-hooks', severity: 'warn' },
        { code: 'single-pivot', severity: 'warn' },
        { code: 'needs-side-print', severity: 'info' },
        { code: 'wider-than-board', severity: 'info' },
        { code: 'a-code-without-words', severity: 'info' },
      ],
    };
    const codes = warned.warnings.map((w) => w.code);
    expect(warningWords(codes, WARNING_TEXT, NOT_ON_CARDS)).toEqual(['Its weight sits above the connectors, so it can tip forward.', 'Wider than the narrowest board (36 cm).']);
    const view = comparison({ ...wide, suggestions: [warned, ...wide.suggestions.slice(1)] }, 'skadis', null, none);
    expect(view.columns[0]?.warnings).toEqual(codes);
    for (const c of comparison(wide, 'skadis', null, none).columns) expect(c.warnings).toEqual((wide.suggestions[c.index as number] as Suggestion).warnings.map((w) => w.code));
  });

  it('styles with no layout come last, greyed, from styleFacts, with the reason and no index', () => {
    // Whatever the engine leaves out: here two styles are taken away from a full result.
    const kept = wide.suggestions.filter((s) => s.style !== 'all-rows' && s.style !== 'balanced');
    const view = comparison({ ...wide, suggestions: kept }, 'skadis', 'often', none);
    expect(view.columns.slice(0, kept.length).map((c) => c.id)).toEqual(kept.map((s) => s.id));
    const greyed = view.columns.slice(kept.length);
    expect(greyed.map((c) => c.kind)).toEqual(['balanced', 'all-rows']);
    for (const c of greyed) {
      expect(c).toMatchObject({ index: null, unfit: UNFIT_REASON, suggested: null, lockLine: null, warnings: [], id: `style:${c.kind}`, name: LAYOUT_NAME[c.kind] });
      expect(c.rows).toEqual(styleFacts(HOOK, c.kind, UNFIT_REASON));
      expect(c.rows[4]).toMatchObject({ value: 'No', small: UNFIT_REASON });
    }
    // The suggested style is not built: no mark anywhere.
    expect(view.columns.every((c) => c.suggested === null)).toBe(true);
    expect(view.others).toEqual([]);
  });

  it('Beta: a built column is tagged exactly when its layout is beyond what was printed; a greyed column never', async () => {
    // The 200 × 160 back: its top hooks are 160 mm apart, so every layout is tagged.
    const view = comparison(wide, 'skadis', 'often', none);
    for (const c of view.columns) expect(c.beta, c.kind).toBe(beyondPrinted((wide.suggestions[c.index as number] as Suggestion).placement));
    expect(view.columns.some((c) => c.beta)).toBe(true);
    // Greyed: not built, so nothing of it was or was not printed.
    const kept = wide.suggestions.filter((s) => s.style !== 'all-rows' && s.style !== 'balanced');
    const some = comparison({ ...wide, suggestions: kept }, 'skadis', 'often', none);
    expect(some.columns.filter((c) => c.unfit !== null).map((c) => c.beta)).toEqual([false, false]);
    expect(comparison({ ...wide, suggestions: kept.slice(0, 1) }, 'skadis', 'often', none).others.every((c) => !c.beta)).toBe(true);
    // A layout within what was printed is not tagged: the first layout cut down to its first hook, and to a pair
    // 80 mm apart in one row. A pair 120 mm apart is.
    const first = wide.suggestions[0] as Suggestion;
    const [i = 0, j = 0] = first.placement.items[0]?.site ?? [];
    const within = (sites: [number, number][]): Suggestion => ({ ...first, placement: { ...first.placement, items: sites.map((site) => ({ site, role: 'primary' as const })) } });
    for (const s of [within([[i, j]]), within([[i, j], [i + 2, j]])]) {
      expect(comparison({ ...wide, suggestions: [s] }, 'skadis', null, none).columns[0]).toMatchObject({ id: first.id, beta: false });
    }
    expect(comparison({ ...wide, suggestions: [within([[i, j], [i + 3, j]])] }, 'skadis', null, none).columns[0]?.beta).toBe(true);
  });

  it('Beta on real parts: 70 × 90 and 40 × 40 backs have no tagged column, a 200 × 160 back only tagged ones, a 90 × 170 back three and one not', async () => {
    const spans = (s: Suggestion): [number, number] => {
      const sites = s.placement.items.map((it) => siteAt(SKADIS.lattice as Points, s.placement.t, it.site));
      const [xs, zs] = [sites.map((p) => p[0]), sites.map((p) => p[1])];
      return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
    };
    const found = async (w: number, h: number) => {
      const result = await resultOf('skadis', await inputOf(await box(w, 20, h), BACK10));
      const view = comparison(result, 'skadis', 'unsure', none);
      for (const c of view.columns.filter((x) => x.index !== null)) expect(c.beta).toBe(beyondPrinted((result.suggestions[c.index as number] as Suggestion).placement));
      return { result, view, tagged: view.columns.map((c): [string, boolean | 'greyed'] => [c.kind, c.unfit !== null ? 'greyed' : c.beta]) };
    };
    // The feet of "Hook and anti-swing foot" lie 80 mm below its top hooks: within 100.
    expect((await found(70, 90)).tagged).toEqual([['balanced', false], ['hook-tab', false], ['top', false], ['all-rows', 'greyed']]);
    const small = await found(40, 40);
    expect(small.result.suggestions.find((s) => s.style === 'top')?.placement.items).toHaveLength(1);
    expect(small.tagged).toEqual([['balanced', false], ['hook-tab', false], ['top', false], ['all-rows', 'greyed']]);
    // The 200 × 160 back: its top hooks are 160 mm apart in every layout.
    expect((await found(200, 160)).tagged).toEqual([['balanced', true], ['hook-tab', true], ['all-rows', true], ['top', true]]);
    // The mixed back, which the e2e tests of a tagged and an untagged column in one comparison stand on: all four
    // built, three beyond 100 mm down, and "Top hooks only" with its two hooks 80 mm apart, the line itself.
    const mixed = await found(90, 170);
    expect(mixed.tagged).toEqual([['balanced', true], ['hook-tab', true], ['all-rows', true], ['top', false]]);
    expect(mixed.view.others).toEqual([]);
    // Style, hooks, tabs, mm across, mm down.
    expect(mixed.result.suggestions.map((s) => [s.style, s.placement.items.filter((it) => it.role === 'primary').length, s.placement.items.filter((it) => it.role === 'secondary').length, ...spans(s)])).toEqual([
      ['balanced', 4, 0, 80, 120],
      ['hook-tab', 2, 2, 80, 160],
      ['all-rows', 8, 0, 80, 120],
      ['top', 2, 0, 80, 0],
    ]);
    // The same for every Use answer; after "It holds something light", "Top hooks only" comes first.
    for (const use of [null, 'often', 'rarely'] as const) expect(comparison(mixed.result, 'skadis', use, none).columns.map((c) => [c.kind, c.beta])).toEqual(mixed.tagged);
    expect(comparison(mixed.result, 'skadis', 'light', none).columns.map((c) => [c.kind, c.beta])).toEqual([['top', false], ['balanced', true], ['hook-tab', true], ['all-rows', true]]);
  }, 60_000);

  it.each(['multiboard', 'opengrid'])('Beta: %s’s one column is never tagged', async (systemId) => {
    const result = await resultOf(systemId, await inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 }));
    expect(comparison(result, systemId, 'often', none).columns.map((c) => c.beta)).toEqual([false]);
  });

  it('only one layout fits: one column, the others listed with their reasons', () => {
    const only = wide.suggestions.filter((s) => s.style === 'top');
    const view = comparison({ ...wide, suggestions: only }, 'skadis', 'light', none);
    expect(view.columns).toHaveLength(1);
    expect(view.columns[0]).toMatchObject({ kind: 'top', suggested: USE_SUGGESTS.light?.reason });
    expect(view.others.map((c) => c.kind).sort()).toEqual(['all-rows', 'balanced', 'hook-tab']);
    expect(view.others.every((c) => c.unfit === UNFIT_REASON)).toBe(true);
  });

  it('a real part that lacks styles: the slab’s missing styles are greyed, never invented', async () => {
    const result = await resultOf('skadis', await inputOf(await slab(), BACK10));
    const view = comparison(result, 'skadis', null, none);
    const built = new Set(result.suggestions.map((s) => s.style));
    const missing = (HOOK.styles ?? []).filter((st) => !built.has(st.id)).map((st) => st.id);
    expect(missing.length).toBeGreaterThan(0);
    expect(view.columns.filter((c) => c.unfit !== null).map((c) => c.kind)).toEqual(missing);
    expect(view.columns.filter((c) => c.unfit === null)).toHaveLength(result.suggestions.length);
  });

  it.each(['multiboard', 'opengrid'])('%s: a single column, "Slots on a backing plate", the same rows, nothing greyed, nothing suggested', async (systemId) => {
    const result = await resultOf(systemId, await inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 }));
    expect(result.suggestions.length).toBeGreaterThan(0);
    const view = comparison(result, systemId, 'often', none);
    const first = result.suggestions[0] as Suggestion;
    expect(view).toMatchObject({ slots: true, others: [] });
    expect(view.columns).toHaveLength(1);
    expect(view.columns[0]).toMatchObject({ id: first.id, index: 0, name: SLOTS_NAME, suggested: null, unfit: null, lockLine: null, note: null });
    expect(view.columns[0]?.rows).toEqual(layoutFacts({ placement: first.placement, addedMm3: null }));
    expect(view.columns[0]?.rows[0]?.value).toBe('Yes: it slides up off the snaps');
    expect(view.columns[0]?.kind).toBe('slots');
    expect(kindOf(first)).toBe('slots');
    // Names, cells and reasons never say "hook" on a slot board (the layout's id may).
    expect(JSON.stringify(view.columns.map((c) => [c.name, c.rows, c.unfit, c.note]))).not.toMatch(/hook/i);
  });

  it('the narrow-top line: one hook on top and two in a lower row, read from the items', async () => {
    const result = await resultOf('skadis', await inputOf(await invertedT(), BACK10));
    const view = comparison(result, 'skadis', null, none);
    for (const c of view.columns.filter((x) => x.index !== null)) {
      const s = result.suggestions[c.index as number] as Suggestion;
      expect(c.note, s.patternId).toBe(narrowTop(s.placement) ? NARROW_TOP : null);
    }
    const base = (wide.suggestions[0] as Suggestion).placement;
    const at = (...sites: [number, number][]) => ({ ...base, items: sites.map((site) => ({ site, role: 'primary' as const })) });
    expect(narrowTop(at([0, 2], [-2, 0], [2, 0]))).toBe(true);
    expect(narrowTop(at([-1, 2], [1, 2], [-2, 0], [2, 0]))).toBe(false);
    expect(narrowTop(at([0, 2], [0, 0]))).toBe(false);
    expect(narrowTop(at([0, 2]))).toBe(false);
  });
});

describe('app/compare: the pick', () => {
  const place = (selected: number): PlaceState => ({ result: wide, selected, preview: null, build: null });

  it('picked: the chosen layout is of the picked kind and nothing is being compared', () => {
    const s = wide.suggestions[1] as Suggestion;
    expect(pickedSuggestion({ place: place(1), layoutKind: kindOf(s), comparePreview: null })).toBe(s);
    expect(pickedSuggestion({ place: place(1), layoutKind: null, comparePreview: null })).toBeNull();
    expect(pickedSuggestion({ place: place(1), layoutKind: kindOf(s), comparePreview: 1 })).toBeNull();
    expect(pickedSuggestion({ place: place(0), layoutKind: kindOf(s), comparePreview: null })).toBeNull();
    expect(pickedSuggestion({ place: null, layoutKind: kindOf(s), comparePreview: null })).toBeNull();
  });

  it('the summary after a pick reads the same function: the preview’s volume, then the build’s added volume', () => {
    const s = wide.suggestions[0] as Suggestion;
    const mesh = { positions: new Float32Array(), indices: new Uint32Array() };
    const unknown = pickedFacts(place(0), s, undefined);
    expect(unknown).toEqual(layoutFacts({ placement: s.placement, addedMm3: null, spread: spreadText(s.placement) }));
    expect(pickedFacts(place(0), s, { mesh, addedMm3: 2400, spacing: 0 })[2]?.value).toBe(filamentText(2400));
    const built: PlaceState = { ...place(0), build: { ok: true, summary: { volumeBefore: 100_000, volumeAfter: 105_000 } as BuildSummary } };
    expect(pickedFacts(built, s, { mesh, addedMm3: 2400, spacing: 0 })[2]?.value).toBe(filamentText(5000));
  });

  it('the summary keeps the wide-spacing warning: for Spacing as set before the build answers, then for the build’s own Spacing, at the set hook width whether or not the build is narrowed (the lead’s default under decision 85, question 8)', () => {
    const s = wide.suggestions.find((x) => spreadText(x.placement) !== null) as Suggestion;
    const index = wide.suggestions.indexOf(s);
    const small = (p: PlaceState, spacing?: number): string | undefined => pickedFacts(p, s, undefined, spacing)[4]?.small;
    expect(small(place(index))).toBe(spreadText(s.placement) as string);
    expect(small(place(index), 0.3)).toBe(spreadText(s.placement, 0.3) as string);
    // Built at another Spacing than is set now (a change under way), and narrower: the build's own Spacing is said, and
    // the narrowing is not counted as play (supports make the printed hook wider than built), though counted it would
    // leave no warning to say.
    const summary = { volumeBefore: 1, volumeAfter: 2, widthMargin: 0.1, spread: { pct: 0.2, moved: 0, nearEdge: 0, margin: 0 } } as unknown as BuildSummary;
    const built: PlaceState = { ...place(index), build: { ok: true, summary } };
    expect(spreadText(s.placement, 0.2, 0.1)).toBeNull();
    expect(small(built, 0.3)).toBe(spreadText(s.placement, 0.2, 0) as string);
    expect(small(built, 0.3)).not.toBe(small(place(index), 0.3));
    // Built at its own Spacing without the narrowing: the same warning, letter for letter.
    const plain: PlaceState = { ...place(index), build: { ok: true, summary: { ...summary, widthMargin: 0 } as BuildSummary } };
    expect(small(plain, 0.3)).toBe(small(built, 0.3));
    expect(small(plain, 0.3)).not.toBe(small(place(index), 0.3));
  });
});

describe('app/compare: the connectors’ volume from the preview mesh', () => {
  it('equals build/preview’s connectorVolume for every layout of two parts', async () => {
    const bridge = await import('../../src/geom/manifoldBridge');
    const preview = await import('../../src/build/preview');
    const m = await bridge.manifold();
    const parts: [SuggestResult, SearchInput][] = [[wide, wideInput]];
    const bin = await inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 });
    parts.push([await resultOf('skadis', bin), bin], [await resultOf('multiboard', bin), bin]);
    let checked = 0;
    for (const [result, input] of parts) {
      for (const s of result.suggestions) {
        const exact = preview.connectorVolume(m, s.placement, input.mount);
        const mine = volumeBehind(preview.previewMesh(m, s.placement, input.mount), input.mount.frame);
        expect(exact).toBeGreaterThan(100);
        // Float32 positions: within a part in a thousand, far inside a gram's rounding.
        expect(Math.abs(mine - exact) / exact, `${s.placement.systemId} ${s.patternId}`).toBeLessThan(1e-3);
        expect(filamentText(mine)).toBe(filamentText(exact));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(6);
  }, 120_000);

  it('a cube straddling the back plane counts only what is behind it', () => {
    // A 10 mm cube, y from −4 to 6, in a frame where W is M.
    const p = [0, -4, 0, 10, -4, 0, 10, 6, 0, 0, 6, 0, 0, -4, 10, 10, -4, 10, 10, 6, 10, 0, 6, 10];
    const i = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 3, 0, 4, 3, 4, 7];
    const identity = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
    const cube = { positions: Float32Array.from(p), indices: Uint32Array.from(i) };
    expect(volumeBehind(cube, { T_WM: identity as never })).toBeCloseTo(600, 6);
    expect(volumeBehind({ positions: new Float32Array(), indices: new Uint32Array() }, { T_WM: identity as never })).toBe(0);
  });
});
