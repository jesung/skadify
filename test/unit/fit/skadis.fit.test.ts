// Virtual fit tests for the Skadis hook (DESIGN §11.2): manifold pieces with their goldens, swept install paths at
// boardT 4.8, 5.0 and 5.25, the raised seat, retention, every range corner constrained and still installing, and a
// wall rearSpace behind the board swept at each board × printMargin 0 / 0.1 / 0.2 / 0.4 × slot width 4.8 / 5.0 / 5.3,
// and the thickness a user can set (L4c1): built for its own board at 3.0 to 8.0, single pieces and the plates.
import type { Manifold } from 'manifold-3d';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { manifold } from '../../../src/geom/manifoldBridge';
import { SUPPORT_MARGIN } from '../../../src/geom/tolerances';
import { effectiveParams, GLOBAL_PARAMS } from '../../../src/systems/registry';
import { corePins, HOOK, HOOK_PARAMS, hookProfile, seat, SKADIS, SKADIS_PARAMS } from '../../../src/systems/skadis';
import type { InstallPose, ManifoldApi, ParamDef, Params, Role, SiteCtx } from '../../../src/systems/types';
import { CLEAN, interference, posed, RETAINED, skadisBoard, sweep } from './board';

let m: ManifoldApi;
const boards = new Map<string, Manifold>();

beforeAll(async () => {
  m = await manifold();
});
afterAll(() => {
  for (const b of boards.values()) b.delete();
});

const SITE: SiteCtx = {
  sW: [0, 0],
  edgeDist: { down: 0, up: 0, left: 0, right: 0 },
  silhouetteDist: { down: 0, up: 0, left: 0, right: 0 },
  thickness: () => Number.NaN,
  standoff: 0,
};

const paramsOf = (overrides: Params): Params => effectiveParams(SKADIS, HOOK, overrides).params;

function boardFor(q: Params): Manifold {
  const o = { boardT: q.boardT ?? 5, slotW: q.slotW ?? 5, slotH: q.slotH ?? 15 };
  const key = `${o.boardT},${o.slotW},${o.slotH}`;
  let b = boards.get(key);
  if (!b) boards.set(key, (b = skadisBoard(m, o)));
  return b;
}

function piece(q: Params, role: Role): Manifold {
  const solid = HOOK.build(m, q, role, 'fused', SITE).add;
  if (!solid) throw new Error('no solid');
  return solid;
}

function withPieces<T>(q: Params, run: (hook: Manifold, tab: Manifold) => T): T {
  const hook = piece(q, 'primary');
  const tab = piece(q, 'secondary');
  try {
    return run(hook, tab);
  } finally {
    hook.delete();
    tab.delete();
  }
}

const BOARDS = [4.8, 5.0, 5.25];
/** D13: built for each board, and built at the default 5.0 on each board. */
const MATRIX = [...BOARDS.map((b) => ({ build: b, board: b })), ...BOARDS.map((b) => ({ build: 5.0, board: b }))];

