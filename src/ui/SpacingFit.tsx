import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import {
  spacingHelp,
  spacingSummary,
  SPACING_LABEL,
  SPACING_RESET,
  spacingText,
  spacingValueText,
  spreadWarningText,
} from '../app/copy/spacing';
import { betaSuffix } from '../app/copy/beta';
import { spreadWarning, withSpacing } from '../app/spacing';
import { selectedSuggestion, type PlaceState } from '../app/store';
import { clampSpacingPct, parseSpacingPct, SPACING_PCT, spacingLabel } from '../systems/spacing';

/** The slider commits this long after it stops moving, as Slot fit's does: no rebuild per tick. */
export const SPACING_SETTLE_MS = 400;

/** What the Spacing control reads from App (owner decision 19), so the Fit step mounts it in a line. */
export interface SpacingInfo {
  spacing: number;
  onSpacing: (pct: number) => void;
}
export const SpacingContext = createContext<SpacingInfo>({ spacing: 0, onSpacing: () => {} });

/**
 * The wide-spread warning for the chosen card as it is built (Spacing applied), or null. At the set hook width, whether
 * or not the build is narrowed ("printed sideways with supports"; the lead's default under decision 85): supports make the printed hook
 * wider than built, so the narrowing is not counted as play.
 */
function warningOf(place: PlaceState | null, spacing: number): string | null {
  const suggestion = selectedSuggestion(place);
  if (!suggestion) return null;
  const built = place?.build?.ok ? place.build.summary : null;
  const w = spreadWarning(withSpacing(suggestion.placement, built ? (built.spread?.pct ?? 0) : spacing));
  return w ? spreadWarningText(w) : null;
}

/**
 * Fit's Spacing (owner decision 19), behind a fold named by the problem it solves; the fold is open from the start
 * while a Spacing is set or the warning stands, so nothing that is built or warned of is ever folded away. A range and a text box on one draft value, Reset when it is not 0 %, the warning
 * for the chosen card when its outer connectors are far apart. The slider
 * commits on pointer release or SPACING_SETTLE_MS after it stops; the box on blur or Enter, clamped, and a non-number
 * goes back. Only the user changes the value.
 */
export function SpacingFit({ place, slots = false }: { place: PlaceState | null; slots?: boolean }) {
  const { spacing: value, onSpacing } = useContext(SpacingContext);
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
    const v = clampSpacingPct(pct);
    setDraft(v);
    setText(null);
    if (v !== value) onSpacing(v);
  };
  const slide = (pct: number): void => {
    setDraft(pct);
    setText(null);
    cancel();
    timer.current = setTimeout(() => commit(pct), SPACING_SETTLE_MS);
  };
  const typed = (): void => {
    if (text === null) return;
    const v = parseSpacingPct(text);
    if (v === null) {
      setText(null);
      setDraft(value);
    } else commit(v);
  };
  const reset = (): void => {
    range.current?.focus();
    commit(0);
  };
  const warning = warningOf(place, value);
  // Opened by the user, or by what it holds: a Spacing that is set, or the warning.
  const [opened, setOpened] = useState(false);
  const held = value !== 0 || draft !== 0 || warning !== null;
  const open = opened || held;
  return (
    <details
      class="field slot-fit spacing-fit"
      data-testid="spacing-fit"
      open={open}
      onToggle={(e) => {
        const el = e.currentTarget as HTMLDetailsElement;
        // What it holds keeps it open: a set Spacing or a warning is never folded away.
        if (held && !el.open) el.open = true;
        setOpened(el.open);
      }}
    >
      <summary class="spacing-summary" data-testid="spacing-open">
        {`${spacingSummary(slots)}${betaSuffix('spacing')}`}
      </summary>
      <label class="field-label" for="spacing-range">
        {SPACING_LABEL}
      </label>
      <div class="slot-fit-row">
        <input
          ref={range}
          id="spacing-range"
          type="range"
          class="slot-fit-range"
          min={SPACING_PCT.min}
          max={SPACING_PCT.max}
          step={SPACING_PCT.step}
          value={draft}
          autocomplete="off"
          aria-valuetext={spacingValueText(draft)}
          aria-describedby="spacing-help"
          data-testid="spacing-range"
          onInput={(e) => slide(Number((e.currentTarget as HTMLInputElement).value))}
          onPointerUp={(e) => commit(Number((e.currentTarget as HTMLInputElement).value))}
        />
        <input
          type="text"
          inputMode="text"
          class="select slot-fit-box"
          size={5}
          value={text ?? spacingText(draft)}
          autocomplete="off"
          aria-label={`${SPACING_LABEL}, percent`}
          aria-describedby="spacing-help"
          data-testid="spacing-box"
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
        <span aria-hidden="true">%</span>
        {draft !== 0 && (
          <button type="button" class="link-button" data-testid="spacing-reset" aria-label={`${SPACING_RESET} ${SPACING_LABEL} to ${spacingLabel(0)}`} onClick={reset}>
            {SPACING_RESET}
          </button>
        )}
      </div>
      <p class="step-note" id="spacing-help" data-testid="spacing-help">
        {spacingHelp(slots)}
      </p>
      {warning !== null && (
        <p class="card-warning" role="note" data-testid="spacing-warning">
          {warning}
        </p>
      )}
    </details>
  );
}
