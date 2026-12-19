import { describe, expect, it } from 'vitest';
import type { OrientationAdvice } from '../../src/build/apply';
import { builtNarrower, narrowsIn } from '../../src/app/printSupports';

/** Skadis hooks on an upright back: printed as the file lies by default, narrower on their side. */
const HOOKS: OrientationAdvice = {
  auto: 'original',
  autoReason: null,
  autoWhy: null,
  printability: 0,
  recommend: 'on-side',
  recommendReason: 'Print it on its side.',
  supports: { original: 'hung-plate', 'on-side': 'flat', 'as-hung': 'hung-plate' },
  tabs: true,
  widens: { original: false, 'on-side': true, 'as-hung': false },
  width: 4.6,
  widthAt: { original: 4.6, 'on-side': 4.2, 'as-hung': 4.6 },
  plate: null,
};

describe('app/printSupports', () => {
  it('the hooks are narrower only where the build’s own widths say so (owner decision 32)', () => {
    expect(narrowsIn(HOOKS, 'on-side')).toBe(true);
    expect(narrowsIn(HOOKS, 'original')).toBe(false);
    expect(narrowsIn({ ...HOOKS, width: null, widthAt: { original: null, 'on-side': null, 'as-hung': null } }, 'on-side')).toBe(false);
    // The engine's widths are floats: 4.6 − 0.4 is not 4.2 exactly, and it still narrows.
    expect(narrowsIn({ ...HOOKS, widthAt: { ...HOOKS.widthAt, 'on-side': 4.6 - 0.4 } }, 'on-side')).toBe(true);
    expect(builtNarrower({ widthMargin: 0.4, orientation: HOOKS }, 'on-side')).toEqual({ built: 4.2, set: 4.6 });
    expect(builtNarrower({ widthMargin: 0.4, orientation: HOOKS }, 'auto')).toBeNull();
    expect(builtNarrower({ widthMargin: 0, orientation: HOOKS }, 'on-side')).toBeNull();
  });
});
