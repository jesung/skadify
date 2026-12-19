// The styled cards (DESIGN §6.8 step 3 with styles; owner, 2026-12-17, "Placement by widest stance"): each card is the
// pick of an exhaustive brute force that applies the placement rule and the rank by their definitions, with no pruning;
// and the owner's cases: the trapezoid on an inverted T and a tower, the straddle on a sloped top, symmetric layouts on
// symmetric parts, the triangle with room for one lock plug.
import { describe, expect, it } from 'vitest';
import { TOP_BAND } from '../../src/geom/tolerances';
import { NO_PACE } from '../../src/geom/pace';
import type { Rect, TriMesh, Vec2 } from '../../src/geom/types';
import { checkItems, mirrorSymmetric, STRADDLE, type SearchInput, suggest } from '../../src/placement/search';
import { indicesOf, offsets, rowsIn, siteAt, sitesIn } from '../../src/systems/lattice';
import { effectiveParams } from '../../src/systems/registry';
import { HOOK, SKADIS } from '../../src/systems/skadis';
import type { PatternDef, Placement, Role, Suggestion } from '../../src/systems/types';
import { box, invertedT, meshOf, peakedTop, slopedTop, tower } from '../fixtures/gen';
import { FIXTURES, inputOf } from './placementFixtures';

const L = SKADIS.lattice as Extract<typeof SKADIS.lattice, { kind: 'points' }>;
const P = effectiveParams(SKADIS, HOOK, {}).params;
const R = HOOK.rules;

const cardsOf = async (input: SearchInput): Promise<Suggestion[]> =>
  (await suggest({ systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} }, input, NO_PACE)).suggestions;

type Pt = [Role, number, number];
const r6 = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
/** The items of a suggestion in W, as [role, x, z], rounded to 1e-6. */
const itemsW = (s: Suggestion): Pt[] =>
  s.placement.items.map((it) => {
    const [x, z] = siteAt(L, s.placement.t, it.site);
    return [it.role, r6(x), r6(z)];
  });
const sorted = (pts: readonly Pt[]): string[] => pts.map(([r, x, z]) => `${r} ${r6(x)} ${r6(z)}`).sort();
const card = (cards: Suggestion[], style: string): Suggestion => cards.find((c) => c.style === style) as Suggestion;

/** D8's two or more: two or more top hooks, or two lower hooks under one (the triangle). */
const multi = (pt: PatternDef): boolean => pt.primary >= 2 || pt.below === 2;

/** Every piece's mirror image about x = axis is a piece of the layout. */
const mirroredAbout = (pts: readonly Pt[], axis: number): boolean =>
  pts.every(([r, x, z]) => pts.some(([r2, x2, z2]) => r2 === r && Math.abs(x2 - (2 * axis - x)) < 1e-6 && Math.abs(z2 - z) < 1e-6));

