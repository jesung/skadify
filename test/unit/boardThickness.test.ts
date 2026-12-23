// The SKADIS board thickness the user sets (L4c1): one source for its range, what is sent, and what is named.
import { describe, expect, it } from 'vitest';
import { BOARD_T, boardTParams, clampBoardT, parseBoardT, setBoardT } from '../../src/app/boardThickness';
import { BOARD_T_LABEL, BOARD_T_RESET_NAME, boardTBuilt, boardTBuiltBelow, boardTValueText } from '../../src/app/copy/boardThickness';
import { connectorOf, effectiveParams, systemOf } from '../../src/systems/registry';
import { SKADIS_PARAMS } from '../../src/systems/skadis';

describe('app/boardThickness', () => {
  it('BOARD_T is the registry’s ParamDef: 5.0, 3.0 to 6.0 in steps of 0.05, "Board thickness"', () => {
    expect(BOARD_T).toBe(SKADIS_PARAMS.find((d) => d.key === 'boardT'));
    expect(BOARD_T).toMatchObject({ label: 'Board thickness', default: 5, min: 3, max: 6, step: 0.05, unit: 'mm' });
  });

  it('clampBoardT snaps to the step and the range; the default and a non-number are null', () => {
    expect(clampBoardT(5)).toBeNull();
    expect(clampBoardT(2)).toBe(3);
    expect(clampBoardT(7)).toBe(6);
    expect(clampBoardT(4.83)).toBe(4.85);
    expect(clampBoardT(4)).toBe(4);
    expect(clampBoardT(5.01)).toBeNull();
    expect(clampBoardT(NaN)).toBeNull();
    expect(clampBoardT(Infinity)).toBeNull();
  });

  it('clampBoardT sends a half step up everywhere in the range, and every result is on the step', () => {
    expect(clampBoardT(3.025)).toBe(3.05);
    expect(clampBoardT(4.825)).toBe(4.85);
    expect(clampBoardT(4.975)).toBeNull();
    expect(clampBoardT(5.975)).toBe(6);
    for (let k = 3000; k <= 6000; k++) {
      const want = Math.min(6000, Math.floor((k + 25) / 50) * 50) / 1000;
      expect(clampBoardT(k / 1000) ?? BOARD_T.default, String(k / 1000)).toBe(want);
    }
  });

  it('parseBoardT takes a point or a comma; a non-number is null', () => {
    expect(parseBoardT('4,5')).toBe(4.5);
    expect(parseBoardT(' 4.5 ')).toBe(4.5);
    expect(parseBoardT('9')).toBe(6);
    expect(parseBoardT('5')).toBe(5);
    for (const text of ['x', '', '-4', '4 cm', 'mm', '4 mm mm', '1e1']) expect(parseBoardT(text), text).toBeNull();
  });

  it('parseBoardT takes the unit the control shows beside the box', () => {
    expect(parseBoardT('4mm')).toBe(4);
    expect(parseBoardT('4 mm')).toBe(4);
    expect(parseBoardT(' 4,5 MM ')).toBe(4.5);
  });

  it('parseBoardT clamps a number of any length; it never reads one as the usual board', () => {
    expect(parseBoardT(`1${'0'.repeat(400)}`)).toBe(6);
    expect(parseBoardT('9'.repeat(309))).toBe(6);
    expect(parseBoardT(`0.${'0'.repeat(400)}1`)).toBe(3);
  });

  it('boardTParams sends the thickness on Skadis only, and nothing for the standard board', () => {
    expect(boardTParams('skadis', null)).toEqual({});
    expect(boardTParams('multiboard', 4)).toEqual({});
    expect(boardTParams('opengrid', 4)).toEqual({});
    expect(boardTParams('skadis', 4)).toEqual({ boardT: 4 });
    expect(setBoardT('skadis', 4)).toBe(4);
    expect(setBoardT('skadis', null)).toBeNull();
    expect(setBoardT('multiboard', 4)).toBeNull();
  });

  it('no value the control can send is clamped by the engine (N1(1) is not reached)', () => {
    const system = systemOf('skadis');
    const def = system && connectorOf(system, 'skadis.hook');
    if (!system || !def) throw new Error('no Skadis hook');
    let n = 0;
    for (let k = 300; k <= 600; k += 5) {
      const v = k / 100;
      const sent = clampBoardT(v) ?? BOARD_T.default;
      expect(sent, String(v)).toBe(v);
      const { params, clamped } = effectiveParams(system, def, boardTParams('skadis', clampBoardT(v)));
      expect(clamped, String(v)).toEqual([]);
      expect(params.boardT, String(v)).toBe(v);
      n++;
    }
    expect(n).toBe(61);
  });
});

describe('copy/boardThickness', () => {
  it('names what is built, in mm as the fit lines write it', () => {
    expect(BOARD_T_LABEL).toBe('Board thickness');
    expect(BOARD_T_RESET_NAME).toBe('Reset Board thickness to 5 mm');
    expect(boardTBuilt(4)).toBe('Built for a board 4 mm thick.');
    expect(boardTBuiltBelow(4)).toBe('Built for a board 4 mm thick, set below.');
    expect(boardTBuilt(4.85)).toBe('Built for a board 4.85 mm thick.');
    expect(boardTValueText(5)).toBe('5 mm, the usual board');
    expect(boardTValueText(4)).toBe('4 mm, thinner than usual');
    expect(boardTValueText(5.5)).toBe('5.5 mm, thicker than usual');
  });
});
