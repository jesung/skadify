// The board drawn behind the part (DESIGN §9.5, L4b-lite): from the registry, at the chosen layout's lattice offset.
import { describe, expect, it } from 'vitest';
import { boardMemo, boardSpec } from '../../src/app/board';
import { BOARD_BETA, BOARD_CARDS } from '../../src/app/copy/board';
import { initialState, type AppState, type PlaceState } from '../../src/app/store';
import type { MountContext, Vec2 } from '../../src/geom/types';
import type { Suggestion } from '../../src/systems/types';

/** A mount whose silhouette spans x ∈ [−50, 50], z ∈ [−30, 30] (slab's back, MVP1). */
const mount = {
  frame: { T_MW: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) },
  silhouette: { x0: -50, z0: -30, cell: 1, w: 100, h: 60, data: new Uint8Array(6000) },
} as unknown as MountContext;

const suggestion = (id: string, t: Vec2, sites: Vec2[]): Suggestion =>
  ({ id, placement: { t, params: {}, items: sites.map((site) => ({ site, role: 'primary' })) } }) as unknown as Suggestion;
const placeOf = (suggestions: Suggestion[], selected = 0): PlaceState => ({
  result: { connectorId: 'skadis.hook', attach: 'fused', suggestions, failure: null },
  selected,
  preview: null,
  build: null,
});
const state = (patch: Partial<AppState>): AppState => ({ ...initialState, mount, ...patch });
const pairs = (a: Float32Array): number[][] => Array.from({ length: a.length / 2 }, (_, k) => [a[2 * k] ?? NaN, a[2 * k + 1] ?? NaN]);

describe('app/board', () => {
  it('the silhouette plus 40 mm, Skadis holes whole inside it, offset 0 at the W origin before a layout', () => {
    const spec = boardSpec(state({}));
    expect(spec).toMatchObject({ rect: { x0: -90, z0: -70, x1: 90, z1: 70 }, thickness: 5, holeW: 5, holeH: 15, usedInHoles: true });
    expect(spec?.T_MW).toBe(mount.frame.T_MW);
    // Centres in x ∈ [−87.5, 87.5], z ∈ [−62.5, 62.5]: rows z = 20j, j = −3…3; even rows at x = 0, ±40, ±80 (5),
    // odd rows at ±20, ±60 (4): 3 × 5 + 4 × 4.
    expect(spec?.holes.length).toBe(2 * 31);
    expect(pairs(spec?.holes ?? new Float32Array())).toContainEqual([0, 0]);
    expect(spec?.used.length).toBe(0);
  });

  it("the chosen layout's offset moves the holes, and its sites are used slots among them", () => {
    const place = placeOf([suggestion('a', [0, 0], [[0, 0]]), suggestion('b', [10, 5], [[0, 0], [1, 0], [0, -1]])], 1);
    const spec = boardSpec(state({ place }));
    expect(pairs(spec?.used ?? new Float32Array())).toEqual([
      [10, 5],
      [50, 5],
      [-10, -15],
    ]);
    const holes = pairs(spec?.holes ?? new Float32Array());
    for (const u of pairs(spec?.used ?? new Float32Array())) expect(holes).toContainEqual(u);
    expect(spec?.usedInHoles).toBe(true);
    // A site past the board's edge is not among the drawn holes.
    expect(boardSpec(state({ place: placeOf([suggestion('c', [0, 0], [[5, 0]])]) }))?.usedInHoles).toBe(false);
  });

  it('the slab is as thick as the board the chosen layout is built for (L4c1); a slot board keeps its own', () => {
    const built = (boardT?: number): Suggestion =>
      ({ id: 'a', placement: { t: [0, 0], params: boardT === undefined ? {} : { boardT }, items: [{ site: [0, 0], role: 'primary' }] } }) as unknown as Suggestion;
    expect(boardSpec(state({ place: placeOf([built()]) }))?.thickness).toBe(5);
    expect(boardSpec(state({ place: placeOf([built(3)]) }))?.thickness).toBe(3);
    expect(boardSpec(state({ place: placeOf([built(6)]) }))?.thickness).toBe(6);
    // The chosen card's, not another's.
    expect(boardSpec(state({ place: placeOf([built(3), built()], 1) }))?.thickness).toBe(5);
    // While the layouts are found again (place null) the slab is at the set thickness: no flicker to 5 and back.
    expect(boardSpec(state({ boardT: 4 }))?.thickness).toBe(4);
    expect(boardSpec(state({ boardT: null }))?.thickness).toBe(5);
    // A thickness kept from Skadis is not a slot board's.
    for (const system of ['multiboard', 'opengrid']) {
      const own = boardSpec(state({ choice: { system, connector: 'auto', attach: 'auto', slotPct: 0 } }))?.thickness;
      expect(boardSpec(state({ boardT: 4, choice: { system, connector: 'auto', attach: 'auto', slotPct: 0 } }))?.thickness).toBe(own);
    }
    // The memo follows the set thickness.
    const memo = boardMemo();
    const at5 = memo(state({}));
    expect(memo(state({}))).toBe(at5);
    expect(memo(state({ boardT: 4 }))?.thickness).toBe(4);
  });

  it('carries each board’s own opening (owner decision 43): Multiboard’s octagons and small holes, openGrid’s squares, none on Skadis', () => {
    const on = (system: string) => boardSpec(state({ choice: { system, connector: 'auto', attach: 'auto', slotPct: 0 } }));
    const skadis = boardSpec(state({}));
    expect([skadis?.opening, skadis?.small.length]).toEqual([null, 0]);
    const mb = on('multiboard');
    expect(mb?.opening).toEqual({ shape: 'octagon', size: 16.25, small: 5 });
    // The connector's hole is unchanged: the size rule and the seat read it.
    expect([mb?.holeW, mb?.holeH]).toEqual([20, 20]);
    // A small hole at the middle of every four drawn sites: (columns − 1) × (rows − 1), each half a pitch off a site.
    const sites = pairs(mb?.holes ?? new Float32Array());
    const xs = new Set(sites.map(([x]) => x)).size;
    const zs = new Set(sites.map(([, z]) => z)).size;
    const small = pairs(mb?.small ?? new Float32Array());
    expect(small).toHaveLength((xs - 1) * (zs - 1));
    expect(small).toContainEqual([12.5, 12.5]);
    expect(sites).not.toContainEqual([12.5, 12.5]);
    const og = on('opengrid');
    expect([og?.opening, og?.small.length]).toEqual([{ shape: 'square', size: 25, round: 3.75 }, 0]);
    // The 25 mm opening stays whole on the slab: every centre at least 12.5 mm inside it.
    for (const [x = NaN, z = NaN] of pairs(og?.holes ?? new Float32Array())) {
      expect(Math.min(x - -90, 90 - x, z - -70, 70 - z)).toBeGreaterThanOrEqual(12.5);
    }
  });

  it('null without a mount or with an unknown system', () => {
    expect(boardSpec(initialState)).toBeNull();
    expect(boardSpec(state({ choice: { system: 'none', connector: 'auto', attach: 'auto', slotPct: 0 } }))).toBeNull();
  });

  it('memoised: the same object for an unrelated update, a new one when the chosen card changes', () => {
    const boardOf = boardMemo();
    const place = placeOf([suggestion('a', [0, 0], [[0, 0]]), suggestion('b', [10, 5], [[0, 0]])]);
    const first = boardOf(state({ place }));
    expect(boardOf(state({ place, busy: { stage: 'connectors', frac: null } }))).toBe(first);
    expect(boardOf(state({ place: { ...place, preview: { id: 'a', mesh: { positions: new Float32Array(), indices: new Uint32Array() } } } }))).toBe(first);
    const second = boardOf(state({ place: { ...place, selected: 1 } }));
    expect(second).not.toBe(first);
    expect(pairs(second?.used ?? new Float32Array())).toEqual([[10, 5]]);
  });
});

