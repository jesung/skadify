// Skadis board and hook (DESIGN §7.2, §7.2.1).
import { describe, expect, it } from 'vitest';
import type { MountContext } from '../../src/geom/types';
import { effectiveParams } from '../../src/systems/registry';
import { chamfer } from '../../src/systems/profile';
import { builtWidth, corePins, HOOK, hookProfile, seat, SKADIS } from '../../src/systems/skadis';
import type { Params, SiteCtx } from '../../src/systems/types';

const P = effectiveParams(SKADIS, HOOK, {}).params;
const SITE = { sW: [0, 0], edgeDist: {}, silhouetteDist: {}, thickness: () => Number.NaN, standoff: 0 } as unknown as SiteCtx;

describe('systems/skadis (§7.2, §7.2.1)', () => {
  it('seat geometry at defaults', () => {
    const s = seat(P);
    expect(s.w).toBeCloseTo(4.6, 12);
    expect(s.r).toBe(2.5);
    expect(s.dz).toBeCloseTo(0.9798, 4);
    expect(s.zSeat).toBeCloseTo(-5.9798, 4);
    expect(s.zRoof).toBeCloseTo(5.9798, 4);
    expect(s.usable).toBeCloseTo(11.95959, 5);
    expect(s.G).toBeCloseTo(5.3, 12);
    expect(s.zT).toBeCloseTo(0.3202, 4);
  });

  it('footprints: hook 4.6 × 6.3, tab 4.6 × 5.8; no depth needed fused; insert is L4a2', () => {
    const [hook, tab] = HOOK.roles;
    const size = (r: typeof hook) => {
      const { rect } = (r as NonNullable<typeof hook>).footprint(P, 'fused', SITE);
      return [rect.x1 - rect.x0, rect.z1 - rect.z0];
    };
    expect(size(hook).map((v) => +v.toFixed(9))).toEqual([4.6, 6.3]);
    expect(size(tab).map((v) => +v.toFixed(9))).toEqual([4.6, 5.8]);
    expect(hook?.requiredDepth(P, 'fused', SITE)).toBe(0);
    // The hull points (P1): the profiles across ±w/2; the hook reaches drop below its footprint, the tab does not.
    const span = (pts: [number, number, number][], k: number) => [Math.min(...pts.map((q) => q[k] ?? NaN)), Math.max(...pts.map((q) => q[k] ?? NaN))].map((v) => +v.toFixed(9));
    const { zSeat, zT } = seat(P);
    const hp = hook?.hullPoints(P, 'fused') ?? [];
    expect(span(hp, 0)).toEqual([-2.3, 2.3]);
    expect(span(hp, 1)).toEqual([-0.6, 9.8]);
    expect(span(hp, 2)).toEqual([+(zSeat - 5).toFixed(9), +zT.toFixed(9)]);
    expect(span(tab?.hullPoints(P, 'fused') ?? [], 2)).toEqual([+(zSeat + 0.5).toFixed(9), +zT.toFixed(9)]);
    expect(() => hook?.hullPoints(P, 'insert')).toThrow();
    expect(() => hook?.footprint(P, 'insert', SITE)).toThrow();
    expect(() => HOOK.build({} as never, P, 'primary', 'insert', SITE)).toThrow();
  });

  it('rearDepth 9.8 (G 5.3 + lipT 4.5); install at defaults is §7.2.1\'s path', () => {
    expect(HOOK.rearDepth(P)).toBeCloseTo(9.8, 12);
    const path = HOOK.install(P).map((q) => ({ ...q, dy: +q.dy.toFixed(9), dz: +q.dz.toFixed(9) }));
    expect(path).toEqual([
      { dy: -13.5, dz: 5.2, tiltDeg: 0, pivot: [0, 0] },
      { dy: 0, dz: 5.2, tiltDeg: 0, pivot: [0, 0] },
      { dy: 0, dz: 0, tiltDeg: 0, pivot: [0, 0] },
    ]);
  });

  it('autoAttach is filtered by attach: fused only until L4a2', () => {
    expect(HOOK.attach).toEqual(['fused']);
    expect(HOOK.autoAttach({ backIsBedFace: true } as MountContext)).toEqual(['fused']);
    expect(HOOK.autoAttach({ backIsBedFace: false } as MountContext)).toEqual(['fused']);
  });

  it('styles, patterns and rules are §7.2.1\'s tables', () => {
    // Styles in card order (owner, 2026-12-16). Stability by what holds the part's lower end (none 1, tabs 2, hooks 3):
    // re-rated from the earlier table, sturdy 3 → 2, wide 3 → 2, single 1 → 2, pair 2 → 1; solo is no last resort.
    // One pattern per count shape (owner, 2026-12-17, "Placement by widest stance"): `below` is the lower hooks under the
    // top ones; `wide` stays as Hook + tab's last resort.
    expect(HOOK.styles?.map((st) => [st.id, st.label])).toEqual([
      ['balanced', 'Balanced'],
      ['hook-tab', 'Hook + tab'],
      ['all-rows', 'All rows'],
      ['top', 'Top only'],
    ]);
    // GF14 (owner decision 57): no Lock-plug ready style; every card whose top hooks leave room says so.
    expect(HOOK.patterns.map((p) => [p.id, p.style, p.primary, p.secondary, p.below ?? null, p.stability, p.minWidth, p.lastResort ?? false])).toEqual([
      ['balanced', 'balanced', 2, 0, 2, 3, 49, false],
      ['balanced-2-1', 'balanced', 2, 0, 1, 3, 49, false],
      ['balanced-tri', 'balanced', 1, 0, 2, 3, 49, false],
      ['balanced-1', 'balanced', 1, 0, 1, 3, 0, false],
      ['sturdy', 'hook-tab', 2, 2, null, 2, 49, false],
      ['standard', 'hook-tab', 2, 1, null, 2, 49, false],
      ['single-2', 'hook-tab', 1, 2, null, 2, 49, false],
      ['single', 'hook-tab', 1, 1, null, 2, 0, false],
      ['wide', 'hook-tab', 3, 2, null, 2, 200, true],
      ['rows', 'all-rows', 2, 0, 'all', 3, 49, false],
      ['rows-1', 'all-rows', 1, 0, 'all', 3, 0, false],
      ['trio', 'top', 3, 0, null, 1, 200, false],
      ['pair', 'top', 2, 0, null, 1, 49, false],
      ['solo', 'top', 1, 0, null, 1, 0, false],
    ]);
    expect(HOOK.rules).toEqual({ min: 1, max: 8, recommended: { min: 2, max: 4 }, minRowGap: 20, maxSpacing: 160, maxSecondaryOffset: 20, maxRowSpan: 120 });
    expect(SKADIS.lattice).toEqual({ kind: 'points', a: [40, 0], b: [20, 20], domain: [40, 20] });
    expect(HOOK).toMatchObject({ status: 'stable', printRule: 'profile-flat', profileNormal: 'x' });
  });

  it('the styles\' shapes are disjoint: every two styles differ in their primary rows (1, 2, 3 or more) or in having tabs (GF14)', () => {
    // A style's shapes, one per pattern: its rows of hooks and whether it has tabs. Two styles that shared a shape could
    // offer the same hooks in the same places (owner decision 63), which the search's dedupe then drops: a fifth style
    // that copies another's shape fails here first.
    const shape = (p: (typeof HOOK.patterns)[number]): string => `${p.below === undefined ? '1' : p.below === 'all' ? '3+' : '2'} rows, ${p.secondary > 0 ? 'tabs' : 'no tabs'}`;
    const styles = (HOOK.styles ?? []).map((st) => ({ id: st.id, shapes: new Set(HOOK.patterns.filter((p) => p.style === st.id).map(shape)) }));
    expect(styles.every((st) => st.shapes.size > 0)).toBe(true);
    for (const [a, st] of styles.entries()) {
      for (const other of styles.slice(a + 1)) expect([...st.shapes].filter((sh) => other.shapes.has(sh)), `${st.id} and ${other.id}`).toEqual([]);
    }
  });

  it('the lock zone (§7.2.1): the slot above the seated hook to its tip, following the hook height; minFree', () => {
    const at = (o: Params) => effectiveParams(SKADIS, HOOK, o).params;
    for (const neckH of [5, 6.3, 8]) {
      const q = at({ neckH });
      const zone = HOOK.lock?.zone(q);
      expect(zone).toEqual({ x0: -2.5, x1: 2.5, z0: seat(q).zT, z1: 7.5 });
      expect(seat(q).zT).toBeCloseTo(-5.980 + neckH, 3);
    }
    const q = at({});
    // 7.180 free to the tip at defaults; the play under a plug (the zone less the free length) stays 1 short of drop,
    // so the lip keeps 1 mm behind the board: 7.180 − 4 = 3.180 rules over the 3 mm floor.
    expect(7.5 - seat(q).zT).toBeCloseTo(7.18, 3);
    expect(HOOK.lock?.minFree(q)).toBeCloseTo(3.18, 3);
    // At neckH 5 (zT −0.980, 8.480 to the tip): 8.480 − 4 = 4.480.
    expect(HOOK.lock?.minFree(at({ neckH: 5 }))).toBeCloseTo(4.48, 3);
  });

  it('chamfer takes a leg along each edge; the second defaults to the first', () => {
    const sq: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4]];
    expect(chamfer(sq, 1, 0.5, 1)).toEqual([[0, 0], [3.5, 0], [4, 1], [4, 4], [0, 4]]);
    expect(chamfer(sq, 1, 1)).toEqual([[0, 0], [3, 0], [4, 1], [4, 4], [0, 4]]);
    expect(chamfer(sq, 1, 0, 1)).toEqual(sq);
  });

  it('hook profile at defaults: top-rear chamfer 2.0, bottom-rear 0.5 along the bottom and 1.0 up the rear face', () => {
    const { zSeat, zT } = seat(P);
    const bottom = zSeat - 5;
    const r = (pts: [number, number][]) => pts.map(([y, z]) => [+y.toFixed(9), +z.toFixed(9)]);
    expect(r(hookProfile(P))).toEqual(
      r([[-0.6, zSeat], [5.3, zSeat], [5.3, bottom], [9.3, bottom], [9.8, bottom + 1], [9.8, zT - 2], [7.8, zT], [-0.6, zT]]),
    );
    // Bed contact when the hook prints standing from the plate: the lip's bottom face, (4.5 − 0.5) · 4.6 = 18.4 mm².
    expect(+((9.3 - 5.3) * seat(P).w).toFixed(9)).toBe(18.4);
  });

  it('constrain clamps lipChamfer to lipT − 0.5 and says so', () => {
    const { params, clamped } = HOOK.constrain({ ...P, lipT: 2, lipChamfer: 2 });
    expect(params.lipChamfer).toBe(1.5);
    expect(clamped).toEqual(['lipChamfer']);
  });
});

