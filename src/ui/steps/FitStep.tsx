import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { FIT_REMEMBERED_UNTESTED, FIT_WORD, mm, testedReason } from '../../app/copy/fit';
import {
  FIT_ADJUST,
  FIT_ADJUST_CLOSE,
  FIT_HELP,
  FIT_NO_BOARD,
  FIT_SKIP,
  FIT_TEST_AGAIN,
  FIT_TEST_BACK,
  FIT_TEST_FIRST,
  FIT_UNTESTED,
  FIT_USE,
  FIT_USUAL_REASON,
  FIT_WORDS_LEGEND,
  fitNarrowerLine,
  fitQuestion,
  fitSpacingLine,
  fitUseUntested,
  hookLine,
  SLOT_ADJUST_HELP,
  slotLine,
} from '../../app/copy/fitPanel';
import { FIT_NONE_HELP, fitTestWhat } from '../../app/copy/fitTestPieces';
import { setBoardT } from '../../app/boardThickness';
import { boardTBuilt, boardTBuiltBelow } from '../../app/copy/boardThickness';
import { spacingValue } from '../../app/copy/spacing';
import { dayText, FIT_WORDS, fitLetters, fitValue, valueOfWord, wordOfValue, type FitName } from '../../app/fit';
import { holeWidth } from '../../app/fitHole';
import type { Mark as MarkKind } from '../../app/flow';
import { selectedSuggestion, type FitState, type PlaceState } from '../../app/store';
import type { CouponState } from '../CouponButton';
import { BetaTag } from '../Beta';
import { BoardThickness } from '../BoardThickness';
import { SlotFit } from '../controls/SlotFit';
import { FitAdjust } from '../FitAdjust';
import { FitResultLine, FitTest, type FitResult } from '../FitTest';
import { FitTestTip } from '../FitTestNotes';
import { Mark } from '../Mark';
import { Panel, PrimaryOverride, type Primary } from '../Panel';
import { DeviceNote } from '../DeviceNote';
import { SpacingFit } from '../SpacingFit';
import { usePointerVerb } from '../usePointer';
import '../styles/steps/fit.css';
import '../styles/fitTest.css';
import '../styles/fitAdjust.css';

/**
 * Fit (step 7; B4; combined spec §8): three words for how tight, with the one number behind them under Adjust, the
 * untested state in words, one sentence on what a fit test is, the lettered fit test, and Spacing (owner decision 19; ui/SpacingFit.tsx). The panel says
 * what is built (owner decision 20): the fit's number, the hooks narrowed for the print position (owner decision 32),
 * a Spacing and, as a warning, a board thickness that is not the usual (L4c1, L4c2; ui/BoardThickness.tsx), each
 * where it applies.
 *
 * The step waits for a press of its own (owner decision 17), and nothing here answers it but its buttons. Untested,
 * the panel's primary opens the fit test with its pop-up (the details and the download) by the same press; it answers
 * nothing (`answers: false`), and `Use Normal, untested` or `No board nearby?` answer; tested, the primary `Use this
 * fit` answers. A clicked letter of the fit test is the answer (owner, 2026-12-17: a clicked answer moves on): the fit
 * is saved and the step answered by that press; `None of them fit` opens Adjust and waits. A remembered fit is
 * pre-filled and still waits. Reopened from the review (B5's `PrimaryOverride`), the button that answers is always the panel's primary,
 * which then reads `Back to the review`, and the fit test is the second button. `fit-primary` is the test id of
 * whichever button answers.
 */
