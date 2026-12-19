import { useEffect, useRef, useState } from 'preact/hooks';
import { SLOT_FIT_LABEL, SLOT_FIT_RESET, slotFitValueText, slotOpeningLine, slotPctLabel, slotPctText } from '../../app/strings';
import { clampSlotPct, parseSlotPct, SLOT_PCT, slotOpening } from '../../systems/multiconnect';

/** The slider commits this long after it stops moving (owner's brief: no rebuild per tick). */
export const SLOT_FIT_SETTLE_MS = 400;

/**
 * Step 1's Slot fit (owner, 2026-12-16: "give the user the ability to change settings via slider/text box"): a range
 * and a text box on one draft value, the opening it gives beside them, Reset when it is not 0 %. The slider commits on
 * pointer release or after SLOT_FIT_SETTLE_MS without movement (a key press is a tick too); the box commits on blur or
 * Enter, clamped to the range, and a non-number goes back to the value in use. `onCommit` re-runs the layouts.
 */
export function SlotFit({ value, onCommit, help }: { value: number; onCommit: (pct: number) => void; help: string }) {
  const [draft, setDraft] = useState(value);
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const range = useRef<HTMLInputElement>(null);
  const cancel = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => {
    setDraft(value);
    setText(null);
  }, [value]);
  useEffect(() => cancel, []);
  const commit = (pct: number): void => {
    cancel();
    const v = clampSlotPct(pct);
    setDraft(v);
    setText(null);
    if (v !== value) onCommit(v);
  };
  const slide = (pct: number): void => {
    setDraft(pct);
    setText(null);
    cancel();
    timer.current = setTimeout(() => commit(pct), SLOT_FIT_SETTLE_MS);
  };
  const typed = (): void => {
    if (text === null) return;
    const v = parseSlotPct(text);
    if (v === null) {
      setText(null);
      setDraft(value);
    } else commit(v);
  };
  // Reset goes once pressed (at 0 %): focus moves to the range first, not dropped to the page (§9.8); the range, not
  // the box, so a phone raises no keyboard.
  const reset = (): void => {
    range.current?.focus();
    commit(0);
  };
  const mm = slotOpening(draft);
  return (
    <div class="field slot-fit" data-testid="slot-fit">
      <label class="field-label" for="slot-fit-range">
        {SLOT_FIT_LABEL}
      </label>
      <div class="slot-fit-row">
        <input
          ref={range}
          id="slot-fit-range"
          type="range"
          class="slot-fit-range"
          min={SLOT_PCT.min}
          max={SLOT_PCT.max}
          step={SLOT_PCT.step}
          value={draft}
          autocomplete="off"
          aria-valuetext={slotFitValueText(draft, mm)}
          aria-describedby="slot-fit-help"
          data-testid="slot-fit-range"
          onInput={(e) => slide(Number((e.currentTarget as HTMLInputElement).value))}
          onPointerUp={(e) => commit(Number((e.currentTarget as HTMLInputElement).value))}
        />
        <input
          type="text"
          // Not "decimal": iOS's decimal keypad has no minus key, and the range goes below 0 (release review).
          inputMode="text"
          class="select slot-fit-box"
          size={5}
          value={text ?? slotPctText(draft)}
          autocomplete="off"
          aria-label={`${SLOT_FIT_LABEL}, percent`}
          aria-describedby="slot-fit-help"
          data-testid="slot-fit-box"
          onInput={(e) => {
            // Typing takes over from a slider change still settling.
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
        <span aria-hidden="true">%</span>
        <span class="slot-fit-opening" data-testid="slot-fit-opening">
          {slotOpeningLine(mm)}
        </span>
        {draft !== 0 && (
          <button type="button" class="link-button" data-testid="slot-fit-reset" aria-label={`${SLOT_FIT_RESET} ${SLOT_FIT_LABEL} to ${slotPctLabel(0)}`} onClick={reset}>
            {SLOT_FIT_RESET}
          </button>
        )}
      </div>
      <p class="step-note" id="slot-fit-help" data-testid="slot-fit-help">
        {help}
      </p>
    </div>
  );
}
