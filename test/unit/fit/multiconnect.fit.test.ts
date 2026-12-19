// Virtual fit tests for the Multiconnect slot (DESIGN §7.3, §11.2), backer only: the slotted plate against a modelled
// board with rigid snap heads (MS 2.1's `connectorStandardPath` (b), test/unit/fit/board.ts). Kinematic: it shows the
// slot clears the head's published numbers on the slide-down path and holds it seated; how a printed snap and slot
// actually feel is the coupon's job (§7.7), not this file's.
import type { Manifold } from 'manifold-3d';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { manifold } from '../../../src/geom/manifoldBridge';
import { EMBED } from '../../../src/geom/tolerances';
import type { Mask2D, Rect } from '../../../src/geom/types';
import { BACKER_T, backerPlate, BELOW, CHAMFER, maskRects, MULTIBOARD_SLOT, OPENGRID_SLOT, RIM, SLOT_PARAMS, SLOT_PCT, SLOT_R } from '../../../src/systems/multiconnect';
import type { InstallPose, ManifoldApi } from '../../../src/systems/types';
import { CLEAN, interference, multiconnectBoard, posed, RETAINED, sweep } from './board';

let m: ManifoldApi;
beforeAll(async () => {
  m = await manifold();
});

const owned: Manifold[] = [];
afterAll(() => {
  for (const h of owned) h.delete();
});
const keep = (h: Manifold): Manifold => (owned.push(h), h);

const WIDE: Rect = { x0: -500, z0: -500, x1: 500, z1: 500 };
const pose = (dy: number, dz: number): InstallPose => ({ dy, dz, tiltDeg: 0, pivot: [0, 0] });
const PRESETS = [
  { name: 'Multiboard', def: MULTIBOARD_SLOT, pitch: 25 },
  { name: 'openGrid', def: OPENGRID_SLOT, pitch: 28 },
];
// slotTolerance's range corners (0.990, the Slot fit's −1.0 %, to 1.075), the coupons' three (0.990 / 1.000 / 1.010)
// and steps between.
const SCALES = [0.99, 1, 1.01, 1.025, 1.05, 1.075];
const CASES = PRESETS.flatMap((p) => SCALES.map((s) => ({ ...p, s })));

/** Shoelace area of a polygon. */
const area = (pts: readonly (readonly [number, number])[]): number =>
  Math.abs(pts.reduce((a, [x, y], i) => {
    const [u, v] = pts[(i + 1) % pts.length] as readonly [number, number];
    return a + x * v - u * y;
  }, 0)) / 2;

