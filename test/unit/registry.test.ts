// The registry (DESIGN §7.1, §7.2).
import { describe, expect, it } from 'vitest';
import { connectorOf, effectiveParams, firstConnector, GLOBAL_PARAMS, systemOf, SYSTEMS } from '../../src/systems/registry';
import { HOOK, seat, SKADIS } from '../../src/systems/skadis';
import type { ParamDef } from '../../src/systems/types';

const allParams = (): ParamDef[] => [...GLOBAL_PARAMS, ...SYSTEMS.flatMap((s) => [...s.params, ...s.connectors.flatMap((c) => c.params)])];

describe('systems/registry (§7.1)', () => {
  it('has unique system, connector and param ids', () => {
    expect(new Set(SYSTEMS.map((s) => s.id)).size).toBe(SYSTEMS.length);
    for (const s of SYSTEMS) {
      expect(new Set(s.connectors.map((c) => c.id)).size).toBe(s.connectors.length);
      for (const c of s.connectors) {
        const keys = [...GLOBAL_PARAMS, ...s.params, ...c.params].map((d) => d.key);
        expect(new Set(keys).size).toBe(keys.length);
      }
    }
  });

  it('every param has min ≤ default ≤ max, a step, evidence and a cite; none is model-scoped yet', () => {
    for (const d of allParams()) {
      expect(d.min, d.key).toBeLessThanOrEqual(d.default);
      expect(d.default, d.key).toBeLessThanOrEqual(d.max);
      expect(d.step, d.key).toBeGreaterThan(0);
      expect(d.evidence, d.key).toBeTruthy();
      expect(d.cite.length, d.key).toBeGreaterThan(0);
      expect(d.scope, d.key).toBe('shareable');
    }
  });

  it('effectiveParams: global, system and connector defaults, then overrides (clamped to range), then constrain', () => {
    const { params, clamped } = effectiveParams(SKADIS, HOOK, {});
    expect(params).toMatchObject({ edgeMargin: 2, minWall: 1.2, fitXy: 0, slotW: 5, boardT: 5, clearW: 0.2, neckH: 6.3, drop: 5 });
    expect(clamped).toEqual([]);
    expect(effectiveParams(SKADIS, HOOK, { boardT: 4.8, unknown: 3 }).params).toMatchObject({ boardT: 4.8 });
    expect(effectiveParams(SKADIS, HOOK, { boardT: 4.8, unknown: 3 }).params).not.toHaveProperty('unknown');
    expect(effectiveParams(SKADIS, HOOK, { boardT: 9 })).toMatchObject({ params: { boardT: 6 }, clamped: ['boardT'] });
    // slotH 14.5 leaves usable 11.46: neckH + drop = 11.3 > 11.06, so drop clamps to 4.76.
    const tight = effectiveParams(SKADIS, HOOK, { slotH: 14.5 });
    expect(tight.clamped).toEqual(['drop']);
    expect(tight.params.drop).toBeCloseTo(seat(tight.params).usable - 0.4 - 6.3, 12);
  });

  it('fitXy reaches every fitScaled clearance: w = 4.4 at fitXy 0.1; a negative sum is floored at 0', () => {
    expect(seat(effectiveParams(SKADIS, HOOK, { fitXy: 0.1 }).params).w).toBeCloseTo(4.4, 12);
    expect(seat(effectiveParams(SKADIS, HOOK, { clearW: 0.05, fitXy: -0.2 }).params).w).toBe(5);
    expect(SKADIS.params.filter((d) => d.fitScaled).map((d) => d.key)).toEqual(['clearW']);
  });

  it('looks up systems and connectors; the first connector of Skadis is the hook', () => {
    expect(systemOf('skadis')).toBe(SKADIS);
    expect(systemOf('nope')).toBeUndefined();
    expect(connectorOf(SKADIS, 'skadis.hook')).toBe(HOOK);
    expect(firstConnector(SKADIS)).toBe(HOOK);
  });
});
