// Hand edits (placement/edit.ts) and their check (placement/check.ts; review 2026-12-17 §3 A3, owner decision 4): each
// edit and its refusals, the user flag, each status on fixtures built for it, the nearest good site against a brute
// force, agreement with the search's checkItems, re-runs that never move a user item, and edited placements that
// still build and export through the session.
import { describe, expect, it } from 'vitest';
import { mountContext } from '../../src/analysis/mountFrame';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Plane, TriMesh, Vec2, Vec3 } from '../../src/geom/types';
import { parse3mf } from '../../src/io/threemf/read';
import { LIMITS } from '../../src/io/limits';
import { checkInput, checkPlacement, type CheckInput, nearestGood } from '../../src/placement/check';
import { addItem, afterRerun, applyEdit, moveItem, removeAll, removeItem, siteNear, siteW } from '../../src/placement/edit';
import { checkItems, footprintAt, suggest } from '../../src/placement/search';
import type { OpContext } from '../../src/rpc/server';
import { sitesIn } from '../../src/systems/lattice';
import { effectiveParams } from '../../src/systems/registry';
import { HOOK, SKADIS } from '../../src/systems/skadis';
import type { Placement, PlaceRequest, Suggestion } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import { binaryStl, binOnPlate, box, meshOf, mulberry32, notchSlab, slab } from '../fixtures/gen';

const SLOW = 60_000;

const UP: Vec3 = [0, 0, 1];
/** The −Y face of a centred part d deep. */
const backOf = (d: number): Plane => ({ n: [0, -1, 0], d: d / 2 });
/** binOnPlate()'s back: the plate's rear. */
const BIN_BACK: Plane = { n: [0, -1, 0], d: 4 };
const P = effectiveParams(SKADIS, HOOK, {}).params;
const L = SKADIS.lattice as Extract<typeof SKADIS.lattice, { kind: 'points' }>;

async function inputOf(mesh: TriMesh, plane: Plane): Promise<CheckInput> {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, plane, UP, props.com ?? [0, 0, 0], props.volume, NO_PACE);
  return checkInput({ mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) }, NO_PACE);
}

const REQ: PlaceRequest = { systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} };
const cards = async (input: CheckInput, req: Partial<PlaceRequest> = {}): Promise<Suggestion[]> => (await suggest({ ...REQ, ...req }, input, NO_PACE)).suggestions;

/** A Skadis placement at offset t with primaries at the given W sites. */
function hooksAt(t: Vec2, ws: readonly Vec2[], roles: readonly ('primary' | 'secondary')[] = []): Placement {
  return {
    kind: 'points',
    systemId: 'skadis',
    connectorId: 'skadis.hook',
    attach: 'fused',
    params: P,
    standoff: 0,
    t,
    items: ws.map((w, k) => ({ site: siteNear({ kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: P, standoff: 0, t, items: [] }, w), role: roles[k] ?? 'primary' })),
  };
}

/** A part with material in front above its back (search.test.ts): no top hook has room for a lock plug. */
const materialInFront = (): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => {
    const plate = keep(keep(Manifold.cube([100, 4, 60], true)).translate([0, -8, 0]));
    const lip = keep(keep(Manifold.cube([100, 6, 80], true)).translate([0, 0, 10]));
    return keep(plate.add(lip));
  });
const OVER_BACK: Plane = { n: [0, -1, 0], d: 10 };

/** A 160 × 20 × 120 slab with a 40 × 40 window through it at the centre. */
const windowSlab = (): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([160, 20, 120], true)).subtract(keep(Manifold.cube([40, 40, 40], true)))));

/** slab() with a 30 × 6 × 40 pocket in its back at x_M ∈ [5, 35] (x_W ∈ [−35, −5]: x_W is −x_M), z ∈ [−20, 20]. */
const pocketSlab = (): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 20, 60], true)).subtract(keep(keep(Manifold.cube([30, 7, 40])).translate([5, -11, -20])))));

