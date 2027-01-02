// The Skadis hook coupons (DESIGN §7.7, §11.2): solid test pieces at three fits and more, each passing the swept install path
// alone on the modelled board, in print orientation on the bed, deterministic, and no handle left behind.
import type { Manifold } from 'manifold-3d';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COUPON_LETTERS, USER_SKADIS_PIECES, couponParts, markLabel, couponSolids, fitLabel, slotLabel, supportedLabel, twoRowLabel, wideLabel, type CouponRequest } from '../../src/build/coupon';
import { LETTER, LETTER_AREA, letterArea, letterSolid, type Letter } from '../../src/build/letters';
import { bedContact } from '../../src/export/orient';
import { identity } from '../../src/geom/mat4';
import { Arena, bodyMesh, liveHandles, manifold, toManifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import { EMBED } from '../../src/geom/tolerances';
import { LIMITS } from '../../src/io/limits';
import { parse3mf } from '../../src/io/threemf/read';
import { write3mf } from '../../src/io/threemf/write';
import { effectiveParams } from '../../src/systems/registry';
import { builtWidth, corePins, HOOK, hookProfile, seat, SKADIS, tabProfile } from '../../src/systems/skadis';
import type { ManifoldApi, Params, SiteCtx } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import { couponHint } from '../../src/app/copy/fittest';
import { hookLine } from '../../src/app/copy/fitPanel';
import { holeWidth } from '../../src/app/fitHole';
import { normalValue } from '../../src/app/fitValue';
import { boundsOf } from '../fixtures/gen';
import { BACKER_T, MULTIBOARD_SLOT, OPENGRID_SLOT, slotCut, slotToleranceOf } from '../../src/systems/multiconnect';
import { CLEAN, interference, multiconnectBoard, posed, RETAINED, skadisBoard, sweep } from './fit/board';

let m: ManifoldApi;
beforeAll(async () => {
  m = await manifold();
});

const REQ: CouponRequest = { systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, fitXy: 0 };
const FITS = [-0.025, 0, 0.05];
const paramsAt = (f: number): Params => effectiveParams(SKADIS, HOOK, { fitXy: f }).params;
/** The supported set (§7.7): the set's fit, printMargin 0, 0.1, 0.2 set after effectiveParams. */
const MARGINS = [0, 0.1, 0.2];
/** The first seven test pieces' params, in file order: the fit set, the supported set, the two-row piece (§7.7). */
const PLATES: Params[] = [...FITS.map(paramsAt), ...MARGINS.map((printMargin) => ({ ...paramsAt(0), printMargin })), paramsAt(0)];
const NAMES = [
  ...COUPON_LETTERS.skadisFit.map((k, i) => fitLabel(k, [4.65, 4.6, 4.5][i] ?? NaN, i)),
  ...COUPON_LETTERS.skadisSupported.map((k, i) => supportedLabel(k, [4.6, 4.5, 4.4][i] ?? NaN)),
  twoRowLabel(COUPON_LETTERS.skadisTwoRows[0], 4.6),
  wideLabel(COUPON_LETTERS.skadisWide[0], 4.6),
];
/** Test piece H, last in the file (owner decisions 19, 31): two hooks 160 mm apart on an L-profile piece printed standing. */
const WIDE = 7;
/** The pieces A to G: the plate-shaped ones the shared checks below read by index. */
const SEVEN = (n: number) => n < WIDE;
/** The plates' notches, in file order. */
const NOTCHES = [1, 2, 3, 1, 2, 3, 0];
const LETTERS: Letter[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const TWO_ROWS = 6;
/** The label pad on each Skadis plate's front (§7.7): 4 (y) × 14 (x) × 9 (z), standing on the bed. */
const PAD = 4 * 14 * 9;
/** A letter's area as built: by hand within 0.2 % where the shapes allow (letters.ts; tested below), B's bounded. */
const areaOf = (ch: Letter): number => letterArea(m, ch);
/** Clearance between a plate's letter and pad and its fit geometry (hook, tab, slot), at least (mm). */
const CLEARANCE = 1;
const SITE: SiteCtx = { sW: [0, 0], edgeDist: { down: 0, up: 0, left: 0, right: 0 }, silhouetteDist: { down: 0, up: 0, left: 0, right: 0 }, thickness: () => Number.NaN, standoff: 0 };

/** The hook's 0.5 edge chamfers (§7.2.1), along its top edges and the lip's rear edges; the tab has none. */
const EDGE = 0.5;

/**
 * The hook's and the tab's volume outside the plate: each piece less its embedded prism w · EMBED · height (the
 * hook's less its top edges' 2 · EMBED · EDGE²/2); and their side faces outside it, which lie on the bed: the tab's
 * whole profile, the hook's without the bands its edge chamfers take (z > zT − EDGE, y > G + lipT − EDGE).
 */
function piecesOutside(q: Params, twoRows = false): { volume: number; bedArea: number } {
  const { G, zT } = seat(q);
  const w = builtWidth(q);
  let volume = 0;
  const lower = twoRows ? (['primary', q.neckH ?? NaN] as const) : (['secondary', (q.neckH ?? NaN) - (q.tabClear ?? NaN)] as const);
  for (const [role, height] of [['primary', q.neckH ?? NaN], lower] as const) {
    const add = HOOK.build(m, q, role, 'fused', SITE).add as Manifold;
    volume += add.volume() - (w * EMBED * height - (role === 'primary' ? EMBED * EDGE * EDGE : 0));
    add.delete();
  }
  const clipped = (profile: [number, number][], y1: number, z1: number): number => {
    const signed = profile.reduce((a, [y0, z0], k) => {
      const [y1, z1] = profile[(k + 1) % profile.length] as [number, number];
      return a + y0 * z1 - y1 * z0;
    }, 0);
    const cs = new m.CrossSection(signed < 0 ? [...profile].reverse() : profile);
    const box = m.CrossSection.square([y1, z1 + 100]).translate([0, -100]);
    const both = cs.intersect(box);
    const area = Math.abs(both.area());
    for (const c of [cs, box, both]) c.delete();
    return area;
  };
  const hookSide = clipped(hookProfile(q), G + (q.lipT ?? NaN) - EDGE, zT - EDGE);
  const tabSide = clipped(tabProfile(q), 100, zT);
  return { volume, bedArea: hookSide + (twoRows ? hookSide : tabSide) };
}

describe('build/coupon: the Skadis hook set (§7.7)', () => {
  it('the letters: block capitals 5 × 7, areas by hand (B bounded), sets ordered tight to loose', () => {
    for (const ch of [...LETTERS, 'H'] as Letter[]) {
      const a = letterArea(m, ch);
      if (ch === 'B') {
        // The stem, bars and two half-rings less what they share: under their sum 25.69, over the stem and rings alone.
        expect(a).toBeGreaterThan(8.4 + Math.PI * 1.68 + Math.PI * 1.8);
        expect(a).toBeLessThan(25.69);
      } else expect(Math.abs(a / LETTER_AREA[ch] - 1)).toBeLessThan(2e-3);
      const solid = letterSolid(m, ch, [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
      const { min, max } = solid.boundingBox();
      // In the box, 7 tall, from 0.2 inside the face to 0.6 out; one simply raised piece.
      expect(min[0]).toBeGreaterThanOrEqual(-1e-9);
      expect(max[0]).toBeLessThanOrEqual(LETTER.w + 1e-9);
      expect(max[1] - min[1]).toBeCloseTo(7, 9);
      expect(min[2]).toBeCloseTo(-0.2, 9);
      expect(max[2]).toBeCloseTo(0.6, 9);
      expect(solid.decompose().map((p) => (p.delete(), 1))).toHaveLength(1);
      solid.delete();
    }
    // A stroke at least 1.2 wide everywhere: eroding the letter by 0.59 parts no stroke and closes no counter.
    for (const ch of [...LETTERS, 'H'] as Letter[]) {
      const solid = letterSolid(m, ch, [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
      const cs = solid.slice(0.3);
      const thin = cs.offset(-0.59, 'Miter');
      expect(thin.numContour(), ch).toBe(cs.numContour());
      for (const h of [solid, cs, thin]) h.delete();
    }
    // Tight → loose: hooks narrower down each Skadis set, slots wider down the Multiconnect set.
    expect(COUPON_LETTERS.skadisFit.map((k) => k.value)).toEqual([-0.025, 0, 0.05]);
    expect(COUPON_LETTERS.skadisSupported.map((k) => k.value)).toEqual([0, 0.1, 0.2]);
    expect(COUPON_LETTERS.slotFit.map((k) => k.value)).toEqual([-1, 0, 1]);
    const all = [...COUPON_LETTERS.skadisFit, ...COUPON_LETTERS.skadisSupported, ...COUPON_LETTERS.skadisTwoRows];
    expect([...all, ...COUPON_LETTERS.skadisWide].map(markLabel)).toEqual(['A · 1 notch', 'B · 2 notches', 'C · 3 notches', 'D · 1 notch', 'E · 2 notches', 'F · 3 notches', 'G · no notch', 'H · no notch']);
    expect(COUPON_LETTERS.slotFit.map(markLabel)).toEqual(['A · 1 notch', 'B · 2 notches', 'C · 3 notches']);
    // The hint names the test pieces of a user's download (owner decision 33: A to C) by the same marks, and never
    // calls them plates (owner decision 22).
    const hint = couponHint('skadis');
    expect(COUPON_LETTERS.skadisFit.map((k) => k.letter)).toEqual([...USER_SKADIS_PIECES]);
    expect(hint).toContain(`${COUPON_LETTERS.skadisFit.map((k) => k.letter).join(', ').replace(/, (?=[^,]*$)/, ' and ')} (1, 2 and 3 notches`);
    // The widths it names are the ones built at the defaults (owner decision 30: 4.6), as is Fit's line.
    const mm = (ws: number[]) => ws.map((w) => +w.toFixed(2)).join(', ').replace(/, (?=[^,]*$)/, ' and ');
    expect(hint).toContain(`hooks ${mm(FITS.map((f) => builtWidth(paramsAt(f))))} mm wide.`);
    expect(hookLine(normalValue('skadis'), holeWidth())).toBe(`Hook ${+builtWidth(paramsAt(0)).toFixed(2)} mm wide for a 5 mm hole.`);
    // No piece the download does not hold is named.
    expect(hint).not.toMatch(/\b[D-H]\b|on supports/);
    expect(hint).not.toMatch(/plate/i);
    expect(couponHint('multiboard')).not.toMatch(/plate/i);
    expect(liveHandles()).toBe(0);
  });

  it('test pieces A to H, named by letter, notches and width, each solid, one component, closed core voids only, with the expected volume', () => {
    const arena = new Arena();
    try {
      const coupons = couponSolids(m, arena, REQ);
      expect(coupons.map((c) => c.name)).toEqual([
        'A · 1 notch — hook 4.65 mm (tighter)',
        'B · 2 notches — hook 4.60 mm',
        'C · 3 notches — hook 4.50 mm (looser)',
        'D · 1 notch — on supports, hook 4.60 mm (as set)',
        'E · 2 notches — on supports, hook 4.50 mm (0.1 mm narrower)',
        'F · 3 notches — on supports, hook 4.40 mm (0.2 mm narrower)',
        'G · no notch — two hooks 40 mm apart, hook 4.60 mm',
        'H · no notch — two hooks 160 mm apart, standing, hook 4.60 mm',
      ]);
      expect(coupons.map((c) => c.name)).toEqual(NAMES);
      coupons.filter((_, i) => SEVEN(i)).forEach(({ solid }, i) => {
        expect(solid.status()).toBe('NoError');
        const parts = solid.decompose();
        expect(parts).toHaveLength(1);
        for (const p of parts) p.delete();
        // Genus 0 but for the hooks' closed core voids (owner decision 24): each cavity counts −1.
        expect(solid.genus()).toBe(-(i === TWO_ROWS ? 2 : 1) * corePins(PLATES[i] as Params).length);
        const expected = 14 * 3 * 60 + PAD + piecesOutside(PLATES[i] as Params, i === TWO_ROWS).volume + 0.6 * areaOf(LETTERS[i] as Letter) - (NOTCHES[i] ?? NaN) * 1.5 * 3 * 1.5;
        expect(solid.volume()).toBeCloseTo(expected, 3);
      });
      // The hand golden for plate B (fit 0, 4.6): 2,520 + the pad 504 + (386.488 − 17.238) + (131.468 − 16.008)
      // − 2 · 6.75 + B's 0.6 · 24.43 (bounded above): 3,495.209 + 14.66 (3,505.918 at the 4.7 width, until decision 30;
      // 3,509.631 before the hook's hollow core, owner decision 24; 3,451.485 at lipT 3.4, until 2026-12-17).
      expect(coupons[1]?.solid.volume()).toBeCloseTo(3495.209 + 0.6 * letterArea(m, 'B'), 2);
      expect(coupons[1]?.solid.volume()).toBeLessThan(3495.209 + 0.6 * 25.69);
      // And for supported plate E (4.5): each piece outside the plate loses 0.1 · (profile area − EMBED · height),
      // the hook 0.1 · 81.99 = 8.199, the tab 0.1 · 25.1 = 2.51 (the core pins keep x ±0.8 and lose nothing):
      // 2,520 + 504 + 361.051 + 112.95 − 2 · 6.75 + 0.6 · 21.36.
      expect(coupons[4]?.solid.volume()).toBeCloseTo(3484.501 + 12.816, 2);
      // The two-row plate G: 2,520 + 504 + 2 · (386.488 − 17.238) + 0.6 · 19.012.
      expect(coupons[TWO_ROWS]?.solid.volume()).toBeCloseTo(3762.499 + 11.41, 1);
      expect(PLATES.slice(3, TWO_ROWS).map(builtWidth)).toEqual([4.6, 4.5, 4.4].map((w) => expect.closeTo(w, 9)));
      // Plate A (fit −0.025, 4.65; owner decision 79): 3,518.828, a measured number, not a hand derivation.
      expect(coupons[0]?.solid.volume()).toBeCloseTo(3518.828, 2);
      // Plates 4.65 / 4.6 / 4.5 wide, each built as the app would build at its fit. All keep drop 5.0: at fit −0.025
      // (4.65) neckH 6.3 + drop 5.0 = 11.3 fits usable 11.838 − 0.4 (plate A was 4.7 until decision 79, and 4.8
      // with drop clamped to 4.7 until decision 30).
      expect(FITS.map((f) => paramsAt(f).drop)).toEqual([5, 5, 5]);
      expect(FITS.map((f) => seat(paramsAt(f)).w)).toEqual([4.65, 4.6, 4.5].map((w) => expect.closeTo(w, 9)));
    } finally {
      arena.dispose();
    }
    expect(liveHandles()).toBe(0);
  });

  it('the letter and pad keep clear of the hook and tab: at least 1 mm from every fit surface, on the top face as printed', () => {
    const arena = new Arena();
    try {
      couponSolids(m, arena, REQ).filter((_, i) => SEVEN(i)).forEach(({ name, solid }, i) => {
        const q = PLATES[i] as Params;
        const supported = i >= 3 && i !== TWO_ROWS;
        const x1 = (supported ? -7 : -builtWidth(q) / 2) + 14;
        // The fit geometry: the pieces as built at their sites.
        const roles = i === TWO_ROWS ? (['primary', 'primary'] as const) : (['primary', 'secondary'] as const);
        const fit = roles.map((role, k) => {
          const add = arena.add(HOOK.build(m, q, role, 'fused', SITE).add as Manifold);
          return arena.add(add.translate([0, 0, k === 0 ? 20 : -20]));
        });
        // The letter as placed, and the pad (in front of the plate's 3 mm, y < −3).
        const mark = arena.add(letterSolid(m, LETTERS[i] as Letter, [x1, -6, -3.5], [0, 1, 0], [0, 0, 1], [1, 0, 0]));
        const cube = arena.add(m.Manifold.cube([14, 4, 9]));
        const pad = arena.add(cube.translate([x1 - 14, -7, -4.5]));
        for (const part of fit) {
          expect(mark.minGap(part, 10), name).toBeGreaterThanOrEqual(CLEARANCE);
          expect(pad.minGap(part, 10), name).toBeGreaterThanOrEqual(CLEARANCE);
        }
        // The letter is part of the plate (adding it again changes nothing) and stands on the top face, x1 to x1 + 0.6.
        const again = arena.add(solid.add(mark));
        expect(again.volume(), name).toBeCloseTo(solid.volume(), 6);
        expect(solid.boundingBox().max[0], name).toBeCloseTo(x1 + LETTER.raise, 9);
        // Read as hung from the plate's edge (+x), right is +y and up +z: F's and E's stems on −y, F's bars on top.
        const raised = arena.add(solid.trimByPlane([1, 0, 0], x1));
        const half = (normal: [number, number, number], offset: number): number => arena.add(raised.trimByPlane(normal, offset)).volume();
        if (LETTERS[i] === 'F' || LETTERS[i] === 'E' || LETTERS[i] === 'D') expect(half([0, -1, 0], 3.5), name).toBeGreaterThan(half([0, 1, 0], -3.5));
        if (LETTERS[i] === 'F') expect(half([0, 0, 1], 0), name).toBeGreaterThan(half([0, 0, -1], 0));
      });
    } finally {
      arena.dispose();
    }
    expect(liveHandles()).toBe(0);
  });

  it.each([4.8, 5.0, 5.25])('each plate alone on a %s mm board: the install path is clean, seated + 0.02 clean, pulled 1 mm out held', (boardT) => {
    const arena = new Arena();
    try {
      couponSolids(m, arena, REQ).forEach(({ name, solid }, i) => {
        const q = (PLATES[i] ?? paramsAt(0)) as Params;
        const sites: [number, number][] = i === WIDE ? [[-80, 0], [80, 0]] : [[0, 20], [0, -20]];
        const board = arena.add(skadisBoard(m, { boardT, slotW: q.slotW ?? NaN, slotH: q.slotH ?? NaN, half: i === WIDE ? 100 : 40, sites }));
        const path = sweep([solid], board, HOOK.install(q), 20);
        expect(path.worst, `${name} ${JSON.stringify(path)}`).toBeLessThan(CLEAN);
        const raised = arena.add(posed(solid, { dy: 0, dz: 0.02, tiltDeg: 0, pivot: [0, 0] }));
        expect(interference(raised, board), name).toBeLessThan(CLEAN);
        const pulled = arena.add(posed(solid, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] }));
        expect(interference(pulled, board), name).toBeGreaterThan(RETAINED);
      });
    } finally {
      arena.dispose();
    }
  }, 60_000);

  // The thickness a user can set, at its ends: the pieces built for that board, each on its own board.
  it.each([3, 8])('each plate built for a set %s mm board, on that board: manifold, the install path is clean, seated + 0.02 clean, pulled 1 mm out held', (boardT) => {
    const arena = new Arena();
    try {
      couponSolids(m, arena, { ...REQ, params: { boardT } }).forEach(({ name, solid }, i) => {
        const q: Params = { ...((PLATES[i] ?? paramsAt(0)) as Params), boardT };
        expect(solid.status(), name).toBe('NoError');
        const sites: [number, number][] = i === WIDE ? [[-80, 0], [80, 0]] : [[0, 20], [0, -20]];
        const board = arena.add(skadisBoard(m, { boardT, slotW: q.slotW ?? NaN, slotH: q.slotH ?? NaN, half: i === WIDE ? 100 : 40, sites }));
        const path = sweep([solid], board, HOOK.install(q), 20);
        expect(path.worst, `${name} ${JSON.stringify(path)}`).toBeLessThan(CLEAN);
        const raised = arena.add(posed(solid, { dy: 0, dz: 0.02, tiltDeg: 0, pivot: [0, 0] }));
        expect(interference(raised, board), name).toBeLessThan(CLEAN);
        const pulled = arena.add(posed(solid, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] }));
        expect(interference(pulled, board), name).toBeGreaterThan(RETAINED);
      });
    } finally {
      arena.dispose();
    }
  }, 60_000);

  it('lies in print orientation: on the bed, 14 tall and the letter 0.6 on top with no overhang, standing on the plate side, the pad and the pieces’ profiles, 5 mm apart; H standing on its foot', async () => {
    const parts = await couponParts(m, REQ, NO_PACE);
    expect(parts).toHaveLength(8);
    let lastMaxY = -Infinity;
    for (const [i, { mesh }] of parts.entries()) {
      if (!SEVEN(i)) {
        // H (owner decision 31): standing as hung, identity turn, on its foot: 172 long, 10 deep at the foot to 9.8 behind
        // the back face (the hook's rearDepth: G 5.3 + lipT 4.5), 20 tall (z_W −16 to 4); the bed face is the foot's
        // 172 × 10 alone, and the hooks' lips stand 16 + zSeat − drop (5.02 at the defaults) above it. 5 mm after G.
        const { min, max } = boundsOf(mesh);
        const { zSeat } = seat(paramsAt(0));
        expect(min[2]).toBeCloseTo(0, 5);
        expect(max[0] - min[0]).toBeCloseTo(172, 5);
        expect(max[1] - min[1]).toBeCloseTo(10 + 9.8, 4);
        expect(max[2]).toBeCloseTo(20, 5);
        expect(min[1] - lastMaxY).toBeCloseTo(5, 5);
        expect(await bedContact(identity(), [mesh], NO_PACE)).toBeCloseTo(172 * 10, 3);
        // Behind the back face (the hooks alone, y > min y + 10), nothing lower than the lips.
        const P = mesh.positions;
        let lowest = Infinity;
        for (let v = 0; v < P.length; v += 3) if ((P[v + 1] ?? 0) - min[1] > 10 + 1e-6) lowest = Math.min(lowest, P[v + 2] ?? Infinity);
        expect(lowest).toBeCloseTo(16 + zSeat - 5, 4);
        continue;
      }
      const { min, max } = boundsOf(mesh);
      expect(min[2]).toBeCloseTo(0, 5);
      expect(max[2] - min[2]).toBeCloseTo(14 + LETTER.raise, 5);
      expect(min[0] + max[0]).toBeCloseTo(0, 5);
      // The letter, everything above the plate's top face: 7 along the plate, 5 across it, and no face of it points
      // down (no overhang). It reads upright as hung: v → +z_W, which the print turn puts on −x.
      const P = mesh.positions;
      const I = mesh.indices;
      const top: number[][] = [];
      for (let v = 0; v < P.length; v += 3) if ((P[v + 2] ?? 0) > 14 + 1e-6) top.push([P[v] ?? NaN, P[v + 1] ?? NaN]);
      expect(Math.max(...top.map((p) => p[0] ?? NaN)) - Math.min(...top.map((p) => p[0] ?? NaN))).toBeCloseTo(LETTER.h, 5);
      expect(Math.max(...top.map((p) => p[1] ?? NaN)) - Math.min(...top.map((p) => p[1] ?? NaN))).toBeLessThanOrEqual(LETTER.w + 1e-6);
      for (let t = 0; t < I.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => 3 * (I[t + k] ?? 0)) as [number, number, number];
        if (Math.min(P[a + 2] ?? 0, P[b + 2] ?? 0, P[c + 2] ?? 0) < 14 - 1e-6) continue;
        const e1 = [0, 1].map((k) => (P[b + k] ?? 0) - (P[a + k] ?? 0));
        const e2 = [0, 1].map((k) => (P[c + k] ?? 0) - (P[a + k] ?? 0));
        // z of the normal (e1 × e2): never negative on the letter.
        expect((e1[0] ?? 0) * (e2[1] ?? 0) - (e1[1] ?? 0) * (e2[0] ?? 0)).toBeGreaterThanOrEqual(-1e-9);
      }
      if (i > 0) expect(min[1] - lastMaxY).toBeCloseTo(5, 5);
      else expect(min[1]).toBeCloseTo(0, 5);
      lastMaxY = max[1];
      // The bed face: the plate's 3 × 60 side and the pad's 4 × 9, and beside them the tab's whole profile and the
      // hook's within its edge chamfers (at fit 0: 81.99 outside the plate less 4.025 under the top band and 4.525 in
      // the back band, 73.44; 61.56 at lipT 3.4).
      const bed = await bedContact(identity(), [mesh], NO_PACE);
      const q = PLATES[i] as Params;
      if (i >= 3 && i !== TWO_ROWS) {
        // Supported: the plate's side and the pad alone; the pieces (behind the pad's 4 and the plate's 3 mm) stand
        // 7 − w/2 off the bed.
        expect(bed).toBeCloseTo(180 + 36, 3);
        let lowest = Infinity;
        for (let v = 0; v < P.length; v += 3) if ((P[v + 1] ?? 0) - min[1] > 7 + 1e-6) lowest = Math.min(lowest, P[v + 2] ?? Infinity);
        expect(lowest).toBeCloseTo(7 - builtWidth(q) / 2, 5);
        continue;
      }
      expect(bed).toBeCloseTo(3 * 60 + 36 + piecesOutside(q, i === TWO_ROWS).bedArea, 3);
      if (i === 1) expect(bed).toBeCloseTo(216 + 73.44 + 28.58 - 0.6 * 5.8, 3);
    }
    expect(liveHandles()).toBe(0);
  });

  it('coupon.build: one 3MF, named, the same bytes twice, eight solid bodies when read back', async () => {
    const session = createSession();
    const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };
    const a = await session.coupon(REQ, ctx);
    const b = await createSession().coupon(REQ, ctx);
    expect(a.fileName).toBe('skadify-fit-test-skadis.3mf');
    expect(a.mime).toBe('model/3mf');
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
    const read = await parse3mf(a.bytes, LIMITS, NO_PACE);
    expect(read.bodies.map((body) => body.name)).toEqual(NAMES);
    const arena = new Arena();
    try {
      for (const body of read.bodies) {
        const solid = toManifold(arena, m, bodyMesh(read.mesh, body));
        expect(solid.status()).toBe('NoError');
      }
    } finally {
      arena.dispose();
    }
    expect(liveHandles()).toBe(0);
  });

  it('H: a 172 × 3 × 20 backing plate on a 10 mm foot, two hooks 160 mm apart at the seat, the letter on the front; the volume by hand', () => {
    const arena = new Arena();
    try {
      const h = couponSolids(m, arena, REQ)[WIDE];
      if (!h) throw new Error('no H');
      expect(h.solid.status()).toBe('NoError');
      expect(h.solid.genus()).toBe(-12); // the two hooks' six closed core voids each
      const parts = h.solid.decompose();
      expect(parts).toHaveLength(1);
      for (const p of parts) p.delete();
      // As hung: identity, z_W up is the printer's +Z.
      expect(Array.from(h.print)).toEqual(Array.from(identity()));
      // The plate 172 · 3 · 20 = 10,320, the foot in front of it 172 · 7 · 2 = 2,408, the letter 0.6 · 19.92 and two
      // hooks outside the plate, 2 · (386.488 − 17.238): 13,478.45.
      expect(h.solid.volume()).toBeCloseTo(10320 + 2408 + 0.6 * 19.92 + 2 * (386.488 - 17.238), 1);
      const { min, max } = h.solid.boundingBox();
      expect([min[0], min[1], min[2]]).toEqual([-86, -10, -16].map((v) => expect.closeTo(v, 6)));
      expect([max[0], max[1], max[2]]).toEqual([86, 9.8, 4].map((v) => expect.closeTo(v, 6)));
      // Nothing but the hooks crosses the back face (y = 0), so the foot and plate never meet the board: what lies
      // behind it is the two hooks' outside volume, across 160 + w.
      const proud = arena.add(h.solid.trimByPlane([0, 1, 0], 0));
      const behind = proud.boundingBox();
      expect(behind.max[0] - behind.min[0]).toBeCloseTo(160 + builtWidth(paramsAt(0)), 6);
      expect(proud.volume()).toBeCloseTo(2 * (386.488 - 17.238), 1);
      // Each hook at site z = 0, where a real part's is: its seat (the neck's underside, zSeat) and its top as built,
      // and the lip clear of the foot below (the foot is in front of the plate, y < −3).
      const q = paramsAt(0);
      const { zSeat, zT } = seat(q);
      expect(behind.min[2]).toBeCloseTo(zSeat - (q.drop ?? NaN), 6);
      expect(behind.max[2]).toBeCloseTo(zT, 6);
      const seatBand = arena.add(arena.add(proud.trimByPlane([0, 0, -1], -zSeat)).trimByPlane([0, -1, 0], -seat(q).G));
      expect(seatBand.volume()).toBeCloseTo(0, 6);
      // The letter on the front face (y = −3, raised 0.6 to −3.6), centred above the foot: it reads unmirrored from the
      // front, where right is +x (H is symmetric; its crossbar sits at 2.9 to 4.1 of 7, above the middle).
      const front = arena.add(arena.add(h.solid.trimByPlane([0, -1, 0], 3 + 1e-6)).trimByPlane([0, 0, 1], -14 + 1e-6));
      const f = front.boundingBox();
      expect([f.min[0], f.max[0], f.min[1], f.min[2], f.max[2]]).toEqual([-2.5, 2.5, -3.6, -8.5, -1.5].map((v) => expect.closeTo(v, 6)));
      expect(front.volume()).toBeCloseTo(0.6 * 19.92, 2);
    } finally {
      arena.dispose();
    }
    expect(liveHandles()).toBe(0);
  });

  it('H goes into a board with slots 160 mm apart, and a print shrunk by more than play / spread (0.4 / 160, 0.25 %) does not', () => {
    const arena = new Arena();
    try {
      const h = couponSolids(m, arena, REQ)[WIDE];
      if (!h) throw new Error('no H');
      const q = paramsAt(0);
      const board = arena.add(skadisBoard(m, { boardT: 5, slotW: q.slotW ?? NaN, slotH: q.slotH ?? NaN, half: 100, sites: [[-80, 0], [80, 0]] }));
      // Lifted 1 mm, as on the way in: the hooks' lower corners in the slots' straight sides, where the side play is
      // the slot's width less the hook's (seated, they rest on the round end, which centres them).
      const shrunk = (pct: number): number => interference(arena.add(arena.add(h.solid.scale([1 - pct / 100, 1, 1])).translate([0, 0, 1])), board);
      expect(shrunk(0)).toBeLessThan(CLEAN);
      expect(shrunk(0.2)).toBeLessThan(CLEAN);
      expect(shrunk(0.3)).toBeGreaterThan(CLEAN);
    } finally {
      arena.dispose();
    }
    expect(liveHandles()).toBe(0);
  });

  it('Spacing spreads H’s hooks by (1 + s) about its centre and names it; A to G stay as they are', () => {
    const arena = new Arena();
    try {
      const plain = couponSolids(m, arena, REQ);
      const spread = couponSolids(m, arena, { ...REQ, params: { spacing: 1 } });
      expect(spread.map((c) => c.name)).toEqual([...NAMES.slice(0, WIDE), `${NAMES[WIDE]} · Spacing +1.0%`]);
      for (let i = 0; i < WIDE; i++) expect(spread[i]?.solid.volume()).toBe(plain[i]?.solid.volume());
      const h = spread[WIDE]?.solid as Manifold;
      const proud = arena.add(h.trimByPlane([0, 1, 0], 0));
      const { min, max } = proud.boundingBox();
      expect(max[0] - min[0]).toBeCloseTo(160 * 1.01 + 4.6, 6);
      expect(min[0] + max[0]).toBeCloseTo(0, 6);
    } finally {
      arena.dispose();
    }
    expect(liveHandles()).toBe(0);
  });

  it('frees every handle when cancelled, and refuses what it cannot build', async () => {
    for (let k = 1; k <= 3; k++) {
      let calls = 0;
      const pace = async (): Promise<void> => {
        if (++calls === k) throw new Error('cancelled');
      };
      await expect(couponParts(m, REQ, pace)).rejects.toThrow('cancelled');
      expect(liveHandles()).toBe(0);
    }
    const arena = new Arena();
    expect(() => couponSolids(m, arena, { ...REQ, connectorId: 'skadis.clip' })).toThrow(/No coupons/);
    expect(() => couponSolids(m, arena, { ...REQ, attach: 'insert' })).toThrow(/L4a2/);
    arena.dispose();
    // The writer takes them as they are: identity, already oriented.
    expect((await write3mf([], identity(), NO_PACE)).length).toBeGreaterThan(0);
  });
});

