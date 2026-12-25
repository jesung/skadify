// The Beta tag and its line (app/copy/beta.ts; DESIGN §7.1), for the later steps: both draw nothing for an id whose
// line was deleted. Neither is a control: no focus, no press.
import { BETA_APART_LISTED, BETA_WORD, betaLine, type BetaId } from '../app/copy/beta';

/** The pill, in the board cards' style (styles/guided.css's `.g-beta`). */
export function BetaTag({ id }: { id: BetaId }) {
  return betaLine(id) === undefined ? null : (
    <span class="g-beta" data-testid={`beta-${id}`}>
      {BETA_WORD}
    </span>
  );
}

/**
 * A tag's line, a paragraph read in order. `id`: a tag's id, or a board's (a board with no line draws nothing).
 * `listed`: the form said once under the comparison's columns (`apart` only).
 */
export function BetaLine({ id, listed = false }: { id: string; listed?: boolean }) {
  const line = betaLine(id);
  return line === undefined ? null : (
    <p class="step-note" data-testid={`beta-line-${id}`}>
      {listed ? BETA_APART_LISTED : line}
    </p>
  );
}