function hull(pts: readonly [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: number[], a: number[], b: number[]): number => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const half = (src: [number, number][]): [number, number][] => {
    const h: [number, number][] = [];
    for (const q of src) {
      while (h.length >= 2 && cross(h[h.length - 2]!, h[h.length - 1]!, q) <= 1e-9) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}
const areaOf = (h: readonly [number, number][]): number =>
  Math.abs(h.reduce((s, [x0, z0], i) => s + x0 * h[(i + 1) % h.length]![1] - h[(i + 1) % h.length]![0] * z0, 0)) / 2;

interface Cand {
  pattern: PatternDef;
  t: Vec2;
  pts: Pt[];
  zTop: number;
  topXs: number[];
}

/**
 * The brute force, by the rule's definition (§6.8 step 3 with styles): per style, every layout of each of its patterns
 * at every offset — every top row; one top hook at any valid site, two any valid pair within maxSpacing, three a pair
 * within 2·maxSpacing with the valid site nearest the midpoint between them, each gap within maxSpacing; every lower
 * part the nested-rows rule admits (a lower pair within maxSpacing, or each end within maxSecondaryOffset of the top
 * row's end, one row's span containing the other's; a lone lower piece within the top span, or under a lone top hook a
 * hook within maxSecondaryOffset and a tab within maxSpacing; hooks within maxRowSpan; All rows: the top hooks' own
 * columns in every row that holds them, at least 3 rows, at most rules.max hooks). Each site by checkItems, the pick
 * re-checked whole. Then the rank with no pruning: a style's last-resort
 * patterns only when its others have no layout; on a symmetric part only mirror layouts when there are any; D8 (on a
 * part wide enough, two or more top hooks or the triangle when any); the best tier; its highest top row and TOP_BAND under it; then the keys in order, with the hull area of the points.
 */
async function oracle(input: SearchInput): Promise<Map<string, Cand>> {
  const { mount } = input;
  const cr = mount.contactRect;
  const comX = mount.comW[0];
  const Wc = cr.x1 - cr.x0;
  const base = { kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: P, standoff: 0 } as const;
  const ok = (pts: readonly Pt[]): boolean => {
    const t: Vec2 = [pts[0]![1], pts[0]![2]];
    const placement = { ...base, t, items: pts.map(([role, x, z]) => ({ role, site: indicesOf(L, t, [x, z]) })) } as Placement;
    return checkItems(HOOK, P, placement, input).every((c) => c.ok);
  };
  const memo = new Map<string, boolean>();
  const valid = (role: Role, x: number, z: number): boolean => {
    const k = `${role}${x},${z}`;
    let v = memo.get(k);
    if (v === undefined) memo.set(k, (v = ok([[role, x, z]])));
    return v;
  };
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9;
  const all: Cand[] = [];
  const patterns = HOOK.patterns.filter((pt) => pt.minWidth <= Wc);
  for (const t of offsets(L, [0, comX])) {
    const rows = rowsIn(L, t, cr);
    const xsIn = (role: Role, z: number): number[] => sitesIn(L, t, { x0: cr.x0, x1: cr.x1, z0: z, z1: z } as Rect).map((s) => s.x).filter((x) => valid(role, x, z));
    for (const zTop of rows) {
      const top = xsIn('primary', zTop);
      for (const pattern of patterns) {
        const tops: number[][] = [];
        for (const a of top) {
          if (pattern.primary === 1) tops.push([a]);
          for (const b of top) {
            if (b <= a || b - a > (pattern.primary - 1) * R.maxSpacing + 1e-9) continue;
            if (pattern.primary === 2) tops.push([a, b]);
            if (pattern.primary === 3) {
              const mid = (a + b) / 2;
              const m = [...top].sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid) || Math.abs(p) - Math.abs(q) || p - q)[0]!;
              if (m > a && m < b && m - a <= R.maxSpacing + 1e-9 && b - m <= R.maxSpacing + 1e-9) tops.push([a, m, b]);
            }
          }
        }
        for (const xs of tops) {
          const prim: Pt[] = xs.map((x) => ['primary', x, zTop]);
          const a0 = xs[0]!;
          const a1 = xs[xs.length - 1]!;
          const push = (lower: Pt[]): void => void all.push({ pattern, t, pts: [...prim, ...lower], zTop, topXs: xs });
          if (pattern.below === 'all') {
            const lower: Pt[] = [];
            let n = 1;
            for (const z of rows) {
              if (zTop - z < R.minRowGap - 1e-9 || zTop - z > R.maxRowSpan! + 1e-9) continue;
              const v = xsIn('primary', z);
              if (xs.every((x) => v.some((o) => near(o, x)))) {
                lower.push(...xs.map((x): Pt => ['primary', x, z]));
                n++;
              }
            }
            if (n >= 3 && lower.length + xs.length <= R.max) push(lower);
            continue;
          }
          const count = pattern.secondary || (pattern.below as number | undefined) || 0;
          if (count === 0) {
            push([]);
            continue;
          }
          const role: Role = pattern.secondary > 0 ? 'secondary' : 'primary';
          for (const z of rows) {
            if (zTop - z < R.minRowGap - 1e-9) continue;
            if (role === 'primary' && zTop - z > R.maxRowSpan! + 1e-9) continue;
            const v = xsIn(role, z);
            for (const xL of v) {
              if (count === 1) {
                const side = role === 'primary' ? R.maxSecondaryOffset : R.maxSpacing;
                if (xs.length > 1 ? xL >= a0 - 1e-9 && xL <= a1 + 1e-9 : Math.abs(xL - a0) <= side + 1e-9) push([[role, xL, z]]);
                continue;
              }
              for (const xR of v) {
                if (xR <= xL) continue;
                const nested = (xL <= a0 + 1e-9 && xR >= a1 - 1e-9) || (a0 <= xL + 1e-9 && a1 >= xR - 1e-9);
                const span = xR - xL <= R.maxSpacing + 1e-9 || (Math.abs(xL - a0) <= R.maxSecondaryOffset + 1e-9 && Math.abs(xR - a1) <= R.maxSecondaryOffset + 1e-9);
                if (nested && span) push([[role, xL, z], [role, xR, z]]);
              }
            }
          }
        }
      }
    }
  }

  const symmetric = mirrorSymmetric(mount.contact, comX);
  const keys = (c: Cand) => {
    const xs = c.pts.map((q) => q[1]);
    const hx = c.pts.filter((q) => q[0] === 'primary').map((q) => q[1]);
    const hLo = Math.min(...hx);
    const hHi = Math.max(...hx);
    const margin = Math.min(comX - hLo, hHi - comX);
    const stance = Math.max(...xs) - Math.min(...xs);
    const h = hull(c.pts.map((q) => [q[1], q[2]]));
    const zs = [...new Set(c.pts.map((q) => q[2]))];
    const mids = zs.map((z) => {
      const r = c.pts.filter((q) => q[2] === z).map((q) => q[1]).sort((a, b) => a - b);
      return { mid: (r[0]! + r[r.length - 1]!) / 2, r };
    });
    const sym = mids.every(({ mid, r }) => Math.abs(mid - mids[0]!.mid) < 1e-6 && (r.length < 3 || Math.abs(r[1]! - mid) < 1e-6));
    const meanX = xs.reduce((s, x) => s + x, 0) / xs.length;
    return {
      tier: margin > 1e-6 && margin >= STRADDLE * (hHi - hLo) - 1e-9 ? 2 : stance > 1e-6 ? 1 : 0,
      sym,
      area: h.length >= 3 ? areaOf(h) : 0,
      stance,
      margin,
      meanX,
      mirror: mirroredAbout(c.pts, comX),
    };
  };
  const by = (d: number, eps = 1e-6): number => (Math.abs(d) > eps ? d : 0);
  const rank = (a: Cand, b: Cand): number => {
    const ka = keys(a);
    const kb = keys(b);
    const allRows = a.pattern.below === 'all';
    const flat = (c: Cand): number[] => c.pts.flatMap((q) => [q[2], q[1]]);
    const fa = flat(a);
    const fb = flat(b);
    let lex = 0;
    for (let i = 0; i < Math.min(fa.length, fb.length) && lex === 0; i++) lex = by(fa[i]! - fb[i]!, 1e-9);
    return (
      Number(kb.sym) - Number(ka.sym) ||
      by(kb.area - ka.area) ||
      by(kb.stance - ka.stance) ||
      b.topXs.length - a.topXs.length ||
      (allRows ? b.pts.length - a.pts.length : a.pts.length - b.pts.length) ||
      by(b.zTop - a.zTop) ||
      by(Math.abs(ka.meanX - comX) - Math.abs(kb.meanX - comX)) ||
      by(kb.margin - ka.margin) ||
      a.t[0] - b.t[0] ||
      a.t[1] - b.t[1] ||
      by(ka.meanX - kb.meanX) ||
      lex ||
      fa.length - fb.length
    );
  };
  const multiMin = Math.min(...HOOK.patterns.filter(multi).map((pt) => pt.minWidth));
  const picks = new Map<string, Cand>();
  for (const style of HOOK.styles ?? []) {
    const mine = all.filter((c) => c.pattern.style === style.id);
    let pool = mine.filter((c) => !c.pattern.lastResort);
    if (pool.length === 0) pool = mine;
    if (symmetric && pool.some((c) => keys(c).mirror)) pool = pool.filter((c) => keys(c).mirror);
    if (pool.length === 0) continue;
    // D8 within the style, on a part wide enough for a two-primary pattern.
    if (Wc >= multiMin && pool.some((c) => multi(c.pattern))) pool = pool.filter((c) => multi(c.pattern));
    const tier = pool.reduce((m, c) => Math.max(m, keys(c).tier), -1);
    pool = pool.filter((c) => keys(c).tier === tier);
    const H = pool.reduce((m, c) => Math.max(m, c.zTop), -Infinity);
    const best = pool.filter((c) => c.zTop >= H - TOP_BAND - 1e-9).sort(rank)[0]!;
    expect(ok(best.pts), `${style.id}: the pick passes checkItems whole`).toBe(true);
    picks.set(style.id, best);
  }
  return picks;
}

