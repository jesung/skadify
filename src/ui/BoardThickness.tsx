import { useEffect, useRef, useState } from 'preact/hooks';
import { BOARD_T } from '../app/boardThickness';
import { asksFor, readBoardT } from '../app/boardThicknessAsk';
import {
  BOARD_T_HELP,
  BOARD_T_LABEL,
  BOARD_T_REFUSED,
  BOARD_T_RESET,
  BOARD_T_RESET_NAME,
  BOARD_T_SUMMARY,
  boardTDraft,
  boardTUse,
  boardTValueText,
} from '../app/copy/boardThickness';
import { betaSuffix } from '../app/copy/beta';
import { BetaLine } from './Beta';
import { BoardThicknessAsk } from './BoardThicknessAsk';

/**
 * Fit's board thickness (L4c1, L4c2), Skadis only, behind a fold named by the problem it solves; the fold is open
 * while a thickness other than the usual is set or drafted, so nothing that is built is ever folded away.
 *
 * The box and the slider are one draft and apply nothing (owner, 2026-12-24: "we shouldnt be auto adjusting anything
 * without telling the user"): no blur, timer, pointer release or unmount puts a value in use. A draft that can be
 * used and is not the thickness in use shows its `Use` button; that button, or Enter in the box or on the slider, is
 * the only way a thickness is applied, exactly as typed. A draft that cannot be used says why at once, with no button.
 * Leaving the standard is asked in the pop-up first (ui/BoardThicknessAsk.tsx). Reset goes back to the standard
 * unasked. The box keeps what was typed once it is applied too ("4 mm" stays "4 mm"). The draft is dropped when the
 * panel is hidden (`shown`) or the thickness in use is changed from outside the control (Forget with no model), so
 * the control shows what is in use when it is shown again. `value`: null is the usual board. Only the user changes
 * the value.
 */
export function BoardThickness({ value, shown, onApply }: { value: number | null; shown: boolean; onApply: (mm: number) => void }) {
  const usual = BOARD_T.default;
  const set = value ?? usual;
  const [text, setText] = useState(String(set));
  /** The value the pop-up asks about, while it is open. */
  const [asking, setAsking] = useState<number | null>(null);
  const range = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLInputElement>(null);
  // Panels are hidden, not unmounted, when a drawer closes: a draft does not wait there unseen. Nor does one outlive
  // a thickness put in use from outside the control. Not on mount (the state starts right, and a first keystroke may
  // come before the effect), and not for a value the control applied itself: the box keeps what was typed.
  // Cleared when the panel hides, not when it is shown again: a keystroke may come before the effect there too.
  const seen = useRef({ shown, set });
  useEffect(() => {
    const opened = shown && !seen.current.shown && seen.current.set === set;
    if (opened || (seen.current.shown === shown && seen.current.set === set)) {
      seen.current.shown = shown;
      return;
    }
    seen.current = { shown, set };
    setText(String(set));
    setAsking(null);
  }, [shown, set]);

  // An empty box is a draft equal to nothing: no button, no line.
  const read = text.trim() === '' ? null : readBoardT(text);
  const draft = read !== null && 'mm' in read ? read.mm : null;
  const refused = read !== null && 'refused' in read ? read.refused : null;
  const waiting = draft !== null && draft !== set ? draft : null;

  const apply = (mm: number): void => {
    seen.current.set = mm;
    onApply(mm);
  };
  const use = (): void => {
    if (waiting === null) return;
    if (asksFor(value, waiting)) setAsking(waiting);
    else apply(waiting);
  };
  const onEnter = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    use();
  };
  const reset = (): void => {
    range.current?.focus();
    setText(String(usual));
    // Back to the standard is never asked.
    if (set !== usual) apply(usual);
  };
  // Opened by the user, or by what it holds: a thickness that is set or drafted.
  const [opened, setOpened] = useState(false);
  const held = set !== usual || draft !== usual;
  return (
    <details
      class="field slot-fit spacing-fit"
      data-testid="board-t"
      open={opened || held}
      onToggle={(e) => {
        const el = e.currentTarget as HTMLDetailsElement;
        // What it holds keeps it open: a set thickness is never folded away.
        if (held && !el.open) el.open = true;
        setOpened(el.open);
      }}
    >
      <summary class="spacing-summary" data-testid="board-t-open">
        {`${BOARD_T_SUMMARY}${betaSuffix('boardT')}`}
      </summary>
      <label class="field-label" for="board-t-range">
        {BOARD_T_LABEL}
      </label>
      <div class="slot-fit-row">
        <input
          ref={range}
          id="board-t-range"
          type="range"
          class="slot-fit-range"
          min={BOARD_T.min}
          max={BOARD_T.max}
          step={BOARD_T.step}
          value={draft ?? set}
          autocomplete="off"
          aria-valuetext={boardTValueText(draft ?? set)}
          aria-describedby="board-t-help"
          data-testid="board-t-range"
          onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={onEnter}
        />
        <input
          ref={box}
          type="text"
          inputMode="decimal"
          class="select slot-fit-box"
          size={5}
          value={text}
          autocomplete="off"
          aria-label={`${BOARD_T_LABEL}, millimetres`}
          aria-describedby={refused === null ? 'board-t-help' : 'board-t-help board-t-refused'}
          aria-invalid={refused !== null}
          data-testid="board-t-box"
          onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={onEnter}
        />
        <span aria-hidden="true">mm</span>
      </div>
      {/* Under the slider's row, not in it: a button joining the row mid-drag would shorten the track under the pointer. */}
      {held && (
        <div class="slot-fit-row">
          {waiting !== null && (
            <button
              type="button"
              class="button fit-button"
              data-testid="board-t-use"
              onClick={() => {
                // It goes once its value is in use: the focus moves first (§9.8), to the range, so a phone raises no keyboard.
                range.current?.focus();
                use();
              }}
            >
              {boardTUse(waiting)}
            </button>
          )}
          <button type="button" class="link-button" data-testid="board-t-reset" aria-label={BOARD_T_RESET_NAME} onClick={reset}>
            {BOARD_T_RESET}
          </button>
        </div>
      )}
      {/* Always in the page, so a draft that starts to wait is announced. */}
      <p class="step-note" role="status" data-testid="board-t-draft">
        {waiting !== null && boardTDraft(waiting)}
      </p>
      {refused !== null && (
        <p class="fit-error" role="alert" id="board-t-refused" data-testid="board-t-refused">
          {BOARD_T_REFUSED[refused](text.trim(), set)}
        </p>
      )}
      <p class="step-note" id="board-t-help" data-testid="board-t-help">
        {BOARD_T_HELP}
      </p>
      <BetaLine id="boardT" />
      {asking !== null && (
        <BoardThicknessAsk
          mm={asking}
          onUse={() => apply(asking)}
          onClose={() => {
            setAsking(null);
            // However it closed, the focus goes to the box (§9.8).
            box.current?.focus();
          }}
        />
      )}
    </details>
  );
}
