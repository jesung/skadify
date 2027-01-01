// The Beta tag (app/copy/beta.ts; DESIGN §7.1), for the later steps: it draws nothing for an id that was deleted from
// the list. Not a control: no focus, no press.
import { BETA_WORD, isBeta, type BetaId } from '../app/copy/beta';

/** The pill, in the board cards' style (styles/guided.css's `.g-beta`). */
export function BetaTag({ id }: { id: BetaId }) {
  return isBeta(id) ? (
    <span class="g-beta" data-testid={`beta-${id}`}>
      {BETA_WORD}
    </span>
  ) : null;
}