/** A prism 20 deep (y ∈ [−10, 10]) over the polygon `outer` in (x, z), counter-clockwise, less the polygons `holes`. */
const prism = (outer: [number, number][], holes: [number, number][][] = []): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => keep(keep(keep(Manifold.extrude([outer, ...holes.map((h) => [...h].reverse())], 20)).rotate([90, 0, 0])).translate([0, 10, 0])));
const rect = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

/** The input with the COM's x moved to `x` of the contact rectangle. */
const comAt = (input: SearchInput, x: (cr: SearchInput['mount']['contactRect']) => number): SearchInput => {
  const [, y, z] = input.mount.comW;
  return { ...input, mount: { ...input.mount, comW: [x(input.mount.contactRect), y, z] } };
};

/** Small parts for the brute force: the fixtures under 200 wide, and the review's outlines (2026-12-17). */
const SMALL: [string, () => Promise<SearchInput>][] = [
  ...FIXTURES.filter(([name]) => ['binOnPlate', 'slab', 'box100x200', 'wideTopT', 'rounded', 'notchSlab'].includes(name)),
  ['smallBack 44 × 34', async () => inputOf(await box(44, 12, 34), { n: [0, -1, 0], d: 6 })],
  ['U 160 × 120', async () => inputOf(await prism([[-80, -60], [80, -60], [80, 60], [40, 60], [40, -20], [-40, -20], [-40, 60], [-80, 60]]))],
  ['plate 180 × 140 with a 100 × 60 hole', async () => inputOf(await prism(rect(-90, -70, 90, 70), [rect(-50, -30, 50, 30)]))],
  ['strip 30 × 200', async () => inputOf(await box(30, 20, 200))],
  ['L 120 × 120', async () => inputOf(await prism([[-60, -60], [60, -60], [60, 0], [0, 0], [0, 60], [-60, 60]]))],
  ['step 140 × 100', async () => inputOf(await prism([[-70, -50], [70, -50], [70, 10], [10, 10], [10, 50], [-70, 50]]))],
  // The COM at or past the contact's edge: no layout straddles it, so the pruning's bounds decide (checker, 2026-12-17).
  ['box 100 × 200, COM 6 inside its right edge', async () => comAt(await inputOf(await box(100, 20, 200)), (cr) => cr.x1 - 6)],
  ['box 100 × 200, COM 30 past its left edge', async () => comAt(await inputOf(await box(100, 20, 200)), (cr) => cr.x0 - 30)],
  ['box 100 × 200, COM 25 inside its right edge', async () => comAt(await inputOf(await box(100, 20, 200)), (cr) => cr.x1 - 25)],
];
const inputs = new Map<string, Promise<SearchInput>>();
const inputFor = (name: string, make: () => Promise<SearchInput>): Promise<SearchInput> => {
  if (!inputs.has(name)) inputs.set(name, make());
  return inputs.get(name) as Promise<SearchInput>;
};

