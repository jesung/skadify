// Spacing and the wide-spread warning (owner decisions 19, 20): the built sites spread about the layout's centre, 0
// building exactly what it built before, the warning's thresholds and words, and the build and export naming it.
import { describe, expect, it } from 'vitest';
import { changesOf } from '../../src/app/copy/model';
import { spacingValue, spreadWarningText } from '../../src/app/copy/spacing';
import { SPACING_RANGE } from '../../src/app/settings';
import { playOf, spreadWarning, withSpacing } from '../../src/app/spacing';
import type { Vec2, Vec3 } from '../../src/geom/types';
import { parse3mf } from '../../src/io/threemf/read';
import { LIMITS } from '../../src/io/limits';
import { NO_PACE } from '../../src/geom/pace';
import type { OpContext } from '../../src/rpc/server';
import { siteAt, type Points } from '../../src/systems/lattice';
import { SKADIS } from '../../src/systems/skadis';
import { builtSites, namedForSpacing, SPACING_SUFFIX, clampSpacingPct, parseSpacingPct, SPACING_PCT, spacingLabel, spacingOf, spreadX } from '../../src/systems/spacing';
import type { Placement } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import { binaryStl, slab } from '../fixtures/gen';

const L = SKADIS.lattice as Points;
const hooks = (sites: Vec2[], params: Placement['params'] = {}): Placement => ({
  kind: 'points',
  systemId: 'skadis',
  connectorId: 'skadis.hook',
  attach: 'fused',
  params,
  standoff: 0,
  t: [0, 0],
  items: sites.map((site) => ({ site, role: 'primary' as const })),
});
const slots = (n: number, slotTolerance: number): Placement => ({
  kind: 'points',
  systemId: 'multiboard',
  connectorId: 'multiboard.slot',
  attach: 'backer',
  params: { slotTolerance },
  standoff: 6.5,
  t: [0, 0],
  items: Array.from({ length: n }, (_, i) => ({ site: [i, 0] as Vec2, role: 'primary' as const })),
});

describe('systems/spacing: the setting and the spread', () => {
  it('ranges −0.5 to +1.5 % in 0.1 steps, clamps and parses as Slot fit does, and the storage codec agrees', () => {
    expect(SPACING_PCT).toEqual({ min: -0.5, max: 1.5, step: 0.1 });
    expect(SPACING_RANGE).toEqual({ min: SPACING_PCT.min, max: SPACING_PCT.max });
    expect([0.26, 9, -3, Number.NaN, -0.04].map(clampSpacingPct)).toEqual([0.3, 1.5, -0.5, 0, 0]);
    expect(['0.3', '+0.3', '−0.2', '0,3 %', 'abc', ''].map(parseSpacingPct)).toEqual([0.3, 0.3, -0.2, 0.3, null, null]);
    expect([0, 0.3, -0.2].map(spacingLabel)).toEqual(['0%', '+0.3%', '−0.2%']);
    expect(spacingValue(0.3)).toBe('Spacing +0.3%');
    expect(spacingOf({})).toBe(0);
    expect(spacingOf({ spacing: 0.3 })).toBe(0.3);
    expect(spacingOf({ spacing: 7 })).toBe(1.5);
    expect(spacingOf({ spacing: Number.NaN })).toBe(0);
  });

  it('builds the sites at nominal × (1 + s) along x about the layout’s centre; z and s = 0 stay exactly as they were', () => {
    const p = hooks([[-2, 0], [2, 0], [-1, -1], [1, -1]]);
    const nominal = p.items.map((it) => siteAt(L, p.t, it.site));
    expect(builtSites(L, p)).toEqual(nominal);
    const at = { ...p, t: [7, 3] as Vec2 };
    const nominalAt = at.items.map((it) => siteAt(L, at.t, it.site));
    const c = 7;
    const spread = builtSites(L, { ...at, params: { spacing: 1 } });
    spread.forEach(([x, z], k) => {
      const [nx, nz] = nominalAt[k] as Vec2;
      expect(x).toBeCloseTo(c + (nx - c) * 1.01, 12);
      expect(z).toBe(nz);
    });
    // 0 returns the very array: no float drift from c + (x − c).
    const pts: Vec2[] = [[0.1, 0], [0.3, 0], [0.7, 1]];
    expect(spreadX(pts, 0)).toBe(pts);
    expect(withSpacing(p, 0)).toBe(p);
    expect(withSpacing(p, 0.3).params).toEqual({ spacing: 0.3 });
  });
});

