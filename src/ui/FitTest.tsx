import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { FIT_NOT_SAVED, FIT_TEST_LETTERS_LEGEND, FIT_TEST_NONE, FIT_TEST_READING, fitResult, fitSaved, fitTestPick, fitTestTry } from '../app/copy/fitTestPieces';
import type { PointerVerb } from '../app/copy/pointer';
import { REMEMBER_OFF_LINE } from '../app/copy/rememberOff';
import { fitLetters, slotFitBoard } from '../app/fit';
import { rememberState } from '../app/settings';
import type { CouponState } from './CouponButton';
import { FitTestOffer } from './FitTestDetails';
// No stylesheet import here: this file is shared with the /fit-test/ page, and a stylesheet shared between two pages
// becomes a file of its own that the bundler fetches ahead of lockdown. The app's importers (FitStep and
// ui/LaterSteps.tsx's list) import styles/fitTest.css; the page imports its own copy (`?page`).

/**
 * Why a fit was not saved on this device: remembering is switched off (owner decision 28; the fixed line's own words),
 * or the browser's storage cannot be used. Either way the fit holds for this visit.
 */
export const fitNotSaved = (): string => (rememberState() === 'off' ? REMEMBER_OFF_LINE : FIT_NOT_SAVED);

/** What a letter's press gave: the test piece, and whether it was saved on this device. */
export interface FitResult {
  letter: string;
  saved: boolean;
}

/** `C fits: hooks set to Loose. Saved for your SKADIS board on this device.`, or why it was not saved. */
export function FitResultLine({ board, result }: { board: string; result: FitResult }) {
  const piece = fitLetters(board).find((l) => l.letter === result.letter);
  if (!piece) return null;
  return (
    <p class="fit-result" role="status" data-testid="fit-result">
      {fitResult(piece.letter, piece.word, slotFitBoard(board))} {result.saved ? fitSaved(board) : fitNotSaved()}
    </p>
  );
}

/**
 * The lettered fit test (combined spec §8b; fable-review change 5): get the test pieces, try them on the real board,
 * answer with a letter. The first step is one sentence that says what the fit test is and one button; the button opens
 * the pop-up with the details and the download (ui/FitTestDetails.tsx; owner, 2026-12-17 evening). Each letter is
 * named with its notches, as the engine's map has them, so a test piece whose letter printed badly can still be
 * answered. `tip` is what only the Fit step adds (the tip for the loaded part).
 */
export function FitTest({
  board,
  verb,
  coupons,
  picked = null,
  what = true,
  opened = false,
  built = null,
  tip = null,
  onDownload,
  onLetter,
  onNone,
}: {
  board: string;
  verb: PointerVerb;
  coupons: CouponState;
  /** The letter answered, shown pressed. */
  picked?: string | null;
  /** False where the screen has just said what a fit test is (the /fit-test/ page). */
  what?: boolean;
  /** The pop-up with the details and the download is open from the start (ui/FitTestDetails.tsx). */
  opened?: boolean;
  /** In the pop-up, by the download: what the pieces are built for when it is not the usual (L4c1). */
  built?: string | null;
  /** Under the reading help. */
  tip?: ComponentChildren;
  onDownload: () => void;
  onLetter: (letter: string) => void;
  onNone: () => void;
}) {
  const slots = slotFitBoard(board);
  const letters = fitLetters(board);
  return (
    <div class="fit-test" data-testid="fit-test" data-board={board}>
      <ol class="fit-test-steps">
        <li>
          <FitTestOffer board={board} coupons={coupons} what={what} opened={opened} built={built} onDownload={onDownload} />
        </li>
        <li>
          <p data-testid="fit-test-try">{fitTestTry(letters.map((l) => l.letter), slots)}</p>
        </li>
        <li>
          <p data-testid="fit-test-pick">{fitTestPick(verb, slots)}</p>
          <div class="fit-letters" role="group" aria-label={FIT_TEST_LETTERS_LEGEND}>
            {letters.map((l) => (
              <button key={l.letter} type="button" class="button fit-button fit-letter" data-testid={`fit-letter-${l.letter}`} aria-pressed={picked === l.letter} onClick={() => onLetter(l.letter)}>
                {l.label}
              </button>
            ))}
          </div>
          <p class="fit-note">{FIT_TEST_READING}</p>
          {tip}
        </li>
      </ol>
      <button type="button" class="fit-link" data-testid="fit-test-none" onClick={onNone}>
        {FIT_TEST_NONE}
      </button>
    </div>
  );
}

/**
 * The fit test on its own, with no model and no Fit step around it: the dialog of Model's and Board's link and the
 * /fit-test/ page. A letter saves the board's fit at once; `None of them fit` shows `adjust`, the screen's own Adjust
 * (the slider, ui/FitAdjust.tsx's `FitAdjustAlone`).
 */
export function FitTestAlone({
  board,
  verb,
  coupons,
  what = true,
  adjust,
  onDownload,
  onLetter,
}: {
  board: string;
  verb: PointerVerb;
  coupons: CouponState;
  what?: boolean;
  /** What `None of them fit` opens; `fresh` changes when a letter is answered (a key: an adjusted value's line goes). */
  adjust: (fresh: number) => ComponentChildren;
  onDownload: () => void;
  /** Saves the letter's fit; whether it was saved on this device, null for an unknown letter. */
  onLetter: (letter: string) => boolean | null;
}) {
  const [result, setResult] = useState<FitResult | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [answers, setAnswers] = useState(0);
  // Another board: its own test, from the start.
  useEffect(() => {
    setResult(null);
    setAdjusting(false);
  }, [board]);
  return (
    <div class="fit-alone">
      <FitTest
        board={board}
        verb={verb}
        coupons={coupons}
        what={what}
        picked={result?.letter ?? null}
        onDownload={onDownload}
        onLetter={(letter) => {
          const saved = onLetter(letter);
          if (saved === null) return;
          setAnswers((n) => n + 1);
          // A letter is the answer: Adjust closes, so no later change of its value can leave this result standing.
          setAdjusting(false);
          setResult({ letter, saved });
        }}
        onNone={() => {
          setResult(null);
          setAdjusting(true);
        }}
      />
      {adjusting && adjust(answers)}
      {result && <FitResultLine board={board} result={result} />}
    </div>
  );
}