describe('placement/edit: the edits', () => {
  const base = hooksAt([20, 7.5], [[-40, 27.5], [40, 27.5]]);

  it('add: a user-owned piece at a free site; refuses an occupied site, a piece the connector lacks and one past rules.max', () => {
    const r = addItem(base, [0, -1]);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.placement.items.at(-1)).toEqual({ site: [0, -1], role: 'primary', user: true });
    expect(base.items).toHaveLength(2); // the input is not mutated
    expect(addItem(base, base.items[0]?.site as Vec2)).toEqual({ ok: false, reason: 'occupied' });
    expect(addItem(base, [0, -1], 'secondary')).toMatchObject({ ok: true });
    const slot = { ...base, systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'backer' as const, items: [] };
    expect(addItem(slot, [0, 0], 'secondary')).toEqual({ ok: false, reason: 'no-role' });
    let full: Placement = { ...base, items: [] };
    for (let i = 0; i < HOOK.rules.max; i++) {
      const next = addItem(full, [i, 0]);
      if (!next.ok) throw new Error(next.reason);
      full = next.placement;
    }
    expect(addItem(full, [0, 3])).toEqual({ ok: false, reason: 'too-many' });
  });

  it('move: the item takes the site and becomes the user\'s; its own site is no change; refuses an occupied site and a missing item', () => {
    const r = moveItem(base, 1, [1, -2]);
    expect(r.ok && r.placement.items[1]).toEqual({ site: [1, -2], role: 'primary', user: true });
    expect(r.ok && r.placement.items[0]).toBe(base.items[0]);
    expect(moveItem(base, 0, base.items[0]?.site as Vec2)).toEqual({ ok: true, placement: base });
    expect(moveItem(base, 0, base.items[1]?.site as Vec2)).toEqual({ ok: false, reason: 'occupied' });
    expect(moveItem(base, 2, [0, 0])).toEqual({ ok: false, reason: 'no-item' });
  });

  it('remove and remove all; applyEdit dispatches each', () => {
    const r = removeItem(base, 0);
    expect(r.ok && r.placement.items).toEqual([base.items[1]]);
    expect(removeItem(base, 5)).toEqual({ ok: false, reason: 'no-item' });
    expect(removeAll(base)).toEqual({ ok: true, placement: { ...base, items: [] } });
    expect(applyEdit(base, { op: 'remove-all' })).toEqual(removeAll(base));
    expect(applyEdit(base, { op: 'remove', item: 0 })).toEqual(r);
    expect(applyEdit(base, { op: 'move', item: 1, site: [1, -2] })).toEqual(moveItem(base, 1, [1, -2]));
    expect(applyEdit(base, { op: 'add', site: [0, -1] })).toEqual(addItem(base, [0, -1]));
  });

  it('siteNear and siteW are inverse on the lattice', () => {
    for (const s of sitesIn(L, base.t, { x0: -100, x1: 100, z0: -60, z1: 60 })) {
      expect(siteNear(base, [s.x + 3, s.z - 4])).toEqual([s.i, s.j]);
      expect(siteW(base, [s.i, s.j])).toEqual([s.x, s.z]);
    }
  });

  it('afterRerun: never moves or removes a user item; takes the fresh params; without user items takes fresh', () => {
    const fresh = { ...hooksAt([0, 7.5], [[0, 27.5]]), params: { ...P, fitXy: 0.1 } };
    expect(afterRerun(base, fresh)).toEqual({ placement: fresh, fresh: true });
    const edited = moveItem(base, 0, [-1, -2]);
    if (!edited.ok) throw new Error('move');
    const r = afterRerun(edited.placement, fresh);
    expect(r.fresh).toBe(false);
    expect(r.placement.items).toEqual(edited.placement.items);
    expect(r.placement.t).toEqual(edited.placement.t);
    expect(r.placement.params.fitXy).toBe(0.1);
    const other = afterRerun(edited.placement, { ...fresh, systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'backer' });
    expect(other).toEqual({ placement: edited.placement, fresh: false });
  });
});

