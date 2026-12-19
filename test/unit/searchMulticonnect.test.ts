// Multiconnect's cards (the unstyled path, DESIGN §6.8 steps 3–5) are untouched by the Skadis selector: every
// suggestion on the 12 placement fixtures, for multiboard and opengrid, equals the golden recorded before it landed.
// SKADIFY_RECORD=1 rewrites the golden.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NO_PACE } from '../../src/geom/pace';
import { suggest } from '../../src/placement/search';
import { FIXTURES } from './placementFixtures';

const GOLDEN = new URL('./golden/multiconnect.json', import.meta.url);
const SYSTEMS = [
  ['multiboard', 'multiboard.slot'],
  ['opengrid', 'opengrid.slot'],
] as const;

describe('placement/search: Multiconnect unchanged', () => {
  it('every suggestion on the 12 fixtures equals the golden (id, label, score, terms, warnings, placement)', async () => {
    const got: Record<string, unknown> = {};
    for (const [name, make] of FIXTURES) {
      const input = await make();
      for (const [systemId, connectorId] of SYSTEMS) {
        got[`${name}/${systemId}`] = await suggest({ systemId, connectorId, attach: 'auto', params: {} }, input, NO_PACE);
      }
    }
    const json = JSON.parse(JSON.stringify(got)) as Record<string, unknown>;
    if (process.env.SKADIFY_RECORD === '1') writeFileSync(GOLDEN, `${JSON.stringify(json, null, 1)}\n`);
    expect(json).toEqual(JSON.parse(readFileSync(GOLDEN, 'utf8')));
  }, 300_000);
});
