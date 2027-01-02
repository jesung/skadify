import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TriMesh } from '../../src/geom/types';
import { MULTICONNECT_PITCHES, SLOT_HALF } from '../../src/systems/multiconnect';
import { createSession } from '../../src/workers/session';
import {
  big,
  bigMesh,
  bigWithPegs,
  binaryStl,
  binOnPlate,
  box,
  boundsOf,
  channelHalf,
  cubby,
  cup,
  facetedWithBall,
  gridCube,
  gussetShelf,
  hookAlone,
  hookOnRoughWall,
  hooksApart,
  hooksDoubled,
  hooksFine,
  hooksMeasuredWidths,
  hooksNoSeat,
  hooksOnSmallSide,
  hooksOnTheBound,
  hooksOpposed,
  hooksRisen,
  hooksOnThinSide,
  hooksOnTwoFeet,
  hooksShortStem,
  hooksSlotWide,
  hooksTurned,
  inches,
  lippedHook,
  notchSlab,
  oldHooksBridging,
  oldHooksBridgingLoose,
  open,
  pegBox,
  pegField,
  prongRow,
  hookAndRib,
  ribsAt,
  quartered,
  refanned,
  roundDish,
  shelfLip,
  shells,
  slab,
  slotFloorHeavier,
  slotHalf,
  slotWallThird,
  slotWithFlange,
  slotWithPeg,
  solidOf,
  soup,
  stlTurned,
  T_SLOT_HALF,
  topHeavy,
  tray,
  trayDrafted,
  trayShallow,
  traySquare,
  twoBodies,
  withCornerPegs,
  withEndPegs,
  withFannedHook,
  withFannedPegs,
  withOldHooks,
  withOldHooksOpen,
  withOldHooksAndOpen,
  withHooksOnPad,
  withOldHooksLip,
  withOldHooksRough,
  withOldHooksShells,
  withOldHooksTwoBodies,
  withFlaredPegs,
  withHeadedTabs,
  withLeaningBars,
  withLeaningPins,
  withLippedHooks,
  withPegsAt,
  withPocketsAt,
  withProfileSlot,
  withProfileSlotRough,
  withRidge,
  withRoundPins,
  withStackedTabs,
  withThirdPartyPegs,
  withThroughHoles,
  withVertexOn,
} from '../fixtures/gen';
import {
  hooksAcrossPlate,
  hooksBesidePlate,
  hooksOnTwoWalls,
  loneHookAcrossPlate,
  plateAsBody,
  plateAsShell,
  plateOnBedFace,
  plateOnBinLaid,
  plateOnNarrowSlab,
  plateOnSmallSlab,
  plateOnThinBin,
  plateUnderPost,
  slottedBinWall,
  steppedSlots,
  withMulticonnectBacker,
  withMulticonnectSlots,
  withSkadisHook,
  withSkadisHookAndTab,
  withSkadisHooks,
  withSkadisSpread,
} from './mountFixtures';
import { holdOutParts, posed, POSES, zooParts } from '../fixtures/zoo';

/** Edges used other than exactly once in each direction: none for a closed, consistently wound mesh. */
function unpairedEdges({ indices }: TriMesh): string[] {
  const directed = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]];
    corners.forEach((a, k) => {
      const key = `${a}>${corners[(k + 1) % 3]}`;
      directed.set(key, (directed.get(key) ?? 0) + 1);
    });
  }
  return [...directed].filter(([key, count]) => count !== 1 || directed.get(key.split('>').reverse().join('>')) !== 1).map(([key]) => key);
}