describe('placement/check: statuses', () => {
  it('a hook over a through cut-out is hollow, one over a back pocket too; one beside the part is off-part; near the edge is edge', async () => {
    const win = await inputOf(await windowSlab(), backOf(20));
    const c = checkPlacement(hooksAt([0, 0], [[0, 0], [-60, 40], [120, 0]]), win);
    expect(c.items.map((i) => i.status)).toEqual(['hollow', 'ok', 'off-part']);
    expect(c.items[0]?.severity).toBe('error');
    expect(c.buildable).toBe(false);
    const pocket = await inputOf(await pocketSlab(), backOf(20));
    expect(checkPlacement(hooksAt([-20, 0], [[-20, 0], [20, 0]]), pocket).items.map((i) => i.status)).toEqual(['hollow', 'ok']);
    // Edge: the bare footprint's right side 1 mm inside the slab's x = 50 edge, so the 2 mm margin falls off it.
    const s = await inputOf(await slab(), backOf(20));
    const fp = footprintAt(HOOK.roles[0] as never, P, 'fused', s.mount, [0, 0]).rect;
    const x = 50 - 1 - fp.x1;
    expect(checkPlacement(hooksAt([x, 0], [[x, 0]]), s).items[0]?.status).toBe('edge');
    expect(checkPlacement(hooksAt([x - 2, 0], [[x - 2, 0]]), s).items[0]?.status).toBe('ok');
  });

  it('overlap lists both; lift-room on a primary more than maxRowSpan below the top one; empty and tabs alone are issues', async () => {
    const s = await inputOf(await slab(), backOf(20));
    const both = checkPlacement({ ...hooksAt([20, 0], []), items: [{ site: [0, 1], role: 'primary' }, { site: [0, 1], role: 'secondary' }] }, s);
    expect(both.items.map((i) => i.reasons)).toEqual([['overlap'], ['overlap']]);
    const tall = await inputOf(await box(100, 20, 200), backOf(20));
    const span = checkPlacement(hooksAt([0, 0], [[0, 80], [20, -60], [0, -40]]), tall);
    expect(span.items.map((i) => i.status)).toEqual(['ok', 'lift-room', 'ok']);
    expect(checkPlacement({ ...hooksAt([0, 0], []), items: [] }, s)).toMatchObject({ issues: ['empty'], buildable: false });
    expect(checkPlacement(hooksAt([20, 0], [[0, 0]], ['secondary']), s).issues).toEqual(['no-primary']);
  });

  it('every card of every fixture checks ok (lock room rechecked on a card with room); a Multiconnect slot off the plate row is off-row', async () => {
    // GF14: the card's room and the recheck are one measurement (`topLockFree`). Under `lock`, a card with room checks
    // ok, its smallest free length the card's own; a card without gets the lock warning on a top hook. The last part has
    // material in front above its back (search.test.ts): no card there has room.
    const over = await materialInFront();
    for (const [mesh, plane] of [[await slab(), backOf(20)], [await binOnPlate(), BIN_BACK], [await box(100, 20, 200), backOf(20)], [await notchSlab(), backOf(20)], [over, OVER_BACK]] as const) {
      const input = await inputOf(mesh, plane);
      const skadis = await cards(input);
      if (mesh === over) expect(skadis.filter((card) => card.lockFree !== undefined).map((card) => card.label)).toEqual([]);
      for (const card of skadis) {
        const c = checkPlacement(card.placement, input, { lock: card.lockFree !== undefined });
        expect(c.ok, card.label).toBe(true);
        const room = checkPlacement(card.placement, input, { lock: true });
        if (card.lockFree !== undefined) {
          expect(room.ok, card.label).toBe(true);
          expect(Math.min(...room.items.flatMap((i) => (i.lockFree === undefined ? [] : [i.lockFree]))), card.label).toBe(card.lockFree);
        } else {
          const warned = room.items.filter((i) => i.reasons.includes('no-lock-room'));
          expect(warned.length, card.label).toBeGreaterThan(0);
          expect(warned.every((i) => i.role === 'primary' && i.severity === 'warn'), card.label).toBe(true);
          expect(room, card.label).toMatchObject({ buildable: true, ok: false });
        }
      }
      for (const card of await cards(input, { systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'auto' })) {
        expect(checkPlacement(card.placement, input).ok, card.label).toBe(true);
      }
    }
    const bin = await inputOf(await binOnPlate(), BIN_BACK);
    const slot = (await cards(bin, { systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'auto' }))[0]?.placement as Placement;
    const [i, j] = slot.items[0]?.site as Vec2;
    const below = addItem(slot, [i, j - 1]);
    if (!below.ok) throw new Error(below.reason);
    const c = checkPlacement(below.placement, bin);
    expect(c.items.at(-1)?.reasons).toContain('off-row');
    expect(c.items.slice(0, -1).every((x) => x.status === 'ok')).toBe(true);
  }, SLOW);

  it('lock room: the slab\'s Balanced layout keeps 5.0 mm; on a part with material in front above the back its top hooks warn', async () => {
    const s = await inputOf(await slab(), backOf(20));
    const lock = (await cards(s)).find((c) => c.style === 'balanced') as Suggestion;
    expect(lock.lockFree).toBeCloseTo(5.0, 9);
    const ok = checkPlacement(lock.placement, s, { lock: true });
    const tops = ok.items.filter((i) => i.lockFree !== undefined);
    expect(tops.length).toBeGreaterThan(0);
    for (const t of tops) expect(t.lockFree).toBeCloseTo(5.0, 9);
    const o = await inputOf(await materialInFront(), OVER_BACK);
    const warned = checkPlacement(lock.placement, o, { lock: true });
    expect(warned.items.filter((i) => i.status === 'no-lock-room').map((i) => i.item)).toEqual(tops.map((t) => t.item));
    expect(warned.items.every((i) => i.severity !== 'error')).toBe(true);
    expect(warned).toMatchObject({ buildable: true, ok: false });
    // Without `lock` the same layout is fine there: the recheck is only for a layout with room.
    expect(checkPlacement(lock.placement, o).ok).toBe(true);
  });

  it('agrees with checkItems: an item is in error by contact, bed or overlap exactly when checkItems fails it (random placements)', async () => {
    const rand = mulberry32(7);
    for (const [mesh, plane] of [[await binOnPlate(), BIN_BACK], [await windowSlab(), backOf(20)]] as const) {
      const input = await inputOf(mesh, plane);
      const cr = input.mount.contactRect;
      for (let n = 0; n < 60; n++) {
        const t: Vec2 = [rand() * 40, rand() * 20];
        const ws: Vec2[] = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => [cr.x0 - 20 + rand() * (cr.x1 - cr.x0 + 40), cr.z0 - 20 + rand() * (cr.z1 - cr.z0 + 40)]);
        const placement = hooksAt(t, ws, ws.map(() => (rand() < 0.3 ? 'secondary' : 'primary')));
        const want = checkItems(HOOK, P, placement, input).map((c) => !c.ok);
        const got = checkPlacement(placement, input).items.map((c) => c.reasons.some((r) => ['off-part', 'hollow', 'edge', 'below-bed', 'overlap'].includes(r)));
        expect(got).toEqual(want);
      }
    }
  }, SLOW);
});