describe('app/spacing: the warning (owner decision 19)', () => {
  it('derives the side play from params: Skadis 5.0 − 4.6, wider when narrowed; Multiconnect 2 · (10.15 · s − 10)', () => {
    expect(playOf(hooks([[0, 0], [1, 0]]))?.x).toBe(0.4);
    expect(playOf(hooks([[0, 0], [1, 0]]), 0.1)?.x).toBe(0.5);
    expect(playOf(hooks([[0, 0], [1, 0]]))?.z).toBe(0.9);
    expect(playOf(slots(2, 1))?.x).toBe(0.3);
    expect(playOf(slots(2, 0.99))?.x).toBe(0.097);
  });

  it('warns below 0.3 %: 160 mm apart (0.25 %) does, 120 mm (0.33 %) and 80 mm do not', () => {
    // At the 4.6 default (owner decision 30) the play is 0.4 mm, so the warning starts past 133 mm (0.4 / 0.3 %).
    const w160 = spreadWarning(hooks([[-2, 0], [2, 0]]));
    expect(w160).toMatchObject({ axis: 'x', spread: 160, play: 0.4, spacing: 0, noun: 'hooks' });
    expect(w160?.tolerated).toBeCloseTo(0.25, 12);
    expect(spreadWarning(hooks([[-1, 0], [2, 0]]))).toBeNull();
    expect(spreadWarning(hooks([[0, 0], [2, 1]]))).toBeNull();
    expect(spreadWarning(hooks([[-1, 0], [1, 0]]))).toBeNull();
    expect(spreadWarning(hooks([[0, 0]]))).toBeNull();
    // Exactly at the threshold does not warn: 0.3 mm of play over 100 mm, a 4.7 hook (fitXy −0.05).
    expect(playOf(hooks([[0, 0], [2, 1]], { fitXy: -0.05 }))?.x).toBe(0.3);
    expect(spreadWarning(hooks([[0, 0], [2, 1]], { fitXy: -0.05 }))).toBeNull();
    // Narrowed hooks have more play: 160 mm warns at 4.6 (0.25 %), not at 4.5 (0.5 mm, 0.31 %).
    expect(spreadWarning(hooks([[-2, 0], [2, 0]]), 0.1)).toBeNull();
    // Multiconnect: three slots 50 mm apart at 0 % (0.6 %) do not warn; at −1.0 % (0.097 mm, 0.19 %) they do.
    expect(spreadWarning(slots(3, 1))).toBeNull();
    expect(spreadWarning(slots(3, 0.99))).toMatchObject({ axis: 'x', spread: 50, noun: 'slots' });
    // Along the rows Skadis has 0.9 mm: a 120 mm column (0.75 %) does not warn.
    expect(spreadWarning(hooks([[0, 0], [3, -6]]))).toBeNull();
  });

  it('reads the layout as built: Spacing widens the spread it measures', () => {
    const w = spreadWarning(hooks([[-2, 0], [2, 0]], { spacing: 1 }));
    expect(w?.spread).toBeCloseTo(161.6, 9);
    expect(w?.spacing).toBe(1);
  });

  it('says it in plain words, with the owner’s example, and the band once Spacing is set', () => {
    expect(spreadWarningText(spreadWarning(hooks([[-2, 0], [2, 0]])) as NonNullable<ReturnType<typeof spreadWarning>>)).toBe(
      'Hooks 160 mm apart: the outer ones may not go in if your print shrinks more than 0.25 %. Check your slicer’s filament shrinkage setting, or set Spacing in Fit (not both).',
    );
    const base = { axis: 'x', spread: 160, play: 0.4, tolerated: 0.25, noun: 'hooks' } as const;
    expect(spreadWarningText({ ...base, spacing: 0.3 })).toContain('with Spacing +0.3%: the outer ones go in if your print shrinks by between 0.05 % and 0.55 %');
    expect(spreadWarningText({ ...base, spacing: 0.1 })).toContain('shrinks by no more than 0.35 %, or grows by no more than 0.15 %');
    expect(spreadWarningText({ ...base, spacing: -0.3 })).toContain('only if your print grows, by between 0.05 % and 0.55 %');
    expect(spreadWarningText({ ...base, noun: 'slots', spacing: 0 })).toMatch(/^Slots 160 mm apart/);
  });
});