afterAll(() => {
  expect(liveHandles()).toBe(0);
});

describe('build/coupon: the Multiconnect slot set (§7.7)', () => {
  const SLOT_REQ: CouponRequest = { systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'backer', params: {}, fitXy: 0 };
  const SLOT_NAMES = ['A · 1 notch — Slot fit −1.0% (tighter)', 'B · 2 notches — Slot fit 0%', 'C · 3 notches — Slot fit +1.0% (looser)'];
  const SLOT_LETTERS: Letter[] = ['A', 'B', 'C'];

  it('three plates 30 × 34 × 6.5 at −1.0 %, 0 % and +1.0 %, lettered A, B, C, solid, genus 0, volumes by hand', () => {
    const arena = new Arena();
    try {
      const coupons = couponSolids(m, arena, SLOT_REQ);
      expect(coupons.map((c) => c.name)).toEqual(SLOT_NAMES);
      expect(COUPON_LETTERS.slotFit.map((k, i) => slotLabel(k, i))).toEqual(SLOT_NAMES);
      // The owner's first print (2026-12-16) had 1.000 with 1 notch: 4,397.6 mm³ measured; the 0 % plate is that plate
      // with one notch more (1.6 · 1.5 · 6.5 = 15.6 mm³ each), and each plate adds its letter, 0.6 × its area. −1.0 %
      // and +1.0 % by hand: the plate 30 · 34 · 6.5 =
      // 6,630, less k notches, less the slot: its section 2 · 37.9025 s² over the 22 mm run, plus the round top
      // π · 174.913 s³ (Pappus, half a turn): 4,446.7 at s 0.990 (1 notch), 4,315.8 at s 1.010 (3 notches); the same
      // formula gives 4,397.2 at 1.000 against the 4,397.6 measured (the 96-gon top is inscribed), so 0.4 is added.
      const notch = 1.6 * 1.5 * 6.5;
      const slot = (s: number): number => 2 * 37.9025 * s * s * 22 + Math.PI * 174.913 * s ** 3;
      const byHand = (s: number, k: number): number => 6630 - k * notch - slot(s);
      expect(byHand(0.99, 1)).toBeCloseTo(4446.7, 1);
      expect(byHand(1.01, 3)).toBeCloseTo(4315.8, 1);
      const raised = SLOT_LETTERS.map((ch) => 0.6 * areaOf(ch));
      const EXPECTED = [byHand(0.99, 1) + 0.4 + (raised[0] ?? NaN), 4397.6 - notch + (raised[1] ?? NaN), byHand(1.01, 3) + 0.4 + (raised[2] ?? NaN)];
      coupons.forEach(({ solid }, i) => {
        expect(solid.status()).toBe('NoError');
        const parts = solid.decompose();
        expect(parts).toHaveLength(1);
        for (const p of parts) p.delete();
        expect(solid.genus()).toBe(0);
        const { min, max } = solid.boundingBox();
        [-15, -LETTER.raise, -22].forEach((v, k) => expect(min[k]).toBeCloseTo(v, 6));
        [15, BACKER_T, 12].forEach((v, k) => expect(max[k]).toBeCloseTo(v, 6));
        expect(Math.abs(solid.volume() - (EXPECTED[i] ?? NaN))).toBeLessThan(0.1);
      });
      // openGrid's set is the same plates: the slot does not depend on the pitch.
      const og = couponSolids(m, arena, { ...SLOT_REQ, systemId: 'opengrid', connectorId: 'opengrid.slot' });
      expect(og.map((c) => c.name)).toEqual(SLOT_NAMES);
      og.forEach(({ solid }, i) => expect(solid.volume()).toBeCloseTo(coupons[i]?.solid.volume() ?? NaN, 9));
      // The letter on the front (y_W 0, the top face as printed), upper left, clear of the slot by at least 1 mm (it is
      // cut from the other face, 4.15 s deep of 6.5: 2.3 mm of plate between, less the letter's 0.2 inside it), and part of the plate.
      coupons.forEach(({ name, solid }, i) => {
        const mark = arena.add(letterSolid(m, SLOT_LETTERS[i] as Letter, [-14, 0, 2.5], [1, 0, 0], [0, 0, 1], [0, -1, 0]));
        const cut = arena.add(slotCut(m, slotToleranceOf([-1, 0, 1][i] ?? NaN), 23));
        const slot = arena.add(cut.translate([0, BACKER_T, 0]));
        expect(mark.minGap(slot, 10), name).toBeGreaterThanOrEqual(CLEARANCE);
        expect(mark.minGap(slot, 10), name).toBeCloseTo(BACKER_T - 4.15 * slotToleranceOf([-1, 0, 1][i] ?? NaN) - 0.2, 1);
        expect(arena.add(solid.add(mark)).volume(), name).toBeCloseTo(solid.volume(), 6);
        // Read from the front (−y), right is +x and up +z: B's and C's stems on −x, A's crossbar low.
        const raised = arena.add(solid.trimByPlane([0, -1, 0], 0));
        const half = (normal: [number, number, number], offset: number): number => arena.add(raised.trimByPlane(normal, offset)).volume();
        if (i > 0) expect(half([-1, 0, 0], 11.5), name).toBeGreaterThan(half([1, 0, 0], -11.5));
        else expect(half([0, 0, -1], -6), name).toBeGreaterThan(half([0, 0, 1], 6));
      });
    } finally {
      arena.dispose();
    }
    expect(liveHandles()).toBe(0);
  });

  it.each([
    { name: 'Multiboard', req: SLOT_REQ, def: MULTIBOARD_SLOT, pitch: 25 },
    { name: 'openGrid', req: { ...SLOT_REQ, systemId: 'opengrid', connectorId: 'opengrid.slot' }, def: OPENGRID_SLOT, pitch: 28 },
  ])('$name: each plate alone on a snap, a snap a pitch below, installs clean from above and seats clean; all held', ({ req, def, pitch }) => {
    const arena = new Arena();
    try {
      const board = arena.add(multiconnectBoard(m, { front: BACKER_T, sites: [[0, 0], [0, -pitch]], half: 40 }));
      const coupons = couponSolids(m, arena, req);
      expect(coupons.map((c) => c.name)).toEqual(SLOT_NAMES);
      for (const { name, solid } of coupons) {
        const path = sweep([solid], board, [{ dy: 0, dz: 22 + 10 + 1, tiltDeg: 0, pivot: [0, 0] }, ...def.install({ slotTolerance: 1 }).slice(1)], 40);
        expect(path.worst, `${name} ${JSON.stringify(path)}`).toBeLessThan(CLEAN);
        const raised = arena.add(posed(solid, { dy: 0, dz: 0.02, tiltDeg: 0, pivot: [0, 0] }));
        expect(interference(raised, board), name).toBeLessThan(CLEAN);
        const pulled = arena.add(posed(solid, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] }));
        expect(interference(pulled, board), name).toBeGreaterThan(RETAINED);
      }
    } finally {
      arena.dispose();
    }
  }, 60_000);

  it('prints slot face down: 6.5 tall, the slot’s face on the bed, as the preliminary print', async () => {
    const parts = await couponParts(m, SLOT_REQ, NO_PACE);
    expect(parts).toHaveLength(3);
    for (const { mesh } of parts) {
      const { min, max } = boundsOf(mesh);
      expect(min[2]).toBeCloseTo(0, 5);
      expect(max[2] - min[2]).toBeCloseTo(BACKER_T + LETTER.raise, 5);
      // The bed face is the plate's 30 × 34 less the slot's opening (its 15.3 s wide channel and round top's mouth),
      // so less than the whole face; the letter stands on the whole top face.
      const bed = await bedContact(identity(), [mesh], NO_PACE);
      expect(bed).toBeLessThan(30 * 34 - 15.3 * 22);
      expect(bed).toBeGreaterThan(30 * 34 - 15.3 * 22 - Math.PI * 7.7 ** 2);
    }
    expect(liveHandles()).toBe(0);
  });

  it('coupon.build: one named 3MF, the same bytes twice, three bodies read back', async () => {
    const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };
    const a = await createSession().coupon(SLOT_REQ, ctx);
    const b = await createSession().coupon(SLOT_REQ, ctx);
    expect(a.fileName).toBe('skadify-fit-test-multiboard.3mf');
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
    const read = await parse3mf(a.bytes, LIMITS, NO_PACE);
    expect(read.bodies.map((body) => body.name)).toEqual(SLOT_NAMES);
    const og = await createSession().coupon({ ...SLOT_REQ, systemId: 'opengrid', connectorId: 'opengrid.slot' }, ctx);
    expect(og.fileName).toBe('skadify-fit-test-opengrid.3mf');
    expect(liveHandles()).toBe(0);
  });
});