describe('placement/check: nearest good site', () => {
  it('the hollow hook in the window: the nearest free site where it checks ok, by brute force; never another item\'s site', async () => {
    const win = await inputOf(await windowSlab(), backOf(20));
    const placement = hooksAt([0, 0], [[0, 0], [-40, 40]]);
    const c = checkPlacement(placement, win, { nearest: true });
    const got = c.items[0]?.nearest;
    expect(got).toBeTruthy();
    if (!got) return;
    expect(got.w).toEqual(siteW(placement, got.site));
    const moved = moveItem(placement, 0, got.site);
    if (!moved.ok) throw new Error(moved.reason);
    expect(checkPlacement(moved.placement, win).ok).toBe(true);
    const d = Math.hypot(got.w[0], got.w[1]);
    for (const s of sitesIn(L, placement.t, win.mount.contactRect)) {
      if (Math.hypot(s.x, s.z) >= d - 1e-9 || (s.i === placement.items[1]?.site[0] && s.j === placement.items[1]?.site[1])) continue;
      const m = moveItem(placement, 0, [s.i, s.j]);
      if (!m.ok) throw new Error(m.reason);
      expect(checkPlacement(m.placement, win).items[0]?.severity, `${s.x},${s.z}`).toBe('error');
    }
    expect(nearestGood(placement, 0, win)).toEqual(got);
    // An ok item gets none; a part with no room anywhere gives null.
    expect(c.items[1]?.nearest).toBeUndefined();
    const tiny = await inputOf(await box(4, 20, 4), backOf(20));
    expect(nearestGood(hooksAt([0, 0], [[0, 0]]), 0, tiny)).toBeNull();
  }, SLOW);
});

