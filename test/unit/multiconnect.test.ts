// Multiboard and openGrid, Multiconnect slot, backer only (DESIGN §7.3, Beta): registered with their lattices, the
// search places one row of slots standing BACKER_T out, the build adds one slotted plate, and the print advice keys
// on the plate.
import { beforeAll, describe, expect, it } from 'vitest';
import { marginFor } from '../../src/app/controller';
import { couponsFor, SKADIS_HOOK_COUPONS } from '../../src/app/coupons';
import { choiceParams, hasSlotFit } from '../../src/app/slotFit';
import { couponHint, couponText } from '../../src/app/copy/fittest';
import { printLine, wallSummary } from '../../src/app/strings';
import { applyBuild } from '../../src/build/apply';
import { mountContext } from '../../src/analysis/mountFrame';
import { bodyProps } from '../../src/geom/massprops';
import { Arena, liveHandles, manifold, toManifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import { SUPPORT_MARGIN } from '../../src/geom/tolerances';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Plane, TriMesh, Vec3 } from '../../src/geom/types';
import { suggest, type SearchInput } from '../../src/placement/search';
import {
  BACKER_T,
  clampSlotPct,
  MULTIBOARD,
  MULTIBOARD_SLOT,
  OPENGRID,
  OPENGRID_SLOT,
  parseSlotPct,
  SLOT_PCT,
  slotOpening,
  slotPctLabel,
  slotToleranceOf,
} from '../../src/systems/multiconnect';
import { connectorOf, effectiveParams, systemOf, SYSTEMS } from '../../src/systems/registry';
import type { ManifoldApi, PlaceRequest, Suggestion } from '../../src/systems/types';
import { binOnPlate, box } from '../fixtures/gen';

let m: ManifoldApi;
beforeAll(async () => {
  m = await manifold();
});

const UP: Vec3 = [0, 0, 1];
/** binOnPlate's back: the plate's −Y face at y = −4. */
const PLATE_BACK: Plane = { n: [0, -1, 0], d: 4 };

async function inputOf(mesh: TriMesh, plane: Plane, up: Vec3 = UP): Promise<SearchInput> {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, plane, up, props.com ?? [0, 0, 0], props.volume, NO_PACE);
  return { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
}

const req = (systemId: string): PlaceRequest => ({ systemId, connectorId: 'auto', attach: 'auto', params: {} });

/** The model one solid body, as applyBuild reads it. */
async function modelOf(mesh: TriMesh) {
  const body = { name: 'b', triStart: 0, triCount: mesh.indices.length / 3, solid: true, included: true };
  const props = await bodyProps(mesh, body, NO_PACE);
  return { model: { mesh, bodies: [body] } as never, props: [props] };
}

