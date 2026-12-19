// Placement search (DESIGN §6.8, §11.2): the slab golden, smallBack, pattern fill, structural keys, the 200 × 28/30/32
// backs, warnings, failure, determinism, mirror symmetry and pacing.
import { describe, expect, it } from 'vitest';
import { mountContext } from '../../src/analysis/mountFrame';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { MountContext, Plane, TriMesh, Vec2, Vec3 } from '../../src/geom/types';
import { checkItems, lockFreeIn, type SearchInput, structuralKey, suggest } from '../../src/placement/search';
import { siteAt } from '../../src/systems/lattice';
import { transformPoint } from '../../src/geom/mat4';
import { effectiveParams } from '../../src/systems/registry';
import { HOOK, seat, SKADIS } from '../../src/systems/skadis';
import type { PlaceRequest, Suggestion, SuggestResult } from '../../src/systems/types';
import { binOnPlate, box, holder, holderBodies, meshOf, notchSlab, reversed, slab, topHeavy } from '../fixtures/gen';

const BACK: Plane = { n: [0, -1, 0], d: 0 };
/** holder()'s back: the plate's outer face (P1). */
const HOLDER_BACK: Plane = { n: [0, 1, 0], d: 95 };
const UP: Vec3 = [0, 0, 1];
const L = SKADIS.lattice as Extract<typeof SKADIS.lattice, { kind: 'points' }>;

async function inputOf(mesh: TriMesh, plane: Plane = BACK, up: Vec3 = UP): Promise<SearchInput> {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, plane, up, props.com ?? [0, 0, 0], props.volume, NO_PACE);
  return withMount(mount);
}

async function withMount(mount: MountContext): Promise<SearchInput> {
  return { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
}

/** The back plane of a centred box of depth d: its −Y face. */
const backOf = (d: number): Plane => ({ n: [0, -1, 0], d: d / 2 });
const REQ: PlaceRequest = { systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} };
const run = (input: SearchInput, req: Partial<PlaceRequest> = {}): Promise<SuggestResult> => suggest({ ...REQ, ...req }, input, NO_PACE);

/** The items of a suggestion in W, as [role, x, z], rounded to 1e-6. */
const itemsW = (s: Suggestion): [string, number, number][] =>
  s.placement.items.map((it) => {
    const [x, z] = siteAt(L, s.placement.t, it.site);
    return [it.role, Math.round(x * 1e6) / 1e6 + 0, Math.round(z * 1e6) / 1e6 + 0];
  });

const primaries = (s: Suggestion): number => s.placement.items.filter((it) => it.role === 'primary').length;

