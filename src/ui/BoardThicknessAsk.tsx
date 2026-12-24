import { useId, useLayoutEffect, useRef } from 'preact/hooks';
import { BOARD_T_ASK_KEEP, BOARD_T_ASK_TITLE, boardTAskLines, boardTAskUse } from '../app/copy/boardThickness';
// Its rules are the fit test pop-up's (styles/fitTest.css) and the device paragraph's buttons (styles/deviceNote.css).

/**
 * Asked as the thickness leaves the standard (L4c2; owner, 2026-12-24: "a clear pop-up that this is outside of the
 * Skadis standard and asks the user to verify the thickness / accept risks"). A modal `<dialog>`, as the fit test's
 * details: the browser keeps the focus inside it and Escape closes it; no backdrop close. It opens on the button that
 * keeps the standard. `onUse` applies `mm`; the other button and Escape change nothing. `onClose` after either.
 */
export function BoardThicknessAsk({ mm, onUse, onClose }: { mm: number; onUse: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  // Before the paint: the pop-up is never in the page unopened.
  useLayoutEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={dialog} class="fit-dialog fit-details" data-testid="board-t-ask" aria-labelledby={title} onClose={onClose}>
      <div class="fit-dialog-head">
        <h2 id={title} data-testid="board-t-ask-title">
          {BOARD_T_ASK_TITLE}
        </h2>
      </div>
      {boardTAskLines(mm).map((line) => (
        <p key={line}>{line}</p>
      ))}
      <div class="saved-actions">
        <button
          type="button"
          class="button button-primary fit-button"
          data-testid="board-t-ask-use"
          onClick={() => {
            onUse();
            dialog.current?.close();
          }}
        >
          {boardTAskUse(mm)}
        </button>
        <button type="button" class="button fit-button" autofocus data-testid="board-t-ask-keep" onClick={() => dialog.current?.close()}>
          {BOARD_T_ASK_KEEP}
        </button>
      </div>
    </dialog>
  );
}
