import { describe, expect, it } from 'vitest';
import { boardMeasure, checkSize, holesWide, INCH, sizeAsked, smallerThanAHole } from '../../src/app/sizeRule';
import { BOARD_IDS } from '../../src/app/settings';
import type { ModelData, Unit } from '../../src/geom/types';

const model = (size: [number, number, number], declared: Unit | null = null, applied: Unit = declared ?? 'mm'): Pick<ModelData, 'bbox' | 'unit'> => ({
  bbox: { min: [0, 0, 0], max: size },
  unit: { declared, applied, scaleToMm: 1, suggestion: null },
});
import { unitChanged } from '../../src/app/copy/model';

describe('the size rule, per board', () => {
  it('measures each board by its hole and its pitch along a row', () => {
    expect(boardMeasure('skadis')).toEqual({ hole: 15, pitch: 40 });
    expect(boardMeasure('multiboard')).toEqual({ hole: 20, pitch: 25 });
    expect(boardMeasure('opengrid')).toEqual({ hole: 20, pitch: 28 });
    expect(boardMeasure('no-such-board')).toBeNull();
  });

  it('counts holes along the width', () => {
    expect(holesWide(120, { hole: 15, pitch: 40 })).toBe(3);
    expect(holesWide(120, { hole: 20, pitch: 25 })).toBe(5);
    expect(holesWide(120, { hole: 20, pitch: 28 })).toBe(4);
    expect(holesWide(10, { hole: 15, pitch: 40 })).toBe(0);
  });

  it.each(BOARD_IDS)('%s: a plausible part gets a line and no question', (board) => {
    const check = checkSize(model([120, 85, 40]), board);
    expect(check?.ask).toBeNull();
    expect(check?.size).toEqual([120, 85, 40]);
    expect(check?.holes).toBe(Math.round(120 / (boardMeasure(board)?.pitch ?? 1)));
  });

  it.each(BOARD_IDS)('%s: a part made in inches and read as mm is smaller than one hole: asked', (board) => {
    const small: [number, number, number] = [120 / INCH, 85 / INCH, 40 / INCH];
    const check = checkSize(model(small), board);
    expect(check?.ask).not.toBeNull();
    expect(check?.ask?.inches.map((x) => Math.round(x))).toEqual([120, 85, 40]);
    expect(check?.ask?.holes).toBe(Math.round(120 / (boardMeasure(board)?.pitch ?? 1)));
  });

  it('the limit is the board’s own hole: 17 mm is asked on Multiboard and openGrid, not on Skadis', () => {
    expect(checkSize(model([17, 5, 5]), 'skadis')?.ask).toBeNull();
    expect(checkSize(model([17, 5, 5]), 'multiboard')?.ask).not.toBeNull();
    expect(checkSize(model([17, 5, 5]), 'opengrid')?.ask).not.toBeNull();
    expect(checkSize(model([5, 5, 14.9]), 'skadis')?.ask).not.toBeNull();
    expect(checkSize(model([5, 5, 15]), 'skadis')?.ask).toBeNull();
    expect(smallerThanAHole([19.9, 1, 1], { hole: 20, pitch: 25 })).toBe(true);
    expect(smallerThanAHole([20, 1, 1], { hole: 20, pitch: 25 })).toBe(false);
  });

  it('a file that declares its unit, or one set to another unit, is not asked', () => {
    expect(checkSize(model([4, 3, 2], 'mm'), 'skadis')?.ask).toBeNull();
    expect(checkSize(model([4, 3, 2], null, 'inch'), 'skadis')?.ask).toBeNull();
  });

  it('"it really is this small" answers it', () => {
    expect(checkSize(model([4, 3, 2]), 'skadis', true)?.ask).toBeNull();
    const state = { model: model([4, 3, 2]), choice: { system: 'skadis' } };
    expect(sizeAsked({ ...state, dismissed: [] })).toBe(true);
    expect(sizeAsked({ ...state, dismissed: ['unit'] })).toBe(false);
    expect(sizeAsked({ model: null, dismissed: [], choice: { system: 'skadis' } })).toBe(false);
  });
});

describe('what the panels say (B1 copy)', () => {
  it('a unit other than the file’s own is said (owner decision 20)', () => {
    expect(unitChanged('inch', null)).toBe('The file does not say its unit: its numbers are read as inch, not mm.');
    expect(unitChanged('cm', 'mm')).toBe('The file says mm: its numbers are read as cm instead.');
  });
});
