// Skadis's cards on the 12 placement fixtures (DESIGN §6.8 step 3 with styles, "Placement by widest stance"): every
// card's style, pattern, label and pieces in W, as recorded when the selector landed. The cards that moved then are
// listed in DESIGN's decision log; a later change that moves one updates the golden and says why.
// SKADIFY_RECORD=1 rewrites the golden.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NO_PACE } from '../../src/geom/pace';
import { suggest } from '../../src/placement/search';
import { siteAt } from '../../src/systems/lattice';
import { SKADIS } from '../../src/systems/skadis';
import { FIXTURES } from './placementFixtures';

const GOLDEN = new URL('./golden/skadis.json', import.meta.url);
const L = SKADIS.lattice as Extract<typeof SKADIS.lattice, { kind: 'points' }>;
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3 + 0;

describe('placement/search: Skadis cards on the fixtures', () => {
  it('every card on the 12 fixtures equals the golden (style, pattern, label, pieces in W)', async () => {
    const got: Record<string, string[]> = {};
    for (const [name, make] of FIXTURES) {
      const { suggestions } = await suggest({ systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} }, await make(), NO_PACE);
      got[name] = suggestions.map((s) => {
        const pieces = s.placement.items
          .map((it) => {
            const [x, z] = siteAt(L, s.placement.t, it.site);
            return `${it.role === 'primary' ? 'hook' : 'tab'} (${r3(x)}, ${r3(z)})`;
          })
          .sort();
        return `${s.style} · ${s.patternId} · ${s.label}: ${pieces.join(', ')}`;
      });
    }
    if (process.env.SKADIFY_RECORD === '1') writeFileSync(GOLDEN, `${JSON.stringify(got, null, 1)}\n`);
    expect(got).toEqual(JSON.parse(readFileSync(GOLDEN, 'utf8')));
  }, 300_000);

  // L4c1: the footprint and the room behind the board do not read boardT, so a thickness the user sets finds the same
  // layouts under the same keys, and the picked one is chosen again by its key (controller.setBoardThickness).
  it('the board thickness changes no layout: keys, items and warnings are equal at boardT 3, 4.83, 5, 6 and 8', async () => {
    for (const name of ['slab', 'binOnPlate', 'tower']) {
      const make = FIXTURES.find(([n]) => n === name)?.[1];
      if (!make) throw new Error(`no fixture ${name}`);
      const input = await make();
      const at = async (params: Record<string, number>) => {
        const { suggestions, failure } = await suggest({ systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params }, input, NO_PACE);
        return { failure, cards: suggestions.map((s) => ({ key: s.key, id: s.id, style: s.style, patternId: s.patternId, label: s.label, t: s.placement.t, standoff: s.placement.standoff, items: s.placement.items, warnings: s.warnings, stability: s.stability })), params: suggestions.map((s) => s.placement.params.boardT) };
      };
      const usual = await at({});
      expect(usual.cards.length, name).toBeGreaterThan(0);
      expect(usual.params.every((v) => v === 5), name).toBe(true);
      expect((await at({ boardT: 5 })).cards, name).toEqual(usual.cards);
      // 4.83: a typed value off the slider's step is searched and stored exactly (L4c2).
      for (const boardT of [3, 4.83, 6, 8]) {
        const set = await at({ boardT });
        expect(set.failure, `${name} ${boardT}`).toEqual(usual.failure);
        expect(set.cards, `${name} ${boardT}`).toEqual(usual.cards);
        // Every stored placement carries the thickness it is built for.
        expect(set.params.every((v) => v === boardT), `${name} ${boardT}`).toBe(true);
      }
    }
  }, 300_000);
});