describe('test fixtures (DESIGN §11.1)', () => {
  it('make-static.mjs reproduces the committed archives', () => {
    const script = fileURLToPath(new URL('../fixtures/static/make-static.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });

  // `withSkadisHooks()` is built by the registry's own connector, which Playwright cannot load (mountFixtures.ts), so
  // the browser tests read it from a committed file. Pinned to the function by what it holds, not by its bytes (a
  // manifold-3d or connector change may reorder triangles); SKADIFY_RECORD=1 writes it again.
  it('static/withSkadisHooks.stl is withSkadisHooks() written out', async () => {
    const path = fileURLToPath(new URL('../fixtures/static/withSkadisHooks.stl', import.meta.url));
    const made = await withSkadisHooks();
    if (process.env.SKADIFY_RECORD === '1') writeFileSync(path, binaryStl(made));
    const bytes = new Uint8Array(readFileSync(path));
    expect(bytes.byteLength).toBe(84 + 50 * 868);
    const session = createSession();
    const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };
    const model = await session.load({ file: bytes.slice().buffer, name: 'withSkadisHooks.stl' }, ctx);
    expect(model.mesh.indices.length / 3).toBe(made.indices.length / 3);
    expect(model.mesh.indices.length / 3).toBe(868);
    expect(model.bodies).toMatchObject([{ solid: true, included: true }]);
    expect(model.volume).toBeCloseTo(120969.419, 2);
    expect(boundsOf(model.mesh)).toEqual(boundsOf(made));
  });

  // `withSkadisHook()`, one hook of the registry's own on a generated box, for the browser journey of a hook by itself
  // (§8.1 step 7b), by the same rule.
  it('static/withSkadisHook.stl is withSkadisHook() written out', async () => {
    const path = fileURLToPath(new URL('../fixtures/static/withSkadisHook.stl', import.meta.url));
    const made = await withSkadisHook();
    if (process.env.SKADIFY_RECORD === '1') writeFileSync(path, binaryStl(made));
    const bytes = new Uint8Array(readFileSync(path));
    expect(bytes.byteLength).toBe(84 + 50 * 416);
    const session = createSession();
    const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };
    const model = await session.load({ file: bytes.slice().buffer, name: 'withSkadisHook.stl' }, ctx);
    expect(model.mesh.indices.length / 3).toBe(made.indices.length / 3);
    expect(model.mesh.indices.length / 3).toBe(416);
    expect(model.bodies).toMatchObject([{ solid: true, included: true }]);
    expect(model.volume).toBeCloseTo(36369.249, 2);
    expect(boundsOf(model.mesh)).toEqual(boundsOf(made));
    const got = boundsOf(model.mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo([-15, -19.8, -30][k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo([15, 10, 30][k] ?? NaN, 4);
    }
  });

  // skadify's own slotted plate on a generated slab, for the browser tests, by the same rule (§8.1, §8.4): on the slab
  // the plate's back is a surface of the marking card's list; on the narrow slab it is not, and the card's extra chip
  // names it. On the small slab the back is smaller than the plate's footprint (R1i); `slottedBinWall` is slots in a
  // part's own wall with a ledge behind them, which is not asked about.
  it.each([
    ['withMulticonnectBacker.stl', () => withMulticonnectBacker('multiboard', 'slab'), 844, 128768.64, { min: [-50, -16.5, -30], max: [50, 10, 30] }],
    ['plateOnNarrowSlab.stl', plateOnNarrowSlab, 844, 64939.36, { min: [-25, -16.5, -30], max: [25, 10, 30] }],
    ['plateOnSmallSlab.stl', plateOnSmallSlab, 436, 27858.96, { min: [-15, -16.5, -21], max: [15, 10, 21] }],
    ['slottedBinWall.stl', slottedBinWall, 452, 64128.02, { min: [-40, -4, -30], max: [40, 54, 30] }],
    ['withSkadisHookAndTab.stl', () => withSkadisHookAndTab(0.1, 0.4), 440, 36420.46, { min: [-15, -19.8, -30], max: [15, 10, 30] }],
  ])('static/%s is its function’s part written out', async (name, make, triangles, volume, bounds) => {
    const path = fileURLToPath(new URL(`../fixtures/static/${name}`, import.meta.url));
    const made = await make();
    if (process.env.SKADIFY_RECORD === '1') writeFileSync(path, binaryStl(made));
    const bytes = new Uint8Array(readFileSync(path));
    expect(bytes.byteLength).toBe(84 + 50 * triangles);
    const session = createSession();
    const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };
    const model = await session.load({ file: bytes.slice().buffer, name }, ctx);
    expect(model.mesh.indices.length / 3).toBe(made.indices.length / 3);
    expect(model.mesh.indices.length / 3).toBe(triangles);
    expect(model.bodies).toMatchObject([{ solid: true, included: true }]);
    expect(model.volume).toBeCloseTo(volume, 1);
    expect(boundsOf(model.mesh)).toEqual(boundsOf(made));
    const got = boundsOf(model.mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo(bounds.min[k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo(bounds.max[k] ?? NaN, 4);
    }
  });

  it.each([
    ['slab', slab, 12, { min: [-50, -10, -30], max: [50, 10, 30] }],
    ['binOnPlate', binOnPlate, 44, { min: [-60, -4, -60], max: [60, 60, 60] }],
    ['twoBodies', twoBodies, 24, { min: [-50, -10, -30], max: [100, 10, 30] }],
    ['gridCube(2)', async () => gridCube(2), 48, { min: [-50, -50, -50], max: [50, 50, 50] }],
    ['box(44, 12, 34)', () => box(44, 12, 34), 12, { min: [-22, -6, -17], max: [22, 6, 17] }],
    ['notchSlab', notchSlab, 28, { min: [-50, -10, -30], max: [50, 10, 30] }],
    ['topHeavy', topHeavy, 28, { min: [-50, -5, -30], max: [50, 65, 80] }],
  ])('%s has its bounds and is closed', async (_, make, triangles, bounds) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    expect(boundsOf(mesh)).toEqual(bounds);
    expect(unpairedEdges(mesh)).toEqual([]);
  });

  // The parts with an opening (§6.6).
  it.each([
    ['tray', tray, 28, { min: [0, 0, 0], max: [200, 150, 30] }, 98752],
    ['trayShallow', trayShallow, 28, { min: [0, 0, 0], max: [300, 200, 20] }, 155712],
    ['traySquare', traySquare, 28, { min: [0, 0, 0], max: [100, 100, 15] }, 30192],
    ['trayDrafted', trayDrafted, 28, { min: [-90, -64.9, 0], max: [90, 64.9, 35] }, 83410.96],
    ['shelfLip', shelfLip, 28, { min: [0, 0, 0], max: [150, 60, 25] }, 51300],
    ['cubby', cubby, 28, { min: [0, 0, 0], max: [150, 100, 120] }, 207648],
    ['roundDish', roundDish, 508, { min: [-60, -60, 0], max: [60, 60, 25] }, 39608.33],
    ['cup', cup, 508, { min: [-35, -35, 0], max: [35, 35, 90] }, 66375.65],
    ['gussetShelf', gussetShelf, 36, { min: [0, 0, 0], max: [40, 90, 50] }, 35558.76],
  ])('%s has its bounds and is one closed solid', async (_, make, triangles, bounds, volume) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    const got = boundsOf(mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo(bounds.min[k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo(bounds.max[k] ?? NaN, 4);
    }
    expect(unpairedEdges(mesh)).toEqual([]);
    const solid = await solidOf(mesh);
    expect(solid).toMatchObject({ status: 'NoError', components: 1 });
    expect(solid.volume).toBeCloseTo(volume, 2);
  });

  // The parts that already have connectors (§8.3). `past` is the volume past the wall n = −Y, d = 10.
  it.each([
    ['withOldHooks', withOldHooks, 76, { min: [-50, -20.6, -30], max: [50, 10, 30] }, 121538.24, 1538.24],
    ['withOldHooksLip', withOldHooksLip, 84, { min: [-50, -20.6, -30], max: [50, 10, 30] }, 126338.24, 6338.24],
    ['withHooksOnPad', withHooksOnPad, 60, { min: [-50, -23, -30], max: [50, 10, 30] }, 124704, 4704],
    ['oldHooksBridging', oldHooksBridging, 60, { min: [-50, -16, -30], max: [50, 10, 30] }, 99360, 3360],
    ['withOldHooksRough', async () => withOldHooksRough(), 218, { min: [-50, -20.6, -30], max: [50, 10, 30] }, 121524.38, 1524.38],
    ['withSkadisHooks', withSkadisHooks, 868, { min: [-50, -19.8, -30], max: [50, 10, 30] }, 120969.42, 969.42],
  ])('%s has its bounds and is one closed solid', async (name, make, triangles, bounds, volume, past) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    const got = boundsOf(mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo(bounds.min[k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo(bounds.max[k] ?? NaN, 4);
    }
    expect(unpairedEdges(mesh)).toEqual([]);
    const solid = await solidOf(mesh);
    expect(solid).toMatchObject({ status: 'NoError', components: 1 });
    expect(solid.volume).toBeCloseTo(volume, 2);
    // What stands past the wall: the part less its 100 × 20 × 60 slab (the bridging blocks: two of 40 × 20 × 60).
    expect(solid.volume - (name === 'oldHooksBridging' ? 96_000 : 120_000)).toBeCloseTo(past, 2);
  });

  // The parts for finding connectors (§8.1, §11.1; the R1b1 plan's acceptance 18): other designs' connectors, a flared
  // root, look-alikes. `past` is the volume past the wall n = −Y, d = 10.
  it.each([
    ['withThirdPartyPegs', withThirdPartyPegs, 228, { min: [-50, -20.6, -30], max: [50, 10, 30] }, 1502.17],
    ['withStackedTabs', withStackedTabs, 60, { min: [-50, -22, -30], max: [50, 10, 30] }, 993.6],
    ['withFlaredPegs', withFlaredPegs, 140, { min: [-50, -20, -30], max: [50, 10, 30] }, 2356.8],
    ['withPegsAt, two pegs', () => withPegsAt([[-20, 0], [20, 0]]), 44, { min: [-50, -20, -30], max: [50, 10, 30] }, 2 * 4.6 * 12 * 10],
    ['withPegsAt, four ribs 3 × 8 reaching 6', () => withPegsAt([[-30, 15], [30, 15], [-30, -15], [30, -15]], { w: 3, h: 8, reach: 6 }), 76, { min: [-50, -16, -30], max: [50, 10, 30] }, 4 * 3 * 8 * 6],
    ['withRoundPins(5.8, 25.4)', () => withRoundPins(5.8, 25.4), 396, { min: [-50, -20, -30], max: [50, 10, 30] }, 526.91],
    ['withRoundPins(4.6, 40, 6)', () => withRoundPins(4.6, 40, 6), 396, { min: [-50, -16, -30], max: [50, 10, 30] }, 198.86],
  ])('%s has its bounds and is one closed solid', async (_name, make, triangles, bounds, past) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    const got = boundsOf(mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo(bounds.min[k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo(bounds.max[k] ?? NaN, 4);
    }
    expect(unpairedEdges(mesh)).toEqual([]);
    const solid = await solidOf(mesh);
    expect(solid).toMatchObject({ status: 'NoError', components: 1 });
    expect(solid.volume - 120_000).toBeCloseTo(past, 2);
  });

  // The parts with a slot to hang by, their look-alikes, pockets and holes (§8.1, §11.1). `body` is the part before
  // the slot is cut (the plate and what is added to it) and `missing` what the cut takes; a cover adds to the part.
  const PLATE = { min: [-30, -4, -40], max: [30, 4, 40] };
  const SLAB = { min: [-50, -10, -30], max: [50, 10, 30] };
  it.each([
    ['withMulticonnectSlots, one closed slot in 60 × 8 × 80 [own]', () => withMulticonnectSlots([[0, 20]], { plate: [60, 8, 80] }), 420, PLATE, 38_400, 2444.23],
    ['withMulticonnectSlots, two exit slots in slab [own]', () => withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 }), 828, SLAB, 120_000, 7162.62],
    ['withMulticonnectBacker(multiboard, slab) [own]', () => withMulticonnectBacker('multiboard', 'slab'), 844, { min: [-50, -16.5, -30], max: [50, 10, 30] }, 120_000, -8768.64],
    ['withMulticonnectBacker(opengrid, slab) [own]', () => withMulticonnectBacker('opengrid', 'slab'), 844, { min: [-50, -16.5, -30], max: [50, 10, 30] }, 120_000, -9642.24],
    ['withMulticonnectBacker(multiboard, binOnPlate) [own]', () => withMulticonnectBacker('multiboard', 'binOnPlate'), 876, { min: [-60, -10.5, -60], max: [60, 60, 60] }, 125_868, -12408.64],
    ['withMulticonnectBacker(opengrid, binOnPlate) [own]', () => withMulticonnectBacker('opengrid', 'binOnPlate'), 876, { min: [-60, -10.5, -60], max: [60, 60, 60] }, 125_868, -13719.04],
    ['withProfileSlot, closed [third-party]', () => withProfileSlot(slotHalf()), 164, PLATE, 38_400, 2441.1],
    ['withProfileSlot, open to the edge', () => withProfileSlot(slotHalf(), { open: true }), 164, PLATE, 38_400, 5094.28],
    ['withProfileSlot, two detents', () => withProfileSlot(slotHalf(), { detents: 2 }), 296, PLATE, 38_400, 2434.08],
    ['withProfileSlot, two detents of r 1.0', () => withProfileSlot(slotHalf(), { detents: 2, detentR: 1 }), 296, PLATE, 38_400, 2437.98],
    ['withProfileSlot, closed with the on-ramp', () => withProfileSlot(slotHalf(), { ramp: true }), 260, PLATE, 38_400, 3309.04],
    ['withProfileSlot, two round ends', () => withProfileSlot(slotHalf(), { round: true }), 284, PLATE, 38_400, 2987.08],
    ['withProfileSlot, 1.075 across, the depth unscaled', () => withProfileSlot(slotHalf(1.075, 1)), 164, PLATE, 38_400, 2668.2],
    ['withProfileSlot, the profile at 0.9', () => withProfileSlot(slotHalf(0.9)), 164, PLATE, 38_400, 1933.07],
    ['withProfileSlot, the profile at 1.2', () => withProfileSlot(slotHalf(1.2)), 164, PLATE, 38_400, 3672.43],
    ['withProfileSlot, the profile at half depth', () => withProfileSlot(slotHalf(1, 0.5)), 164, PLATE, 38_400, 1220.55],
    ['withProfileSlot, a T-slot', () => withProfileSlot(T_SLOT_HALF), 164, PLATE, 38_400, 2202.1],
    ['withProfileSlot, a straight channel 15.3 wide', () => withProfileSlot(channelHalf(15.3)), 88, PLATE, 38_400, 1966.43],
    ['withProfileSlot, a straight channel 20.3 wide', () => withProfileSlot(channelHalf(20.3)), 88, PLATE, 38_400, 2773.4],
    // The profile's area, 75.805 mm², over the plate's 80.
    ['withProfileSlot, a rail open at both ends', () => withProfileSlot(slotHalf(), { rail: true }), 44, PLATE, 38_400, 6064.4],
    ['withProfileSlot, 3 mm of straight profile', () => withProfileSlot(slotHalf(), { length: 3 }), 164, PLATE, 38_400, 773.39],
    ['withProfileSlot, 6.5 mm of straight profile', () => withProfileSlot(slotHalf(), { length: 6.5 }), 164, PLATE, 38_400, 1038.71],
    // The cover, 26.3 × 2.2 × 74.15, less its 0.2 in the wall where the wall is not mouth.
    ['withProfileSlot, a plate over the mouth', () => withProfileSlot(slotHalf(), { open: true, cover: 2 }), 188, { min: [-30, -6, -41], max: [30, 4, 40] }, 38_400, 986.86],
    // The chevron under the lower edge adds 60 · 30 tan 30° / 2 · 8 to the plate; the channel runs 17.32 farther.
    ['withProfileSlot, open to a pointed edge of 30°', () => withProfileSlot(slotHalf(), { open: true, point: 30 }), 168, { min: [-30, -4, -40 - 30 * Math.tan(Math.PI / 6)], max: [30, 4, 40] }, 38_400 + 240 * 30 * Math.tan(Math.PI / 6), 6205.29],
    ['withProfileSlot, an on-ramp 14 under the seat', () => withProfileSlot(slotHalf(), { ramp: true, length: 14 }), 260, PLATE, 38_400, 2475.18],
    ['withProfileSlot, an on-ramp 15 under the seat', () => withProfileSlot(slotHalf(), { ramp: true, length: 15 }), 260, PLATE, 38_400, 2550.99],
    // Two pads 19 × 80 × 0.1 on the wall; the slot is cut as it was.
    ['withProfileSlot, pads 0.1 proud beside the slot', () => withProfileSlot(slotHalf(), { add: [[[-30, -4.1, -40], [-11, 0, 40]], [[11, -4.1, -40], [30, 0, 40]]] }), 180, { min: [-30, -4.1, -40], max: [30, 4, 40] }, 38_400 + 2 * 19 * 80 * 0.1, 2441.1],
    ['slotFloorHeavier', slotFloorHeavier, 164, { min: [-11.5, -4, -20], max: [11.5, 4, 20] }, 7360, 2668.52],
    ['slotWithPeg', slotWithPeg, 180, { min: [-30, -14, -40], max: [30, 4, 40] }, 38_400 + 4.6 * 12 * 10, 2441.1],
    ['slotWithFlange', slotWithFlange, 172, { min: [-30, -12, -40], max: [30, 4, 40] }, 38_400 + 60 * 6 * 8, 2441.1],
    ['slotWallThird', slotWallThird, 188, { min: [-80, -4, -30], max: [80, 14, 30] }, 136_800, 3578.18],
    ['withPocketsAt, two pockets', () => withPocketsAt([[-20, 0], [20, 0]]), 44, SLAB, 120_000, 2 * 4.6 * 12 * 6],
    ['withThroughHoles, Ø 5, 40 apart', () => withThroughHoles([[-20, 0], [20, 0]], 5), 404, SLAB, 120_000, 783.16],
    ['withThroughHoles, Ø 12, 25 apart', () => withThroughHoles([[-12.5, 0], [12.5, 0]], 12), 404, SLAB, 120_000, 4510.99],
  ])('%s has its bounds and is one closed solid', async (_name, make, triangles, bounds, body, missing) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    const got = boundsOf(mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo(bounds.min[k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo(bounds.max[k] ?? NaN, 4);
    }
    expect(unpairedEdges(mesh)).toEqual([]);
    const solid = await solidOf(mesh);
    expect(solid).toMatchObject({ status: 'NoError', components: 1 });
    expect(body - solid.volume).toBeCloseTo(missing, 2);
  });

  // The parts with a slotted plate on them, and the slots in a thick section (§8.1, §11.1): `shells` is the closed
  // shells the mesh is made of, `volume` their solid's.
  it.each([
    ['plateOnBedFace [own]', plateOnBedFace, 828, { min: [-50, -30, -16.5], max: [50, 30, 10] }, 1, 152216.41],
    ['plateOnBinLaid [own]', plateOnBinLaid, 862, { min: [-60, -60, -10.5], max: [60, 60, 60] }, 1, 205255.52],
    ['plateOnThinBin [own]', plateOnThinBin, 860, { min: [-40, -36.5, -30], max: [40, 30, 30] }, 1, 33946.76],
    ['plateOnSmallSlab [own]', plateOnSmallSlab, 436, { min: [-15, -16.5, -21], max: [15, 10, 21] }, 1, 27858.96],
    ['plateOnNarrowSlab [own]', plateOnNarrowSlab, 844, { min: [-25, -16.5, -30], max: [25, 10, 30] }, 1, 64939.36],
    ['plateAsShell() [own]', () => plateAsShell(), 432, { min: [-50, -16.5, -30], max: [50, 10, 30] }, 2, 137055.77],
    ['plateAsShell(0.5) [own]', () => plateAsShell(0.5), 432, { min: [-50, -16.5, -30], max: [50, 10, 30] }, 2, 138555.77],
    ['plateAsBody [own]', async () => (await plateAsBody()).mesh, 432, { min: [-50, -16.5, -30], max: [50, 10, 30] }, 2, 137055.77],
    ['plateUnderPost [own]', plateUnderPost, 444, { min: [-50, -20, -30], max: [50, 10, 30] }, 3, 143455.77],
    ['steppedSlots(12) [own]', () => steppedSlots(12), 844, { min: [-60, -6, -45], max: [60, 15, 45] }, 1, 136111.53],
    ['steppedSlots(30) [own]', () => steppedSlots(30), 844, { min: [-60, -15, -45], max: [60, 24, 45] }, 1, 190111.53],
    ['slottedBinWall [own]', slottedBinWall, 452, { min: [-40, -4, -30], max: [40, 54, 30] }, 1, 64128.02],
    ['hooksBesidePlate [own]', hooksBesidePlate, 920, { min: [-50, -20.6, -30], max: [200, 10, 30] }, 2, 250306.88],
    ['hooksAcrossPlate [own]', hooksAcrossPlate, 920, { min: [-50, -20.6, -30], max: [200, 16.5, 30] }, 2, 250306.88],
    // The parts with hooks by themselves (§8.1 step 7b): one own hook on the 30-wide box, with its tab, an own top row
    // spread by Spacing, a by-hand hook across an own plate, and an own hook with a by-hand one on the opposite face.
    ['withSkadisHook [own]', () => withSkadisHook(), 416, { min: [-15, -19.8, -30], max: [15, 10, 30] }, 1, 36369.25],
    ['withSkadisHookAndTab [own]', () => withSkadisHookAndTab(), 440, { min: [-15, -19.8, -30], max: [15, 10, 30] }, 1, 36484.71],
    ['withSkadisHookAndTab(0.1, 0.4) [own]', () => withSkadisHookAndTab(0.1, 0.4), 440, { min: [-15, -19.8, -30], max: [15, 10, 30] }, 1, 36420.46],
    ['withSkadisSpread(0.9) [own]', () => withSkadisSpread(0.9), 820, { min: [-50, -19.8, -30], max: [50, 10, 30] }, 1, 120738.5],
    ['withSkadisSpread(1.5) [own]', () => withSkadisSpread(1.5), 820, { min: [-50, -19.8, -30], max: [50, 10, 30] }, 1, 120738.5],
    ['loneHookAcrossPlate(multiboard) [own + by hand]', () => loneHookAcrossPlate(), 868, { min: [-50, -20, -30], max: [50, 16.5, 30] }, 1, 129205.64],
    ['loneHookAcrossPlate(opengrid) [own + by hand]', () => loneHookAcrossPlate('opengrid'), 868, { min: [-50, -20, -30], max: [50, 16.5, 30] }, 1, 130079.24],
    ['hooksOnTwoWalls [own + by hand]', hooksOnTwoWalls, 436, { min: [-15, -19.8, -30], max: [15, 20, 30] }, 2, 36806.25],
  ])('%s has its bounds and is closed', async (_name, make, triangles, bounds, shells, volume) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    const got = boundsOf(mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo(bounds.min[k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo(bounds.max[k] ?? NaN, 4);
    }
    expect(unpairedEdges(mesh)).toEqual([]);
    const solid = await solidOf(mesh);
    expect(solid).toMatchObject({ status: 'NoError', components: shells });
    expect(solid.volume).toBeCloseTo(volume, 1);
  });

  it('plateAsBody: the part and its plate, as two bodies', async () => {
    expect((await plateAsBody()).bodies).toEqual([{ name: 'Part', triStart: 0, triCount: 12 }, { name: 'Plate', triStart: 12, triCount: 420 }]);
  });

  it('the slot fixtures’ numbers are written out in gen.ts, and are the ones multiconnect.ts cuts with', () => {
    // gen.ts imports nothing of src/systems (below), so the published profile is there as literals: the same numbers.
    expect(slotHalf()).toEqual(SLOT_HALF);
    expect(slotHalf(1.075, 1)[3]).toEqual([10.15 * 1.075, 2.938]);
    expect(MULTICONNECT_PITCHES).toEqual([25, 28]);
  });

  it('withProfileSlotRough: a slot in a wall flat only to tolerance, its wall moved by hand', async () => {
    const flat = await withProfileSlot(slotHalf());
    const mesh = await withProfileSlotRough();
    expect(mesh.indices).toEqual(flat.indices);
    expect(unpairedEdges(mesh)).toEqual([]);
    const got = boundsOf(mesh);
    expect(got.min[1]).toBeCloseTo(-4.03, 5);
    expect([got.min[0], got.min[2], ...got.max]).toEqual([-30, -40, 30, 4, 40]);
    const solid = await solidOf(mesh);
    expect(solid).toMatchObject({ status: 'NoError', components: 1 });
    expect(solid.volume).toBeCloseTo(36033.99, 2);
    // Only the 23 vertices on the wall's plane moved, each along Y and by 0.03 at most: 21 outwards, 2 inwards.
    const moved: number[] = [];
    for (let i = 0; i < flat.positions.length; i++) {
      if (flat.positions[i] === mesh.positions[i]) continue;
      expect(i % 3).toBe(1);
      expect(flat.positions[i]).toBeCloseTo(-4, 5);
      moved.push((mesh.positions[i] ?? NaN) + 4);
    }
    expect(moved).toHaveLength(23);
    expect(moved.filter((dy) => dy < 0)).toHaveLength(21);
    expect(Math.max(...moved.map(Math.abs))).toBeCloseTo(0.03, 5);
    // The wall's 23 triangles (all three corners within 0.03 of y = −4) lean up to 0.26° from −Y.
    const leans: number[] = [];
    const { positions: P, indices: I } = mesh;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((j) => P[3 * (I[t + k] ?? 0) + j] ?? 0)) as [number[], number[], number[]];
      const [u, w] = [a.map((x, j) => (b[j] ?? 0) - x), a.map((x, j) => (c[j] ?? 0) - x)] as [number[], number[]];
      const n = [(u[1] ?? 0) * (w[2] ?? 0) - (u[2] ?? 0) * (w[1] ?? 0), (u[2] ?? 0) * (w[0] ?? 0) - (u[0] ?? 0) * (w[2] ?? 0), (u[0] ?? 0) * (w[1] ?? 0) - (u[1] ?? 0) * (w[0] ?? 0)];
      if ([a, b, c].every((p) => Math.abs((p[1] ?? 0) + 4) < 0.031)) leans.push((Math.acos(Math.min(1, -(n[1] ?? 0) / Math.hypot(...n))) * 180) / Math.PI);
    }
    expect(leans).toHaveLength(23);
    expect(Math.max(...leans)).toBeGreaterThan(0.2);
    expect(Math.max(...leans)).toBeLessThan(0.3);
  });

  it('the old-connector fixtures of several shells or bodies', async () => {
    // One body of two components, the loose cube wholly past the wall (y ≤ −30).
    const loose = await oldHooksBridgingLoose();
    expect(loose.indices.length / 3).toBe(72);
    expect(boundsOf(loose)).toEqual({ min: [-50, -40, -30], max: [50, 10, 30] });
    expect(await solidOf(loose)).toMatchObject({ status: 'NoError', components: 2, volume: expect.closeTo(100_360, 2) });
    // Five closed shells, the connectors' 0.6 mm into the slab: their volumes add to the union's and the overlaps.
    const shells = await withOldHooksShells();
    expect(shells.indices.length / 3).toBe(60);
    expect(unpairedEdges(shells)).toEqual([]);
    expect(boundsOf(shells)).toEqual(boundsOf(await withOldHooks()));
    const overlap = 0.6 * 4.6 * (12 + 12 + 8 + 8);
    expect(await solidOf(shells)).toMatchObject({ status: 'NoError', components: 5, volume: expect.closeTo(121_538.24 + overlap, 2) });
    // withOldHooks with its top face open: 74 triangles, the same box, and four open edges around the gap.
    const open = await withOldHooksOpen();
    expect(open.indices.length / 3).toBe(74);
    expect(boundsOf(open)).toEqual(boundsOf(await withOldHooks()));
    expect(unpairedEdges(open)).toHaveLength(4);
    // withOldHooks's triangles, then the cube: twoBodies' cube by default, `gap` beside the slab when given.
    const two = await withOldHooksTwoBodies();
    expect(two.bodies).toEqual([{ name: 'Slab', triStart: 0, triCount: 76 }, { name: 'Box', triStart: 76, triCount: 12 }]);
    expect(two.mesh.indices.subarray(0, 3 * 76)).toEqual((await withOldHooks()).indices);
    /** The coordinates of the triangles from `from` on, nine per triangle. */
    const coords = ({ positions, indices }: TriMesh, from: number): number[] => [...indices.subarray(3 * from)].flatMap((v) => [...positions.subarray(3 * v, 3 * v + 3)]);
    expect(coords(two.mesh, 76)).toEqual(coords(await twoBodies(), 12));
    const near = await withOldHooksTwoBodies(0.01);
    const xs = coords(near.mesh, 76).filter((_, k) => k % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(50.01, 5);
    expect(Math.max(...xs)).toBeCloseTo(70.01, 5);
  });

  it('the parts whose pieces are flush with their own faces, and the box shells (§8.1, §11.1)', async () => {
    // A peg at each corner of a plate, flush with two of its side faces: the plate's 87 984 and four pegs of 552.
    const corner = await withCornerPegs();
    expect(corner.indices.length / 3).toBe(62);
    const cornerBounds = boundsOf(corner);
    for (const k of [0, 1, 2]) {
      expect(cornerBounds.min[k]).toBeCloseTo([-42.3, -20, -26][k] ?? NaN, 4);
      expect(cornerBounds.max[k]).toBeCloseTo([42.3, 10, 26][k] ?? NaN, 4);
    }
    expect(unpairedEdges(corner)).toEqual([]);
    expect(await solidOf(corner)).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(90_192, 2) });

    // The bar with two pegs flush with both of its X faces, by hand: closed, and its X faces fanned from the middle of
    // their front edge, so 2 × 2 triangles of each peg reach that vertex.
    const fanned = withFannedPegs();
    expect([fanned.positions.length / 3, fanned.indices.length / 3]).toEqual([26, 48]);
    expect(boundsOf(fanned)).toEqual({ min: [-6, -14, -30], max: [6, 10, 30] });
    expect(unpairedEdges(fanned)).toEqual([]);
    expect(await solidOf(fanned)).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(1236.8 * 12, 2) });
    const corners = (t: number): number[][] => [0, 1, 2].map((j) => [...fanned.positions.subarray(3 * (fanned.indices[3 * t + j] ?? 0), 3 * (fanned.indices[3 * t + j] ?? 0) + 3)]);
    const reaching = Array.from({ length: 48 }, (_, t) => corners(t)).filter((tri) => tri.some(([, y, z]) => y === 10 && z === 0) && tri.some(([, y]) => (y ?? 0) < -10));
    expect(reaching).toHaveLength(8);
    /** The signed area of each triangle of the face x = `x`, as seen from +X: under 0 for one that is turned over. */
    const faceAreas = ({ positions: P, indices: I }: TriMesh, x: number): number[] =>
      Array.from({ length: I.length / 3 }, (_, t) => [0, 1, 2].map((j) => 3 * (I[3 * t + j] ?? 0)))
        .filter((tri) => tri.every((q) => Math.abs((P[q] ?? NaN) - x) < 1e-4))
        .map(([a = 0, b = 0, c = 0]) => (((P[b + 1] ?? 0) - (P[a + 1] ?? 0)) * ((P[c + 2] ?? 0) - (P[a + 2] ?? 0)) - ((P[b + 2] ?? 0) - (P[a + 2] ?? 0)) * ((P[c + 1] ?? 0) - (P[a + 1] ?? 0))) / 2);
    const sum = (list: readonly number[]): number => list.reduce((total, x) => total + x, 0);
    // As given no triangle of an X face is turned over. Made 200 long with the pegs at ±80, one of each peg's is,
    // and the signed areas still add up to the face: closed, one solid, the volume the bar's and the pegs'.
    expect(faceAreas(fanned, 6).filter((area) => area < 0)).toEqual([]);
    const long = withFannedPegs(100, 80);
    expect([long.positions.length / 3, long.indices.length / 3]).toEqual([26, 48]);
    expect(boundsOf(long)).toEqual({ min: [-6, -14, -100], max: [6, 10, 100] });
    expect(unpairedEdges(long)).toEqual([]);
    expect(faceAreas(long, 6).filter((area) => area < 0)).toHaveLength(2);
    expect(sum(faceAreas(long, 6))).toBeCloseTo(200 * 20 + 2 * 4.6 * 4, 3);
    expect(await solidOf(long)).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(48_441.6, 2) });
    // Each X face a plain fan from each point of the profile in turn: every one folds, and is the same closed solid.
    for (let from = 0; from < 13; from++) {
      const plain = withFannedPegs(30, 20, from);
      expect([plain.positions, plain.indices.length / 3], `from ${from}`).toEqual([fanned.positions, 48]);
      expect(unpairedEdges(plain), `from ${from}`).toEqual([]);
      expect(faceAreas(plain, 6).filter((area) => area < 0).length, `from ${from}`).toBeGreaterThan(0);
      expect(sum(faceAreas(plain, 6)), `from ${from}`).toBeCloseTo(1236.8, 3);
      expect(await solidOf(plain), `from ${from}`).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(14_841.6, 2) });
    }

    // A peg at each end of a thin bar, flush with its end face, which has no vertex where it passes the wall
    // (y = −10): there the only vertices are the pegs' inner root corners. No triangle is turned over, at any lean.
    // The profile is the trapezoid from the front edge to the tips' ends, less the gap between the pegs.
    for (const [lean, tip, volume] of [[0, 46, 8905.6], [-12, 46.75, 7718.8], [-26, 47.625, 6334.2]] as const) {
      const ends = withEndPegs(lean);
      expect([ends.positions.length / 3, ends.indices.length / 3], `lean ${lean}`).toEqual([16, 28]);
      expect(boundsOf(ends), `lean ${lean}`).toEqual({ min: [Math.fround(-2.3), -14, -tip], max: [Math.fround(2.3), 10, tip] });
      expect(unpairedEdges(ends), `lean ${lean}`).toEqual([]);
      expect(faceAreas(ends, 2.3).filter((area) => area <= 0), `lean ${lean}`).toEqual([]);
      const atWall = Array.from({ length: 16 }, (_, q) => [...ends.positions.subarray(3 * q, 3 * q + 3)]).filter(([, y]) => y === -10);
      expect(atWall.map(([, , z]) => Math.abs(z ?? NaN)), `lean ${lean}`).toEqual([tip - 12, tip - 12, tip - 12, tip - 12]);
      expect(4.6 * (24 * (2 * tip + lean) - 8 * (tip - 12)), `lean ${lean}`).toBeCloseTo(volume, 6);
      expect(await solidOf(ends), `lean ${lean}`).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(volume, 2) });
    }

    // The slab, a peg box reaching into it and a hook standing on it, three closed shells; one triangle of each of
    // the hook's two L-shaped faces is turned over, and no vertex of the hook is behind the slab's face.
    const hook = withFannedHook();
    expect([hook.positions.length / 3, hook.indices.length / 3]).toEqual([28, 44]);
    expect(boundsOf(hook)).toEqual({ min: [-50, -20, -30], max: [50, 10, 30] });
    expect(unpairedEdges(hook)).toEqual([]);
    expect(faceAreas(hook, 2.3).map((area) => Math.sign(area))).toEqual([1, 1, 1, -1, 1, 1]);
    expect(sum(faceAreas(hook, 2.3))).toBeCloseTo(12 * 10.6 + 12 * 6 + 20 * 4, 3);
    expect(Math.max(...[...hook.positions.subarray(3 * 16)].filter((_, k) => k % 3 === 1))).toBe(-10);
    expect(await solidOf(hook)).toMatchObject({ status: 'NoError', components: 3, volume: expect.closeTo(120_000 + 585.12 + 699.2, 2) });

    // The same surface with more vertices, or cut anew (§8.1): each stays one closed solid of the same volume.
    // A vertex on the inner edge of each folded X face of the long bar, 0.9 of the way from the middle of the front
    // edge to a peg's far tip corner: 1.6 past the wall (y = −10) and 3.63 outside the peg, which ends at z = 77.7.
    const split = [6, -6].reduce((mesh, x) => withVertexOn(mesh, [x, 10, 0], [x, -14, 82.3], 0.9), long);
    expect([split.positions.length / 3, split.indices.length / 3]).toEqual([28, 52]);
    expect([...split.positions.subarray(3 * 26)]).toEqual([6, -11.6, 74.07, -6, -11.6, 74.07].map((x) => Math.fround(x)));
    expect(unpairedEdges(split)).toEqual([]);
    expect(faceAreas(split, 6).filter((area) => area < 0)).toHaveLength(3);
    expect(sum(faceAreas(split, 6))).toBeCloseTo(200 * 20 + 2 * 4.6 * 4, 3);
    expect(await solidOf(split)).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(48_441.6, 2) });
    // Three pegs on the slab, the first flush with its +X face: that face, eight corners with the peg's in its plane,
    // fanned from the peg's tip corner. Two of the fan's six triangles are turned over; the others are untouched.
    const side = await withPegsAt([[47.7, 20], [7.7, 20], [27.7, 0]]);
    const fan = refanned(side, [1, 0, 0], 50, [50, -20, 14]);
    expect([fan.positions, fan.indices.length / 3]).toEqual([side.positions, 60]);
    expect(fan.indices.subarray(0, 3 * 54)).toEqual(side.indices.filter((_, k) => [0, 1, 2].some((j) => side.positions[3 * (side.indices[k - (k % 3) + j] ?? 0)] !== 50)));
    expect([...fan.indices.subarray(3 * 54)].filter((_, k) => k % 3 === 0).map((v) => [...fan.positions.subarray(3 * v, 3 * v + 3)])).toEqual(Array.from({ length: 6 }, () => [50, -20, 14]));
    expect(faceAreas(side, 50).filter((area) => area <= 0)).toEqual([]);
    expect(faceAreas(fan, 50).map((area) => Math.sign(area))).toHaveLength(6);
    expect(faceAreas(fan, 50).filter((area) => area < 0)).toHaveLength(2);
    expect(sum(faceAreas(fan, 50))).toBeCloseTo(60 * 20 + 12 * 10, 3);
    expect(unpairedEdges(fan)).toEqual([]);
    expect(await solidOf(fan)).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(120_000 + 3 * 552, 2) });
    expect(() => refanned(side, [1, 0, 0], 50, [50, 0, 0])).toThrow('no vertex of the face');
    expect(() => refanned(side, [0, -1, 0], 10, [50, -10, 30])).toThrow('more than one outline');
    // Every triangle cut in four: four times the triangles, a vertex more per edge, the fold kept, and on the fan's
    // edge from the tip corner to the slab's corner (50, −10, −30) a vertex 5 past the wall and 22 under the peg.
    for (const [times, vertices] of [[1, 122], [2, 482]] as const) {
      const cut = quartered(fan, times);
      expect([cut.positions.length / 3, cut.indices.length / 3], `in four × ${times}`).toEqual([vertices, 60 * 4 ** times]);
      expect([...cut.positions.subarray(0, 3 * 32)], `in four × ${times}`).toEqual([...fan.positions]);
      expect(unpairedEdges(cut), `in four × ${times}`).toEqual([]);
      expect(faceAreas(cut, 50).filter((area) => area < 0), `in four × ${times}`).toHaveLength(2 * 4 ** times);
      expect(sum(faceAreas(cut, 50)), `in four × ${times}`).toBeCloseTo(60 * 20 + 12 * 10, 3);
      expect(Array.from({ length: vertices }, (_, v) => [...cut.positions.subarray(3 * v, 3 * v + 3)]), `in four × ${times}`).toContainEqual([50, -15, -8]);
      expect(await solidOf(cut), `in four × ${times}`).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(120_000 + 3 * 552, 2) });
    }
    expect(quartered(fan, 0)).toBe(fan);

    // Box shells: 8 vertices and 12 triangles a box, each closed and outward, in the order given; a turn is about Y.
    const two = shells([[[-50, -10, -30], [50, 10, 30]], pegBox(20, 0, { turnDeg: 90 })]);
    expect([two.positions.length / 3, two.indices.length / 3]).toEqual([16, 24]);
    expect(unpairedEdges(two)).toEqual([]);
    expect(boundsOf({ positions: two.positions.subarray(0, 24), indices: two.indices })).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
    // The peg 4.6 × 12 turned a quarter: 12 along X, 4.6 along Z, from 0.6 inside the wall to 10 past it.
    const turned = boundsOf({ positions: two.positions.subarray(24), indices: two.indices });
    for (const k of [0, 1, 2]) {
      expect(turned.min[k]).toBeCloseTo([14, -20, -2.3][k] ?? NaN, 4);
      expect(turned.max[k]).toBeCloseTo([26, -9.4, 2.3][k] ?? NaN, 4);
    }
    expect(await solidOf(two)).toMatchObject({ status: 'NoError', components: 2, volume: expect.closeTo(120_000 + 4.6 * 12 * 10.6, 2) });

    // pegField: the plate, then a peg a lattice site; up to 50 in one row, the next row 20 up and 20 along.
    const row = pegField(4);
    expect(row.indices.length / 3).toBe(12 + 4 * 12);
    expect(boundsOf(row)).toEqual({ min: [-20, -20, -20], max: [140, 10, 20] });
    expect(unpairedEdges(row)).toEqual([]);
    const rows = pegField(51);
    expect(rows.indices.length / 3).toBe(12 + 51 * 12);
    expect(boundsOf(rows)).toEqual({ min: [-20, -20, -20], max: [2000, 10, 40] });
    const last = boundsOf({ positions: rows.positions.subarray(rows.positions.length - 24), indices: rows.indices });
    for (const k of [0, 1, 2]) {
      expect(last.min[k]).toBeCloseTo([20 - 2.3, -20, 20 - 6][k] ?? NaN, 4);
      expect(last.max[k]).toBeCloseTo([20 + 2.3, -9.4, 20 + 6][k] ?? NaN, 4);
    }
  });

  it('withOldHooksRough: a wall flat only to tolerance, made without manifold-3d', async () => {
    const mesh = withOldHooksRough();
    const { positions: P, indices: I } = mesh;
    // The wall: the triangles whose vertices all lie within 0.03 of y = −10.
    const sum = [0, 0, 0];
    let [worst, highest, lowest, wall] = [0, -Infinity, Infinity, 0];
    const moved = new Set<number>();
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => [...P.subarray(3 * (I[t + j] ?? 0), 3 * (I[t + j] ?? 0) + 3)]) as [number[], number[], number[]];
      if (![a, b, c].every((v) => Math.abs((v[1] ?? 0) + 10) < 0.031)) continue;
      const [u, v] = [b.map((x, k) => x - (a[k] ?? 0)), c.map((x, k) => x - (a[k] ?? 0))];
      const n = [0, 1, 2].map((k) => ((u[(k + 1) % 3] ?? 0) * (v[(k + 2) % 3] ?? 0) - (u[(k + 2) % 3] ?? 0) * (v[(k + 1) % 3] ?? 0)) / 2);
      n.forEach((x, k) => (sum[k] = (sum[k] ?? 0) + x));
      worst = Math.max(worst, (Math.acos(-(n[1] ?? 0) / Math.hypot(...n)) * 180) / Math.PI);
      for (const p of [a, b, c]) {
        highest = Math.max(highest, -(p[1] ?? 0));
        lowest = Math.min(lowest, -(p[1] ?? 0));
        moved.add(p[1] ?? 0);
      }
      wall++;
    }
    expect(wall).toBe(136);
    // Every wall triangle within 0.7° of −Y (the plan's bound; 0.51° as built), no two vertices of it level.
    expect(worst).toBeLessThan(0.7);
    expect(worst).toBeCloseTo(0.5095, 3);
    expect([...moved].sort()).toEqual([Math.fround(-10.03), Math.fround(-9.97)].sort());
    expect(highest).toBeCloseTo(10.03, 5);
    expect(lowest).toBeCloseTo(9.97, 5);
    // The wall's mean normal is −Y: 5816 mm² of it, nothing sideways.
    expect(sum[0]).toBeCloseTo(0, 4);
    expect(sum[2]).toBeCloseTo(0, 4);
    expect(-(sum[1] ?? 0)).toBeCloseTo(5816, 3);
    // The connectors' roots: the left peg and tab on the wall's highest vertices, the right ones on a low spot.
    const rootYs = (side: number): number[] => {
      const ys = new Set<number>();
      for (let q = 0; q < P.length; q += 3) {
        const [x, y, z] = [P[q] ?? 0, P[q + 1] ?? 0, P[q + 2] ?? 0];
        if (Math.abs(Math.abs(x - side * 40) - 2.3) < 1e-4 && [14, 26, -24, -16].includes(z) && Math.abs(y + 10) < 0.031) ys.add(y);
      }
      return [...ys];
    };
    expect(rootYs(-1)).toEqual([Math.fround(-10.03)]);
    expect(rootYs(1)).toEqual([Math.fround(-9.97)]);
  });

  it('gen.ts builds the old connectors itself: it imports nothing of src/systems', () => {
    const source = readFileSync(new URL('../fixtures/gen.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^(?:import|export)\b[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1] ?? '');
    expect(imports.length).toBeGreaterThan(2);
    expect(imports.filter((from) => from.includes('/systems'))).toEqual([]);
  });

  it('the orientation zoo: 19 parts and 6 held out, each one closed solid', async () => {
    const parts = [...(await zooParts()), ...(await holdOutParts())];
    expect(parts).toHaveLength(25);
    expect(new Set(parts.map((p) => p.name)).size).toBe(25);
    for (const { name, mesh } of parts) {
      expect(unpairedEdges(mesh), name).toEqual([]);
      expect(await solidOf(mesh), name).toMatchObject({ status: 'NoError', components: 1 });
    }
  });

  // soup removes binOnPlate's triangles 20 and 43: a change of manifold-3d's triangle order fails here.
  it('has the two 81 mm² rim triangles soup removes at 20 and 43, at any rotation', async () => {
    const corners = ({ positions, indices }: TriMesh, t: number): number[][] =>
      [...indices.subarray(3 * t, 3 * t + 3)].map((v) => [...positions.subarray(3 * v, 3 * v + 3)]);
    const mesh = await binOnPlate();
    expect(corners(mesh, 20)).toEqual([[-37, 3, 20], [-37, 57, 20], [-40, 60, 20]]);
    expect(corners(mesh, 43)).toEqual([[37, 3, 20], [40, 60, 20], [37, 57, 20]]);
    const rotated = await binOnPlate([17, 29, 41]);
    for (const t of [20, 43]) {
      const [a = [], b = [], c = []] = corners(rotated, t);
      const u = b.map((x, k) => x - (a[k] ?? 0));
      const v = c.map((x, k) => x - (a[k] ?? 0));
      const cross = [0, 1, 2].map((k) => (u[(k + 1) % 3] ?? 0) * (v[(k + 2) % 3] ?? 0) - (u[(k + 2) % 3] ?? 0) * (v[(k + 1) % 3] ?? 0));
      expect(Math.hypot(...cross) / 2).toBeCloseTo(81, 3);
    }
  });

  it('builds inches as slab divided by 25.4, to float32', async () => {
    const [mm, inch] = [await slab(), await inches()];
    expect([...inch.positions]).toEqual([...mm.positions].map((x) => Math.fround(x / 25.4)));
    expect(inch.indices).toEqual(mm.indices);
  });

  it('builds soup from 52 triangles as a soup, and open from 10', async () => {
    const broken = await soup();
    expect([broken.indices.length / 3, broken.positions.length / 3]).toEqual([52, 156]);
    expect((await open()).indices.length / 3).toBe(10);
  });

  it.each([704, 706, 10_002])('bigMesh(%i) is binOnPlate refined to exactly that many triangles, closed', async (n) => {
    const mesh = await bigMesh(n);
    expect(mesh.indices.length / 3).toBe(n);
    expect(boundsOf(mesh)).toEqual(boundsOf(await binOnPlate()));
    expect(unpairedEdges(mesh)).toEqual([]);
  });

  it('stlTurned: a binary STL’s bytes turned are the turned mesh’s bytes', async () => {
    const part = await slab();
    const bytes = binaryStl(part);
    expect(bytes).toHaveLength(84 + 50 * 12);
    // The identity returns equal bytes, in a new array.
    const same = stlTurned(bytes, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    expect(same).not.toBe(bytes);
    expect(Buffer.from(same).equals(Buffer.from(bytes))).toBe(true);
    // Each file pose: the same unwelded triangles in the same order, float32, normals 0 0 0.
    for (const { name, R } of POSES) {
      expect(Buffer.from(stlTurned(bytes, R)).equals(Buffer.from(binaryStl(posed(part, R, [0, 0, 0])))), name).toBe(true);
    }
    expect(Buffer.from(stlTurned(bytes, POSES[3]?.R ?? [])).equals(Buffer.from(bytes))).toBe(false);
    // A quarter turn about Y, four times: the bytes it began with.
    const quarter = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]];
    let round = bytes;
    for (let k = 0; k < 4; k++) round = stlTurned(round, quarter);
    expect(Buffer.from(round).equals(Buffer.from(bytes))).toBe(true);
    // The normals turn with the vertices: `binaryStl` writes them 0 0 0, so two are set here.
    const withNormals = bytes.slice();
    const view = new DataView(withNormals.buffer);
    view.setFloat32(84 + 8, 1, true);
    view.setFloat32(84 + 50 * 11, 1, true);
    const out = new DataView(stlTurned(withNormals, quarter).buffer);
    const normalOf = (t: number): number[] => [0, 4, 8].map((k) => out.getFloat32(84 + 50 * t + k, true) + 0);
    expect(normalOf(0)).toEqual([1, 0, 0]);
    expect(normalOf(11)).toEqual([0, 0, -1]);
    expect(normalOf(5)).toEqual([0, 0, 0]);
  });

  it('writes big(n) as a binary STL of 84 + 50n bytes that loads as one solid body', async () => {
    const bytes = await big(10_002);
    expect(bytes.byteLength).toBe(84 + 50 * 10_002);
    expect(new DataView(bytes.buffer).getUint32(80, true)).toBe(10_002);
    const ctx = { check: () => {}, progress: () => {}, yield: async () => {} };
    const model = await createSession().load({ file: bytes.slice().buffer, name: 'big.stl' }, ctx);
    expect(model.mesh.indices.length / 3).toBe(10_002);
    expect(model.mesh.positions.length / 3).toBe(5_003);
    expect(model.bodies.map((b) => b.solid)).toEqual([true]);
    expect(model.volume).toBeCloseTo(125_868, 3);
    expect(model.report).toEqual({ welded: 25_003, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped: 0 });
  });

  it('bigWithPegs(n): big(n − 48) and four pegs on the plate’s back, exactly n triangles, a list of four surfaces', async () => {
    const bytes = await bigWithPegs(752);
    expect(bytes.byteLength).toBe(84 + 50 * 752);
    expect(new DataView(bytes.buffer).getUint32(80, true)).toBe(752);
    const ctx = { check: () => {}, progress: () => {}, yield: async () => {} };
    const session = createSession();
    const model = await session.load({ file: bytes.slice().buffer, name: 'pegs.stl' }, ctx);
    expect(model.mesh.indices.length / 3).toBe(752);
    expect(model.bodies.map((b) => [b.solid, b.triCount])).toEqual([[true, 752]]);
    expect(model.bbox).toEqual({ min: [-60, -14, -60], max: [60, 60, 60] });
    // Four surfaces at this size: the hooked back and the bin's own steps (surface.test's binWithPegs). The list is a
    // heuristic, and on this coarse grid the bin's bottom, with the plate's edge past it, comes before the back.
    const listed = await session.surfaces({}, ctx);
    expect(listed.map((r) => [r.plane.n, r.plane.d])).toEqual([[[0, 0, -1], 50], [[0, -1, 0], 4], [[-1, 0, 0], 40], [[1, 0, 0], 40]]);
    const previews = [];
    for (const { plane } of listed) previews.push(await session.removal({ plane }, ctx));
    expect(previews.map((p) => [p.pieces, p.blocked])).toEqual([[1, null], [4, null], [1, null], [1, null]]);
    expect(previews[1]?.depth).toBeCloseTo(10, 5);
  });

  it('withOldHooksAndOpen: the hooked slab and, clear of its wall, a body with gaps', async () => {
    const { mesh, bodies } = await withOldHooksAndOpen();
    expect(bodies).toEqual([{ name: 'Slab', triStart: 0, triCount: 76 }, { name: 'Open', triStart: 76, triCount: 10 }]);
    expect(mesh.indices.subarray(0, 3 * 76)).toEqual((await withOldHooks()).indices);
    const zs = [...mesh.indices.subarray(3 * 76)].map((v) => mesh.positions[3 * v + 2] ?? NaN);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([70, 130]);
    // Nothing of the open body stands past the slab's wall (y = −10).
    const ys = [...mesh.indices.subarray(3 * 76)].map((v) => mesh.positions[3 * v + 1] ?? NaN);
    expect(Math.min(...ys)).toBe(-10);
  });

  it('the hand-made hooks and the parts they stand on (R1b3; §8.1, §6.6, §11.1)', async () => {
    // One hook, an L seen along X: a stem 4.6 × 6 reaching 10 past the wall y = −10, and at its tip a lip 4 thick
    // hanging 8 below the stem. 12 vertices, 20 triangles, closed, wound outward.
    const hook = lippedHook({ x0: -2.3, x1: 2.3, z0: 10, stem: 6 });
    expect([hook.positions.length / 3, hook.indices.length / 3]).toEqual([12, 20]);
    expect(unpairedEdges(hook)).toEqual([]);
    const hookBounds = boundsOf(hook);
    for (const k of [0, 1, 2]) {
      expect(hookBounds.min[k]).toBeCloseTo([-2.3, -20, 2][k] ?? NaN, 4);
      expect(hookBounds.max[k]).toBeCloseTo([2.3, -10, 16][k] ?? NaN, 4);
    }
    expect(await solidOf(hook)).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(4.6 * (6 * 10 + 8 * 4), 2) });
    // With `rise` it is the same hook with its lip standing 8 above the stem: as many vertices and triangles, closed,
    // and the same volume, so wound outward too.
    const risen = lippedHook({ x0: -2.3, x1: 2.3, z0: 10, stem: 6, rise: true });
    expect([risen.positions.length / 3, risen.indices.length / 3]).toEqual([12, 20]);
    expect(unpairedEdges(risen)).toEqual([]);
    const risenBounds = boundsOf(risen);
    for (const k of [0, 1, 2]) {
      expect(risenBounds.min[k]).toBeCloseTo([-2.3, -20, 10][k] ?? NaN, 4);
      expect(risenBounds.max[k]).toBeCloseTo([2.3, -10, 24][k] ?? NaN, 4);
    }
    expect(await solidOf(risen)).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(4.6 * (6 * 10 + 8 * 4), 2) });
    // Cut in four `fine` times it is the same solid: 20 · 4^fine triangles.
    const fine = withLippedHooks([{ x0: -2.3, x1: 2.3, z0: 10, stem: 6 }], 2);
    expect(fine.indices.length / 3).toBe(12 + 20 * 16);
    expect(unpairedEdges(fine)).toEqual([]);

    // Each part: its plate as a shell of 12 triangles, then 20 a hook; every shell closed.
    const parts: [name: string, mesh: TriMesh, triangles: number, min: number[], max: number[]][] = [
      ['hooksOnTheBound', hooksOnTheBound(), 12 + 2 * 20, [-50, -20, -30], [50, 10, 30]],
      ['hooksShortStem', hooksShortStem(), 12 + 2 * 20, [-50, -20, -30], [50, 10, 30]],
      ['hooksSlotWide', hooksSlotWide(), 12 + 2 * 20, [-50, -20, -30], [50, 10, 30]],
      ['hooksMeasuredWidths', hooksMeasuredWidths(), 12 + 3 * 20, [-50, -20, -30], [50, 10, 30]],
      ['hooksDoubled', hooksDoubled(), 12 + 4 * 20, [-50, -20, -30], [50, 10, 30]],
      ['hooksFine(5, 1)', hooksFine(5, 1), 12 + 5 * 80, [-20, -20, -20], [180, 10, 50]],
      // The three parts of §6.6: a shelf hooked on its 100 × 40 wall, a bar hooked on its 100 × 12 wall, and a plate
      // with a peg (a shell of its own, 12 triangles) on the middle of its front.
      ['hooksOnSmallSide', hooksOnSmallSide(), 12 + 2 * 20, [-50, -20, -20], [50, 70, 20]],
      ['hooksOnThinSide', hooksOnThinSide(), 12 + 2 * 20, [-50, -20, -6], [50, 70, 6]],
      ['hooksNoSeat', hooksNoSeat(), 12 + 2 * 20 + 12, [-50, -20, -30], [50, 25, 30]],
      // Lips that point opposite ways on the slab, and the shelf with both lips standing above their stems.
      ['hooksOpposed', hooksOpposed(), 12 + 2 * 20, [-50, -20, -30], [50, 10, 30]],
      ['hooksRisen', hooksRisen(), 12 + 2 * 20, [-50, -20, -20], [50, 70, 20]],
      ['withRidge', withRidge(), 12 + 8, [-50, -16, -30], [50, 10, 30]],
      // Hooks by themselves (§8.1 step 7b): one, two 33 apart, none (the bare slab), two with the second turned, and
      // a look-alike's row of three prongs reaching 15.
      ['hookAlone', hookAlone(), 12 + 20, [-50, -20, -30], [50, 10, 30]],
      ['hooksApart, two', hooksApart([-16.5, 16.5]), 12 + 2 * 20, [-50, -20, -30], [50, 10, 30]],
      ['hooksApart, none', hooksApart([]), 12, [-50, -10, -30], [50, 10, 30]],
      ['hooksTurned(10)', hooksTurned(10), 12 + 2 * 20, [-50, -20, -30], [50, 10, 30]],
      ['prongRow', prongRow(), 12 + 3 * 20, [-50, -25, -30], [50, 10, 30]],
      // R1f3a: skadify's own hook and tab drawn by hand, and two plain pieces with no hook.
      ['hookAndRib', hookAndRib(), 12 + 20 + 12, [-50, -19.8, -30], [50, 10, 30]],
      ['ribsAt, two', ribsAt([[-20, 3], [20, 3, 4.1]]), 12 + 2 * 12, [-50, -20, -30], [50, 10, 30]],
      // Two feet and the bar behind them, a hook on each foot; and the rough slab (186 triangles) with a hook on its
      // rough wall and two pegs on its +X face.
      ['hooksOnTwoFeet', hooksOnTwoFeet(), 3 * 12 + 2 * 20, [-50, -20, -30], [50, 20, 30]],
      ['hookOnRoughWall', hookOnRoughWall(), 186 + 20 + 2 * 12, [-50, -20, -30], [60, 10, 30]],
    ];
    for (const [name, mesh, triangles, min, max] of parts) {
      expect(mesh.indices.length / 3, name).toBe(triangles);
      expect(unpairedEdges(mesh), name).toEqual([]);
      const bounds = boundsOf(mesh);
      for (const k of [0, 1, 2]) {
        expect(bounds.min[k], name).toBeCloseTo(min[k] ?? NaN, 4);
        expect(bounds.max[k], name).toBeCloseTo(max[k] ?? NaN, 4);
      }
    }
    // hooksOnTheBound: 4.2 wide as drawn, under it as float32 stores the two faces.
    const bound = hooksOnTheBound();
    const xs = [...new Set([...bound.positions.subarray(3 * 8, 3 * 20)].filter((_, i) => i % 3 === 0))].sort((a, b) => a - b);
    expect(xs).toHaveLength(2);
    expect((xs[1] ?? NaN) - (xs[0] ?? NaN)).toBeLessThan(4.2);
    expect(4.2 - ((xs[1] ?? NaN) - (xs[0] ?? NaN))).toBeLessThan(1e-5);
    // withRidge: every triangle of the ridge has a vertex behind the wall, so nothing stands wholly beyond it.
    const ridge = withRidge();
    for (let t = 12; t < 20; t++) {
      const ys = [0, 1, 2].map((j) => ridge.positions[3 * (ridge.indices[3 * t + j] ?? 0) + 1] ?? NaN);
      expect(Math.max(...ys)).toBe(-5);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(-16);
    }

    // The leaning pins and bars are one solid each, by manifold.
    expect(await solidOf(await withLeaningPins([[-20, 0], [20, 0]], 4.6, 30))).toMatchObject({ status: 'NoError', components: 1 });
    expect(await solidOf(await withLeaningBars([[-20, 0], [20, 0]], 5, 5, 30))).toMatchObject({ status: 'NoError', components: 1 });
    // The headed tabs too: `slab`, and per tab a stem 5 × 6 reaching 10 with a head 3 thick standing 2 over each end
    // of it (a T seen along X), or 4 over one end and none over the other (an L).
    for (const [over, under, z0, z1] of [[2, 2, -5, 5], [4, 0, -3, 7]] as const) {
      const tabs = await withHeadedTabs([[-20, 0], [20, 0]], { over, under });
      expect(await solidOf(tabs)).toMatchObject({ status: 'NoError', components: 1, volume: expect.closeTo(120_000 + 2 * 5 * (6 * 10 + (over + under) * 3), 1) });
      const past = [...tabs.positions].flatMap((y, i) => (i % 3 === 1 && y < -10.5 ? [tabs.positions[i + 1] ?? NaN] : []));
      expect([Math.min(...past), Math.max(...past), boundsOf(tabs).min[1]].map((x) => Math.round(1e4 * (x ?? NaN)) / 1e4)).toEqual([z0, z1, -20]);
    }
    // The faceted back with its ball: 94 972 triangles at the default, every shell closed.
    const faceted = facetedWithBall();
    expect(faceted.indices.length / 3).toBe(94_972);
    expect(unpairedEdges(faceted)).toEqual([]);
  });

  it.each([702, 703, 705, 704.5])('refuses bigMesh(%s)', async (n) => {
    await expect(bigMesh(n)).rejects.toThrow('bigMesh: n must be even and at least 704');
  });
});