describe('the build and export with Spacing (worker session)', () => {
  const ctx = (): OpContext => ({ progress: () => {}, yield: async () => {}, check: () => {} });
  const frame = { plane: { n: [0, -1, 0] as Vec3, d: 10 }, upM: [0, 0, 1] as Vec3 };
  const placement: Placement = { ...hooks([[-1, 0], [1, 0]]), t: [0, 0] };
  const build = (p: Placement) => ({ placement: p, removal: null, pad: null, margin: 0 });

  it('builds 0 byte-identically to no setting, moves the preview and the build when set, and names it in the 3MF', async () => {
    const session = createSession();
    await session.load({ file: binaryStl(await slab()).slice().buffer, name: 'slab.stl' }, ctx());
    await session.setFrame({ ...frame, pad: null }, ctx());
    const encode = async (p: Placement, format: '3mf-merged' | 'stl' = 'stl') =>
      session.encode({ frame, build: build(p), format, orientation: 'original', baseName: 'slab.stl' }, ctx());
    const plain = await encode(placement);
    const zero = await encode({ ...placement, params: { spacing: 0 } });
    expect(Buffer.from(zero.bytes).equals(Buffer.from(plain.bytes))).toBe(true);
    expect((await session.apply({ frame, build: build(placement) }, ctx())).spread).toBeUndefined();
    const spread = await encode(withSpacing(placement, 1.5));
    expect(Buffer.from(spread.bytes).equals(Buffer.from(plain.bytes))).toBe(false);
    const summary = await session.apply({ frame, build: build(withSpacing(placement, 1.5)) }, ctx());
    // Two hooks 80 mm apart: each moves 40 · 1.5 % = 0.6 mm; the 100 mm slab keeps them on its face.
    expect(summary.spread).toMatchObject({ pct: 1.5, nearEdge: 0, margin: 2 });
    expect(summary.spread?.moved).toBeCloseTo(0.6, 9);
    // The preview draws them where the build puts them: 1.2 mm wider.
    const xExtent = async (p: Placement): Promise<number> => {
      const P = (await session.preview({ frame, placement: p }, ctx())).connectors.positions;
      let [lo, hi] = [Infinity, -Infinity];
      for (let v = 0; v < P.length; v += 3) [lo, hi] = [Math.min(lo, P[v] ?? 0), Math.max(hi, P[v] ?? 0)];
      return hi - lo;
    };
    expect((await xExtent(withSpacing(placement, 1.5))) - (await xExtent(placement))).toBeCloseTo(1.2, 4);
    const named = await parse3mf((await encode(withSpacing(placement, 1.5), '3mf-merged')).bytes, LIMITS, NO_PACE);
    expect(named.bodies.every((b) => b.name.endsWith(' · Spacing +1.5%'))).toBe(true);
    expect('part · Spacing +0.3%'.replace(SPACING_SUFFIX, '')).toBe('part');
    expect('part · Spacing −0.5%'.replace(SPACING_SUFFIX, '')).toBe('part');
    const unnamed = await parse3mf((await encode(placement, '3mf-merged')).bytes, LIMITS, NO_PACE);
    expect(unnamed.bodies.some((b) => b.name.includes('Spacing'))).toBe(false);
  });

  it('what skadify changed: the unit, the repairs, then a removal of the old connectors (owner decision 20; §8.4)', () => {
    const report = { welded: 8, degenerate: 0, duplicate: 0, flipped: 2, openEdges: 0, nonManifoldEdges: 0, holesFilled: 1, nanDropped: 0 };
    const asFiled = { applied: 'mm', declared: null, scaleToMm: 1, suggestion: null } as const;
    const inInches = { ...asFiled, applied: 'inch', scaleToMm: 25.4 } as const;
    const before = ['The file does not say its unit: its numbers are read as inch, not mm.', 'A hole in the model’s surface was filled.', '2 triangles facing inward were turned to face out.'];
    expect(changesOf({ unit: inInches, report })).toEqual(before);
    expect(changesOf({ unit: inInches, report, removed: { bodies: [0], plane: { n: [0, -1, 0], d: 10 } } })).toEqual([...before, 'Removed the old connectors from the surface you marked.']);
    expect(changesOf({ unit: asFiled, report: { ...report, flipped: 0, holesFilled: 0 } })).toEqual([]);
    expect(changesOf({ unit: asFiled, report: { ...report, flipped: 0, holesFilled: 0 }, removed: { bodies: [0, 1], plane: { n: [0, -1, 0], d: 10 } } })).toEqual(['Removed the old connectors from the surface you marked.']);
  });

  it('names a 3MF object with this build\'s Spacing only, at 0 % too (owner decision 20)', () => {
    const p = (name: string) => ({ name, mesh: null });
    const plain = [p('Part')];
    expect(namedForSpacing(plain, '')).toEqual(plain);
    expect(namedForSpacing(plain, '')[0]).toBe(plain[0]);
    expect(namedForSpacing(plain, ' · Spacing +0.3%').map((x) => x.name)).toEqual(['Part · Spacing +0.3%']);
    // A file spread before, loaded back: the old suffix goes, at 0 % as at any other value.
    expect(namedForSpacing([p('Part · Spacing +0.3%')], '').map((x) => x.name)).toEqual(['Part']);
    expect(namedForSpacing([p('Part · Spacing +0.3%')], ' · Spacing +0.5%').map((x) => x.name)).toEqual(['Part · Spacing +0.5%']);
    expect(namedForSpacing([p(' · Spacing +0.3%')], '').map((x) => x.name)).toEqual(['Body 1']);
  });
});
