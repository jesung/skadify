import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { FIT_TEST_BUILDING, FIT_TEST_CLOSE, FIT_TEST_DETAILS, FIT_TEST_DOWNLOAD, FIT_TEST_GET, FIT_TEST_PIECES, fitTestFile, fitTestWhat } from '../app/copy/fitTestPieces';
import { couponHintLines } from '../app/copy/fittest';
import { fitLetters, slotFitBoard } from '../app/fit';
import type { CouponState } from './CouponButton';
// No stylesheet import here, as in ui/FitTest.tsx: the file is shared with the /fit-test/ page. Its rules are in
// styles/fitTest.css, which every importer loads.

/**
 * The fit test's details and its download, in a pop-up (owner, 2026-12-17 evening: "If the user clicks the button, we
 * can share details in a pop-up with the actual download link"). A modal `<dialog>`: the browser keeps the focus
 * inside it, Escape closes it, and closing gives the focus back to the button that opened it; it is labelled by its
 * title. It says what the download holds as the engine builds it (owner decisions 20 and 33): the fit question's own
 * test pieces and no others, that they need no supports, and how to read each piece.
 */
function FitTestDetailsDialog({
  board,
  coupons,
  built,
  onDownload,
  onClose,
}: {
  board: string;
  coupons: CouponState;
  built: string | null;
  onDownload: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  // Before the paint: the pop-up is never in the page unopened.
  useLayoutEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const slots = slotFitBoard(board);
  const letters = fitLetters(board).map((l) => l.letter);
  return (
    <dialog ref={dialog} class="fit-dialog fit-details" data-testid="fit-details" aria-labelledby={title} onClose={onClose}>
      <div class="fit-dialog-head">
        <h2 id={title} data-testid="fit-details-title">
          {FIT_TEST_DETAILS}
        </h2>
        <button type="button" class="button fit-button" data-testid="fit-details-close" onClick={() => dialog.current?.close()}>
          {FIT_TEST_CLOSE}
        </button>
      </div>
      <p data-testid="fit-test-file" data-pieces={letters.length}>
        {fitTestFile(letters, slots)}
      </p>
      {built !== null && (
        <p class="card-warning" role="note" data-testid="fit-test-built">
          {built}
        </p>
      )}
      <button type="button" class="button button-primary fit-button" data-testid="fit-test-download" disabled={coupons.busy} onClick={onDownload}>
        {coupons.busy ? FIT_TEST_BUILDING : FIT_TEST_DOWNLOAD}
      </button>
      {coupons.error && (
        <p class="fit-error" role="alert" data-testid="fit-test-download-error">
          {coupons.error}
        </p>
      )}
      <h3 class="fit-details-heading">{FIT_TEST_PIECES}</h3>
      <ul class="fit-details-pieces" data-testid="fit-test-pieces">
        {couponHintLines(board).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </dialog>
  );
}

/**
 * The fit test wherever it is offered: one sentence that says what it is, then one button, which opens the pop-up
 * with the details and the download. `what` false leaves the sentence out where the screen has just said it.
 * `opened`: the pop-up is open from the start (the Fit step's own button was the press that asked for it).
 * `built`: a line of the pop-up, by the download, on what the pieces are built for when it is not the usual (L4c1),
 * shown as a warning (L4c2).
 */
export function FitTestOffer({
  board,
  coupons,
  what = true,
  opened = false,
  built = null,
  onDownload,
}: {
  board: string;
  coupons: CouponState;
  what?: boolean;
  opened?: boolean;
  built?: string | null;
  onDownload: () => void;
}) {
  const [open, setOpen] = useState(opened);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      {what && <p data-testid="fit-test-what">{fitTestWhat(slotFitBoard(board))}</p>}
      <button type="button" class="button fit-button" ref={opener} data-testid="fit-test-get" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {FIT_TEST_GET}
      </button>
      {open && (
        <FitTestDetailsDialog
          board={board}
          coupons={coupons}
          built={built}
          onDownload={onDownload}
          onClose={() => {
            setOpen(false);
            // The browser gives the focus back as the dialog closes; this holds where it does not.
            opener.current?.focus();
          }}
        />
      )}
    </>
  );
}
