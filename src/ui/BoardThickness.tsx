import { useEffect, useRef, useState } from 'preact/hooks';
import { BOARD_T, clampBoardT, parseBoardT } from '../app/boardThickness';
import { BOARD_T_HELP, BOARD_T_LABEL, BOARD_T_RESET, BOARD_T_RESET_NAME, BOARD_T_SUMMARY, boardTValueText } from '../app/copy/boardThickness';

/** The slider commits this long after it stops moving, as Spacing's does: no new layouts per tick. */
export const BOARD_T_SETTLE_MS = 400;

/**
 * Fit's board thickness (L4c1), Skadis only, behind a fold named by the problem it solves; the fold is open while a
 * thickness other than the usual is set or drafted, so nothing that is built is ever folded away. A range and a text
 * box on one draft value, Reset when it is not the usual. The slider commits on pointer release or
 * BOARD_T_SETTLE_MS after it stops, or as the control goes away before that (a value the slider showed is never
 * dropped); the box on blur or Enter, clamped, and a non-number goes back. `value`: null is the usual board. Only the
 * user changes the value.
 */
export function BoardThickness({ value, onCommit }: { value: number | null; onCommit: (mm: number) => void }) {
  const usual = BOARD_T.default;
  const set = value ?? usual;
  const [draft, setDraft] = useState(set);
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const range = useRef<HTMLInputElement>(null);
  // What the slider waits to send, while its timer runs.
  const waiting = useRef<(() => void) | null>(null);
  const cancel = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    waiting.current = null;
  };
  useEffect(() => {
    setDraft(set);
    setText(null);
  }, [set]);
  // Gone before the slider settled (the drawer closed, the fit test opened): what it showed is sent, not dropped.
  useEffect(
    () => () => {
      const last = waiting.current;
      cancel();
      last?.();
    },
    [],
  );
  const send = (mm: number): number => {
    const v = clampBoardT(mm) ?? usual;
    if (v !== set) onCommit(v);
    return v;
  };
  const commit = (mm: number): void => {
    cancel();
    setDraft(send(mm));
    setText(null);
  };
  const slide = (mm: number): void => {
    setDraft(mm);
    setText(null);
    cancel();
    timer.current = setTimeout(() => commit(mm), BOARD_T_SETTLE_MS);
    waiting.current = () => send(mm);
  };
  const typed = (): void => {
    if (text === null) return;
    const v = parseBoardT(text);
    if (v === null) {
      setText(null);
      setDraft(set);
    } else commit(v);
  };
  const reset = (): void => {
    range.current?.focus();
    commit(usual);
  };
  // Opened by the user, or by what it holds: a thickness that is set.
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
        {BOARD_T_SUMMARY}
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
          value={draft}
          autocomplete="off"
          aria-valuetext={boardTValueText(draft)}
          aria-describedby="board-t-help"
          data-testid="board-t-range"
          onInput={(e) => slide(Number((e.currentTarget as HTMLInputElement).value))}
          onPointerUp={(e) => commit(Number((e.currentTarget as HTMLInputElement).value))}
        />
        <input
          type="text"
          inputMode="decimal"
          class="select slot-fit-box"
          size={5}
          value={text ?? String(draft)}
          autocomplete="off"
          aria-label={`${BOARD_T_LABEL}, millimetres`}
          aria-describedby="board-t-help"
          data-testid="board-t-box"
          onInput={(e) => {
            cancel();
            setText((e.currentTarget as HTMLInputElement).value);
          }}
          onBlur={typed}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              typed();
            }
          }}
        />
        <span aria-hidden="true">mm</span>
        {draft !== usual && (
          <button type="button" class="link-button" data-testid="board-t-reset" aria-label={BOARD_T_RESET_NAME} onClick={reset}>
            {BOARD_T_RESET}
          </button>
        )}
      </div>
      <p class="step-note" id="board-t-help" data-testid="board-t-help">
        {BOARD_T_HELP}
      </p>
    </details>
  );
}