export function FitStep({
  shown,
  board,
  slots,
  fit,
  remembered,
  answered,
  narrowed,
  spacing,
  boardT,
  onBoardT,
  place,
  coupons,
  onCoupons,
  onValue,
  onLetter,
  onNoBoard,
  onPrimary,
}: {
  shown: boolean;
  /** The chosen board's system id. */
  board: string;
  slots: boolean;
  fit: FitState | null;
  /** The fit came from storage (`remembered.fit`). */
  remembered: boolean;
  /** The step has been answered: the untested line is no longer a warning. */
  answered: boolean;
  /** The hooks' width, mm, while the shown build has them narrower than set for the print position (owner decision 32). */
  narrowed: { built: number; set: number } | null;
  /** Fit's Spacing, percent: the part is built with it, and the panel says so. */
  spacing: number;
  /** The SKADIS board's thickness the user set, mm; null: the usual board. The hooks are built for it, and the panel says so. */
  boardT: number | null;
  /** A thickness the user applied with the control's own button: put in use and remembered. */
  onBoardT: (mm: number) => void;
  place: PlaceState | null;
  coupons: CouponState;
  /** The fit test's download. */
  onCoupons: () => void;
  /** A word or Adjust. */
  onValue: (value: number) => void;
  /**
   * The fit test's letter: the fit is that test piece's and the step is answered. Whether it was saved on this device,
   * null for an unknown letter.
   */
  onLetter: (letter: string) => boolean | null;
  onNoBoard: () => void;
  onPrimary: () => void;
}) {
  const verb = usePointerVerb();
  const returning = useContext(PrimaryOverride)?.step === 'fit';
  const [testing, setTesting] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [none, setNone] = useState(false);
  const [result, setResult] = useState<FitResult | null>(null);
  // Another board: its own fit, from the start.
  useEffect(() => {
    setTesting(false);
    setAdjusting(false);
    setNone(false);
    setResult(null);
  }, [board]);

  // Into the fit test and back the pressed button goes away: the focus moves to the question, not to the page (§9.8).
  const wasTesting = useRef(testing);
  useEffect(() => {
    if (wasTesting.current === testing) return;
    wasTesting.current = testing;
    // Not when a letter answered the step: the frame has moved the focus to the next step's question.
    if (shown) document.getElementById('q-fit')?.focus({ preventScroll: true });
  }, [testing]);

  const value = fitValue(board, fit);
  const word = wordOfValue(board, value);
  const tested = fit?.testedOn ?? null;
  const mark: MarkKind = fit === null ? 'chosen-for-you' : remembered ? 'remembered' : 'you-chose';
  const reason = fit === null ? FIT_USUAL_REASON : tested !== null ? testedReason(dayText(tested), board) : remembered ? FIT_REMEMBERED_UNTESTED : null;
  // The result line stays while the fit is still the one that letter gave.
  const piece = result && fitLetters(board).find((l) => l.letter === result.letter);
  const resultShown = result !== null && piece !== undefined && piece !== null && tested !== null && piece.value === value;
  const connectors = selectedSuggestion(place)?.placement.items.filter((i) => i.role === 'primary').length ?? null;
  const spaced = spacing !== 0;
  const thick = setBoardT(board, boardT);

  if (testing) {
    return (
      <Panel step="fit" shown={shown} question={fitQuestion(slots)} help={FIT_HELP} primary={null}>
        {/* The test pieces are built for the set board too (L4c1): said here and by the download in the pop-up. */}
        {thick !== null && (
          <p class="card-warning" role="note" data-testid="fit-board-t">
            {boardTBuilt(thick)}
          </p>
        )}
        <FitTest
          board={board}
          verb={verb}
          coupons={coupons}
          built={thick === null ? null : boardTBuilt(thick)}
          // The step's own view said what a fit test is, by the button that opened this.
          what={false}
          // That button asked for the fit test: its pop-up is open by the same press.
          opened
          tip={<FitTestTip connectors={connectors} slots={slots} />}
          onDownload={onCoupons}
          onLetter={(letter) => {
            const saved = onLetter(letter);
            if (saved === null) return;
            setResult({ letter, saved });
            setNone(false);
            setTesting(false);
          }}
          onNone={() => {
            setNone(true);
            setAdjusting(true);
            setTesting(false);
          }}
        />
        <button type="button" class="fit-link" data-testid="fit-test-back" onClick={() => setTesting(false)}>
          {FIT_TEST_BACK}
        </button>
        {/* The paragraph about this device stays on the test's screen too: a letter's fit is saved from here. */}
        {shown && <DeviceNote />}
      </Panel>
    );
  }

  const openTest = (): void => setTesting(true);
  const answers: Primary = { label: tested === null ? fitUseUntested(word) : FIT_USE, onClick: onPrimary, testId: 'fit-primary' };
  // Untested and asked in the flow's own turn: the fit test is the first thing offered. It opens the test and answers
  // nothing, so the frame never takes its press for the step's answer.
  const testFirst = tested === null && !returning;
  const primary: Primary = testFirst ? { label: FIT_TEST_FIRST, onClick: openTest, testId: 'fit-test-open', answers: false } : answers;
  return (
    <Panel step="fit" shown={shown} question={fitQuestion(slots)} help={FIT_HELP} primary={primary}>
      <fieldset class="segmented fit-words" data-testid="fit-words">
        <legend>{FIT_WORDS_LEGEND}</legend>
        {/* In the order of the number beside them, rising left to right, as Adjust's slider runs: a Skadis hook's
            width rises from Loose to Snug; a Slot fit's percent rises from Snug to Loose. */}
        {(slots ? FIT_WORDS : [...FIT_WORDS].reverse()).map((w: FitName) => (
          <label key={w} class="segment">
            <input type="radio" name="fit-word" value={w} checked={word === w} autocomplete="off" data-testid={`fit-word-${w}`} onChange={() => onValue(valueOfWord(board, w))} />
            <span>{FIT_WORD[w]}</span>
          </label>
        ))}
      </fieldset>
      <p class="fit-value" data-testid="fit-value" data-word={word} data-tested={tested !== null ? '1' : '0'}>
        {FIT_WORD[word]} · <Mark mark={mark} reason={reason} />
      </p>
      {tested === null && (
        <p class={answered ? 'fit-untested fit-untested-kept' : 'fit-untested'} data-testid="fit-untested">
          {FIT_UNTESTED}
        </p>
      )}
      {resultShown && result && <FitResultLine board={board} result={result} />}
      <p class="step-note fit-small" data-testid="fit-small">
        <span data-testid="fit-number">{slots ? slotLine(value) : hookLine(value, holeWidth())}</span>{' '}
        <button type="button" class="fit-link" data-testid="fit-adjust-open" aria-expanded={adjusting} onClick={() => setAdjusting(!adjusting)}>
          {adjusting ? FIT_ADJUST_CLOSE : FIT_ADJUST}
        </button>
        {/* Outside the button: its text and name stay as they were. Skadis only: a slot board is Beta as a whole. */}
        {!slots && <BetaTag id="hookWidth" />}
      </p>
      {narrowed && !slots && (
        <p class="step-note" data-testid="fit-narrower">
          {fitNarrowerLine(mm(narrowed.built), mm(narrowed.set - narrowed.built))}
        </p>
      )}
      {spaced && (
        <p class="step-note" data-testid="fit-spacing">
          {fitSpacingLine(spacingValue(spacing))}
        </p>
      )}
      {thick !== null && (
        <p class="card-warning" role="note" data-testid="fit-board-t">
          {boardTBuiltBelow(thick)}
        </p>
      )}
      {shown && adjusting && !slots && <FitAdjust board={board} value={value} note={none ? FIT_NONE_HELP : null} onCommit={onValue} />}
      {/* Today's Slot fit control stays mounted, hidden until Adjust opens: it settles its own state after mounting. */}
      {slots && (
        <div class="fit-adjust" data-testid="fit-adjust" hidden={!adjusting}>
          {/* Which way to go is said once, in the slider's own − and +, after None of them fit too. */}
          <SlotFit key={board} value={value} onCommit={onValue} help={SLOT_ADJUST_HELP} />
        </div>
      )}
      {/* Spacing (owner decision 19), behind its fold: the setting and its warning for the chosen layout. */}
      <SpacingFit place={place} slots={slots} />
      {/* The board's thickness (L4c1), behind its fold: Skadis only, the slot boards have none to set. */}
      {!slots && <BoardThickness value={boardT} shown={shown} onApply={onBoardT} />}
      {/* What a fit test is, once, where it is offered (owner, 2026-12-17 evening); its details are in the test's pop-up. */}
      <p class="fit-test-what" data-testid="fit-test-what">
        {fitTestWhat(slots)}
      </p>
      {tested === null ? (
        testFirst ? (
          // The fit test is the panel's primary; the two ways on without it are text buttons on one line.
          <p class="fit-ways fit-skip">
            <span>{FIT_SKIP}</span>
            <button type="button" class="fit-link" data-testid="fit-primary" onClick={onPrimary}>
              {answers.label}
            </button>
            <button type="button" class="fit-link" data-testid="fit-no-board" onClick={onNoBoard}>
              {FIT_NO_BOARD}
            </button>
          </p>
        ) : (
          <div class="fit-ways">
            <button type="button" class="button fit-button" data-testid="fit-test-open" onClick={openTest}>
              {FIT_TEST_FIRST}
            </button>
            <button type="button" class="fit-link" data-testid="fit-no-board" onClick={onNoBoard}>
              {FIT_NO_BOARD}
            </button>
          </div>
        )
      ) : (
        <button type="button" class="fit-link" data-testid="fit-test-again" onClick={openTest}>
          {FIT_TEST_AGAIN}
        </button>
      )}
      {/* One paragraph about this device, beside the remembered fit (owner decision 28): saved per board, unless it says not. */}
      {shown && <DeviceNote />}
    </Panel>
  );
}
