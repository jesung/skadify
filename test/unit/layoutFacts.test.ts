// The layout comparison's facts (revamp review §2 changes 1–3): five rows in one order, computed from the placement, for
// every Skadis style, the triangle, edited layouts, and Multiboard / openGrid with one to three slots.
import { describe, expect, it } from 'vitest';
import { mountContext } from '../../src/analysis/mountFrame';
import { spreadWarning } from '../../src/app/spacing';
import { spreadWarningText } from '../../src/app/copy/spacing';
import { FACT_LABELS, layoutFacts, lockFreeHeight, lockRoomLine, steadinessOf, styleFacts, type FactRow } from '../../src/app/layoutFacts';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Plane, TriMesh, Vec3 } from '../../src/geom/types';
import { suggest, type SearchInput } from '../../src/placement/search';
import { HOOK } from '../../src/systems/skadis';
import type { Placement, Suggestion } from '../../src/systems/types';
import { binOnPlate, box, invertedT, peakedTop, slab, slopedTop, tower } from '../fixtures/gen';

const BACK10: Plane = { n: [0, -1, 0], d: 10 };

async function inputOf(mesh: TriMesh, plane: Plane, up: Vec3 = [0, 0, 1]): Promise<SearchInput> {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, plane, up, props.com ?? [0, 0, 0], props.volume, NO_PACE);
  return { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
}

const cards = async (systemId: string, input: SearchInput): Promise<Suggestion[]> =>
  (await suggest({ systemId, connectorId: 'auto', attach: 'auto', params: {} }, input, NO_PACE)).suggestions;

/** The rows as { label: value }. */
const table = (rows: FactRow[]): Record<string, string> => Object.fromEntries(rows.map((r) => [r.label, r.value]));
const factsOf = (s: Suggestion, addedMm3: number | null = 2419) => layoutFacts({ placement: s.placement, addedMm3 });

const ROWS = ['Lifts off if pulled up?', 'Swings or tips?', 'Added filament', 'Pieces to print', 'Fits your part?'];

const PARTS: [string, () => Promise<SearchInput>][] = [
  ['slab', async () => inputOf(await slab(), BACK10)],
  ['inverted T', async () => inputOf(await invertedT(), BACK10)],
  ['tower', async () => inputOf(await tower(), BACK10)],
  ['sloped top', async () => inputOf(await slopedTop(), BACK10)],
  ['peaked top', async () => inputOf(await peakedTop(), BACK10)],
  ['binOnPlate', async () => inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 })],
];