describe('Skadis hook, virtual fit (§7.2.1, §11.2)', () => {
  it('hook and tab at defaults: manifold, one component, genus 0 but the hook\'s six closed core voids, bbox and volume goldens', () => {
    const q = paramsOf({});
    withPieces(q, (hook, tab) => {
      // Hook: 4.6 · (neck 5.9 · 6.3 + lip 4.5 · 11.3 − top-rear chamfer 2²/2 − bottom-rear 0.5 · 1.0/2) = 4.6 · 85.77
      // = 394.542, less the 0.5 edge chamfers: the removed width 2 · max(0, z − zT + 0.5, y − yR + 0.5) over the
      // profile is 2 · (8.9 · 0.5²/2 − 0.5³/3) = 2.141667 on the top edges (the profile reaches yR − 2 + 0.5 − u at
      // depth u below zT, from −0.6) and 2 · (9.8 · 0.5²/2 − 0.5³) = 2.2 on the back edges (height 9.8 − 3v at v past
      // the band's inner edge, y = yR − 0.5): 390.200333 (398.777333 at the 4.7 width; 340.631333 at 4.7 and lipT 3.4).
      // Less the hollow core (owner decision 24): six 16-gon pins of 0.3, 8 · 0.15² · sin(π/8) = 0.068883 mm³ per mm,
      // two each 9.3, 9.3 and 8.35 long: 3.712795, so 386.487538. The tab: 4.6 · 28.58 = 131.468. Each closed void counts −1 in the genus.
      for (const [solid, box, volume, genus] of [
        [hook, [[-2.3, -0.6, -10.9798], [2.3, 9.8, 0.3202]], 386.487538, -6],
        [tab, [[-2.3, -0.6, -5.4798], [2.3, 4.5, 0.3202]], 131.468, 0],
      ] as const) {
        expect(solid.status()).toBe('NoError');
        const parts = solid.decompose();
        expect(parts).toHaveLength(1);
        for (const part of parts) part.delete();
        expect(solid.genus()).toBe(genus);
        const { min, max } = solid.boundingBox();
        min.forEach((v, k) => expect(v).toBeCloseTo(box[0][k] ?? NaN, 3));
        max.forEach((v, k) => expect(v).toBeCloseTo(box[1][k] ?? NaN, 3));
        expect(solid.volume()).toBeCloseTo(volume, 3);
      }
    });
  });

  it('the hollow core (owner decision 24) is the pins only, fully inside: the outer surface and the tab do not change', () => {
    const cases: Params[] = [{}, { lipT: 5, lipChamfer: 2, coreHole: 0.6 }, { lipT: 3, coreHole: 0.05, clearW: 0.4, fitXy: 0.2 }];
    for (const over of cases) {
      const q = paramsOf(over);
      const label = JSON.stringify(over);
      const pins = corePins(q);
      expect(pins.length, label).toBeGreaterThanOrEqual(2);
      withPieces(q, (hook, tab) => {
        withPieces({ ...q, coreHole: 0 }, (solid, tab0) => {
          // Each pin is a 16-gon of radius r, 8 r² sin(π/8) per mm; all of it was material: the solid less the hook is
          // exactly the pins, and the hook joined with the pins is the solid again.
          const pinVolume = pins.reduce((sum, p) => sum + 8 * p.r ** 2 * Math.sin(Math.PI / 8) * (p.z1 - p.z0), 0);
          const gone = solid.subtract(hook);
          expect(gone.volume(), label).toBeCloseTo(pinVolume, 6);
          expect(solid.volume() - hook.volume(), label).toBeCloseTo(pinVolume, 6);
          const parts = gone.decompose();
          expect(parts.length, label).toBe(pins.length);
          for (const p of [...parts, gone]) p.delete();
          expect(solid.genus(), label).toBe(0);
          expect(hook.genus(), label).toBe(-pins.length);
          const a = hook.boundingBox();
          const b = solid.boundingBox();
          expect([...a.min, ...a.max], label).toEqual([...b.min, ...b.max]);
          expect(tab.volume(), label).toBe(tab0.volume());
        });
      });
    }
  });

  it('the edge chamfers take connector material only: the bearing faces and the bed strip stay whole', () => {
    const q = paramsOf({});
    const { w, zSeat, G, zT } = seat(q);
    const zB = zSeat - (q.drop ?? NaN);
    const yR = G + (q.lipT ?? NaN);
    const t = 0.01;
    // Volume of the hook in a box t thick against a face, over its full width: w · span · t when the face is whole.
    const slab = (hook: Manifold, y0: number, y1: number, z0: number, z1: number): number => {
      const box = m.Manifold.cube([w + 2, y1 - y0, z1 - z0]).translate([-w / 2 - 1, y0, z0]);
      const cut = hook.intersect(box);
      const v = cut.volume();
      box.delete();
      cut.delete();
      return v;
    };
    withPieces(q, (hook) => {
      // The neck's underside (y 0 … G at zSeat), the lip's front face (z zB … zSeat at G).
      expect(slab(hook, 0, G, zSeat, zSeat + t)).toBeCloseTo(w * G * t, 9);
      expect(slab(hook, G, G + t, zB, zSeat)).toBeCloseTo(w * (zSeat - zB) * t, 9);
      // The bed strip of a hook printed standing: the lip's bottom face up to the bottom chamfer, G … yR − lipChamfer,
      // full width: the back-edge chamfer starts at yR − 0.5, where the bottom chamfer does. (4.5 − 0.5) · 4.6 = 18.4.
      expect(yR - (q.lipChamfer ?? NaN)).toBeCloseTo(yR - 0.5, 12);
      expect(slab(hook, G, yR - (q.lipChamfer ?? NaN), zB, zB + t) / t).toBeCloseTo(18.4, 6);
      // And the top band is chamfered: the width is w − 1 at zT and w − 1 + 2t at zT − t, so w − 1 + t on average.
      expect(slab(hook, 0, G, zT - t, zT) / (G * t)).toBeCloseTo(w - 1 + t, 9);
    });
  });

  it.each(MATRIX)('built for boardT $build, on a $board board: the swept install path is clean', ({ build, board }) => {
    const q = paramsOf({ boardT: build });
    withPieces(q, (hook, tab) => {
      const result = sweep([hook, tab], boardFor({ ...q, boardT: board }), HOOK.install(q));
      expect(result.worst, JSON.stringify(result)).toBeLessThan(CLEAN);
    });
  });

  it.each(MATRIX)('built for boardT $build, on a $board board: seated + 0.02 is clean, pulled 1 mm out the hook holds', ({ build, board }) => {
    const q = paramsOf({ boardT: build });
    const plate = boardFor({ ...q, boardT: board });
    withPieces(q, (hook, tab) => {
      for (const solid of [hook, tab]) {
        const raised = posed(solid, { dy: 0, dz: 0.02, tiltDeg: 0, pivot: [0, 0] });
        expect(interference(raised, plate)).toBeLessThan(CLEAN);
        raised.delete();
      }
      const pulled = posed(hook, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] });
      expect(interference(pulled, plate)).toBeGreaterThan(RETAINED);
      pulled.delete();
    });
  });

  // §6.12: made narrower for supports on their sides (SUPPORT_MARGIN 0.4, owner decision 32) and by the supported
  // coupons (0.1 and 0.2, E and F).
  const NARROWED = [0.1, 0.2, SUPPORT_MARGIN].flatMap((printMargin) => BOARDS.map((board) => ({ printMargin, board })));

  it.each(NARROWED)('$printMargin mm narrower, on a $board board: installs clean, seated + 0.02 and at its own lower seat clean, holds', ({ printMargin, board }) => {
    const q: Params = { ...paramsOf({ boardT: board }), printMargin };
    const plate = boardFor(q);
    // A narrower hook that comes out that narrow rests lower in the slot's round end: zSeat at its own width.
    const own = seat({ ...q, clearW: (q.clearW ?? NaN) + printMargin / 2 }).zSeat - seat(q).zSeat;
    expect(own).toBeLessThan(0);
    withPieces(q, (hook, tab) => {
      expect(hook.boundingBox().max[0] - hook.boundingBox().min[0]).toBeCloseTo(4.6 - printMargin, 9);
      const result = sweep([hook, tab], plate, HOOK.install(q));
      expect(result.worst, JSON.stringify(result)).toBeLessThan(CLEAN);
      for (const dz of [0.02, own + 0.02]) {
        for (const solid of [hook, tab]) {
          const raised = posed(solid, { dy: 0, dz, tiltDeg: 0, pivot: [0, 0] });
          expect(interference(raised, plate), `dz ${dz}`).toBeLessThan(CLEAN);
          raised.delete();
        }
      }
      const pulled = posed(hook, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] });
      expect(interference(pulled, plate)).toBeGreaterThan(RETAINED);
      pulled.delete();
    });
  });

  // Owner decision 23 (2026-12-17, lipT 4.5): the lip needs clearT + lipT behind the board. A wall at boardT +
  // rearSpace (the room the app assumes; its real value is unmeasured, evidence 'd') stands behind the modelled
  // board, so a lip that collides behind the board fails here. Built at each board, each print margin and each slot
  // width of the range: the swept install (the lifted pose included), seated + 0.02, held pulled 1 mm out.
  const WALLED = BOARDS.flatMap((boardT) => [0, 0.1, 0.2, SUPPORT_MARGIN].flatMap((printMargin) => [4.8, 5.0, 5.3].map((slotW) => ({ boardT, printMargin, slotW }))));
  const withWall = <T>(q: Params, run: (plate: Manifold) => T): T => {
    const wall = m.Manifold.cube([40, 5, 40]).translate([-20, (q.boardT ?? NaN) + (q.rearSpace ?? NaN), -20]);
    const plate = m.Manifold.union([boardFor(q), wall]);
    wall.delete();
    try {
      return run(plate);
    } finally {
      plate.delete();
    }
  };

  it.each(WALLED)('boardT $boardT, $printMargin mm narrower, slot $slotW, a wall rearSpace behind: installs clean, seats, holds', ({ boardT, printMargin, slotW }) => {
    const q: Params = { ...paramsOf({ boardT, slotW }), printMargin };
    expect(q.lipT).toBe(4.5);
    // The lip's rear face to the wall: rearSpace − clearT − lipT, 6.0 − 0.3 − 4.5 = 1.2 at every board.
    expect((q.boardT ?? NaN) + (q.rearSpace ?? NaN) - HOOK.rearDepth(q)).toBeCloseTo(1.2, 9);
    withWall(q, (plate) =>
      withPieces(q, (hook, tab) => {
        const result = sweep([hook, tab], plate, HOOK.install(q), 20);
        expect(result.worst, JSON.stringify(result)).toBeLessThan(CLEAN);
        for (const solid of [hook, tab]) {
          const raised = posed(solid, { dy: 0, dz: 0.02, tiltDeg: 0, pivot: [0, 0] });
          expect(interference(raised, plate)).toBeLessThan(CLEAN);
          raised.delete();
        }
        const pulled = posed(hook, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] });
        expect(interference(pulled, plate)).toBeGreaterThan(RETAINED);
        pulled.delete();
      }),
    );
  }, 60_000);

  // L4c1: the thickness the user can set, 3.0 to 8.0, each hook built for its own board (the app sends the value the
  // user measured), with the same wall behind. BOARDS above covers 4.8 to 5.25. L4c2: a typed value is built exactly,
  // so values off the slider's 0.05 step are here too, and every 0.25 mm of the range.
  const SET = [...Array.from({ length: 21 }, (_, i) => 3 + i * 0.25), 4.82, 4.83, 5.23, 6.01, 7.83, 7.99];

  it.each(SET)('built for a %s mm board the user set, a wall rearSpace behind: manifold, installs clean, seats, holds', (boardT) => {
    const { params: q, clamped } = effectiveParams(SKADIS, HOOK, { boardT });
    expect(clamped).toEqual([]);
    expect(q.boardT).toBe(boardT);
    expect(boardT + (q.rearSpace ?? NaN) - HOOK.rearDepth(q)).toBeCloseTo(1.2, 9);
    withWall(q, (plate) =>
      withPieces(q, (hook, tab) => {
        expect(hook.status()).toBe('NoError');
        expect(tab.status()).toBe('NoError');
        expect(hook.genus()).toBe(-corePins(q).length);
        // The lip stands clearT behind this board: the hook's depth follows the thickness.
        expect(hook.boundingBox().max[1]).toBeCloseTo(boardT + (q.clearT ?? NaN) + (q.lipT ?? NaN), 6);
        const result = sweep([hook, tab], plate, HOOK.install(q), 20);
        expect(result.worst, JSON.stringify(result)).toBeLessThan(CLEAN);
        for (const solid of [hook, tab]) {
          const raised = posed(solid, { dy: 0, dz: 0.02, tiltDeg: 0, pivot: [0, 0] });
          expect(interference(raised, plate)).toBeLessThan(CLEAN);
          raised.delete();
        }
        const pulled = posed(hook, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] });
        expect(interference(pulled, plate)).toBeGreaterThan(RETAINED);
        pulled.delete();
      }),
    );
  }, 60_000);

  // The "printed sideways with supports" button (owner decision 85) builds SUPPORT_MARGIN narrower at whatever
  // thickness is set; NARROWED above is on the 4.8 to 5.25 boards only.
  it.each([3, 6, 8])('built for a set %s mm board and SUPPORT_MARGIN narrower, the wall behind: manifold, installs clean, seats at 0.02 and at its own lower seat, holds', (boardT) => {
    const { params, clamped } = effectiveParams(SKADIS, HOOK, { boardT });
    expect(clamped).toEqual([]);
    const q: Params = { ...params, printMargin: SUPPORT_MARGIN };
    const own = seat({ ...q, clearW: (q.clearW ?? NaN) + SUPPORT_MARGIN / 2 }).zSeat - seat(q).zSeat;
    expect(own).toBeLessThan(0);
    withWall(q, (plate) =>
      withPieces(q, (hook, tab) => {
        expect(hook.status()).toBe('NoError');
        expect(tab.status()).toBe('NoError');
        expect(hook.boundingBox().max[0] - hook.boundingBox().min[0]).toBeCloseTo(4.6 - SUPPORT_MARGIN, 9);
        const result = sweep([hook, tab], plate, HOOK.install(q), 20);
        expect(result.worst, JSON.stringify(result)).toBeLessThan(CLEAN);
        for (const dz of [0.02, own + 0.02]) {
          for (const solid of [hook, tab]) {
            const raised = posed(solid, { dy: 0, dz, tiltDeg: 0, pivot: [0, 0] });
            expect(interference(raised, plate), `dz ${dz}`).toBeLessThan(CLEAN);
            raised.delete();
          }
        }
        const pulled = posed(hook, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] });
        expect(interference(pulled, plate)).toBeGreaterThan(RETAINED);
        pulled.delete();
      }),
    );
  }, 60_000);

  it('the wall is not vacuous: with less room behind the board than clearT + lipT, the seated lip hits it', () => {
    const q: Params = { ...paramsOf({}), rearSpace: 4.5 };
    withWall(q, (plate) =>
      withPieces(q, (hook) => {
        expect(interference(hook, plate)).toBeGreaterThan(RETAINED);
      }),
    );
  });

  it('the harness is not vacuous: no lift, or a hook built for 4.8 seated on 5.25, interferes', () => {
    const q = paramsOf({ boardT: 4.8 });
    withPieces(q, (hook) => {
      const straight = sweep([hook], boardFor(q), [{ dy: -12, dz: 0, tiltDeg: 0, pivot: [0, 0] }, { dy: 0, dz: 0, tiltDeg: 0, pivot: [0, 0] }]);
      expect(straight.worst).toBeGreaterThan(RETAINED);
      expect(interference(hook, boardFor({ ...q, boardT: 5.25 }))).toBeGreaterThan(RETAINED);
    });
  });

  const def = (key: string): ParamDef => [...GLOBAL_PARAMS, ...SKADIS_PARAMS, ...HOOK_PARAMS].find((d) => d.key === key) as ParamDef;
  /** Every combination of the range corners of `keys`. */
  const corners = (keys: string[]): Params[] =>
    keys.reduce<Params[]>((all, key) => all.flatMap((q) => [{ ...q, [key]: def(key).min }, { ...q, [key]: def(key).max }]), [{}]);

  it('every range corner is constrained: neckH + drop ≤ usable − 0.4, lipChamfer ≤ lipT − 0.5, within the ranges', () => {
    const all = corners(['slotW', 'slotH', 'clearW', 'fitXy', 'neckH', 'drop', 'lipT', 'lipChamfer']);
    expect(all).toHaveLength(256);
    for (const corner of all) {
      const raw = { ...paramsOf({}), ...corner };
      const { params: q, clamped } = HOOK.constrain(raw);
      const label = JSON.stringify(corner);
      expect((q.neckH ?? 0) + (q.drop ?? 0), label).toBeLessThanOrEqual(seat(q).usable - 0.4 + 1e-12);
      expect(q.lipChamfer ?? 0, label).toBeLessThanOrEqual((q.lipT ?? 0) - 0.5 + 1e-12);
      // The bottom-rear chamfer's rise (2 · lipChamfer) ends below the top-rear chamfer on the rear face.
      const prof = hookProfile(q);
      const rear = prof.filter(([y]) => Math.abs(y - (seat(q).G + (q.lipT ?? 0))) < 1e-9).map(([, z]) => z);
      expect(rear, label).toHaveLength(2);
      expect((rear[1] ?? 0) - (rear[0] ?? 0), label).toBeGreaterThan(0.5);
      for (const [key, v] of Object.entries(q)) {
        const d = [...GLOBAL_PARAMS, ...SKADIS_PARAMS, ...HOOK_PARAMS].find((x) => x.key === key);
        if (d) expect(v, `${label} ${key}`).toBeGreaterThanOrEqual(d.min);
        if (d) expect(v, `${label} ${key}`).toBeLessThanOrEqual(d.max);
      }
      expect(clamped.sort(), label).toEqual(Object.keys(q).filter((k) => q[k] !== raw[k]).sort());
    }
  });

  // w at its two extremes: clearW + fitXy largest (0.6) and floored at 0 (0.05 − 0.2).
  const geometryCorners = [
    ...corners(['slotW', 'slotH', 'neckH', 'drop']).flatMap((q) => [
      { ...q, clearW: 0.4, fitXy: 0.2 },
      { ...q, clearW: 0.05, fitXy: -0.2 },
    ]),
    ...corners(['boardT', 'clearT', 'lipT']),
  ];

  it(`range corners (${geometryCorners.length}): manifold, the install path clean at 10 samples, the hook holds 1 mm past clearT`, () => {
    expect(geometryCorners).toHaveLength(40);
    for (const corner of geometryCorners) {
      const q = paramsOf(corner);
      const label = JSON.stringify(corner);
      const plate = boardFor(q);
      withPieces(q, (hook, tab) => {
        expect(hook.status(), label).toBe('NoError');
        expect(tab.status(), label).toBe('NoError');
        expect(hook.genus(), label).toBe(-corePins(q).length);
        const result = sweep([hook, tab], plate, HOOK.install(q), 10);
        expect(result.worst, `${label} ${JSON.stringify(result)}`).toBeLessThan(CLEAN);
        // 1 mm past the lip's clearance: at clearT 1 a pull of exactly 1 mm brings the lip to the board's rear face.
        const pulled = posed(hook, { dy: -((q.clearT ?? 0) + 1), dz: 0, tiltDeg: 0, pivot: [0, 0] });
        expect(interference(pulled, plate), label).toBeGreaterThan(RETAINED);
        pulled.delete();
      });
    }
  }, 60_000);
});

