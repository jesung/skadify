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
});
