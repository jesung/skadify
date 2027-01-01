// Beta in the interface (DESIGN §7.1; owner, 2026-12-25 and 2027-01-01): the one list of what skadify builds that has
// not been printed and tried yet. A tag is a word, the pill or "(Beta)", and no line says what was printed: the list is
// ids. Deleting an id from `BETA` removes that tag everywhere, its pill or its suffix. TODO.md's "Beta until the owner
// prints" says which print clears which id. (The board cards' own flag is copy/board.ts's `beta`.) Imports nothing: it
// is read by the later steps, never by the first load or the /fit-test/ page.

/** The pill's word: the board cards' (`BOARD_BETA`, which the first load keeps; test/unit/beta.test.ts holds the two equal). */
export const BETA_WORD = 'Beta';

export type BetaId = 'boardT' | 'spacing' | 'hookWidth' | 'apart';

export const BETA: readonly BetaId[] = ['boardT', 'spacing', 'hookWidth', 'apart'];

/** The id still carries its tag. */
export const isBeta = (id: BetaId, list: readonly BetaId[] = BETA): boolean => list.includes(id);

/** After a fold's question, in words (the fold's title is underlined, so no pill stands in it). */
export const betaSuffix = (id: BetaId, list: readonly BetaId[] = BETA): string => (isBeta(id, list) ? ` (${BETA_WORD})` : '');
