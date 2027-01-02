// Print-orientation advice (DESIGN §6.12, §11.2): printability from the frame, the recommendation, and 'auto' turning
// fused hooks on a bed-face back onto their side.
import { describe, expect, it } from 'vitest';
import { frameOf } from '../../src/analysis/mountFrame';
import { BELOW_REASON, defaultOrientation, ON_SIDE_REASON, layoutClear, plateSupports, printability, recommendOrientation, supportsIn, supportsWiden } from '../../src/build/printOrient';
import { NOT_PLATE_ONLY, PLATE_LINE, PLATE_ONLY, printLine, PRINT_AS_IS, PRINT_TURNED, WARNING_TEXT } from '../../src/app/strings';
import { NEEDS_SIDE_PRINT } from '../../src/app/copy/printadvice';
import { MULTIBOARD_SLOT } from '../../src/systems/multiconnect';
import { effectiveParams } from '../../src/systems/registry';
import type { Vec3 } from '../../src/geom/types';
import { HOOK, hookProfile, seat, SKADIS, tabProfile } from '../../src/systems/skadis';
import type { ConnectorDef } from '../../src/systems/types';
import { binaryStl, holder, holderBodies, objFile, slab } from '../fixtures/gen';
import { createSession } from '../../src/workers/session';

const frame = (n: Vec3, u: Vec3) => frameOf({ n, d: 10 }, u, [0, 0, 0]);
const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };

describe('build/printOrient (§6.12)', () => {
  it('slab hung by its −Y back, up +Z: printability 0, print it on its side', () => {
    const f = frame([0, -1, 0], [0, 0, 1]);
    expect(printability(HOOK, f)).toBeCloseTo(0, 12);
    expect(recommendOrientation(HOOK, f)).toEqual({ option: 'on-side', reason: ON_SIDE_REASON });
  });

  it('the on-side reason names the lip root behind the board, the weak layer line printed upright (owner decision 23)', () => {
    expect(ON_SIDE_REASON).toBe('Print it on its side: printed as it stands, a layer line crosses the hook where its lip meets the neck, behind the board.');
    expect(ON_SIDE_REASON).not.toMatch(/hook’s neck/);
    expect(NEEDS_SIDE_PRINT).toBe(ON_SIDE_REASON);
    expect(WARNING_TEXT['needs-side-print']).toBe(ON_SIDE_REASON);
  });

  it('up rolled so that x_W is ±Z_M: printability 1, nothing to recommend; printRule any is 1', () => {
    // n = −Y, u = +X: x_W = n × u = (0, −1, 0) × (1, 0, 0) = (0, 0, 1).
    const f = frame([0, -1, 0], [1, 0, 0]);
    expect(printability(HOOK, f)).toBeCloseTo(1, 12);
    expect(recommendOrientation(HOOK, f)).toBeNull();
    expect(printability(HOOK, frame([0, -1, 0], [-1, 0, 0]))).toBeCloseTo(1, 12);
    const any: ConnectorDef = { ...HOOK, printRule: 'any' };
    expect(printability(any, frame([0, -1, 0], [0, 0, 1]))).toBe(1);
    const z: ConnectorDef = { ...HOOK, profileNormal: 'z' };
    expect(recommendOrientation(z, frame([0, -1, 0], [1, 0, 0]))?.option).toBe('as-hung');
  });

  it('supportsWiden (§6.12): only where the hooks’ width faces are not upright within 1°', () => {
    const deg = Math.PI / 180;
    const upright = frame([0, -1, 0], [0, 0, 1]);
    expect(['original', 'on-side', 'as-hung'].map((o) => supportsWiden(HOOK, upright, o as 'original'))).toEqual([false, true, false]);
    // The file lies on its side already (x_W = +Z_M), or upside down (x_W horizontal).
    expect(supportsWiden(HOOK, frame([0, -1, 0], [1, 0, 0]), 'original')).toBe(true);
    expect(supportsWiden(HOOK, frame([0, -1, 0], [0, 0, -1]), 'original')).toBe(false);
    // Rolled 2° the width faces lean past the band; 0.5° stays in it.
    expect(supportsWiden(HOOK, frame([0, -1, 0], [Math.sin(2 * deg), 0, Math.cos(2 * deg)]), 'original')).toBe(true);
    expect(supportsWiden(HOOK, frame([0, -1, 0], [Math.sin(0.5 * deg), 0, Math.cos(0.5 * deg)]), 'original')).toBe(false);
    expect(supportsWiden({ ...HOOK, printRule: 'any' }, upright, 'on-side')).toBe(false);
  });

  it('default: original unless the fused solids reach more than 0.2 mm below the part (print as in the file, P1)', () => {
    expect(defaultOrientation(0)).toEqual({ option: 'original', reason: null, why: null });
    expect(defaultOrientation(0.2)).toEqual({ option: 'original', reason: null, why: null });
    expect(defaultOrientation(0.21)).toEqual({ option: 'on-side', reason: BELOW_REASON, why: 'below' });
  });

  it('fused hooks on a bed-face back resolve auto to on-side because they reach below; on the −Y back to original (§11.2)', async () => {
    for (const [plane, upM, why] of [
      [{ n: [0, 0, -1], d: 30 }, [0, 1, 0], 'below'],
      [{ n: [0, -1, 0], d: 10 }, [0, 0, 1], null],
    ] as const) {
      const session = createSession();
      await session.load({ file: binaryStl(await slab()).slice().buffer, name: 'slab.stl' }, ctx);
      await session.setFrame({ plane: { n: [...plane.n], d: plane.d }, upM: [...upM], pad: null }, ctx);
      const frameRef = { plane: { n: [...plane.n] as Vec3, d: plane.d }, upM: [...upM] as Vec3 };
      const { suggestions } = await session.suggest({ frame: frameRef, systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} }, ctx);
      const placement = suggestions[0]?.placement;
      if (!placement) throw new Error('no suggestion');
      const summary = await session.apply({ frame: frameRef, build: { placement, removal: null, pad: null, margin: 0 } }, ctx);
      expect(summary.orientation).toMatchObject(why === 'below' ? { auto: 'on-side', autoWhy: why, autoReason: BELOW_REASON } : { auto: 'original', autoWhy: null, autoReason: null });
    }
  });

  it('holder (P1): every layout keeps the hooks above the bed, and auto prints as in the file, also with the plate its own body above the bed', async () => {
    const minZ = ({ positions }: { positions: Float32Array }): number => positions.filter((_, i) => i % 3 === 2).reduce((a, z) => Math.min(a, z), Infinity);
    const frameRef = { plane: { n: [0, 1, 0] as Vec3, d: 95 }, upM: [0, 0, 1] as Vec3 };
    const { mesh, bodies } = await holderBodies();
    for (const [file, name] of [
      [binaryStl(await holder()), 'holder.stl'],
      [objFile(mesh, bodies), 'holder.obj'],
    ] as const) {
      const session = createSession();
      await session.load({ file: file.slice().buffer, name }, ctx);
      await session.setFrame({ plane: frameRef.plane, upM: frameRef.upM, pad: null }, ctx);
      const { suggestions, failure } = await session.suggest({ frame: frameRef, systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} }, ctx);
      expect(failure, name).toBeNull();
      expect(suggestions.length, name).toBeGreaterThan(0);
      const lowest = Math.min(...(await Promise.all(suggestions.map(async ({ placement }) => minZ((await session.preview({ frame: frameRef, placement }, ctx)).connectors)))));
      expect(lowest, name).toBeGreaterThanOrEqual(-0.2);
      // The cards' top hooks sit in the highest row (owner, 2026-12-16), so none reaches below the plate body's own
      // bottom on the two-body file; that a hook may, down to the bed, is search.test's (the bed, P1).
      const summary = await session.apply({ frame: frameRef, build: { placement: (suggestions[0] as (typeof suggestions)[number]).placement, removal: null, pad: null, margin: 0 } }, ctx);
      expect(summary.orientation, name).toMatchObject({ auto: 'original', autoWhy: null });
    }
  });

  it('supports (P2): flat on its side, hanging lips as hung and as a −Y back stands, standing upside down or tilted', () => {
    const all = { x: true, z: true };
    const none = { x: false, z: false };
    const hung = frame([0, -1, 0], [0, 0, 1]);
    expect(supportsIn(HOOK, hung, 'original', all)).toBe('hung-plate');
    expect(supportsIn(HOOK, hung, 'original', { x: true, z: false })).toBe('hung');
    expect(supportsIn(HOOK, hung, 'as-hung', all)).toBe('hung-plate');
    expect(supportsIn(HOOK, hung, 'on-side', all)).toBe('flat-plate');
    expect(supportsIn(HOOK, hung, 'on-side', { x: false, z: true })).toBe('flat');
    // x_W along ±Z_M: the hooks lie flat as the file stands; as hung they stand.
    const rolled = frame([0, -1, 0], [1, 0, 0]);
    expect(supportsIn(HOOK, rolled, 'original', all)).toBe('flat-plate');
    expect(supportsIn(HOOK, rolled, 'original', none)).toBe('flat');
    expect(supportsIn(HOOK, rolled, 'as-hung', all)).toBe('hung-plate');
    // Upside down: the lips point up.
    expect(supportsIn(HOOK, frame([0, -1, 0], [0, 0, -1]), 'original', all)).toBe('standing');
    // The back turned 0.5° up (Y_W has +Z_M in it): up is within 1° of Z_W, but a line down from a lip runs toward
    // the part. Turned 0.5° down, it runs away from it.
    const a = (0.5 * Math.PI) / 180;
    expect(supportsIn(HOOK, frame([0, -Math.cos(a), Math.sin(a)], [0, Math.sin(a), Math.cos(a)]), 'original', all)).toBe('hung');
    expect(supportsIn(HOOK, frame([0, -Math.cos(a), -Math.sin(a)], [0, -Math.sin(a), Math.cos(a)]), 'original', all)).toBe('hung-plate');
    expect(supportsIn({ ...HOOK, printRule: 'any' }, hung, 'original', all)).toBeNull();
  });

  it('plateSupports (§7.3): upright standing, back down under, back up on its front, any other way supports; step 1 agrees', () => {
    const deg = Math.PI / 180;
    // Upright (back −Y_M, up +Z_M): standing, also as hung; on its side the side edge overhangs.
    const upright = frame([0, -1, 0], [0, 0, 1]);
    expect(plateSupports(upright, 'original', false)).toBe('standing');
    expect(plateSupports(upright, 'as-hung', false)).toBe('standing');
    expect(plateSupports(upright, 'on-side', false)).toBe('supports');
    // Back down (−Z_M, the bed face): the part prints on its plate; turned, the flush plate's edges overhang.
    const down = frame([0, 0, -1], [0, 1, 0]);
    expect(plateSupports(down, 'original', true)).toBe('under');
    expect(plateSupports(down, 'as-hung', true)).toBe('supports');
    expect(plateSupports(down, 'on-side', true)).toBe('supports');
    // Back up (+Z_M): the part lies on its front, the plate flat on top, slots up: no supports; also 4° off.
    const up = frame([0, 0, 1], [0, 1, 0]);
    expect(plateSupports(up, 'original', false)).toBe('on-front');
    expect(plateSupports(up, 'as-hung', false)).toBe('standing');
    expect(plateSupports(frame([0, Math.sin(4 * deg), Math.cos(4 * deg)], [0, Math.cos(4 * deg), -Math.sin(4 * deg)]), 'original', false)).toBe('on-front');
    // Tilted 45° and upside down: supports.
    expect(plateSupports(frame([0, -Math.SQRT1_2, Math.SQRT1_2], [0, Math.SQRT1_2, Math.SQRT1_2]), 'original', false)).toBe('supports');
    expect(plateSupports(frame([0, -1, 0], [0, 0, -1]), 'original', false)).toBe('supports');
    // The line shown in step 5, and step 1's advice: no supports exactly for upright, on its back and on its front.
    const shown = (p: 'under' | 'standing' | 'on-front' | 'supports') =>
      printLine({ recommend: null, supports: { original: null, 'on-side': null, 'as-hung': null }, tabs: false, plate: { original: p, 'on-side': p, 'as-hung': p } }, 'original');
    expect(shown('on-front')).toBe('The part prints on its front with the backing plate on top, slots facing up: no supports.');
    expect(shown('supports')).toBe('Printed this way, the backing plate’s edges overhang and need supports; supports inside its slots are hard to clear.');
    for (const p of ['under', 'standing', 'on-front'] as const) expect(PLATE_LINE[p]).toMatch(/no supports\.$/);
    expect(PLATE_LINE.supports).not.toMatch(/no supports/);
    expect(MULTIBOARD_SLOT.printAdvice).toBe(
      'The backing plate needs no supports with the part printed upright (its lower edge is cut at 45°), on its back or on its front. Printed any other way, its edges overhang.',
    );
  });

  it('layoutClear: as hung a primary over a secondary only; on its side no two pieces level with each other', () => {
    // A hook's extent about its site as at the 4.7 width (§11.2 has today's: ±2.3, [−10.980, 0.320]); synthetic, the
    // test does not depend on the default. The tab's within it.
    const hook = (x: number, z: number) => ({ role: 'primary' as const, x0: x - 2.35, x1: x + 2.35, z0: z - 10.853, z1: z + 0.447 });
    const tab = (x: number, z: number) => ({ role: 'secondary' as const, x0: x - 2.35, x1: x + 2.35, z0: z - 4, z1: z + 0.447 });
    const sturdy = [hook(-40, 20), hook(40, 20), tab(-40, -20), tab(40, -20)];
    expect(layoutClear(sturdy, 'z')).toBe(true);
    expect(layoutClear(sturdy, 'x')).toBe(false);
    expect(layoutClear([hook(0, 20), tab(20, 0)], 'z')).toBe(true);
    expect(layoutClear([hook(0, 20), tab(20, 0)], 'x')).toBe(true);
    expect(layoutClear([hook(0, 0), hook(0, -40)], 'z')).toBe(false);
    expect(layoutClear([hook(0, 0), hook(0, -40)], 'x')).toBe(true);
    expect(layoutClear([tab(0, 0), tab(0, -40)], 'z')).toBe(false);
    expect(layoutClear([tab(0, 0), hook(0, -40)], 'z')).toBe(false);
    expect(layoutClear([hook(0, 0), hook(2, 0)], 'z')).toBe(false);
    // Balanced (§6.8 step 3): stacked in the columns it is not clear as hung, on the diagonal row it is.
    expect(layoutClear([hook(-40, 20), hook(40, 20), hook(-40, -20), hook(40, -20)], 'z')).toBe(false);
    expect(layoutClear([hook(-40, 20), hook(40, 20), hook(-20, 0), hook(20, 0)], 'z')).toBe(true);
  });

  it('Skadis: the tab ends inside the board and the lip starts behind it, at every boardT, so a line down from a lip misses a tab', () => {
    for (const boardT of [3, 4.8, 5, 5.25, 6, 8]) {
      const { params } = effectiveParams(SKADIS, HOOK, { boardT, clearT: 0.1 });
      const tabBack = Math.max(...tabProfile(params).map(([y]) => y));
      const lipFront = seat(params).G;
      expect(tabBack).toBeLessThan(lipFront);
      // The lip: the hook's material behind G.
      expect(Math.max(...hookProfile(params).map(([y]) => y))).toBeGreaterThan(lipFront);
    }
  });

  it('the print line names the supports for the orientation the file downloads in', () => {
    const vertical = { recommend: 'on-side' as const, supports: { original: 'hung-plate', 'on-side': 'flat', 'as-hung': 'hung-plate' } as const, tabs: true };
    expect(printLine(vertical, 'original')).toBe(
      `The hooks print standing, so their lips and the tabs’ undersides need supports. ${PLATE_ONLY} Printed “On its side”, they are stronger.`,
    );
    expect(PLATE_ONLY).toBe('“Supports on build plate only” is enough: nothing stands between the bed and them.');
    expect(printLine(vertical, 'on-side')).toBe(`${PRINT_TURNED} The hooks lie flat, their strongest way, but stand out from the part: they and the tabs need supports under them. ${NOT_PLATE_ONLY}`);
    expect(PRINT_TURNED).toBe('The file is turned for printing.');
    expect(NOT_PLATE_ONLY).toBe('Supports from the build plate alone may not reach them all.');
    expect(printLine({ ...vertical, tabs: false, supports: { ...vertical.supports, original: 'hung' } }, 'original')).toBe(
      `The hooks print standing, so their lips need supports. ${NOT_PLATE_ONLY} Printed “On its side”, they are stronger.`,
    );
    const flat = { recommend: null, supports: { original: 'flat-plate', 'on-side': 'flat-plate', 'as-hung': 'hung-plate' } as const, tabs: false };
    expect(printLine(flat, 'original')).toBe(`The hooks lie flat, their strongest way, but stand out from the part: they need supports under them. ${PLATE_ONLY}`);
    expect(printLine(flat, 'as-hung')).toBe(`${PRINT_TURNED} The hooks print standing, so their lips need supports. ${PLATE_ONLY}`);
    expect(printLine({ ...flat, supports: { ...flat.supports, original: 'standing' } }, 'original')).toBe('The hooks print standing, so they need supports.');
    const any = { recommend: null, supports: { original: null, 'on-side': null, 'as-hung': null }, tabs: false };
    expect(printLine(any, 'original')).toBe(PRINT_AS_IS);
    expect(printLine(any, 'on-side')).toBeNull();
  });

  it('applied (P2): on a slab’s −Y back the hook lips hang and the build plate reaches them, unless a hook hangs over a hook; on its side the row stacks', async () => {
    const plane = { n: [0, -1, 0] as Vec3, d: 10 };
    const upM: Vec3 = [0, 0, 1];
    const session = createSession();
    await session.load({ file: binaryStl(await slab()).slice().buffer, name: 'slab.stl' }, ctx);
    await session.setFrame({ plane, upM, pad: null }, ctx);
    const frameRef = { plane, upM };
    const { suggestions } = await session.suggest({ frame: frameRef, systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} }, ctx);
    expect(suggestions.length).toBeGreaterThan(0);
    for (const { placement } of suggestions) {
      const summary = await session.apply({ frame: frameRef, build: { placement, removal: null, pad: null, margin: 0 } }, ctx);
      const hooks = placement.items.filter((it) => it.role === 'primary');
      // A hook over a hook in its column (Balanced and All rows on this slab): its lip's supports would stand on the
      // lower hook, so the build plate alone does not reach them as hung (§6.12, layoutClear).
      const stacked = hooks.some((a) => hooks.some((b) => a.site[1] !== b.site[1] && 40 * (a.site[0] - b.site[0]) + 20 * (a.site[1] - b.site[1]) === 0));
      const rows = new Set(placement.items.map((it) => it.site[1]));
      const hung = stacked ? 'hung' : 'hung-plate';
      expect(summary.orientation.supports, placement.items.map((it) => it.site.join(',')).join(' ')).toEqual({ original: hung, 'on-side': rows.size < placement.items.length ? 'flat' : 'flat-plate', 'as-hung': hung });
      expect(summary.orientation.tabs).toBe(placement.items.some((it) => it.role === 'secondary'));
    }
  });
});