describe('Multiconnect slot, virtual fit (§7.3, §11.2)', () => {
  it('a one-slot plate at s 1: one genus-0 component, bbox and volume golden', () => {
    const plate = keep(backerPlate(m, 1, [[0, 0]], WIDE, null));
    expect(plate.status()).toBe('NoError');
    const parts = plate.decompose();
    expect(parts).toHaveLength(1);
    for (const p of parts) p.delete();
    expect(plate.genus()).toBe(0);
    const w = SLOT_R + RIM;
    const { min, max } = plate.boundingBox();
    [-w, -EMBED, -(BELOW + CHAMFER)].forEach((v, k) => expect(min[k]).toBeCloseTo(v, 6));
    [w, BACKER_T, SLOT_R + RIM].forEach((v, k) => expect(max[k]).toBeCloseTo(v, 6));
    // The plate: its (y, z) profile's area times its width. The slot: the half-profile's area A (x, e) doubled, times
    // the channel's run inside the plate (seat to the bottom at the face, 6, deepening along the chamfer), plus the
    // half-turn about the seat, π · ∫∫ x dx de (Pappus over half a turn). The channel's run is measured, not derived,
    // so this golden is a tolerance on the whole: within 1 %.
    const profile: [number, number][] = [[-EMBED, w], [BACKER_T, w], [BACKER_T, -BELOW], [0, -BELOW - CHAMFER], [-EMBED, -BELOW - CHAMFER]];
    const half: [number, number][] = [[0, 0], [7.65, 0], [7.65, 0.438], [10.15, 2.938], [10.15, 4.15], [0, 4.15]];
    const A = area(half);
    // First moment ∫∫ x over the half-profile, by triangles fanned from (0, 0).
    let moment = 0;
    for (let i = 1; i + 1 < half.length; i++) {
      const [b, c] = [half[i], half[i + 1]] as [number, number][];
      const tri = area([[0, 0], b as [number, number], c as [number, number]]);
      moment += (tri * ((b?.[0] ?? 0) + (c?.[0] ?? 0))) / 3;
    }
    const top = Math.PI * moment;
    // The channel runs 6 mm full depth below the seat, then the chamfer: at depth e behind the face the plate's bottom
    // is −6 − e, so the channel's mean run is 6 + (mean e over the section) = 6 + (∫∫ e) / A.
    let eMoment = 0;
    for (let i = 1; i + 1 < half.length; i++) {
      const [b, c] = [half[i], half[i + 1]] as [number, number][];
      eMoment += (area([[0, 0], b as [number, number], c as [number, number]]) * ((b?.[1] ?? 0) + (c?.[1] ?? 0))) / 3;
    }
    const channel = 2 * (A * BELOW + eMoment);
    const expected = area(profile) * 2 * w - channel - top;
    expect(plate.volume() / expected).toBeGreaterThan(0.99);
    expect(plate.volume() / expected).toBeLessThan(1.01);
  });

  it.each(CASES)('$name, s $s: one and two slots install clean along the slide-down path', ({ def, pitch, s }) => {
    for (const seats of [[[0, 0]], [[0, 0], [pitch, 0]]] as [number, number][][]) {
      const plate = keep(backerPlate(m, s, seats, WIDE, null));
      const board = keep(multiconnectBoard(m, { front: BACKER_T, sites: seats, half: 2 * pitch + 30 }));
      const result = sweep([plate], board, def.install({ slotTolerance: s }));
      expect(result.worst, `${seats.length} slot(s) ${JSON.stringify(result)}`).toBeLessThan(CLEAN);
    }
  });

  it.each(CASES)('$name, s $s: seated + 0.02 clean with a snap a pitch below; pulled 1 mm out or pushed 1 mm down, held', ({ pitch, s }) => {
    const plate = keep(backerPlate(m, s, [[0, 0]], WIDE, null));
    const board = keep(multiconnectBoard(m, { front: BACKER_T, sites: [[0, 0], [0, -pitch]], half: 2 * pitch }));
    const head = keep(multiconnectBoard(m, { front: BACKER_T, half: 0.001 }));
    for (const [dy, dz, held] of [[0, 0.02, false], [-1, 0, true], [0, -1, true]] as const) {
      const moved = posed(plate, pose(dy, dz));
      try {
        const v = interference(moved, held ? head : board);
        if (held) expect(v, `dy ${dy} dz ${dz}`).toBeGreaterThan(RETAINED);
        else expect(v, `dy ${dy} dz ${dz}`).toBeLessThan(CLEAN);
      } finally {
        moved.delete();
      }
    }
  });

  it('the range starts at the tightest step that clears the published head: 0.990 clean, 0.985 (−1.5 %) touches it', () => {
    expect(SLOT_PARAMS[0]?.min).toBe(0.99);
    expect(SLOT_PCT.min).toBe(-1);
    // 10.15 s against the head's r 10 at the widest: 10.049 at 0.990, 9.998 at 0.985 (measured: 0, 0.185 mm³).
    const install = (s: number): number => {
      const plate = keep(backerPlate(m, s, [[0, 0]], WIDE, null));
      const board = keep(multiconnectBoard(m, { front: BACKER_T, sites: [[0, 0]], half: 30 }));
      return sweep([plate], board, MULTIBOARD_SLOT.install({ slotTolerance: s })).worst;
    };
    expect(install(0.99)).toBeLessThan(CLEAN);
    expect(install(0.985)).toBeGreaterThan(CLEAN);
  });

  it('the harness is not vacuous: pushed straight on, the plate hits the head', () => {
    const plate = keep(backerPlate(m, 1.075, [[0, 0]], WIDE, null));
    const board = keep(multiconnectBoard(m, { front: BACKER_T }));
    const straight = sweep([plate], board, [pose(-10, 0), pose(0, 0)]);
    expect(straight.worst).toBeGreaterThan(RETAINED);
  });

  it('a bed-face plate is the contact itself (a disc), and installs along the whole channel', () => {
    // A disc of radius 30 mm about (0, 0), 1 mm cells.
    const R = 30;
    const cell = 1;
    const n = 2 * R;
    const data = new Uint8Array(n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) data[j * n + i] = Math.hypot(-R + (i + 0.5) * cell, -R + (j + 0.5) * cell) <= R ? 1 : 0;
    const mask: Mask2D = { x0: -R, z0: -R, cell, w: n, h: n, data };
    const set = data.reduce((a, v) => a + v, 0);
    const rects = maskRects(mask);
    expect(rects.reduce((a, [x0, z0, x1, z1]) => a + (x1 - x0) * (z1 - z0), 0)).toBeCloseTo(set * cell * cell, 9);
    const seats: [number, number][] = [[0, 10]];
    const plate = keep(backerPlate(m, 1, seats, { x0: -R, z0: -R, x1: R, z1: R }, mask));
    expect(plate.genus()).toBe(0);
    const { min, max } = plate.boundingBox();
    expect(min[0]).toBeGreaterThanOrEqual(-R - 1e-9);
    expect(max[0]).toBeLessThanOrEqual(R + 1e-9);
    expect(min[2]).toBeGreaterThanOrEqual(-R - 1e-9);
    expect(max[2]).toBeLessThanOrEqual(R + 1e-9);
    expect(min[1]).toBeCloseTo(-EMBED, 9);
    expect(max[1]).toBeCloseTo(BACKER_T, 9);
    // Every cell of the plate's face is a contact cell: the plate ∖ the extruded mask is empty.
    expect(plate.volume()).toBeLessThan(set * (BACKER_T + EMBED));
    const board = keep(multiconnectBoard(m, { front: BACKER_T, sites: seats, half: R + 20 }));
    // The channel runs out of the disc's bottom, 40 mm under the seat: the head enters there.
    const result = sweep([plate], board, [pose(0, 10 + R + SLOT_R + 1), pose(0, 0)], 60);
    expect(result.worst, JSON.stringify(result)).toBeLessThan(CLEAN);
    const pulled = posed(plate, pose(-1, 0));
    expect(interference(pulled, board)).toBeGreaterThan(RETAINED);
    pulled.delete();
  }, 60_000);

  it('the slots of one plate share a row: two rows are refused', () => {
    expect(() => backerPlate(m, 1, [[0, 0], [0, 25]], WIDE, null)).toThrow(/one row/);
  });
});
