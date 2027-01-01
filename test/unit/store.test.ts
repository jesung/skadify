import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import type { BuildSummary } from '../../src/build/apply';
import { describe, expect, it } from 'vitest';
import { ModelStep } from '../../src/ui/steps/ModelStep';
import { chosenBack, resolvedOrientation, createStore, hasList, initialState, modelBanners, selectedSuggestion, upOf, type AppState, type PlaceState } from '../../src/app/store';
import type { BackCandidate } from '../../src/geom/types';
import type { ModelData } from '../../src/geom/types';

const SUMMARY: BuildSummary = {
  mode: 'merged',
  bodies: 1,
  looseParts: [],
  volumeBefore: 1,
  volumeAfter: 2,
  triangles: 12,
  warnings: [],
  orientation: { auto: 'original', autoReason: null, autoWhy: null, printability: 0, recommend: 'on-side', recommendReason: 'r', supports: { original: 'hung-plate', 'on-side': 'flat', 'as-hung': 'hung-plate' }, tabs: true, widens: { original: false, 'on-side': true, 'as-hung': false }, width: 4.6, widthAt: { original: 4.6, 'on-side': 4.2, 'as-hung': 4.6 }, plate: null },
  widthMargin: 0,
};

describe('app/store', () => {
  it('starts empty', () => {
    expect(initialState).toEqual({
      phase: 'empty',
      busy: null,
      error: null,
      fileName: null,
      model: null,
      dismissed: [],
      back: null,
      up: null,
      mount: null,
      choice: { system: 'skadis', connector: 'auto', attach: 'auto', slotPct: 0 },
      place: null,
      exportFormat: '3mf-merged',
      orientation: 'auto',
      spacing: 0,
      boardT: null,
      flow: { answered: {}, open: null, returnTo: null },
      use: null,
      fit: null,
      remembered: { board: false, use: false, fit: false },
      hookEdit: null,
      comparePreview: null,
      layoutKind: null,
      downloaded: false,
      kept: null,
    });
    expect(createStore().get()).toBe(initialState);
  });

  it('merges a patch into a new object', () => {
    const store = createStore();
    const before = store.get();
    store.set({ phase: 'loading', busy: { stage: 'read', frac: null } });
    expect(store.get()).not.toBe(before);
    expect(store.get()).toEqual({ ...initialState, phase: 'loading', busy: { stage: 'read', frac: null } });
    expect(before).toEqual(initialState);
  });

  it('passes every update through the normaliser, with the state before and the state patched', () => {
    const seen: Array<[AppState, AppState]> = [];
    const store = createStore(initialState, (prev, next) => {
      seen.push([prev, next]);
      return { ...next, narrower: true };
    });
    store.set({ phase: 'loading' });
    expect(seen).toEqual([[initialState, { ...initialState, phase: 'loading' }]]);
    expect(store.get()).toEqual({ ...initialState, phase: 'loading', narrower: true });
  });

  it('calls listeners synchronously with the new state, in subscription order, until unsubscribed', () => {
    const store = createStore();
    const seen: Array<[string, AppState]> = [];
    const stopA = store.subscribe((state) => seen.push(['a', state]));
    store.subscribe((state) => seen.push(['b', state]));
    store.set({ phase: 'loading' });
    const loading = store.get();
    expect(seen).toEqual([
      ['a', loading],
      ['b', loading],
    ]);
    expect(seen[0]?.[1]).toBe(loading);

    stopA();
    store.set({ phase: 'empty' });
    expect(seen.map(([name]) => name)).toEqual(['a', 'b', 'b']);
  });

  it('shows the unit, not-solid and proxy banners when each applies and is not dismissed, in that order', () => {
    const proxy = { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2), ranges: [{ triStart: 0, triCount: 1 }] };
    const body = { name: 'B0', triStart: 0, triCount: 1, solid: true, included: true };
    const open = [{ ...body, solid: false }];
    const unit: ModelData['unit'] = { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null };
    const suggested: ModelData['unit'] = { ...unit, suggestion: { unit: 'inch', scaleToMm: 25.4, resultingMaxExtent: 254, alternatives: [] } };
    // Only the fields the banners read.
    const model = (patch: Partial<ModelData>): ModelData => ({ unit, bodies: [body], proxy: null, notes: [], ...patch }) as ModelData;
    expect(modelBanners(model({}), [])).toEqual([]);
    expect(modelBanners(model({ proxy }), [])).toEqual(['proxy']);
    expect(modelBanners(model({ proxy, bodies: open, unit: suggested }), [])).toEqual(['unit', 'not-solid', 'proxy']);
    expect(modelBanners(model({ proxy, bodies: open, unit: suggested }), ['not-solid'])).toEqual(['unit', 'proxy']);
    expect(modelBanners(model({ proxy }), ['proxy'])).toEqual([]);
    // Each condition alone: a declared unit, an applied unit other than mm, a left-out open body.
    expect(modelBanners(model({ unit: { ...suggested, declared: 'mm' } }), [])).toEqual([]);
    expect(modelBanners(model({ unit: { ...suggested, applied: 'inch' } }), [])).toEqual([]);
    expect(modelBanners(model({ bodies: [{ ...body, solid: false, included: false }] }), [])).toEqual([]);
    // What the reader had to say (io/notes) is last, and opens the panel as a banner does; it is still returned with the other three dismissed (no caller dismisses it).
    expect(modelBanners(model({ notes: ['x'] }), [])).toEqual(['notes']);
    expect(modelBanners(model({ proxy, bodies: open, unit: suggested, notes: ['x', 'y'] }), [])).toEqual(['unit', 'not-solid', 'proxy', 'notes']);
    expect(modelBanners(model({ proxy, bodies: open, unit: suggested, notes: ['x'] }), ['unit', 'not-solid', 'proxy'])).toEqual(['notes']);
    expect(modelBanners(model({ proxy, notes: ['x'] }), ['not-solid'])).toEqual(['proxy', 'notes']);
  });

  it('hasList: a note, a triangle turned, or a unit that is not the file’s own; nothing else about the model', () => {
    const unit: ModelData['unit'] = { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null };
    const report = { welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped: 0 };
    // Only the fields the list reads.
    const model = (patch: Partial<ModelData>): ModelData => ({ unit, report, notes: [], ...patch }) as ModelData;
    expect(hasList(model({}))).toBe(false);
    expect(hasList(model({ notes: ['x'] }))).toBe(true);
    expect(hasList(model({ report: { ...report, flipped: 1 } }))).toBe(true);
    // The unit: mm stands for a file that names none.
    expect(hasList(model({ unit: { ...unit, applied: 'inch', scaleToMm: 25.4 } }))).toBe(true);
    expect(hasList(model({ unit: { ...unit, declared: 'inch', applied: 'inch', scaleToMm: 25.4 } }))).toBe(false);
    expect(hasList(model({ unit: { ...unit, declared: 'inch' } }))).toBe(true);
    expect(hasList(model({ unit: { ...unit, declared: 'mm' } }))).toBe(false);
    // What the repair does and no line says: welded corners, and a count the worker has already made a sentence of.
    expect(hasList(model({ report: { ...report, welded: 127, holesFilled: 2, degenerate: 10, duplicate: 1, openEdges: 4 } }))).toBe(false);
  });

  it('Model’s panel shows its list exactly when hasList says so, with a line for each thing it counts ("Your part" opens the panel by it)', () => {
    const unit: ModelData['unit'] = { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null };
    const report = { welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped: 0 };
    const model = (patch: Partial<ModelData>): ModelData =>
      ({
        mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) },
        bodies: [{ name: 'Body 1', triStart: 0, triCount: 1, solid: true, included: true }],
        format: 'stl',
        unit,
        bbox: { min: [0, 0, 0], max: [100, 20, 60] },
        volume: 1,
        comM: [0, 0, 0],
        report,
        proxy: null,
        notes: [],
        ...patch,
      }) as ModelData;
    const panel = (m: ModelData): string =>
      renderToString(
        h(ModelStep, { shown: true, model: m, fileName: 'a.stl', dismissed: [], system: 'skadis', locked: false, updating: false, loading: false, stage: null, onPrimary: () => {}, onReplace: () => {}, onUnit: () => {}, onBody: () => {}, onDismiss: () => {} }),
      );
    const lines = (html: string): number => (/data-testid="model-changes".*?<\/ul>/s.exec(html)?.[0].match(/<li/g) ?? []).length;
    const inch: ModelData['unit'] = { ...unit, applied: 'inch', scaleToMm: 25.4 };
    const cases: [Partial<ModelData>, number][] = [
      [{}, 0],
      [{ report: { ...report, welded: 127, holesFilled: 2, degenerate: 10 } }, 0],
      [{ notes: ['A hole in the model’s surface was filled.'] }, 1],
      [{ report: { ...report, flipped: 12 } }, 1],
      [{ unit: inch }, 1],
      [{ unit: { ...unit, declared: 'inch' } }, 1],
      [{ unit: { ...unit, declared: 'inch', applied: 'inch', scaleToMm: 25.4 } }, 0],
      [{ unit: inch, notes: ['x', 'y'], report: { ...report, flipped: 1 } }, 4],
    ];
    for (const [patch, n] of cases) {
      const m = model(patch);
      const html = panel(m);
      expect(html.includes('data-testid="model-changes"'), JSON.stringify(patch)).toBe(hasList(m));
      expect(lines(html), JSON.stringify(patch)).toBe(n);
      expect(hasList(m), JSON.stringify(patch)).toBe(n > 0);
    }
    // The order: the unit line, the worker's sentences, the triangles turned.
    const html = panel(model({ unit: inch, notes: ['First note.', 'Second note.'], report: { ...report, flipped: 2 } }));
    const at = ['The file does not say its unit', 'First note.', 'Second note.', '2 triangles facing inward were turned to face out.'].map((t) => html.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('names the candidate in use: the chosen one of the list, or the pick', () => {
    const face = (d: number): BackCandidate => ({
      source: 'hull', groupId: null, plane: { n: [0, -1, 0], d }, score: 0.5, terms: { a: 1, h: 1, dth: 1, c: 1, f: 0, bed: 0, openMul: 1, bedMul: 1 },
      fit: 0, contactArea: 1, twinOf: null, padSuggested: true, reasons: ['a', 'h'],
    });
    const [a, b, p] = [face(1), face(2), face(3)];
    expect(chosenBack({ candidates: [a, b], confidence: 1, chosen: 1, picked: null, confirmed: false })).toBe(b);
    expect(chosenBack({ candidates: [a, b], confidence: 1, chosen: 'picked', picked: p, confirmed: false })).toBe(p);
    expect(chosenBack({ candidates: [], confidence: 0, chosen: 0, picked: null, confirmed: false })).toBeNull();
  });

  it('upOf: the chosen up candidate turned by rollDeg about the back normal; null for an empty list', () => {
    const terms = { gOpen: 0, gPrior: 1, gLow: 0, gWide: 1 };
    const up = { candidates: [{ u: [0, 0, 1] as [number, number, number], score: 0.4, terms }], confidence: 1, chosen: 0, rollDeg: 0 };
    expect(upOf(up, [0, -1, 0])).toEqual([0, 0, 1]);
    expect(upOf({ ...up, rollDeg: 90 }, [0, -1, 0])?.map((x) => x + 0)).toEqual([-1, 0, 0]);
    expect(upOf({ ...up, rollDeg: 180 }, [0, -1, 0])?.map((x) => x + 0)).toEqual([0, 0, -1]);
    expect(upOf({ ...up, candidates: [] }, [0, -1, 0])).toBeNull();
  });

  it("resolvedOrientation: 'auto' is the build's default; an explicit choice is itself", () => {
    expect(resolvedOrientation('auto', SUMMARY)).toBe('original');
    expect(resolvedOrientation('auto', { ...SUMMARY, orientation: { ...SUMMARY.orientation, auto: 'on-side' } })).toBe('on-side');
    expect(resolvedOrientation('as-hung', SUMMARY)).toBe('as-hung');
  });

  it('selectedSuggestion: the chosen card, or null', () => {
    const s = { id: 's1' } as PlaceState['result']['suggestions'][number];
    const place: PlaceState = { result: { connectorId: 'skadis.hook', attach: 'fused', suggestions: [s, s], failure: null }, selected: 1, preview: null, build: null };
    expect(selectedSuggestion(place)).toBe(s);
    expect(selectedSuggestion({ ...place, selected: 2 })).toBeNull();
    expect(selectedSuggestion(null)).toBeNull();
  });
});