describe('placement/search (§6.8)', () => {
  it('slab + hook fused, defaults: Balanced first at (±40, 27.5) over (±40, −12.5), t = (20, 7.5), S = 0.8425; every style in the highest row', async () => {
    const result = await run(await inputOf(await slab(), backOf(20)));
    expect(result.failure).toBeNull();
    expect(result.attach).toBe('fused');
    const top = result.suggestions[0] as Suggestion;
    // Card 1 is the first style that fits (§6.8 step 5). Its top hooks sit in the highest row where the pattern fits
    // (owner, 2026-12-16): the footprint's top (site + zT 0.320) stays edgeMargin 2 below the slab's top (30), so the
    // site is at most 27.680, on the 0.5 grid 27.5; the lower row 40 below. Terms: span 0.5 · 80/96 + 0.5 · 40/56,
    // lever 1 / (1 + 10/40) = 0.8, com 1 (z 27.5 above the COM by more than 0.25 · 60 / 2), margin 2.375 / 4 = 0.59375
    // (the distance field's minimum on the top hook's perimeter, less half a cell), sym 1, count 4/4:
    // S = 0.25 · 0.773810 + 0.16 + 0.2 + 0.15 · 0.59375 + 0.2 = 0.842515 (margin 0.53125 and S 0.833140 at the 4.7
    // width, zT 0.447, until owner decision 30). Until 2026-12-16 the tie-break (smaller
    // |mean z|) put it at (±40, 21) over (±40, −19), S 0.9035, because margin saturates 2 mm further down.
    expect(top.patternId).toBe('balanced');
    expect(top.style).toBe('balanced');
    expect(top.stability).toBe(3);
    expect(top.placement.t).toEqual([20, 7.5]);
    expect(itemsW(top).sort()).toEqual(
      [
        ['primary', -40, 27.5],
        ['primary', 40, 27.5],
        ['primary', -40, -12.5],
        ['primary', 40, -12.5],
      ].sort(),
    );
    expect(top.terms.span).toBeCloseTo(0.5 * (80 / 96) + 0.5 * (40 / 56), 9);
    expect(top.terms.lever).toBeCloseTo(0.8, 9);
    expect(top.terms.margin).toBeCloseTo(0.59375, 9);
    expect(top.terms).toMatchObject({ com: 1, sym: 1, count: 1 });
    expect(top.score).toBeCloseTo(0.842515, 5);
    expect(top.label).toBe('Balanced · 4 hooks');
    // The part as it stands prints the hook's profile upright: the side-print advice, on every card (L5a2).
    expect(top.warnings).toEqual([{ code: 'needs-side-print', severity: 'info' }]);
    expect(result.suggestions.every((s) => s.warnings.some((w) => w.code === 'needs-side-print'))).toBe(true);
    // Hook + tab: the same top row, the tabs 40 below (until 2026-12-16 (±40, 20) over (±40, −20), t = (20, 0)).
    const tabs = result.suggestions[1] as Suggestion;
    expect(tabs.patternId).toBe('sturdy');
    expect(tabs.placement.t).toEqual([20, 7.5]);
    expect(itemsW(tabs).sort()).toEqual(
      [
        ['primary', -40, 27.5],
        ['primary', 40, 27.5],
        ['secondary', -40, -12.5],
        ['secondary', 40, -12.5],
      ].sort(),
    );
    expect(tabs.score).toBeCloseTo(0.842515, 5);
    expect(tabs.label).toBe('Hook + tab · 2 hooks, 2 tabs');
    expect(tabs.stability).toBe(2);
    // Every card's top row is the highest (until 2026-12-16 Top only sat at 7.5, the row nearest the middle).
    for (const s of result.suggestions) expect(Math.max(...itemsW(s).map(([, , z]) => z)), s.label).toBe(27.5);
    // One card per style, in style order; the slab is 60 tall, so no third row: no All rows. No Lock-plug ready card
    // (GF14): its 4 hooks were Balanced's.
    expect(result.suggestions.map((s) => s.style)).toEqual(['balanced', 'hook-tab', 'top']);
    expect(result.suggestions.map((s) => s.label)).toEqual(['Balanced · 4 hooks', 'Hook + tab · 2 hooks, 2 tabs', 'Top only · 2 hooks']);
    expect(result.suggestions.map((s) => s.stability)).toEqual([3, 2, 1]);
  });

  it('needs-side-print: none when the up is rolled so x_W is ±Z_M (the profile lies flat as the file stands)', async () => {
    const result = await run(await inputOf(await slab(), backOf(20), [1, 0, 0]));
    expect(result.suggestions.length).toBeGreaterThan(0);
    expect(result.suggestions.some((s) => s.warnings.some((w) => w.code === 'needs-side-print'))).toBe(false);
  });

  it('smallBack (44 × 12 × 34): one hook per row in every style; Hook + tab is today\'s single, centred', async () => {
    const result = await run(await inputOf(await box(44, 12, 34), backOf(12)));
    expect(result.failure).toBeNull();
    // Balanced and Hook + tab have no mirror-symmetric layout (no row 40 below), so they keep the diagonal. (Until GF14 a
    // Lock-plug ready card followed: the centred lone hook, Top only's.)
    expect(result.suggestions.map((s) => s.label)).toEqual(['Balanced · 2 hooks', 'Hook + tab · 1 hook, 1 tab', 'Top only · 1 hook']);
    const s = result.suggestions[1] as Suggestion;
    expect(s.patternId).toBe('single');
    const [[, x0, z0], [, x1, z1]] = itemsW(s) as [[string, number, number], [string, number, number]];
    expect(Math.abs((x0 + x1) / 2)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(x0 - x1)).toBeCloseTo(20, 9);
    expect(Math.abs(z0 - z1)).toBeCloseTo(20, 9);
    // Balanced's lower hook is the diagonal one, 20 below and 20 across (no room for a row 40 lower).
    const [[, bx0, bz0], [, bx1, bz1]] = itemsW(result.suggestions[0] as Suggestion) as [[string, number, number], [string, number, number]];
    expect(Math.abs(bx0 - bx1)).toBeCloseTo(20, 9);
    expect(Math.abs(bz0 - bz1)).toBeCloseTo(20, 9);
  });

  it('a 20 × 16 contact: Top only with one hook (no longer a last resort) and single-pivot, with room for a lock plug', async () => {
    const result = await run(await inputOf(await box(20, 10, 16), backOf(10)));
    // Until GF14 the lock card followed with the same hook (`lock-solo`); the room is now said on Top only's card.
    expect(result.suggestions.map((s) => s.patternId)).toEqual(['solo']);
    expect(result.suggestions[0]?.lockFree).toBeDefined();
    expect(result.suggestions[0]?.label).toBe('Top only · 1 hook');
    expect(result.suggestions[0]?.warnings.map((w) => w.code)).toContain('single-pivot');
  });

  it('200 × 28: Top only first (three hooks, no room for a lower row); 200 × 32 and 200 × 30: Hook + tab first, sturdy (D12)', async () => {
    const r28 = await run(await inputOf(await box(200, 20, 28), backOf(20)));
    expect(r28.suggestions.map((s) => s.patternId)).toEqual(['trio']);
    for (const h of [32, 30]) {
      const r = await run(await inputOf(await box(200, 20, h), backOf(20)));
      expect(r.suggestions[0]?.patternId, `200 × ${h}`).toBe('sturdy');
    }
  });

  it('D8 within a style: a wide top on a narrow stem takes two top hooks over one on the stem; every card two or more', async () => {
    const mesh = await meshOf(({ Manifold }, keep) => {
      const top = keep(keep(Manifold.cube([100, 20, 22], true)).translate([0, 0, 11]));
      const stem = keep(keep(Manifold.cube([24, 20, 60], true)).translate([0, 0, -30]));
      return keep(top.add(stem));
    });
    const result = await run(await inputOf(mesh, backOf(20)));
    // Until 2026-12-17 Balanced was one hook over one (no 2 + 2 fits the stem) and went behind Hook + tab; the 2 + 1
    // (`balanced-2-1`) puts two top hooks over one on the stem, and D8 within the style prefers it.
    expect(result.suggestions.map((s) => s.patternId)).toEqual(['balanced-2-1', 'standard', 'pair']);
    expect(result.suggestions[0]?.label).toBe('Balanced · 3 hooks');
    for (const s of result.suggestions) expect(HOOK.patterns.find((pt) => pt.id === s.patternId)?.primary, s.label).toBe(2);
  });

  it('Balanced on a diagonal row: a top pair whose nearest lower sites coincide still fills, 2 + 2, card 1', async () => {
    // 60 wide in its top 20 mm, 100 wide in the 20 mm below (back plane y = −10): the top row takes a pair 40 apart,
    // the row 20 below has valid sites at −40, 0 and +40, and both top hooks are nearest 0 (the review's repro).
    const mesh = await meshOf(({ Manifold }, keep) => {
      const top = keep(keep(Manifold.cube([60, 20, 20], true)).translate([0, 0, 10]));
      const bottom = keep(keep(Manifold.cube([100, 20, 20], true)).translate([0, 0, -10]));
      return keep(top.add(bottom));
    });
    const result = await run(await inputOf(mesh, backOf(20)));
    const first = result.suggestions[0] as Suggestion;
    expect(first.patternId).toBe('balanced');
    expect(first.label).toBe('Balanced · 4 hooks');
    const items = itemsW(first);
    const zs = [...new Set(items.map(([, , z]) => z))].sort((a, b) => b - a);
    expect(zs).toHaveLength(2);
    expect(zs[0]! - zs[1]!).toBeCloseTo(20, 9);
    const at = (z: number) => items.filter(([, , zz]) => zz === z).map(([, x]) => x).sort((a, b) => a - b);
    const [t0, t1] = at(zs[0]!) as [number, number];
    expect(t1 - t0).toBeCloseTo(40, 9);
    // The lower hooks go out, one each side: a − 20 and a + 60.
    expect(at(zs[1]!)).toEqual([t0 - 20, t1 + 20].map((x) => Math.round(x * 1e6) / 1e6 + 0));
    expect(checkItems(HOOK, effectiveParams(SKADIS, HOOK, {}).params, first.placement, await inputOf(mesh, backOf(20))).every((c) => c.ok)).toBe(true);
  });

  it('binOnPlate: four styles, pairwise different keys and labels; All rows is 3 rows of 2 in the same columns', async () => {
    const result = await run(await inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 }));
    expect(result.suggestions.map((s) => s.style)).toEqual(['balanced', 'hook-tab', 'all-rows', 'top']);
    expect(new Set(result.suggestions.map((s) => s.key)).size).toBe(4);
    expect(new Set(result.suggestions.map((s) => s.label)).size).toBe(4);
    const rows = result.suggestions[2] as Suggestion;
    expect(rows.label).toBe('All rows · 6 hooks');
    const xs = new Set(itemsW(rows).map(([, x]) => x));
    const zs = [...new Set(itemsW(rows).map(([, , z]) => z))].sort((a, b) => b - a);
    expect(xs.size).toBe(2);
    expect(zs).toHaveLength(3);
    expect(zs[0]! - zs[1]!).toBeCloseTo(40, 9);
    expect(zs[1]! - zs[2]!).toBeCloseTo(40, 9);
    expect(itemsW(rows).every(([r]) => r === 'primary')).toBe(true);
  });

  it('a tall back (100 × 200): lower hooks within maxRowSpan 120 of the top row; All rows takes 4 rows, 8 hooks = rules.max', async () => {
    const result = await run(await inputOf(await box(100, 20, 200), backOf(20)));
    for (const s of result.suggestions.filter((x) => x.style === 'balanced' || x.style === 'all-rows')) {
      const zs = itemsW(s).map(([, , z]) => z);
      expect(Math.max(...zs) - Math.min(...zs), s.label).toBeLessThanOrEqual(120 + 1e-9);
    }
    const rows = result.suggestions.find((s) => s.style === 'all-rows') as Suggestion;
    expect(rows.label).toBe('All rows · 8 hooks');
    // Style order, not score, sets card 1 (§6.8 step 5): Balanced first though Hook + tab spans more of the part.
    expect(result.suggestions[0]?.style).toBe('balanced');
    const zsOf = (s: Suggestion) => itemsW(s).map(([, , z]) => z);
    const tab = result.suggestions.find((s) => s.style === 'hook-tab') as Suggestion;
    expect(Math.max(...zsOf(tab)) - Math.min(...zsOf(tab))).toBeGreaterThan(120);
  });

  // Owner, 2026-12-16: "The top hook only is actually in the middle, not the top available hooks." Each style's top
  // hooks sit in the highest row where its pattern fits: no row above them takes even one hook anywhere on the part
  // (every site on the 0.5 mm offset grid tested), so none could hold the pattern.
  const topBacks: [string, () => Promise<SearchInput>][] = [
    ['binOnPlate', async () => inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 })],
    ['100 × 200', async () => inputOf(await box(100, 20, 200), backOf(20))],
  ];
  const topInputs = new Map<string, Promise<SearchInput>>();
  for (const style of ['balanced', 'hook-tab', 'all-rows', 'top']) {
    it(`${style}: the top hooks sit in the highest row the pattern fits, on binOnPlate and a 100 × 200 back`, async () => {
      const p = effectiveParams(SKADIS, HOOK, {}).params;
      for (const [name, make] of topBacks) {
        if (!topInputs.has(name)) topInputs.set(name, make());
        const input = (await topInputs.get(name)) as SearchInput;
        const card = (await run(input)).suggestions.find((s) => s.style === style) as Suggestion;
        expect(card, `${name} ${style}`).toBeDefined();
        const pattern = HOOK.patterns.find((pt) => pt.id === card.patternId);
        const zTop = Math.max(...itemsW(card).map(([, , z]) => z));
        expect(itemsW(card).filter(([r, , z]) => r === 'primary' && z === zTop), name).toHaveLength(pattern?.primary ?? -1);
        const cr = input.mount.contactRect;
        const one = (x: number, z: number): boolean => checkItems(HOOK, p, { ...card.placement, t: [x, z], items: [{ site: [0, 0], role: 'primary' }] }, input)[0]?.ok === true;
        expect(one(itemsW(card).find(([, , z]) => z === zTop)?.[1] as number, zTop), name).toBe(true);
        for (let z = zTop + 0.5; z <= cr.z1; z += 0.5) {
          for (let x = cr.x0; x <= cr.x1; x += 0.5) expect(one(x, z), `${name} ${style}: a hook fits at (${x}, ${z}) above ${zTop}`).toBe(false);
        }
      }
    });
  }

  it('rounded top corners (r 15 on a 100 × 60 back): the two top hooks keep span 80, 2 mm below the very top (TOP_BAND)', async () => {
    // A hook at x = ±40 reaches into the corner arcs, so span 80 first fits at 26, 1.5 mm below the highest row (27.5)
    // (25.5 at the 4.7 width, until owner decision 30), where only span 40 fits: within TOP_BAND the wider top span wins, then the higher row. With no band every card
    // took (±20, 27.5). A corner of r 20 needs more than TOP_BAND, and there the highest row (span 40) stands.
    const rounded = await meshOf(({ Manifold }, keep) => {
      const R = 15;
      const body = keep(keep(Manifold.cube([100, 20, 60 - R], true)).translate([0, 0, -R / 2]));
      const cap = keep(keep(Manifold.cube([100 - 2 * R, 20, R], true)).translate([0, 0, 30 - R / 2]));
      const corner = (x: number) => keep(keep(keep(Manifold.cylinder(20, R, R, 128, true)).rotate([90, 0, 0])).translate([x, 0, 30 - R]));
      return keep(keep(keep(body.add(cap)).add(corner(-50 + R))).add(corner(50 - R)));
    });
    const result = await run(await inputOf(rounded, backOf(20)));
    for (const style of ['balanced', 'hook-tab', 'top']) {
      const card = result.suggestions.find((s) => s.style === style) as Suggestion;
      expect(card, style).toBeDefined();
      const zTop = Math.max(...itemsW(card).map(([, , z]) => z));
      const xs = itemsW(card).filter(([r, , z]) => r === 'primary' && z === zTop).map(([, x]) => x);
      expect(Math.max(...xs) - Math.min(...xs), style).toBeCloseTo(80, 9);
      expect(zTop, style).toBe(26);
    }
  });

  it('a 300 mm back: every pattern places exactly its count per row; Top only takes 3 hooks', async () => {
    const result = await run(await inputOf(await box(300, 20, 60), backOf(20)));
    for (const s of result.suggestions) {
      const pattern = HOOK.patterns.find((p) => p.id === s.patternId);
      const top = Math.max(...itemsW(s).map(([, , z]) => z));
      expect(itemsW(s).filter(([r, , z]) => r === 'primary' && z === top)).toHaveLength(pattern?.primary ?? -1);
      expect(s.placement.items.length - primaries(s)).toBe(pattern?.secondary);
      if (pattern?.below === 'all') expect(primaries(s) % (pattern?.primary ?? 1)).toBe(0);
      else if (pattern?.below) expect(primaries(s) - (pattern?.primary ?? 0)).toBe(pattern.below);
    }
    expect(result.suggestions.map((s) => s.patternId)).toContain('trio');
  });

  it('every suggestion passes its own item check, on every fixture', async () => {
    const fixtures: [TriMesh, Plane][] = [
      [await slab(), backOf(20)],
      [await box(44, 12, 34), backOf(12)],
      [await box(200, 20, 30), backOf(20)],
      [await box(300, 20, 60), backOf(20)],
      [await binOnPlate(), { n: [0, -1, 0], d: 4 }],
      [await notchSlab(), backOf(20)],
      [await holder(), HOLDER_BACK],
    ];
    for (const [mesh, plane] of fixtures) {
      const input = await inputOf(mesh, plane);
      for (const s of (await run(input)).suggestions) {
        const p = effectiveParams(SKADIS, HOOK, s.placement.params).params;
        expect(checkItems(HOOK, p, s.placement, input).every((c) => c.ok), s.id).toBe(true);
      }
    }
  });

  it('checkItems names an item off the contact and two that overlap', async () => {
    const input = await inputOf(await slab(), backOf(20));
    const p = effectiveParams(SKADIS, HOOK, {}).params;
    const base = { kind: 'points' as const, systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused' as const, params: p, standoff: 0, t: [20, 0] as Vec2 };
    const checks = checkItems(HOOK, p, { ...base, items: [{ site: [0, 1], role: 'primary' }, { site: [0, 1], role: 'secondary' }, { site: [5, 0], role: 'primary' }] }, input);
    expect(checks.map((c) => c.reason)).toEqual(['overlap', 'overlap', 'outside-contact']);
  });

  it('the bed (P1): on holder every item stays above the bed; a 12 mm plate fits a hook only below it, too-low', async () => {
    const input = await inputOf(await holder(), HOLDER_BACK);
    const result = await run(input);
    expect(result.failure).toBeNull();
    // One hook row: a 20 mm plate leaves a 6.7 mm window for the site, so no tab row 20 mm lower.
    expect(result.suggestions[0]?.patternId).toBe('pair');
    const p = effectiveParams(SKADIS, HOOK, {}).params;
    const bed = input.mount.bed;
    expect(bed).toEqual({ down: [0, 0, -1], level: 0 });
    for (const s of result.suggestions) {
      for (const it of s.placement.items) {
        const [x, z] = siteAt(L, s.placement.t, it.site);
        const role = HOOK.roles.find((r) => r.role === it.role);
        for (const [px, py, pz] of role?.hullPoints(p, 'fused') ?? []) {
          expect(transformPoint(input.mount.frame.T_MW, [x + px, py, z + pz])[2], s.id).toBeGreaterThanOrEqual(-0.2);
        }
      }
    }
    // Too low: the contact takes a hook (a 12 mm plate, a 10.5 mm footprint), the bed does not (it needs 13.3 mm).
    const low = await inputOf(await holder(12), HOLDER_BACK);
    const failed = await run(low);
    expect(failed.suggestions).toEqual([]);
    expect(failed.failure).toEqual({ reason: 'too-low', detail: {}, try: null });
    const unbound = await run({ ...low, mount: { ...low.mount, bed: null } });
    expect(unbound.suggestions.length).toBeGreaterThan(0);
    // checkItems names the item the bed refuses.
    const placement = (unbound.suggestions[0] as Suggestion).placement;
    expect(checkItems(HOOK, p, placement, low).map((c) => c.reason)).toContain('below-bed');
    // The bed is the file's, not a body's: on holder as two bodies (the plate from z_M 5) a hook may reach below the
    // plate body's bottom, down to the bed (the cards no longer show it: their top hooks sit in the highest row).
    const two = await inputOf((await holderBodies()).mesh, HOLDER_BACK);
    expect(two.mount.bed).toEqual({ down: [0, 0, -1], level: 0 });
    const lowestAt = (zW: number): number =>
      Math.min(...(HOOK.roles[0]?.hullPoints(p, 'fused') ?? []).map(([px, py, pz]) => transformPoint(two.mount.frame.T_MW, [px, py, zW + pz])[2] as number));
    const ok = (zW: number): boolean => checkItems(HOOK, p, { ...placement, t: [0, zW], items: [{ site: [0, 0], role: 'primary' }] }, two)[0]?.ok === true;
    const cr = two.mount.contactRect;
    const zs = Array.from({ length: Math.round((cr.z1 - cr.z0) / 0.5) + 1 }, (_, k) => cr.z0 + 0.5 * k).filter(ok);
    expect(zs.length).toBeGreaterThan(0);
    expect(lowestAt(Math.min(...zs))).toBeLessThan(5 - 0.2);
    expect(lowestAt(Math.min(...zs))).toBeGreaterThanOrEqual(-0.2);
  });

  it('is deterministic', async () => {
    const input = await inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 });
    expect(await run(input)).toEqual(await run(input));
  });

  it('mirror: notchSlab and its x-mirror give mirrored top suggestions', async () => {
    const mesh = await notchSlab();
    const mirror: TriMesh = reversed({ ...mesh, positions: mesh.positions.map((v, k) => (k % 3 === 0 ? -v : v)) });
    const a = (await run(await inputOf(mesh, backOf(20)))).suggestions[0] as Suggestion;
    const b = (await run(await inputOf(mirror, backOf(20)))).suggestions[0] as Suggestion;
    expect(b.patternId).toBe(a.patternId);
    expect(Math.abs(b.score - a.score)).toBeLessThan(1e-9);
    const flipped = itemsW(a).map(([r, x, z]) => [r, -x + 0, z]);
    expect(itemsW(b).sort()).toEqual(flipped.sort());
    expect(itemsW(a).some(([, x]) => Math.abs(x) > 1e-6)).toBe(true);
  });

  it('Top only takes the most hooks the part is wide for: no one-hook card on a slab', async () => {
    expect((await run(await inputOf(await slab(), backOf(20)))).suggestions.map((s) => s.patternId)).not.toContain('solo');
  });

  it('room for a lock plug (§6.8 step 2; GF14): every card whose top hooks leave the slot above them free says so', async () => {
    const input = await inputOf(await slab(), backOf(20));
    const result = await run(input);
    const p = effectiveParams(SKADIS, HOOK, {}).params;
    const zT = seat(p).zT;
    // The slab's top edge is at 30; the top hook's footprint ends edgeMargin 2 below it at most, so its site is at most
    // 30 − 2 − zT = 27.680, on the 0.5 grid 27.5; the free length is then 27.5 + 7.5 − 30 = 5.0 (≥ minFree 3.18). Every
    // card's top row is there, so every card has room: measured after selection, it no longer ranks the layouts.
    expect(result.suggestions.map((s) => s.style)).toEqual(['balanced', 'hook-tab', 'top']);
    for (const s of result.suggestions) {
      const tops = itemsW(s).filter(([, , z]) => z === Math.max(...itemsW(s).map(([, , zz]) => zz)));
      for (const [, , z] of tops) expect(z, s.label).toBe(27.5);
      expect(s.lockFree, s.label).toBeCloseTo(5.0, 9);
      expect(s.lockFree, s.label).toBeGreaterThanOrEqual(HOOK.lock?.minFree(p) ?? Infinity);
    }
    expect(27.5 + zT + 2).toBeLessThanOrEqual(30);
    expect(result.suggestions[0]?.label).toBe('Balanced · 4 hooks');
    // The free length on the silhouette: a zone with nothing in it is free whole; a set row ends it.
    const sil = input.mount.silhouette;
    const sat = await summedArea(sil, NO_PACE);
    expect(lockFreeIn(sil, sat, { x0: -2.5, x1: 2.5, z0: 31, z1: 38 })).toBe(7);
    expect(lockFreeIn(sil, sat, { x0: -2.5, x1: 2.5, z0: 25, z1: 32 })).toBeCloseTo(2, 9);
  });

  it('no room for a lock plug on a part with material in front above its back, or with a 3 mm chamfer on its top back edge', async () => {
    const over = await meshOf(({ Manifold }, keep) => {
      const plate = keep(keep(Manifold.cube([100, 4, 60], true)).translate([0, -8, 0]));
      const lip = keep(keep(Manifold.cube([100, 6, 80], true)).translate([0, 0, 10]));
      return keep(plate.add(lip));
    });
    const r1 = await run(await inputOf(over, { n: [0, -1, 0], d: 10 }));
    expect(r1.suggestions.length).toBeGreaterThan(0);
    expect(r1.suggestions.filter((s) => s.lockFree !== undefined).map((s) => s.label)).toEqual([]);
    const chamfered = await meshOf(({ Manifold }, keep) => {
      const body = keep(Manifold.cube([100, 20, 60], true));
      // A prism along x cutting the edge at y = −10, z = 30 back by 3 along both.
      const wedge = keep(keep(keep(Manifold.cube([102, 3 * Math.SQRT2, 3 * Math.SQRT2], true)).rotate([45, 0, 0])).translate([0, -10, 30]));
      return keep(body.subtract(wedge));
    });
    const r2 = await run(await inputOf(chamfered, backOf(20)));
    expect(r2.suggestions.length).toBeGreaterThan(0);
    expect(r2.suggestions.filter((s) => s.lockFree !== undefined).map((s) => s.label)).toEqual([]);
  });

  it('hook height (neckH) at its range corners: footprints, sites and the lock zone follow it', async () => {
    const input = await inputOf(await slab(), backOf(20));
    for (const neckH of [5, 8]) {
      const result = await run(input, { params: { neckH } });
      const p = effectiveParams(SKADIS, HOOK, { neckH }).params;
      expect(p.neckH).toBe(neckH);
      for (const s of result.suggestions) {
        expect(s.placement.params.neckH).toBe(neckH);
        expect(checkItems(HOOK, p, s.placement, input).every((c) => c.ok), s.id).toBe(true);
      }
      // The room is read from the Balanced card (until GF14, from the Lock-plug ready card, which held its hooks).
      const lock = result.suggestions.find((s) => s.style === 'balanced');
      if (!lock) throw new Error('no Balanced card');
      if (neckH === 8) {
        // zT 2.020 and drop clamped to 3.560: minFree is the 3 mm floor (7.5 − 2.020 − 2.560 = 2.920 under it), which
        // this slab leaves room for. At the 4.7 width (until owner decision 30) zT was 2.147, drop 3.306 and minFree
        // 3.047, which the 0.5 grid could not give here: no room then.
        expect(HOOK.lock?.minFree(p)).toBe(3);
        expect(lock.lockFree).toBeGreaterThanOrEqual(3);
        expect(checkItems(HOOK, p, lock.placement, input).every((c) => c.ok)).toBe(true);
        continue;
      }
      const top = Math.max(...itemsW(lock).map(([, , z]) => z));
      // The top hook's footprint ends at site + zT, edgeMargin below the slab's top (on the 0.5 grid), as the contact
      // test reads it: by cell centres, so within half a cell. At neckH 5 and the 4.6 width (zT −0.980) the site 29.0
      // puts the margin at 1.980, its cells' centres all inside.
      const half = input.mount.contact.cell / 2;
      expect(top + seat(p).zT + 2).toBeLessThanOrEqual(30 + half);
      expect(top + seat(p).zT + 2).toBeGreaterThan(29.5);
      expect(lock.lockFree).toBeGreaterThanOrEqual(HOOK.lock?.minFree(p) ?? Infinity);
    }
  });

  it('Multiconnect has no styles: its cards are the top suggestions by score, as before', async () => {
    const result = await run(await inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 }), { systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'auto' });
    expect(result.suggestions.length).toBeGreaterThan(0);
    expect(result.suggestions.every((s) => s.style === undefined && s.lockFree === undefined)).toBe(true);
    // Untouched by the styled rows' changes (2026-12-16): the same cards as at f1b1945, each of the 3 highest rows tried.
    expect(result.suggestions.map((s) => s.id)).toEqual(['two:p0,0;p3,0@12.5,4', 'two:p0,0;p2,0@0,4', 'three:p0,0;p2,0;p3,0@8.5,4', 'three:p0,0;p1,0;p2,0@0,4', 'one:p0,0@0,4']);
    const tall = await run(await inputOf(await box(100, 20, 200), backOf(20)), { systemId: 'opengrid', connectorId: 'opengrid.slot', attach: 'auto' });
    expect(tall.suggestions.map((s) => s.id)).toEqual(['two:p0,0;p2,0@0,25', 'two:p0,0;p1,0@14,25', 'three:p0,0;p1,0;p2,0@0,25', 'one:p0,0@0,25']);
  });

  it('structural keys: two offsets of one layout share a key; another row gap does not', () => {
    const at = (t: Vec2, items: [Vec2, 'primary' | 'secondary'][]) =>
      structuralKey(
        'sturdy',
        items.map(([site, role]) => ({ role, i: site[0], j: site[1], x: siteAt(L, t, site)[0] })),
      );
    const layout: [Vec2, 'primary' | 'secondary'][] = [
      [[-1, 1], 'primary'],
      [[1, 1], 'primary'],
      [[-1, -1], 'secondary'],
      [[1, -1], 'secondary'],
    ];
    const slid = layout.map(([[i, j], r]) => [[i + 2, j + 1], r] as [Vec2, 'primary' | 'secondary']);
    expect(at([20, 0], layout)).toBe(at([20, 0], slid));
    const gap = layout.map(([[i, j], r]) => [r === 'secondary' ? [i, j + 1] : [i, j], r] as [Vec2, 'primary' | 'secondary']);
    expect(at([20, 0], gap)).not.toBe(at([20, 0], layout));
  });

  it('warnings: com-above-hooks, lever-high, wider-than-board, rear-space', async () => {
    const codes = (r: SuggestResult): string[] => (r.suggestions[0]?.warnings ?? []).map((w) => w.code);
    expect(codes(await run(await inputOf(await topHeavy(), { n: [0, -1, 0], d: 5 })))).toContain('com-above-hooks');
    expect(codes(await run(await inputOf(await box(10, 300, 60), backOf(300))))).toContain('lever-high');
    expect(codes(await run(await inputOf(await box(10, 200, 60), backOf(200))))).not.toContain('lever-high');
    expect(codes(await run(await inputOf(await box(400, 20, 60), backOf(20))))).toContain('wider-than-board');
    const slabInput = await inputOf(await slab(), backOf(20));
    expect(codes(await run(slabInput))).not.toContain('rear-space');
    expect(codes(await run(slabInput, { params: { rearSpace: 3 } }))).toContain('rear-space');
  });

  it('paces between offsets, and a throwing pace cancels', async () => {
    const input = await inputOf(await slab(), backOf(20));
    let calls = 0;
    await suggest(REQ, input, async () => void calls++);
    expect(calls).toBeGreaterThan(3000);
    let k = 0;
    await expect(
      suggest(REQ, input, async () => {
        if (++k === 100) throw new Error('cancelled');
      }),
    ).rejects.toThrow('cancelled');
  });

  it('failure: too-small names the contact and the need; no contact is no-contact', async () => {
    const small = await run(await inputOf(await box(6, 10, 30), backOf(10)));
    expect(small.suggestions).toEqual([]);
    expect(small.failure?.reason).toBe('too-small');
    expect(small.failure?.try).toBeNull();
    const d = small.failure?.detail ?? {};
    expect(d.contactW).toBeCloseTo(6, 9);
    expect(d.contactH).toBeCloseTo(30, 9);
    expect(d.needW).toBeCloseTo(8.6, 9);
    expect(d.needH).toBeCloseTo(10.3, 9);
    const input = await inputOf(await slab(), backOf(20));
    const cleared = { ...input.mount, contact: { ...input.mount.contact, data: new Uint8Array(input.mount.contact.data.length) } };
    expect((await run(await withMount(cleared))).failure?.reason).toBe('no-contact');
  });

  it("resolution: 'auto' takes the hook, fused, also on a bed-face back; unknown names refuse", async () => {
    const input = await inputOf(await slab(), backOf(20));
    const auto = await run(input, { connectorId: 'auto', attach: 'auto' });
    expect(auto.connectorId).toBe('skadis.hook');
    expect(auto.attach).toBe('fused');
    expect(auto.suggestions).toEqual((await run(input)).suggestions);
    const bed = await inputOf(await slab(), { n: [0, 0, -1], d: 30 }, [0, 1, 0]);
    expect(bed.mount.backIsBedFace).toBe(true);
    expect((await run(bed, { attach: 'auto' })).attach).toBe('fused');
    await expect(run(input, { connectorId: 'skadis.nope' })).rejects.toMatchObject({ code: 'internal' });
    await expect(run(input, { attach: 'insert' })).rejects.toMatchObject({ code: 'internal' });
    await expect(run(input, { systemId: 'nope' })).rejects.toMatchObject({ code: 'internal' });
  });
});