describe('placement/search: the styled cards are the brute force\'s picks (§6.8 step 3 with styles)', () => {
  for (const [name, make] of SMALL) {
    it(`${name}: every card equals the exhaustive pick of its style; a style without a card has no layout`, async () => {
      const input = await inputFor(name, make);
      const cards = await cardsOf(input);
      const picks = await oracle(input);
      for (const style of HOOK.styles ?? []) {
        const c = cards.find((s) => s.style === style.id);
        const o = picks.get(style.id);
        expect(c === undefined, `${name} ${style.id}: card iff a layout`).toBe(o === undefined);
        if (!c || !o) continue;
        expect([c.patternId, sorted(itemsW(c))], `${name} ${style.id}`).toEqual([o.pattern.id, sorted(o.pts)]);
      }
    }, 300_000);
  }
});

describe('placement/search: symmetric parts get symmetric layouts (owner, 2026-12-17: "Yes, always symmetric")', () => {
  it('U, plate with a big hole, tall narrow strip: every card mirror-symmetric about the COM\'s x, except a style with no such layout', async () => {
    for (const name of ['U 160 × 120', 'plate 180 × 140 with a 100 × 60 hole', 'strip 30 × 200']) {
      const input = await inputFor(name, SMALL.find(([n]) => n === name)![1]);
      expect(mirrorSymmetric(input.mount.contact, input.mount.comW[0]), name).toBe(true);
      const picks = await oracle(input);
      for (const c of await cardsOf(input)) {
        const symmetricExists = mirroredAbout(picks.get(c.style as string)!.pts, input.mount.comW[0]);
        expect(mirroredAbout(itemsW(c), input.mount.comW[0]), `${name} ${c.style}`).toBe(symmetricExists);
      }
    }
  }, 300_000);

  it('U: Balanced spans both prongs, (±60) over (±60) or wider, mirrored', async () => {
    const input = await inputFor('U 160 × 120', SMALL.find(([n]) => n.startsWith('U'))![1]);
    const bal = card(await cardsOf(input), 'balanced');
    expect(bal.patternId).toBe('balanced');
    const xs = itemsW(bal).map(([, x]) => x);
    expect(Math.min(...xs)).toBeLessThanOrEqual(-40);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(40);
    expect(mirroredAbout(itemsW(bal), 0)).toBe(true);
  }, 120_000);

  it('a tall narrow strip (30 × 200): every card is one centred column', async () => {
    const input = await inputFor('strip 30 × 200', SMALL.find(([n]) => n.startsWith('strip'))![1]);
    const cards = await cardsOf(input);
    expect(cards.map((c) => c.style)).toEqual(['balanced', 'hook-tab', 'all-rows', 'top']);
    for (const c of cards) expect(itemsW(c).every(([, x]) => Math.abs(x) < 1e-6), c.style).toBe(true);
    expect(card(cards, 'all-rows').patternId).toBe('rows-1');
  }, 120_000);

  it('every card on the symmetric fixtures is mirror-symmetric about the part\'s axis', async () => {
    for (const [name, make] of FIXTURES.filter(([n]) => !['slopedTop', 'notchSlab'].includes(n))) {
      const input = await make();
      expect(mirrorSymmetric(input.mount.contact, input.mount.comW[0]), name).toBe(true);
      for (const c of await cardsOf(input)) expect(mirroredAbout(itemsW(c), input.mount.comW[0]), `${name} ${c.style}`).toBe(true);
    }
  }, 300_000);
});

