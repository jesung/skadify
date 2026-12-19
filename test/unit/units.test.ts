import { describe, expect, it } from 'vitest';
import type { Unit } from '../../src/geom/types';
import { suggestUnit, UNIT_SCALE } from '../../src/io/units';

describe('io/units (DESIGN §6.1)', () => {
  it('scales each unit to mm', () => {
    expect(UNIT_SCALE).toEqual({ mm: 1, cm: 10, m: 1000, inch: 25.4, micron: 0.001, foot: 304.8 } satisfies Record<Unit, number>);
  });

  it.each([
    [0.49, { unit: 'm', scaleToMm: 1000, resultingMaxExtent: 490, alternatives: [] }],
    [0.5, { unit: 'inch', scaleToMm: 25.4, resultingMaxExtent: 12.7, alternatives: ['cm', 'm'] }],
    [11.99, { unit: 'inch', scaleToMm: 25.4, resultingMaxExtent: 11.99 * 25.4, alternatives: ['cm', 'm'] }],
    [12, null],
    [3000, null],
    [3000.5, { unit: 'micron', scaleToMm: 0.001, resultingMaxExtent: 3000.5 * 0.001, alternatives: [] }],
  ])('suggests for an undeclared unit at L %f', (L, expected) => {
    expect(suggestUnit(L, null)).toEqual(expected);
  });

  it('suggests nothing for a declared unit, whatever the size', () => {
    expect(suggestUnit(3, 'mm')).toBeNull();
    expect(suggestUnit(0.1, 'inch')).toBeNull();
    expect(suggestUnit(5000, 'm')).toBeNull();
  });
});