describe('the board while the size question is open (B1; combined spec §3)', () => {
  /** A 4 × 2.4 mm back: smaller than one hole of any board. */
  const speck = {
    frame: { T_MW: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) },
    silhouette: { x0: -2, z0: -1.2, cell: 0.1, w: 40, h: 24, data: new Uint8Array(960) },
  } as unknown as MountContext;
  const model = { bbox: { min: [-2, -0.4, -1.2], max: [2, 0.4, 1.2] }, unit: { declared: null, applied: 'mm' } } as unknown as AppState['model'];
  const state = (dismissed: string[]): AppState => ({ ...initialState, mount: speck, model, dismissed }) as AppState;

  it('is grown to hold the part as it would be in inches, plus the margin; answered, it is the usual slab', () => {
    const asked = boardSpec(state([]));
    expect(asked?.rect.x1).toBeCloseTo(2 * 25.4 + 40, 9);
    expect(asked?.rect.z0).toBeCloseTo(-(1.2 * 25.4 + 40), 9);
    expect(boardSpec(state(['unit']))?.rect).toEqual({ x0: -42, z0: -41.2, x1: 42, z1: 41.2 });
    // Without the view's `dismissed` (a caller that reads only the mount and the choice): never grown.
    const { mount: m, place, choice } = state([]);
    expect(boardSpec({ mount: m, place, choice })?.rect.x1).toBeCloseTo(42, 9);
  });

  it('the memo follows the answer: a new spec when the question closes', () => {
    const memo = boardMemo();
    const open = memo(state([]));
    expect(memo(state([]))).toBe(open);
    expect(memo(state(['unit']))).not.toBe(open);
  });
});

describe('the board cards’ Beta flag (TODO.md, "Beta until the owner prints")', () => {
  it('Skadis is not Beta; Multiboard and openGrid are, until a part is printed and hung on each', () => {
    expect(BOARD_CARDS.map((c) => [c.id, c.beta])).toEqual([
      ['skadis', false],
      ['multiboard', true],
      ['opengrid', true],
    ]);
    expect(BOARD_BETA).toBe('Beta');
  });
});