describe('systems/multiconnect (§7.3)', () => {
  it('registers Multiboard 25 and openGrid 28, Beta, after Skadis, one slot connector each, backer only', () => {
    expect(SYSTEMS.map((s) => s.id)).toEqual(['skadis', 'multiboard', 'opengrid']);
    for (const [system, def, pitch] of [[MULTIBOARD, MULTIBOARD_SLOT, 25], [OPENGRID, OPENGRID_SLOT, 28]] as const) {
      expect(systemOf(system.id)).toBe(system);
      expect(connectorOf(system, def.id)).toBe(def);
      expect(system.status).toBe('beta');
      expect(def.status).toBe('beta');
      expect(system.lattice).toEqual({ kind: 'points', a: [pitch, 0], b: [0, pitch], domain: [pitch, pitch] });
      expect(def.attach).toEqual(['backer']);
      expect(def.standoff?.({ slotTolerance: 1 }, 'backer')).toBe(BACKER_T);
      expect(def.printRule).toBe('any');
      expect(system.attribution).toMatch(/Multiconnect/);
    }
  });

  it.each([['multiboard', 25], ['opengrid', 28]] as const)('%s on binOnPlate: suggestions in one row, a pitch apart, standing 6.5 out', async (systemId, pitch) => {
    const input = await inputOf(await binOnPlate(), PLATE_BACK);
    const result = await suggest(req(systemId), input, NO_PACE);
    expect(result.failure).toBeNull();
    expect(result.attach).toBe('backer');
    expect(result.suggestions.length).toBeGreaterThan(0);
    for (const s of result.suggestions as Suggestion[]) {
      expect(s.placement.standoff).toBe(BACKER_T);
      const rows = new Set(s.placement.items.map((it) => it.site[1]));
      expect(rows.size).toBe(1);
      const cols = s.placement.items.map((it) => it.site[0]).sort((a, b) => a - b);
      cols.forEach((c, i) => {
        if (i > 0) expect(c - (cols[i - 1] ?? NaN)).toBeGreaterThanOrEqual(1);
      });
      expect(s.placement.items.every((it) => it.role === 'primary')).toBe(true);
    }
    // The lattice is the pitch: a two-slot suggestion's seats are `pitch` apart.
    expect(result.suggestions.some((s) => s.placement.items.length >= 2)).toBe(true);
    void pitch;
  });

  it('binOnPlate + the top Multiboard suggestion: one solid, the plate added, printed as it stands (and as it hangs: the same here)', async () => {
    const mesh = await binOnPlate();
    const input = await inputOf(mesh, PLATE_BACK);
    const top = (await suggest(req('multiboard'), input, NO_PACE)).suggestions[0] as Suggestion;
    const { model, props } = await modelOf(mesh);
    const { summary, parts } = await applyBuild(m, model, props, input.mount, { placement: top.placement, removal: null, pad: null, margin: 0 }, NO_PACE);
    expect(parts).toHaveLength(1);
    expect(summary.warnings).toEqual([]);
    // The bed rule (P1): the plate, chamfer and all, stays above the part's lowest point, z = −60.
    const P = parts[0]?.mesh.positions as Float32Array;
    let low = Infinity;
    for (let v = 2; v < P.length; v += 3) low = Math.min(low, P[v] ?? Infinity);
    expect(low).toBeCloseTo(-60, 4);
    const added = (summary.volumeAfter as number) - (summary.volumeBefore as number);
    // At least a one-slot plate (26.3 wide, 6.5 deep, about 25 tall, less its slot), at most a three-slot one.
    expect(added).toBeGreaterThan(2000);
    expect(added).toBeLessThan(3 * 26.3 * 7.1 * 32);
    expect(summary.orientation.auto).toBe('original');
    expect(summary.orientation.plate).toEqual({ original: 'standing', 'on-side': 'supports', 'as-hung': 'standing' });
    expect(printLine(summary.orientation, 'original')).toBe('The backing plate prints standing; its 45° lower edge needs no supports.');
    const arena = new Arena();
    const solid = toManifold(arena, m, parts[0]?.mesh as TriMesh);
    expect(solid.status()).toBe('NoError');
    const comps = solid.decompose();
    expect(comps).toHaveLength(1);
    for (const c of comps) c.delete();
    arena.dispose();
    expect(liveHandles()).toBe(0);
  });

  it('a bed-face back: the plate is the contact, the part prints on it as it lay; turned, it needs supports', async () => {
    // A 100 × 60 × 20 box, its −Z face the back: the face it lies on.
    const mesh = await box(100, 60, 20);
    const input = await inputOf(mesh, { n: [0, 0, -1], d: 10 }, [0, 1, 0]);
    expect(input.mount.backIsBedFace).toBe(true);
    const top = (await suggest(req('opengrid'), input, NO_PACE)).suggestions[0] as Suggestion;
    const { model, props } = await modelOf(mesh);
    const { summary } = await applyBuild(m, model, props, input.mount, { placement: top.placement, removal: null, pad: null, margin: 0 }, NO_PACE);
    // The whole 100 × 60 back gains the plate, less the slots: each a channel of about 76 mm² section from its seat
    // out of the back's lower edge (here about 30 mm) and its round top, under 4,000 mm³.
    const added = (summary.volumeAfter as number) - (summary.volumeBefore as number);
    expect(added).toBeLessThan(100 * 60 * BACKER_T);
    expect(added).toBeGreaterThan(100 * 60 * BACKER_T - top.placement.items.length * 4000);
    expect(summary.orientation.auto).toBe('original');
    expect(summary.orientation.plate).toEqual({ original: 'under', 'on-side': 'supports', 'as-hung': 'supports' });
    expect(printLine(summary.orientation, 'original')).toBe('The part prints on its backing plate, which covers its back: no supports.');
    expect(liveHandles()).toBe(0);
  });

  it('a back facing up: the part lies on its front, the plate on top with its slots up, and needs no supports', async () => {
    // The same box, its +Z face the back (release review, 2026-12-16: this read "needs supports under it").
    const mesh = await box(100, 60, 20);
    const input = await inputOf(mesh, { n: [0, 0, 1], d: 10 }, [0, 1, 0]);
    expect(input.mount.backIsBedFace).toBe(false);
    const top = (await suggest(req('multiboard'), input, NO_PACE)).suggestions[0] as Suggestion;
    const { model, props } = await modelOf(mesh);
    const { summary } = await applyBuild(m, model, props, input.mount, { placement: top.placement, removal: null, pad: null, margin: 0 }, NO_PACE);
    expect(summary.orientation.auto).toBe('original');
    expect(summary.orientation.plate).toEqual({ original: 'on-front', 'on-side': 'supports', 'as-hung': 'standing' });
    expect(printLine(summary.orientation, 'original')).toBe('The part prints on its front with the backing plate on top, slots facing up: no supports.');
    expect(liveHandles()).toBe(0);
  });

  it('only the Skadis hook is narrowed for a print on its side (owner decision 32): a slot build is sent with margin 0 in every position', async () => {
    const { mount } = await inputOf(await binOnPlate(), PLATE_BACK);
    expect(marginFor({ systemId: 'skadis', connectorId: 'skadis.hook' }, mount, 'on-side')).toBe(SUPPORT_MARGIN);
    expect(marginFor({ systemId: 'skadis', connectorId: 'skadis.hook' }, mount, 'as-hung')).toBe(0);
    for (const o of ['original', 'on-side', 'as-hung'] as const) {
      expect(marginFor({ systemId: 'multiboard', connectorId: 'multiboard.slot' }, mount, o)).toBe(0);
      expect(marginFor({ systemId: 'opengrid', connectorId: 'opengrid.slot' }, mount, o)).toBe(0);
    }
  });

  it('the coupons follow the system; the texts name them', () => {
    expect(couponsFor('skadis')).toBe(SKADIS_HOOK_COUPONS);
    expect(couponsFor('multiboard')).toEqual({ systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'backer', params: {}, fitXy: 0 });
    expect(couponsFor('opengrid')).toEqual({ systemId: 'opengrid', connectorId: 'opengrid.slot', attach: 'backer', params: {}, fitXy: 0 });
    expect(couponText('multiboard').button).toBe('Download Multiconnect slot test coupons');
    expect(couponHint('opengrid')).toMatch(/A · 1 notch is Slot fit −1\.0% \(opening 15\.15 mm\), B · 2 notches 0% \(15\.30 mm\), C · 3 notches \+1\.0% \(15\.45 mm\)/);
    // Every plate is a value Slot fit can be set to (coordinator, 2026-12-16): the hint offers no plate the app can't build.
    expect(couponHint('opengrid')).not.toMatch(/2\.5/);
  });

  it('Slot fit: percent ↔ slotTolerance and opening, clamped to −1.0 … +7.5 in 0.5 steps, typed text parsed', () => {
    expect(SLOT_PCT).toEqual({ min: -1, max: 7.5, step: 0.5 });
    expect([-1, 0, 2.5, 7.5].map(slotToleranceOf)).toEqual([0.99, 1, 1.025, 1.075]);
    // Opening 2 · 7.65 · s.
    expect([-1, 0, 1, 2.5].map((p) => slotOpening(p).toFixed(2))).toEqual(['15.15', '15.30', '15.45', '15.68']);
    expect([-5, -1.2, 0.26, 0.24, 7.6, 20, Number.NaN].map(clampSlotPct)).toEqual([-1, -1, 0.5, 0, 7.5, 7.5, 0]);
    expect(Object.is(clampSlotPct(-0.2), 0)).toBe(true);
    expect(['−1', '-1', '+1.5', '1.5 %', '1,5', ' 2 ', '20', '-9', '.5'].map(parseSlotPct)).toEqual([-1, -1, 1.5, 1.5, 1.5, 2, 7.5, -1, 0.5]);
    expect(['', 'abc', '1.5.2', '--1', '1e2', '%'].map(parseSlotPct)).toEqual([null, null, null, null, null, null]);
    expect([0, 2.5, -1].map(slotPctLabel)).toEqual(['0%', '+2.5%', '−1.0%']);
    // The range is slotTolerance's: effectiveParams keeps every Slot fit the control offers.
    for (const p of [SLOT_PCT.min, 0, SLOT_PCT.max]) {
      const t = slotToleranceOf(p);
      expect(effectiveParams(MULTIBOARD, MULTIBOARD_SLOT, { slotTolerance: t })).toEqual({ params: { ...effectiveParams(MULTIBOARD, MULTIBOARD_SLOT, {}).params, slotTolerance: t }, clamped: [] });
    }
  });

  it('step 1 sends the Slot fit as slotTolerance on Multiboard and openGrid only; the summary names it when not 0 %', () => {
    expect(hasSlotFit('multiboard') && hasSlotFit('opengrid') && !hasSlotFit('skadis')).toBe(true);
    expect(choiceParams({ system: 'multiboard', slotPct: -1 })).toEqual({ slotTolerance: 0.99 });
    expect(choiceParams({ system: 'opengrid', slotPct: 0 })).toEqual({ slotTolerance: 1 });
    expect(choiceParams({ system: 'skadis', slotPct: 2.5 })).toEqual({});
    expect(wallSummary('Multiconnect slot', null, -1)).toBe('Multiconnect slot · Slot fit −1.0%');
    expect(wallSummary('Multiconnect slot', null, 0)).toBe('Multiconnect slot');
    expect(wallSummary('Hook', 'Printed on the part')).toBe('Hook · Printed on the part');
  });
});
