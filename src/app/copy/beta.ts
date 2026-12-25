// Beta in the interface (DESIGN §7.1; owner, 2026-12-25): the one list of what skadify builds that has not been printed
// and tried yet. One entry a tag, its id and the line that says in plain words what was and was not printed. Deleting
// an entry's line removes that tag everywhere: its pill or suffix, its line, and for `apart` the listed form too.
// TODO.md's "Beta until the owner prints" says which print clears which line. (The board cards' own flag is
// copy/board.ts's `beta`.) Imports nothing: it is read by the later steps and by the /fit-test/ page (ui/FitAdjust.tsx),
// never by the first load.

/** The pill's word: the board cards' (`BOARD_BETA`, which the first load keeps; test/unit/beta.test.ts holds the two equal). */
export const BETA_WORD = 'Beta';

export type BetaId = 'boardT' | 'spacing' | 'hookWidth' | 'apart' | 'multiboard' | 'opengrid';

export const BETA: Readonly<Partial<Record<BetaId, string>>> = {
  boardT: 'Beta: only hooks for a 5 mm board have been printed and tried. Other thicknesses were checked on a computer model.',
  spacing: 'Beta: no part built with a Spacing has been printed and tried yet.',
  hookWidth: 'Beta: fit test pieces A, B and C have only been printed 4.6, 4.7 and 4.8 mm wide.',
  apart: 'Beta: only two hooks 40 mm apart have been printed and tried. Here hooks or tabs are further apart than that.',
  multiboard: 'Beta: Multiboard’s slot test pieces were printed once. No part has been hung on a board yet.',
  opengrid: 'Beta: nothing has been printed for openGrid yet.',
};

/** The `apart` line as said once under the comparison's columns, some of them marked (the one list of layouts that marks them). */
export const BETA_APART_LISTED = 'Beta: only two hooks 40 mm apart have been printed and tried. In a layout marked Beta, hooks or tabs are further apart than that.';

/** A tag's line; undefined for an id that has none, a string that is no tag's id among them (a board with no line). */
export const betaLine = (id: string, table: Readonly<Partial<Record<string, string>>> = BETA): string | undefined => (Object.hasOwn(table, id) ? table[id] : undefined);

/** After a fold's question, in words (the fold's title is underlined, so no pill stands in it). */
export const betaSuffix = (id: BetaId, table: Readonly<Partial<Record<BetaId, string>>> = BETA): string => (betaLine(id, table) === undefined ? '' : ` (${BETA_WORD})`);