describe('user-owned items through automatic re-runs', () => {
  it('a refit re-run keeps every user item where the user put it, and reports its status', async () => {
    const s = await inputOf(await slab(), backOf(20));
    const card = (await cards(s))[0] as Suggestion;
    const free = sitesIn(L, card.placement.t, s.mount.contactRect).find((x) => !card.placement.items.some((it) => it.site[0] === x.i && it.site[1] === x.j) && Math.abs(x.z) < 15) as { i: number; j: number };
    const edited = moveItem(card.placement, 0, [free.i, free.j]);
    if (!edited.ok) throw new Error(edited.reason);
    const refit = (await cards(s, { params: { fitXy: 0.2 } }))[0] as Suggestion;
    const r = afterRerun(edited.placement, refit.placement);
    expect(r.fresh).toBe(false);
    expect(r.placement.items.filter((i) => i.user)).toEqual(edited.placement.items.filter((i) => i.user));
    expect(r.placement.items.map((i) => siteW(r.placement, i.site))).toEqual(edited.placement.items.map((i) => siteW(edited.placement, i.site)));
    expect(checkPlacement(r.placement, s).items.find((i) => i.user)?.user).toBe(true);
  }, SLOW);
});

describe('edited placements build and export (session ops)', () => {
  const ctx = (): OpContext => ({ progress: () => {}, yield: async () => {}, check: () => {} });
  const frame = { plane: { n: [0, -1, 0] as Vec3, d: 10 }, upM: UP };

  it('Skadis: a card with a hook moved, one added and a hook removed checks buildable over place.check, then builds and exports a 3MF', async () => {
    const session = createSession();
    await session.load({ file: binaryStl(await slab()).slice().buffer, name: 'slab.stl' }, ctx());
    await session.setFrame({ ...frame, pad: null }, ctx());
    const card = (await session.suggest({ ...REQ, frame }, ctx())).suggestions.find((c) => c.style === 'balanced') as Suggestion;
    let p = card.placement;
    for (const edit of [{ op: 'remove', item: 3 }, { op: 'move', item: 2, site: siteNear(p, [0, -12.5]) }, { op: 'add', site: siteNear(p, [0, 7.5]) }] as const) {
      const r = applyEdit(p, edit);
      if (!r.ok) throw new Error(r.reason);
      p = r.placement;
    }
    expect(p.items.filter((i) => i.user)).toHaveLength(2);
    const check = await session.check({ frame, placement: p }, ctx());
    expect(check.items.map((i) => i.status)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(check.buildable).toBe(true);
    const build = { placement: p, removal: null, pad: null, margin: 0 };
    const summary = await session.apply({ frame, build }, ctx());
    expect(summary.volumeAfter ?? 0).toBeGreaterThan(summary.volumeBefore ?? Infinity);
    const file = await session.encode({ frame, build, format: '3mf-merged', orientation: 'auto', baseName: 'slab.stl' }, ctx());
    const read = await parse3mf(file.bytes, LIMITS, NO_PACE);
    expect(read.mesh.indices.length).toBeGreaterThan(0);
  }, SLOW);

  it('Multiboard: a slot added in the plate\'s row checks buildable and builds; one in another row is off-row and not buildable', async () => {
    const session = createSession();
    await session.load({ file: binaryStl(await box(160, 20, 60)).slice().buffer, name: 'box.stl' }, ctx());
    await session.setFrame({ ...frame, pad: null }, ctx());
    const req = { systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'auto' as const, params: {}, frame };
    const card = (await session.suggest(req, ctx())).suggestions.find((c) => c.placement.items.length === 2) as Suggestion;
    const p = card.placement;
    const [i, j] = p.items[0]?.site as Vec2;
    const free = [i + 1, i + 2, i - 1].map((x): Vec2 => [x, j]).find((s) => !p.items.some((it) => it.site[0] === s[0] && it.site[1] === s[1])) as Vec2;
    const added = addItem(p, free);
    if (!added.ok) throw new Error(added.reason);
    const check = await session.check({ frame, placement: added.placement }, ctx());
    expect(check.buildable, JSON.stringify(check.items.map((x) => x.status))).toBe(true);
    const summary = await session.apply({ frame, build: { placement: added.placement, removal: null, pad: null, margin: 0 } }, ctx());
    expect(summary.volumeAfter ?? 0).toBeGreaterThan(summary.volumeBefore ?? Infinity);
    const off = addItem(p, [i, j - 1]);
    if (!off.ok) throw new Error(off.reason);
    expect((await session.check({ frame, placement: off.placement }, ctx())).buildable).toBe(false);
  }, SLOW);
});