describe('systems/skadis: the lip\'s hollow core (owner decision 24, §7.2.1)', () => {
  it('at defaults: six 0.3 pins, x ±0.8, y G + 0.7 / 2.0 / 3.3, from 1.0 above the lip bottom to 1.0 below the top (the rear row under the chamfer)', () => {
    const { G, zSeat, zT } = seat(P);
    const pins = corePins(P);
    expect(P.coreHole).toBe(0.3);
    expect(pins.map((p) => [p.x, p.y - G, p.r].map((v) => +v.toFixed(9)))).toEqual([
      [-0.8, 0.7, 0.15],
      [0.8, 0.7, 0.15],
      [-0.8, 2, 0.15],
      [0.8, 2, 0.15],
      [-0.8, 3.3, 0.15],
      [0.8, 3.3, 0.15],
    ]);
    const zB = zSeat - 5;
    for (const p of pins) expect(p.z0).toBeCloseTo(zB + 1, 12);
    // Front and middle rows to zT − 1.0; the rear row's edge (y 8.75) is 0.95 under the top-rear chamfer (from y 7.8).
    expect(pins.map((p) => +(p.z1 - zT).toFixed(9))).toEqual([-1, -1, -1, -1, -1.95, -1.95]);
    expect(corePins({ ...P, coreHole: 0 })).toEqual([]);
  });

  it('at the support width 4.2 (SUPPORT_MARGIN 0.4, owner decision 32): the same six pins, 1.15 to each side (0.55 needed), 1.0 at coreHole 0.6', () => {
    const q: Params = { ...P, printMargin: 0.4 };
    expect(builtWidth(q)).toBeCloseTo(4.2, 12);
    const pins = corePins(q);
    expect(pins.map((p) => [p.x, p.y, p.r, p.z0, p.z1])).toEqual(corePins(P).map((p) => [p.x, p.y, p.r, p.z0, p.z1]));
    for (const p of pins) expect(+(2.1 - Math.abs(p.x) - p.r).toFixed(9)).toBe(1.15);
    const wide = corePins({ ...q, coreHole: 0.6 });
    expect(wide).toHaveLength(6);
    for (const p of wide) expect(+(2.1 - Math.abs(p.x) - p.r).toFixed(9)).toBe(1);
  });

  it('at every corner of the ranges the pins keep their skins: 0.55 to the front face and sides, 1.05 to the rear, 1.0 along z to the chamfered top and bottom', () => {
    const axes: [string, number[]][] = [
      ['lipT', [2, 2.2, 3.2, 3.6, 5]],
      ['lipChamfer', [0, 2]],
      ['coreHole', [0.05, 0.3, 0.6]],
      ['clearW', [0.05, 0.4]],
      ['fitXy', [-0.2, 0.2]],
      ['slotW', [4.8, 5.3]],
      ['drop', [3, 6]],
      ['printMargin', [0, 0.2, 0.4]],
    ];
    let combos: Params[] = [{}];
    for (const [key, values] of axes) combos = combos.flatMap((c) => values.map((v) => ({ ...c, [key]: v })));
    let some = 0;
    for (const c of combos) {
      const { printMargin, ...rest } = c;
      const q: Params = { ...effectiveParams(SKADIS, HOOK, rest).params, printMargin: printMargin ?? 0 };
      const label = JSON.stringify(c);
      const { G, zSeat, zT } = seat(q);
      const yR = G + (q.lipT ?? NaN);
      const zB = zSeat - (q.drop ?? NaN);
      const ch = q.lipChamfer ?? NaN;
      const half = builtWidth(q) / 2;
      const pins = corePins(q);
      if (pins.length > 0) some++;
      for (const p of pins) {
        const e = p.y + p.r;
        expect(half - Math.abs(p.x) - p.r, label).toBeGreaterThanOrEqual(0.55 - 1e-9);
        expect(p.y - p.r - G, label).toBeGreaterThanOrEqual(0.55 - 1e-9);
        expect(yR - e, label).toBeGreaterThanOrEqual(1.05 - 1e-9);
        expect(Math.min(zT, zT - (e - (yR - 2))) - p.z1, label).toBeGreaterThanOrEqual(1 - 1e-9);
        expect(p.z0 - Math.max(zB, zB + 2 * (e - (yR - ch))), label).toBeGreaterThanOrEqual(1 - 1e-9);
        expect(p.z1 - p.z0, label).toBeGreaterThanOrEqual(1);
        for (const o of pins) if (o !== p) expect(Math.hypot(o.x - p.x, o.y - p.y), label).toBeGreaterThanOrEqual(2 * p.r + 0.55 - 1e-9);
      }
      // Only a lip too thin for both skins goes without.
      if (pins.length === 0) expect((q.lipT ?? NaN) - 0.55 - 1.05 - (q.coreHole ?? NaN), label).toBeLessThan(0);
    }
    expect(some).toBeGreaterThan(combos.length / 2);
  });
});