describe('placement/search: the owner\'s cases (2026-12-17)', () => {
  const T = [
    ['primary', -20, 57.5],
    ['primary', 20, 57.5],
    ['primary', -80, -42.5],
    ['primary', 80, -42.5],
  ] as Pt[];
  it('inverted T and tower: Balanced is the 4-hook trapezoid (±20)@57.5 over (±80)@−42.5, card 1 ("4-hook trapezoid")', async () => {
    for (const mesh of [await invertedT(), await tower()]) {
      const input = await inputOf(mesh);
      const bal = (await cardsOf(input))[0] as Suggestion;
      expect(bal.style).toBe('balanced');
      expect(bal.patternId).toBe('balanced');
      expect(bal.label).toBe('Balanced · 4 hooks');
      expect(sorted(itemsW(bal))).toEqual(sorted(T));
      expect(checkItems(HOOK, P, bal.placement, input).every((c) => c.ok)).toBe(true);
    }
  });

  it('sloped top: Hook + tab, All rows and Top only straddle the COM with the top row at 33.5 ("Yes, straddle the weight")', async () => {
    const input = await inputOf(await slopedTop());
    const comX = input.mount.comW[0];
    const cards = await cardsOf(input);
    for (const style of ['hook-tab', 'all-rows', 'top']) {
      const pts = itemsW(card(cards, style));
      const zTop = Math.max(...pts.map(([, , z]) => z));
      expect(zTop, style).toBe(33.5);
      const hx = pts.filter(([r]) => r === 'primary').map(([, x]) => x);
      const margin = Math.min(comX - Math.min(...hx), Math.max(...hx) - comX);
      expect(margin, style).toBeGreaterThanOrEqual(STRADDLE * (Math.max(...hx) - Math.min(...hx)));
    }
    // Balanced: the triangle, its top hook at (110, 52.5) ((108, 52) at the 4.7 width, until owner decision 30), the COM
    // between the lower pair's ends. (Until GF14 Lock-plug ready was the same triangle.)
    const pts = itemsW(card(cards, 'balanced'));
    expect(pts.filter(([, , z]) => z === 52.5).map(([, x]) => x)).toEqual([110]);
    expect(card(cards, 'balanced').patternId).toBe('balanced-tri');
  });

  it('binOnPlate: Balanced\'s lower hooks directly under the top ones (decision 4)', async () => {
    const input = await FIXTURES.find(([n]) => n === 'binOnPlate')![1]();
    const pts = itemsW(card(await cardsOf(input), 'balanced'));
    const zTop = Math.max(...pts.map(([, , z]) => z));
    const xsAt = (top: boolean) => pts.filter(([, , z]) => (z === zTop) === top).map(([, x]) => x).sort((a, b) => a - b);
    expect(xsAt(false)).toEqual(xsAt(true));
  });

  it('peaked top: Balanced is the triangle, and its one top hook has room for a lock plug (decision 4; GF14)', async () => {
    const cards = await cardsOf(await inputOf(await peakedTop()));
    const bal = card(cards, 'balanced');
    expect(bal.patternId).toBe('balanced-tri');
    expect(sorted(itemsW(bal))).toEqual(sorted([['primary', 0, 56.5], ['primary', -80, -23.5], ['primary', 80, -23.5]]));
    expect(bal.lockFree).toBeGreaterThanOrEqual(HOOK.lock?.minFree(P) ?? Infinity);
  });

  it('box 300 × 60: Top only is the symmetric trio (−120, 0, 120), not the wider off-centre one', async () => {
    const top = card(await cardsOf(await inputOf(await box(300, 20, 60))), 'top');
    expect(top.patternId).toBe('trio');
    expect(sorted(itemsW(top))).toEqual(sorted([-120, 0, 120].map((x): Pt => ['primary', x, 27.5])));
  });
});