describe('app/layoutFacts', () => {
  it.each(PARTS)('%s: steadiness from the items equals every card’s pattern stability (Skadis, Multiboard, openGrid)', async (_, make) => {
    const input = await make();
    for (const systemId of ['skadis', 'multiboard', 'opengrid']) {
      for (const s of await cards(systemId, input)) {
        const { level, oneItem } = steadinessOf(s.placement);
        expect(level, `${systemId} ${s.patternId}`).toBe(s.stability);
        expect(oneItem).toBe(s.placement.items.length === 1);
        const rows = factsOf(s);
        expect(rows.map((r) => r.label)).toEqual(ROWS);
        expect(rows.map((r) => r.key)).toEqual(['lifts', 'swings', 'filament', 'pieces', 'fits']);
      }
    }
  }, 60_000);

  it('a 200 × 160 back: every Skadis style, with change 3’s copy; the rows say the layout as built, room or not', async () => {
    const byStyle = new Map((await cards('skadis', await inputOf(await box(200, 20, 160), BACK10))).map((s) => [s.style, s]));
    expect([...byStyle.keys()].sort()).toEqual(['all-rows', 'balanced', 'hook-tab', 'top'].sort());
    // Every card here has room for a lock plug (GF14). The plug is the user's own addition, said under the column
    // (`lockRoomLine`), never in the rows (owner decision 68, option A): it lifts off, and it is one piece.
    expect([...byStyle.values()].every((s) => s.lockFree !== undefined)).toBe(true);
    const facts = (style: string) => table(factsOf(byStyle.get(style) as Suggestion));
    const common = { 'Added filament': 'about 3 g', 'Fits your part?': 'Yes' };
    expect(facts('balanced')).toEqual({ ...common, 'Lifts off if pulled up?': 'Yes', 'Swings or tips?': 'Steady', 'Pieces to print': '1' });
    expect(facts('all-rows')).toEqual({ ...common, 'Lifts off if pulled up?': 'Yes', 'Swings or tips?': 'Steady', 'Pieces to print': '1' });
    expect(facts('hook-tab')).toEqual({ ...common, 'Lifts off if pulled up?': 'Yes', 'Swings or tips?': 'Does not swing', 'Pieces to print': '1' });
    expect(facts('top')).toEqual({ ...common, 'Lifts off if pulled up?': 'Yes', 'Swings or tips?': 'Can swing', 'Pieces to print': '1' });
    const filament = factsOf(byStyle.get('balanced') as Suggestion).find((r) => r.key === 'filament');
    expect(filament).toEqual({ key: 'filament', label: FACT_LABELS.filament, value: 'about 3 g', small: 'PLA, connectors only' });
    // Unknown volume: a dash, no small print.
    expect(factsOf(byStyle.get('balanced') as Suggestion, null).find((r) => r.key === 'filament')).toEqual({ key: 'filament', label: 'Added filament', value: '—' });
  });

  it('the peaked top’s triangle: one hook on top, two below, Steady, one piece', async () => {
    // The inverted T's Balanced is the trapezoid since the widest-stance method (owner decision 13).
    const tri = (await cards('skadis', await inputOf(await peakedTop(), BACK10))).find((s) => s.patternId === 'balanced-tri') as Suggestion;
    expect(steadinessOf(tri.placement)).toEqual({ level: 3, oneItem: false });
    expect(table(factsOf(tri))).toMatchObject({ 'Lifts off if pulled up?': 'Yes', 'Swings or tips?': 'Steady', 'Pieces to print': '1' });
  });

  describe('edited layouts read true', () => {
    const base: Placement = { kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, standoff: 0, t: [20, 0], items: [] };
    const at = (...items: [number, number, 'primary' | 'secondary'][]): Placement => ({ ...base, items: items.map(([i, j, role]) => ({ site: [i, j], role })) });
    const swings = (p: Placement) => table(layoutFacts({ placement: p, addedMm3: null }))['Swings or tips?'];

    it('removing the lower hooks, the tabs, or all but one', () => {
      expect(swings(at([-2, 1, 'primary'], [0, 1, 'primary'], [-2, -1, 'primary'], [0, -1, 'primary']))).toBe('Steady');
      expect(swings(at([-2, 1, 'primary'], [0, 1, 'primary']))).toBe('Can swing');
      expect(swings(at([-2, 1, 'primary'], [0, 1, 'primary'], [-1, -1, 'secondary']))).toBe('Does not swing');
      expect(swings(at([0, 1, 'primary']))).toBe('Swings: one hook');
      // One hook with one hook below it holds; a hook and a tab braces.
      expect(swings(at([0, 1, 'primary'], [0, -1, 'primary']))).toBe('Steady');
      expect(swings(at([0, 1, 'primary'], [0, -1, 'secondary']))).toBe('Does not swing');
      // A hook added a row lower makes a lower row (the triangle by hand).
      expect(swings(at([-1, 2, 'primary'], [-2, 0, 'primary'], [0, 0, 'primary']))).toBe('Steady');
    });
  });

  it.each(['multiboard', 'opengrid'])('%s: one to three slots, change 1’s cell copy', async (systemId) => {
    const input = await inputOf(await box(100, 60, 20), { n: [0, 0, 1], d: 10 }, [0, 1, 0]);
    const top = (await cards(systemId, input))[0] as Suggestion;
    const row = top.placement.items[0]?.site[1] ?? 0;
    const col = top.placement.items[0]?.site[0] ?? 0;
    for (const n of [1, 2, 3]) {
      const placement: Placement = { ...top.placement, items: Array.from({ length: n }, (_, k) => ({ site: [col + k, row], role: 'primary' as const })) };
      expect(steadinessOf(placement).level).toBe(n);
      expect(table(layoutFacts({ placement, addedMm3: 7000 }))).toEqual({
        'Lifts off if pulled up?': 'Yes: it slides up off the snaps',
        'Swings or tips?': n === 1 ? 'Can turn on one snap' : 'Steady',
        'Added filament': 'about 9 g',
        'Pieces to print': '1, plus Multiconnect snaps for your board (skadify does not make them)',
        'Fits your part?': 'Yes',
      });
    }
  });

  it('a style with no layout here: its promise, no filament, and why', () => {
    const rows = styleFacts(HOOK, 'all-rows', 'Your part covers only 2 rows of holes.');
    expect(table(rows)).toEqual({ 'Lifts off if pulled up?': 'Yes', 'Swings or tips?': 'Steady', 'Added filament': '—', 'Pieces to print': '1', 'Fits your part?': 'No' });
    expect(rows.find((r) => r.key === 'fits')?.small).toBe('Your part covers only 2 rows of holes.');
    expect(table(styleFacts(HOOK, 'top', 'x'))['Swings or tips?']).toBe('Can swing');
    expect(table(styleFacts(HOOK, 'hook-tab', 'x'))['Swings or tips?']).toBe('Does not swing');
  });

  it('a layout that does not fit carries its reason', () => {
    const p: Placement = { kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, standoff: 0, t: [0, 0], items: [{ site: [0, 0], role: 'primary' }] };
    const fits = layoutFacts({ placement: p, addedMm3: null, fits: { ok: false, reason: 'Not built.' } }).find((r) => r.key === 'fits');
    expect(fits).toEqual({ key: 'fits', label: 'Fits your part?', value: 'No', small: 'Not built.' });
  });

  it('a layout whose outer hooks are far apart carries the spread warning under Fits (owner decision 19)', () => {
    const p: Placement = { kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, standoff: 0, t: [0, 0], items: [{ site: [-2, 0], role: 'primary' }, { site: [2, 0], role: 'primary' }] };
    const w = spreadWarning(p);
    if (!w) throw new Error('no warning at 160 mm');
    const fits = layoutFacts({ placement: p, addedMm3: null, spread: spreadWarningText(w) }).find((r) => r.key === 'fits');
    expect(fits).toEqual({ key: 'fits', label: 'Fits your part?', value: 'Yes', small: expect.stringMatching(/^Hooks 160 mm apart: .* 0\.25 %/) });
    expect(layoutFacts({ placement: p, addedMm3: null }).find((r) => r.key === 'fits')).toEqual({ key: 'fits', label: 'Fits your part?', value: 'Yes' });
  });

  it('lock free height: rounded down to 0.5 mm, as the room line says it (GF14)', () => {
    expect(lockFreeHeight(5.24)).toBe(5);
    expect(lockFreeHeight(5.5)).toBe(5.5);
    expect(lockFreeHeight(27.5 + 7.5 - 30 - 1e-12)).toBe(5);
    expect(lockFreeHeight(4.99)).toBe(4.5);
    expect(lockRoomLine(5.2)).toBe('Room for a lock plug: about 5.0 mm is free above each top hook.');
    expect(lockRoomLine(5.49)).toBe('Room for a lock plug: about 5.0 mm is free above each top hook.');
  });
});
