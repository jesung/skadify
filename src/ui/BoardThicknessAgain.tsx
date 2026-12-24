import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { BOARD_T } from '../app/boardThickness';
import { applyBoardThickness, asksAgain, boardTConfirmed, confirmBoardT, neverAskAgain, neverAsked } from '../app/boardThicknessAsk';
import type { Controller } from '../app/controller';
import { BOARD_T_AGAIN_NEVER, BOARD_T_AGAIN_STANDARD, boardTAgainKeep, boardTAgainLines, boardTAgainTitle, boardTAgainUnsaved } from '../app/copy/boardThickness';
// Its rules are the fit test pop-up's (styles/fitTest.css) and the device paragraph's buttons (styles/deviceNote.css).

/**
 * A return visit with a remembered thickness (L4c2b; owner, 2026-12-24: "Use it, ask again, with the option to dismiss
 * this popup"): asked once per visit, over the first card that names the thickness (`named`), so before its build can
 * be downloaded or a drawer opened. A modal `<dialog>`, as the typed pop-up's (ui/BoardThicknessAsk.tsx); no backdrop
 * close. Opening and closing change nothing: the thickness changes only on "Use the standard 5 mm". Keep and Escape
 * confirm it for the visit; "Don't ask me again on this device" also stores that, beside the thickness, and is offered
 * only while that thickness is stored. Renders nothing unless the pop-up is wanted or raised. One host, in GuidedLater:
 * never under a hidden ancestor, and not mounted while a drawer is open.
 */
export function BoardThicknessAgain({ controller, thick, named }: { controller: Controller; thick: number | null; named: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const title = useId();
  // Raised: shown as a modal and not yet answered. `stored`: this thickness was stored when it was raised.
  const [raised, setRaised] = useState<{ stored: boolean } | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  // The close step runs once per raise: by the button pressed, else by the dialog's `close` event (Escape).
  const answered = useRef(true);
  const unconfirmed = thick !== null && named && !boardTConfirmed(controller);
  // The settings are read only when the rest holds (the getter clones).
  const wanted = asksAgain(thick, named, !unconfirmed, unconfirmed && neverAsked(controller, thick));
  const shown = thick !== null && (wanted || raised !== null);

  // Every render, before the paint: a card that names the thickness is not painted without the pop-up over it. Never
  // over another modal (Feedback's, in the header): it waits closed, and is raised in the task that closes that one
  // (its `close` event comes a task later, when a press could already have reached the card).
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d || d.open || raised !== null) return;
    const raise = (): boolean => {
      if (d.open || document.querySelector('dialog[open]') !== null) return false;
      answered.current = false;
      setRaised({ stored: controller.useSettings().storedThickness() === thick });
      d.showModal();
      return true;
    };
    if (raise()) return;
    const waiting = new MutationObserver(() => {
      if (raise()) waiting.disconnect();
    });
    waiting.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => waiting.disconnect();
  });

  if (!shown) return null;
  /** After the dialog has closed: confirmed for the visit, the focus to the card's title, then the standard if asked. */
  const closed = (standard: boolean): void => {
    if (answered.current) return;
    answered.current = true;
    confirmBoardT(controller);
    setRaised(null);
    setUnsaved(false);
    document.getElementById('g-title')?.focus({ preventScroll: true });
    // Last: the redraw that takes the line away never removes an open dialog.
    if (standard) applyBoardThickness(controller, BOARD_T.default);
  };
  // In the button's own press, not from the `close` event: no press reaches the card between an answer and its effect.
  const answer = (standard: boolean): void => {
    dialog.current?.close();
    closed(standard);
  };
  const never = (): void => {
    if (neverAskAgain(controller, thick)) return answer(false);
    // Not stored (the record went meanwhile, or the write failed): said, and the button goes; the focus first.
    keep.current?.focus();
    setUnsaved(true);
  };
  return (
    <dialog ref={dialog} class="fit-dialog fit-details" data-testid="board-t-again" aria-labelledby={title} onClose={() => closed(false)}>
      <div class="fit-dialog-head">
        <h2 id={title} data-testid="board-t-again-title">
          {boardTAgainTitle(thick)}
        </h2>
      </div>
      {boardTAgainLines(thick).map((line) => (
        <p key={line}>{line}</p>
      ))}
      {unsaved && (
        <p class="fit-error" role="alert" data-testid="board-t-again-unsaved">
          {boardTAgainUnsaved(thick)}
        </p>
      )}
      <div class="saved-actions">
        <button ref={keep} type="button" class="button button-primary fit-button" autofocus data-testid="board-t-again-keep" onClick={() => answer(false)}>
          {boardTAgainKeep(thick)}
        </button>
        <button type="button" class="button fit-button" data-testid="board-t-again-standard" onClick={() => answer(true)}>
          {BOARD_T_AGAIN_STANDARD}
        </button>
        {raised?.stored === true && !unsaved && (
          <button type="button" class="button fit-button" data-testid="board-t-again-never" onClick={never}>
            {BOARD_T_AGAIN_NEVER}
          </button>
        )}
      </div>
    </dialog>
  );
}
