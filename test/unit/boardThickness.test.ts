// The SKADIS board thickness the user sets (L4c1): one source for its range, what is sent, and what is named.
import { describe, expect, it } from 'vitest';
import { BOARD_T, boardTParams, setBoardT, validBoardT } from '../../src/app/boardThickness';
import {
  BOARD_T_ASK_KEEP,
  BOARD_T_ASK_TITLE,
  BOARD_T_LABEL,
  BOARD_T_REFUSED,
  BOARD_T_RESET_NAME,
  boardTAgainLines,
  boardTAgainTitle,
  boardTAskLines,
  boardTAskUse,
  boardTBuilt,
  boardTBuiltBelow,
  boardTDraft,
  boardTUse,
  boardTValueText,
} from '../../src/app/copy/boardThickness';
import { connectorOf, effectiveParams, systemOf } from '../../src/systems/registry';
import { SKADIS_PARAMS } from '../../src/systems/skadis';

describe('app/boardThickness', () => {
  it('BOARD_T is the registry’s ParamDef: 5.0, 3.0 to 8.0 in steps of 0.05, "Board thickness"', () => {
    expect(BOARD_T).toBe(SKADIS_PARAMS.find((d) => d.key === 'boardT'));
    expect(BOARD_T).toMatchObject({ label: 'Board thickness', default: 5, min: 3, max: 8, step: 0.05, unit: 'mm' });
  });

  it('validBoardT takes a value in range to 0.01 mm, the standard included; nothing else', () => {
    for (const v of [3, 6, 5, 4, 4.83, 4.85, 5.01, 3.01, 5.99, 8, 6.01, 7.99]) expect(validBoardT(v), String(v)).toBe(true);
    for (const v of [2.99, 8.01, 45, -4, 0, 4.834, 4.825, 4.8300001, NaN, Infinity, -Infinity]) expect(validBoardT(v), String(v)).toBe(false);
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

  it('every thickness to 0.01 mm is valid and is built exactly: the engine neither clamps nor moves it (N1(1) is not reached)', () => {
    const system = systemOf('skadis');
    const def = system && connectorOf(system, 'skadis.hook');
    if (!system || !def) throw new Error('no Skadis hook');
    let n = 0;
    for (let i = 300; i <= 800; i++) {
      const v = i / 100;
      expect(validBoardT(v), String(v)).toBe(true);
      // As the controller stores it: the standard sends no param.
      const { params, clamped } = effectiveParams(system, def, boardTParams('skadis', v === BOARD_T.default ? null : v));
      expect(clamped, String(v)).not.toContain('boardT');
      expect(params.boardT, String(v)).toBe(v);
      n++;
    }
    expect(n).toBe(501);
  });
});

describe('copy/boardThickness', () => {
  it('names what is built, in mm as the fit lines write it', () => {
    expect(BOARD_T_LABEL).toBe('Board thickness');
    expect(BOARD_T_RESET_NAME).toBe('Reset Board thickness to 5 mm');
    expect(boardTBuilt(4)).toBe('Not the standard board: built for a board 4 mm thick.');
    expect(boardTBuiltBelow(4)).toBe('Not the standard board: built for a board 4 mm thick, set below.');
    expect(boardTBuilt(4.83)).toBe('Not the standard board: built for a board 4.83 mm thick.');
    expect(boardTValueText(5)).toBe('5 mm, the usual board');
    expect(boardTValueText(4)).toBe('4 mm, thinner than usual');
    expect(boardTValueText(5.5)).toBe('5.5 mm, thicker than usual');
  });

  it('the draft, its button and the three refusals (L4c2)', () => {
    expect(boardTUse(4)).toBe('Use 4 mm');
    expect(boardTDraft(4.75)).toBe('4.75 mm is not in use yet. Press Use 4.75 mm.');
    expect(BOARD_T_REFUSED.number('thick', 5)).toBe('“thick” is not a number, so it cannot be used. The thickness is still 5 mm.');
    expect(BOARD_T_REFUSED.range('45', 5)).toBe('45 is outside 3 to 8 mm, so it cannot be used. The thickness is still 5 mm.');
    expect(BOARD_T_REFUSED.decimals('4.834', 4)).toBe('4.834 has more than two decimals, so it cannot be used. The thickness is still 4 mm.');
    // What was typed is repeated up to 12 characters, and the cut is shown.
    expect(BOARD_T_REFUSED.number('twelve chars', 5)).toContain('“twelve chars”');
    expect(BOARD_T_REFUSED.number('thirteen char', 5)).toContain('“thirteen cha…”');
    // The cut never halves a character written as two code units.
    expect(BOARD_T_REFUSED.number(`${'a'.repeat(11)}\u{1F600}b`, 5)).toContain(`“${'a'.repeat(11)}\u{1F600}…”`);
    expect(BOARD_T_REFUSED.number(`${'a'.repeat(11)}\u{1F600}`, 5)).toContain(`“${'a'.repeat(11)}\u{1F600}”`);
    expect(BOARD_T_REFUSED.range('9'.repeat(400), 5)).toBe(`${'9'.repeat(12)}… is outside 3 to 8 mm, so it cannot be used. The thickness is still 5 mm.`);
  });

  it('the pop-up names the value and the standard, says to measure, and what the risk is (L4c2)', () => {
    expect(BOARD_T_ASK_TITLE).toBe('Outside the SKÅDIS standard');
    expect(boardTAskLines(4)).toEqual([
      'A SKÅDIS board is 5 mm thick. You set 4 mm.',
      'Measure your board first: hooks built for the wrong thickness may not go in, or may hang loose.',
    ]);
    // Owner, 2027-01-01: what was printed is not said in either pop-up.
    for (const v of [4, 8]) for (const l of [...boardTAskLines(v), ...boardTAgainLines(v)]) expect(l, l).not.toMatch(/printed|computer model/);
    expect(boardTAskLines(8)).toHaveLength(2);
    expect(boardTAgainLines(8)).toHaveLength(2);
    expect(boardTAskUse(4.83)).toBe('Build for a 4.83 mm board');
    // 8 is said with a vowel first, and is the only such value from 3 to 8.
    expect(boardTAskUse(8)).toBe('Build for an 8 mm board');
    expect(boardTAgainTitle(8)).toBe('Still an 8 mm board?');
    expect(boardTAgainTitle(4)).toBe('Still a 4 mm board?');
    for (let i = 300; i < 800; i++) {
      expect(boardTAskUse(i / 100), String(i)).toMatch(/^Build for a \d/);
      expect(boardTAgainTitle(i / 100), String(i)).toMatch(/^Still a \d/);
    }
    expect(BOARD_T_ASK_KEEP).toBe('Keep the standard 5 mm');
  });
});