// §6.8 step 3, §7.2.1 (owner, 2026-12-16: Balanced, All rows): hooks in several rows are one rigid part, every hook on
// the one install path. Plates of 2, 3 and 4 hooks in one column (40 mm apart, to All rows' 120 mm), of 2 on the
// diagonal (20 down, 20 across), Balanced's triangle (one hook over a pair 160 apart, 100 down) and trapezoid, and two
// hooks over two tabs 160 apart, on a board with a slot at each site, at boardT 4.8 / 5.0 / 5.25 × fit ±0.05.
describe('Skadis hooks in several rows, virtual fit (§6.8 step 3)', () => {
  const PLATES: { name: string; sites: [number, number][]; tabs?: [number, number][] }[] = [
    { name: 'two, one column', sites: [[0, 0], [0, -40]] },
    { name: 'two, diagonal', sites: [[0, 0], [20, -20]] },
    { name: 'three, one column', sites: [[0, 0], [0, -40], [0, -80]] },
    { name: 'four, one column', sites: [[0, 0], [0, -40], [0, -80], [0, -120]] },
    // Balanced's triangle (owner, 2026-12-16): one top hook over a pair 160 apart in another column, 100 down.
    { name: 'three, triangle', sites: [[0, 0], [-60, -100], [100, -100]] },
    // Balanced's trapezoid (owner, 2026-12-17: "4-hook trapezoid"): two top hooks 40 apart over a pair 160 apart, 100 down.
    { name: 'four, trapezoid', sites: [[-20, 0], [20, 0], [-80, -100], [80, -100]] },
    // Hook + tab with its tabs free of the 20 mm sideways limit (2026-12-17): hooks ±20, tabs ±80, 100 down.
    { name: 'two hooks, two tabs 160 apart', sites: [[-20, 0], [20, 0]], tabs: [[-80, -100], [80, -100]] },
  ];
  const CASES = PLATES.flatMap((plate) => BOARDS.flatMap((boardT) => [-0.05, 0, 0.05].map((fitXy) => ({ ...plate, boardT, fitXy }))));
  const rowBoards = new Map<string, Manifold>();
  afterAll(() => {
    for (const b of rowBoards.values()) b.delete();
  });
  const rowBoard = (q: Params, sites: readonly [number, number][]): Manifold => {
    const key = `${q.boardT},${JSON.stringify(sites)}`;
    let b = rowBoards.get(key);
    if (!b) rowBoards.set(key, (b = skadisBoard(m, { boardT: q.boardT ?? 5, slotW: q.slotW ?? 5, slotH: q.slotH ?? 15, half: 150, sites })));
    return b;
  };
  /** The hooks of a plate, each at its site: one rigid part, swept as one (the same pose for every piece). */
  const hooksAt = (q: Params, sites: readonly [number, number][], dz: number[] = sites.map(() => 0)): Manifold[] =>
    sites.map(([x, z], k) => {
      const hook = piece(q, 'primary');
      const moved = hook.translate([x, 0, z + (dz[k] ?? 0)]);
      hook.delete();
      return moved;
    });

  /** The tabs of a plate, each at its site. */
  const tabsAt = (q: Params, sites: readonly [number, number][]): Manifold[] =>
    sites.map(([x, z]) => {
      const tab = piece(q, 'secondary');
      const moved = tab.translate([x, 0, z]);
      tab.delete();
      return moved;
    });

  /** The swept install is clean, seated + 0.02 clean, every hook held 1 mm out. */
  const plateFits = ({ sites, tabs = [], boardT, fitXy }: (typeof CASES)[number]): void => {
    // Built as set: a boardT the range moved would pass under another thickness's title.
    const { params: q, clamped } = effectiveParams(SKADIS, HOOK, { boardT, fitXy });
    expect(clamped).toEqual([]);
    expect(q.boardT).toBe(boardT);
    const board = rowBoard(q, [...sites, ...tabs]);
    const hooks = hooksAt(q, sites);
    const tabPieces = tabsAt(q, tabs);
    try {
      const result = sweep([...hooks, ...tabPieces], board, HOOK.install(q), 20);
      expect(result.worst, JSON.stringify(result)).toBeLessThan(CLEAN);
      for (const tab of tabPieces) {
        const raised = posed(tab, { dy: 0, dz: 0.02, tiltDeg: 0, pivot: [0, 0] });
        expect(interference(raised, board)).toBeLessThan(CLEAN);
        raised.delete();
      }
      for (const hook of hooks) {
        const raised = posed(hook, { dy: 0, dz: 0.02, tiltDeg: 0, pivot: [0, 0] });
        expect(interference(raised, board)).toBeLessThan(CLEAN);
        raised.delete();
        const pulled = posed(hook, { dy: -1, dz: 0, tiltDeg: 0, pivot: [0, 0] });
        expect(interference(pulled, board)).toBeGreaterThan(RETAINED);
        pulled.delete();
      }
    } finally {
      for (const h of [...hooks, ...tabPieces]) h.delete();
    }
  };

  it.each(CASES)('$name at boardT $boardT, fit $fitXy: the swept install is clean, seated + 0.02 clean, every hook held 1 mm out', plateFits, 60_000);

  // L4c1: the ends of the thickness a user can set, each plate built for its own board.
  const SET_ENDS = PLATES.flatMap((plate) => [3.0, 6.0, 8.0].map((boardT) => ({ ...plate, boardT, fitXy: 0 })));
  it.each(SET_ENDS)('$name at a set boardT $boardT: the swept install is clean, seated + 0.02 clean, every hook held 1 mm out', plateFits, 60_000);

  // Row pitch (§6.8 step 3, maxRowSpan). Measured with this harness (0.05 steps): a lifted hook passes its slot from
  // 0.20 below to 0.70 above the nominal lift (its 0.5 top edge chamfers enter the slot's round end), so two rows go
  // in together while their pitch differs from the board's by at most 0.9 mm, the lift chosen between: 0.75 % over
  // 120 mm. At the lift centred in both windows (0.25 − δ/2 above nominal) 0.85 installs and 1.4 binds; seated,
  // the part rests on its lowest hook.
  const offPitch = (delta: number, rest: boolean): number => {
    const q = paramsOf({});
    const sites: [number, number][] = [[0, 0], [0, -120]];
    const board = rowBoard(q, sites);
    const hooks = hooksAt(q, sites, [0, delta]);
    try {
      const [lifted, pushed] = HOOK.install(q) as [InstallPose, InstallPose, InstallPose];
      const shift = 0.25 - delta / 2;
      const path: InstallPose[] = [
        { ...lifted, dz: lifted.dz + shift },
        { ...pushed, dz: pushed.dz + shift },
        ...(rest ? [{ dy: 0, dz: Math.max(0, -delta), tiltDeg: 0, pivot: [0, 0] as [number, number] }] : []),
      ];
      return sweep(hooks, board, path, 20).worst;
    } finally {
      for (const h of hooks) h.delete();
    }
  };
  it.each([0.85, -0.85])('a lower hook %s mm off the pitch, 120 mm down: installs clean at the centred lift, and seats', (delta) => {
    expect(offPitch(delta, true)).toBeLessThan(CLEAN);
  });
  it.each([1.4, -1.4])('the pitch test is not vacuous: %s mm off binds at the best lift', (delta) => {
    expect(offPitch(delta, false)).toBeGreaterThan(RETAINED);
  });
});