describe('placement/search: D8 and card order across the fixtures', () => {
  it('cards in style order with the multi cards first; All rows is never card 1; one style, one card', async () => {
    const multiId = (id: string): boolean => multi(HOOK.patterns.find((p) => p.id === id) as PatternDef);
    const order = (HOOK.styles ?? []).map((s) => s.id);
    for (const [name, make] of [...FIXTURES, ...SMALL.slice(6)]) {
      const input = await inputFor(name, make);
      const cards = await cardsOf(input);
      expect(cards.length, name).toBeGreaterThan(0);
      expect(cards[0]?.style, name).not.toBe('all-rows');
      expect(new Set(cards.map((c) => c.style)).size, name).toBe(cards.length);
      const wide = input.mount.contactRect.x1 - input.mount.contactRect.x0 >= Math.min(...HOOK.patterns.filter(multi).map((p) => p.minWidth));
      const groups = wide ? [cards.filter((c) => multiId(c.patternId)), cards.filter((c) => !multiId(c.patternId))] : [cards];
      expect(groups.flat(), name).toEqual(cards);
      for (const g of groups) expect(g.map((c) => order.indexOf(c.style as string)), name).toEqual([...g.map((c) => order.indexOf(c.style as string))].sort((a, b) => a - b));
      // Hook + tab's last resort never shows beside a 4-piece layout.
      expect(cards.map((c) => c.patternId), name).not.toContain('wide');
    }
  }, 300_000);
});
