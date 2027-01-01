import { useId, useState } from 'preact/hooks';
import { ADJUST_LOOSE_END, ADJUST_TIGHT_END, adjustMarks, adjustValueText, fitAdjusted, fitNotOffered, HOOK_ADJUST_LABEL, HOOK_NONE_HELP, SLOT_ADJUST_LABEL } from '../app/copy/fitAdjust';
import { FIT_NONE_HELP, pct } from '../app/copy/fitTestPieces';
import { mm } from '../app/copy/fitWords';
import { adjustSteps, clampFit, FIT_WORDS, slotFitBoard, valueOfWord, wordOfValue } from '../app/fit';
import { fitNotSaved } from './FitTest';
// No stylesheet import here, as in ui/FitTest.tsx: the file is shared with the /fit-test/ page. The app's importers
// (FitStep and ui/LaterSteps.tsx's list) import styles/fitAdjust.css; the page imports its own copy.

/** The board's fit value as its lines write it: `4.6 mm` or `+1.0 %`. */
export const fitValueText = (board: string, value: number): string => (slotFitBoard(board) ? pct(value) : mm(value));

/**
 * Adjust: the one number for this board (combined spec §8a), a slider over the values it offers (`adjustSteps`), its
 * number rising left to right (owner, 2026-12-18): the hook width on Skadis, 4.4 to 4.7 with the three words marked
 * (owner decision 79), so narrow (loose) is on the left; the Slot fit on slot boards, so Snug is on the left. It
 * commits on release and on each key. (The Fit step shows today's Slot fit slider and text box on slot boards instead; this one also serves the
 * dialog of `I printed a fit test` and the /fit-test/ page.)
 */
export function FitAdjust({ board, value, note = null, onCommit }: { board: string; value: number; note?: string | null; onCommit: (value: number) => void }) {
  const id = useId();
  const slots = slotFitBoard(board);
  // `adjustSteps` runs tight → loose: a Skadis hook's width falls along it, so the slider shows it the other way round.
  const offered = slots ? adjustSteps(board) : [...adjustSteps(board)].reverse();
  const kept = clampFit(board, value);
  // A width in use that Adjust no longer offers stays, as one more stop at its end, until the slider is moved off it.
  const steps = offered.includes(kept) ? offered : [...offered, kept].sort((a, b) => a - b);
  const index = Math.max(0, steps.indexOf(kept));
  const marks = slots ? [] : [...FIT_WORDS].reverse().map((w) => valueOfWord(board, w));
  // While the slider moves it shows its own position; once committed it follows the value again.
  const [draft, setDraft] = useState<number | null>(null);
  const at = draft ?? index;
  const shown = steps[at] ?? value;
  return (
    <div class="fit-adjust" data-testid="fit-adjust">
      <label class="fit-adjust-label" for={id}>
        {slots ? SLOT_ADJUST_LABEL : HOOK_ADJUST_LABEL}
      </label>
      <div class="fit-adjust-row">
        <span aria-hidden="true">{slots ? ADJUST_TIGHT_END : steps[0]}</span>
        <input
          id={id}
          type="range"
          class="fit-adjust-range"
          min={0}
          max={steps.length - 1}
          step={1}
          value={at}
          autocomplete="off"
          list={slots ? undefined : `${id}m`}
          aria-valuetext={adjustValueText(fitValueText(board, shown), wordOfValue(board, shown))}
          data-testid="fit-adjust-range"
          onInput={(e) => setDraft(Number((e.currentTarget as HTMLInputElement).value))}
          onChange={() => {
            // The position the last input event gave: by now the element may show the committed value again.
            const next = steps[at];
            setDraft(null);
            if (next !== undefined && next !== value) onCommit(next);
          }}
        />
        <span aria-hidden="true">{slots ? ADJUST_LOOSE_END : steps[steps.length - 1]}</span>
        <output class="fit-adjust-value" for={id} data-testid="fit-adjust-value">
          {fitValueText(board, shown)}
        </output>
      </div>
      {!slots && (
        <>
          <datalist id={`${id}m`}>
            {marks.map((v) => (
              <option key={v} value={steps.indexOf(v)} />
            ))}
          </datalist>
          <p class="fit-note" data-testid="fit-adjust-marks">
            {adjustMarks(marks.map((v) => [wordOfValue(board, v), v]))}
          </p>
          {!offered.includes(kept) && (
            <p class="fit-note" data-testid="fit-not-offered">
              {fitNotOffered(fitValueText(board, kept))}
            </p>
          )}
        </>
      )}
      <FitNote note={note} />
    </div>
  );
}

/** The line under Adjust after `None of them fit`. */
export function FitNote({ note }: { note: string | null }) {
  return note ? (
    <p class="fit-note" data-testid="fit-adjust-note">
      {note}
    </p>
  ) : null;
}

/**
 * Adjust under the fit test on its own (the dialog of `I printed a fit test`, the /fit-test/ page), after `None of them fit`: the slider
 * with which way to go, and the line that says the value was saved, untested. Its caller keys it by the board and by
 * the letters answered: after a letter, the letter's line stands and this one goes.
 */
export function FitAdjustAlone({ board, value, onValue }: { board: string; value: number; onValue: (value: number) => boolean }) {
  const [adjusted, setAdjusted] = useState<{ value: number; saved: boolean } | null>(null);
  return (
    <>
      <FitAdjust board={board} value={value} note={slotFitBoard(board) ? FIT_NONE_HELP : HOOK_NONE_HELP} onCommit={(v) => setAdjusted({ value: v, saved: onValue(v) })} />
      {adjusted && (
        <p class="fit-result" role="status" data-testid="fit-adjusted">
          {adjusted.saved ? fitAdjusted(fitValueText(board, adjusted.value), board) : fitNotSaved()}
        </p>
      )}
    </>
  );
}
