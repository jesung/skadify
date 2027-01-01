// The layout comparison's facts (revamp review §2 changes 1–3): five rows in one order, computed from the placement, for
// every Skadis style, the triangle, edited layouts, and Multiboard / openGrid with one to three slots.
import { describe, expect, it } from 'vitest';
import { mountContext } from '../../src/analysis/mountFrame';
import { spreadWarning } from '../../src/app/spacing';
import { spreadWarningText } from '../../src/app/copy/spacing';
import { SAMPLE_IDS, sampleFile } from '../../src/app/sample';
import { beyondPrinted, FACT_LABELS, layoutFacts, lockFreeHeight, lockRoomLine, PRINTED_ACROSS, PRINTED_DOWN, steadinessOf, styleFacts, type FactRow } from '../../src/app/layoutFacts';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Plane, TriMesh, Vec3 } from '../../src/geom/types';
import { suggest, type SearchInput } from '../../src/placement/search';
import type { OpContext } from '../../src/rpc/server';
import { siteAt, type Points } from '../../src/systems/lattice';
import { HOOK, SKADIS } from '../../src/systems/skadis';
import type { Placement, Suggestion } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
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

  describe('beyondPrinted: hooks or tabs further apart than was printed and tried (the Beta tag `apart`)', () => {
    // The Skadis lattice: site (i, j) is at x = 40 i + 20 j, z = 20 j. One column: (i, j) and (i − 1, j + 2).
    const base: Placement = { kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, standoff: 0, t: [20, 0], items: [] };
    const at = (...items: [number, number, 'primary' | 'secondary'][]): Placement => ({ ...base, items: items.map(([i, j, role]) => ({ site: [i, j], role })) });

    it('80 mm across and 100 mm down is what was printed: the planter and the tray, "Top and bottom hooks"', () => {
      expect([PRINTED_ACROSS, PRINTED_DOWN]).toEqual([80, 100]);
    });

    it('one connector, or several no further apart than 80 mm across and 100 mm down: not tagged', () => {
      expect(beyondPrinted(at([0, 0, 'primary']))).toBe(false);
      // Two hooks 40 mm apart in a row, and two 80 mm apart: 80 is within.
      expect(beyondPrinted(at([0, 0, 'primary'], [1, 0, 'primary']))).toBe(false);
      expect(beyondPrinted(at([0, 0, 'primary'], [2, 0, 'primary']))).toBe(false);
      // One column, rows 40 and 80 mm apart.
      expect(beyondPrinted(at([0, 0, 'primary'], [-1, 2, 'primary']))).toBe(false);
      expect(beyondPrinted(at([0, 0, 'primary'], [-2, 4, 'primary']))).toBe(false);
      // Rows 100 mm apart, 20 mm across: 100 is within.
      expect(beyondPrinted(at([0, 0, 'primary'], [-2, 5, 'primary']))).toBe(false);
      // A hook and a tab 80 mm below it.
      expect(beyondPrinted(at([-2, 4, 'primary'], [0, 0, 'secondary']))).toBe(false);
      // No connector at all (a hand edit with every hook removed): nothing to tag, and no throw.
      expect(beyondPrinted(at())).toBe(false);
    });

    it('100 mm or more across, or 120 mm or more down: tagged, hooks and tabs alike', () => {
      // 100 mm across, between rows 20 mm apart; and 120 mm across in one row.
      expect(beyondPrinted(at([0, 0, 'primary'], [2, 1, 'primary']))).toBe(true);
      expect(beyondPrinted(at([0, 0, 'primary'], [3, 0, 'primary']))).toBe(true);
      // One column, rows 120 mm apart.
      expect(beyondPrinted(at([0, 0, 'primary'], [-3, 6, 'primary']))).toBe(true);
      // One hook with two tabs 120 mm apart below it; and one hook with a tab 120 mm below it.
      expect(beyondPrinted(at([1, 2, 'primary'], [0, 0, 'secondary'], [3, 0, 'secondary']))).toBe(true);
      expect(beyondPrinted(at([-3, 6, 'primary'], [0, 0, 'secondary']))).toBe(true);
      // A hand edit: a hook added 120 mm away brings the tag, and taking it away removes it.
      const pair = at([0, 0, 'primary'], [2, 0, 'primary']);
      const added: Placement = { ...pair, items: [...pair.items, { site: [3, 0], role: 'primary', user: true }] };
      expect(beyondPrinted(added)).toBe(true);
      expect(beyondPrinted({ ...added, items: added.items.slice(0, 2) })).toBe(false);
    });

    it('each axis alone (the rule’s stated limit): a block of four, 80 mm across and 100 mm down, is not tagged though two of its hooks are 116.6 mm apart', () => {
      // Sites (0, 0), (2, 0) and, 100 mm above them and between them, (−2, 5), (−1, 5): x 20 and 60.
      const block = at([0, 0, 'primary'], [2, 0, 'primary'], [-2, 5, 'primary'], [-1, 5, 'primary']);
      expect(beyondPrinted(block)).toBe(false);
      // Two connectors alone on its diagonal: 60 across, 100 down, 116.6 mm apart.
      expect(beyondPrinted(at([0, 0, 'primary'], [-1, 5, 'primary']))).toBe(false);
    });

    it('one number an axis: across governs the span along a row, down the span between rows (TODO.md raises one at a time)', () => {
      // Two hooks 120 mm apart in one row; and one column with rows 120 mm apart.
      const row = at([0, 0, 'primary'], [3, 0, 'primary']);
      const column = at([0, 0, 'primary'], [-3, 6, 'primary']);
      // As it stands, both are tagged.
      expect([beyondPrinted(row), beyondPrinted(column)]).toEqual([true, true]);
      // Across raised to 120 after its print: the row is cleared, the column is not.
      expect([beyondPrinted(row, 120, 100), beyondPrinted(column, 120, 100)]).toEqual([false, true]);
      // Down raised to 120 after its print: the column is cleared, the row is not.
      expect([beyondPrinted(row, 80, 120), beyondPrinted(column, 80, 120)]).toEqual([true, false]);
      // The defaults are the two constants.
      expect(beyondPrinted(row, 120)).toBe(beyondPrinted(row, 120, PRINTED_DOWN));
      expect(beyondPrinted(row)).toBe(beyondPrinted(row, PRINTED_ACROSS, PRINTED_DOWN));
    });

    it('the three samples: none of their eleven layouts is tagged (the planter’s and the tray’s are what was printed)', async () => {
      const ctx = (): OpContext => ({ progress: () => {}, yield: async () => {}, check: () => {} });
      const spans = (s: Suggestion): [number, number] => {
        const sites = s.placement.items.map((it) => siteAt(SKADIS.lattice as Points, s.placement.t, it.site));
        const [xs, zs] = [sites.map((p) => p[0]), sites.map((p) => p[1])];
        return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
      };
      const rows: [string, string, number, number, boolean][] = [];
      for (const id of SAMPLE_IDS) {
        // As test/unit/sample.test.ts loads them: the file, its back and up as analysed, that frame set.
        const file = await sampleFile(id);
        const session = createSession();
        await session.load({ file: await file.arrayBuffer(), name: file.name }, ctx());
        const plane = (await session.back({}, ctx())).candidates[0]?.plane ?? { n: [0, 0, 0] as Vec3, d: 0 };
        const frame = { plane, upM: (await session.up({ plane }, ctx())).candidates[0]?.u ?? ([0, 0, 0] as Vec3) };
        await session.setFrame({ ...frame, pad: null }, ctx());
        const all = (await session.suggest({ systemId: 'skadis', connectorId: 'auto', attach: 'auto', params: {}, frame }, ctx())).suggestions;
        for (const s of all) rows.push([id, s.style ?? '', ...spans(s), beyondPrinted(s.placement)]);
      }
      // Sample, style, mm across, mm down, tagged.
      expect(rows).toEqual([
        ['planter', 'balanced', 80, 100, false],
        ['planter', 'hook-tab', 80, 100, false],
        ['planter', 'all-rows', 40, 80, false],
        ['planter', 'top', 80, 0, false],
        ['headphone-hanger', 'balanced', 40, 80, false],
        ['headphone-hanger', 'hook-tab', 40, 80, false],
        ['headphone-hanger', 'all-rows', 40, 80, false],
        ['headphone-hanger', 'top', 40, 0, false],
        ['tray', 'balanced', 80, 20, false],
        ['tray', 'hook-tab', 80, 20, false],
        ['tray', 'top', 80, 0, false],
      ]);
    }, 60_000);

    it('no width or height clears every layout skadify offers: three top hooks span more than `maxSpacing`, tabs go below `maxRowSpan`', async () => {
      const { maxSpacing, maxRowSpan } = HOOK.rules;
      expect([maxSpacing, maxRowSpan]).toEqual([160, 120]);
      const spans = (s: Suggestion): [number, number] => {
        const sites = s.placement.items.map((it) => siteAt(SKADIS.lattice as Points, s.placement.t, it.site));
        const [xs, zs] = [sites.map((p) => p[0]), sites.map((p) => p[1])];
        return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
      };
      const widest = async (w: number, h: number): Promise<[number, number]> => {
        const all = (await cards('skadis', await inputOf(await box(w, 20, h), BACK10))).map(spans);
        return [Math.max(...all.map((x) => x[0])), Math.max(...all.map((x) => x[1]))];
      };
      // A 400 × 200 back: "Top hooks only" is three hooks 320 mm from the first to the last.
      const [across400] = await widest(400, 200);
      expect(across400).toBeGreaterThan(maxSpacing as number);
      expect(across400).toBe(320);
      // A 250 × 250 back: a layout's tabs are more than 120 mm below its top hooks.
      const [, down250] = await widest(250, 250);
      expect(down250).toBeGreaterThan(maxRowSpan as number);
      // So `PRINTED_ACROSS` at 160 and `PRINTED_DOWN` at 120 would still leave layouts to tag: the entry stays.
      const all = await cards('skadis', await inputOf(await box(400, 20, 200), BACK10));
      expect(all.some((s) => beyondPrinted(s.placement, 160, 120))).toBe(true);
    }, 60_000);

    it('however many items: no limit on the list (a loop, not a spread)', () => {
      const many = (far: number): Placement => ({ ...base, items: Array.from({ length: 200_000 }, (_, k) => ({ site: [k === 0 ? far : 0, 0] as [number, number], role: 'primary' as const })) });
      expect(beyondPrinted(many(2))).toBe(false);
      expect(beyondPrinted(many(3))).toBe(true);
    });

    it('only a backing plate is exempt by its attach: a slot board’s placement is always one (`isSlots`)', async () => {
      const input = await inputOf(await box(100, 60, 20), { n: [0, 0, 1], d: 10 }, [0, 1, 0]);
      for (const systemId of ['multiboard', 'opengrid']) for (const s of await cards(systemId, input)) expect(s.placement.attach, `${systemId} ${s.id}`).toBe('backer');
    });

    it('the sites are the board’s: Fit’s Spacing and the lattice offset change nothing', () => {
      // 80 mm apart on the board: within, though built 81.2 mm apart at a Spacing of 1.5 %.
      const pair = at([0, 0, 'primary'], [2, 0, 'primary']);
      expect(beyondPrinted({ ...pair, params: { spacing: 1.5 } })).toBe(false);
      expect(beyondPrinted({ ...pair, t: [3.5, 11] })).toBe(false);
      expect(beyondPrinted({ ...at([0, 0, 'primary'], [3, 0, 'primary']), t: [3.5, 11] })).toBe(true);
    });

    it.each(['multiboard', 'opengrid'])('%s: a slot board is never tagged, however far apart its slots', async (systemId) => {
      const input = await inputOf(await box(100, 60, 20), { n: [0, 0, 1], d: 10 }, [0, 1, 0]);
      const top = (await cards(systemId, input))[0] as Suggestion;
      const [col = 0, row = 0] = top.placement.items[0]?.site ?? [];
      // Three slots two sites apart each: 100 mm (Multiboard) or 112 mm (openGrid) from the first to the last.
      const placement: Placement = { ...top.placement, items: [0, 2, 4].map((k) => ({ site: [col + k, row], role: 'primary' as const })) };
      expect(placement.attach).toBe('backer');
      expect(beyondPrinted(placement)).toBe(false);
    });

    it('a system that is not known, or has no point lattice, is not tagged and does not throw', () => {
      const far = at([0, 0, 'primary'], [4, 0, 'primary']);
      expect(beyondPrinted({ ...far, systemId: 'no-such-board' })).toBe(false);
      expect(beyondPrinted({ ...far, systemId: '' })).toBe(false);
    });

    it('the 200 × 160 back: every layout the engine returns is tagged (its top hooks are 160 mm apart)', async () => {
      const all = await cards('skadis', await inputOf(await box(200, 20, 160), BACK10));
      expect(all.length).toBeGreaterThan(0);
      expect(all.map((s) => beyondPrinted(s.placement))).toEqual(all.map(() => true));
    });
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