// §6.8 step 2's Lock-plug ready: at the largest play the rule allows (the part's top edge covering the slot above the
// hook up to the zone's top less minFree), a plug filling the rest of the slot stops a lift before the lip comes free.
describe('Skadis hook under a lock plug (§6.8 step 2)', () => {
  it.each([5, 6.3, 8])('neckH %s: the hook lifted by the play + 1 meets the plug; lifted by the play it is still held', (neckH) => {
    const q = paramsOf({ neckH });
    const zone = HOOK.lock?.zone(q);
    const minFree = HOOK.lock?.minFree(q);
    if (!zone || minFree === undefined) throw new Error('no lock zone');
    const play = zone.z1 - minFree - zone.z0;
    expect(play).toBeLessThan((q.drop ?? 0) - 1 + 1e-9);
    const board = boardFor(q);
    // The slot's void through the board, above the part's top edge (zone.z0 + play).
    const plate = m.Manifold.cube([40, q.boardT ?? 5, 40]).translate([-20, 0, -20]);
    const voids = plate.subtract(board);
    const above = m.Manifold.cube([10, 20, 20]).translate([-5, -5, zone.z0 + play]);
    const plug = voids.intersect(above);
    withPieces(q, (hook) => {
      expect(plug.volume()).toBeGreaterThan(1);
      const blocked = posed(hook, { dy: 0, dz: play + 1, tiltDeg: 0, pivot: [0, 0] });
      expect(interference(blocked, plug)).toBeGreaterThan(RETAINED);
      const free = posed(hook, { dy: 0, dz: play - 0.02, tiltDeg: 0, pivot: [0, 0] });
      expect(interference(free, plug)).toBeLessThan(CLEAN);
      const pulled = posed(hook, { dy: -1, dz: play, tiltDeg: 0, pivot: [0, 0] });
      expect(interference(pulled, board)).toBeGreaterThan(RETAINED);
      for (const h of [blocked, free, pulled]) h.delete();
    });
    for (const h of [plate, voids, above, plug]) h.delete();
  });
});
