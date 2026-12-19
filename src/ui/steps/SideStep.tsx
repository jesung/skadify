import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { chosenBack, type BackState } from '../../app/store';
import { BACK_FOUND, backLine, contactLine, FIT_TEXT, MOUNT_PICKED } from '../../app/strings';
import {
  SIDE_DETAILS,
  SIDE_NONE,
  SIDE_NONE_BUTTON,
  SIDE_OTHER,
  SIDE_PRIMARY,
  SIDE_QUESTION,
  SIDE_VALUE_SUGGESTED,
  sideLabel,
  sideUnsure,
} from '../../app/copy/side';
import type { PointerVerb } from '../../app/copy/pointer';
import { selectedSide, sideChoice, sideReason } from '../../app/side';
import { Mark } from '../Mark';
import { Panel } from '../Panel';
import '../styles/steps/side.css';

/** The stages after which the analysis's answer may change: Side dims for them (finding layouts changes no side). */
const MOUNT_BUSY = (stage: string | null): boolean => stage !== null && !['place', 'connectors', 'boolean', 'verify', 'encode'].includes(stage);

/**
 * The candidate sides as a list (B2; combined spec §4): the view's outlines, by keyboard. One row is in the tab order;
 * the arrow keys, Home and End move through the rows without selecting. A click on a row, or Enter or Space on the row
 * in focus, is the answer (owner, 2026-12-17: a clicked answer moves on): `onSelect` selects that side and answers the
 * step. The row in focus or under the pointer is the one the view outlines thick (`onFocus`).
 */
function SideList({
  back,
  slots,
  onSelect,
  onFocus,
}: {
  back: BackState;
  slots: boolean;
  onSelect: (index: number) => void;
  onFocus: (index: number | null) => void;
}) {
  const { suggested, selected } = sideChoice(back);
  const rows = back.candidates.length;
  const list = useRef<HTMLUListElement>(null);
  // The row in the tab order: the one last focused, else the selected one, else the first.
  const [active, setActive] = useState<number | null>(null);
  const tabbed = active !== null && active < rows ? active : typeof selected === 'number' ? selected : 0;
  // The row pointed at: the one under the mouse, else the one in keyboard focus. Kept apart, so the mouse leaving a row
  // does not take the thick outline from the row the keyboard is on.
  const pointed = useRef<{ focus: number | null; hover: number | null }>({ focus: null, hover: null });
  const point = (patch: Partial<{ focus: number | null; hover: number | null }>): void => {
    pointed.current = { ...pointed.current, ...patch };
    onFocus(pointed.current.hover ?? pointed.current.focus);
  };
  // Another analysis brings other rows: nothing is pointed at until the user points again.
  useEffect(() => () => point({ focus: null, hover: null }), [back.candidates]);
  const move = (to: number): void => {
    const at = Math.max(0, Math.min(rows - 1, to));
    list.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent, i: number): void => {
    const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows - 1 : null;
    if (to !== null) {
      e.preventDefault();
      move(to);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(i);
    }
  };
  return (
    <ul class="side-list" role="listbox" aria-labelledby="q-side" data-testid="side-list" ref={list}>
      {back.candidates.map((_, i) => (
        <li
          key={i}
          class="side-option"
          role="option"
          aria-selected={selected === i}
          tabIndex={tabbed === i ? 0 : -1}
          data-index={i}
          data-testid={`side-option-${i}`}
          onClick={() => onSelect(i)}
          onKeyDown={(e) => onKeyDown(e, i)}
          onFocus={() => {
            setActive(i);
            point({ focus: i });
          }}
          onBlur={() => point({ focus: null })}
          onPointerEnter={(e) => e.pointerType === 'mouse' && point({ hover: i })}
          onPointerLeave={(e) => e.pointerType === 'mouse' && point({ hover: null })}
        >
          <span class="side-radio" aria-hidden="true" />
          <span class="side-text">
            <span class="side-name">{suggested === i ? SIDE_VALUE_SUGGESTED : sideLabel(i)}</span>
            {suggested === i && <Mark mark="suggested" reason={sideReason(back.candidates, slots)} testId="side-suggested" />}
            {selected === i && suggested !== i && <Mark mark="you-chose" testId="side-chosen" />}
          </span>
        </li>
      ))}
      {selected === 'other' && (
        // A side picked in the view that is not one of the listed sides: shown selected; another row replaces it.
        <li class="side-option" role="option" aria-selected="true" aria-disabled="true" data-testid="side-option-other">
          <span class="side-radio" aria-hidden="true" />
          <span class="side-text">
            <span class="side-name">{SIDE_OTHER}</span>
            <Mark mark="you-chose" testId="side-chosen" />
          </span>
        </li>
      )}
    </ul>
  );
}

/**
 * Side (step 3; B2), the guided flow's drawer for a part with no flat side and for the seat card's list: the candidate
 * sides as a list, the suggested one selected and marked when skadify can tell, none when it cannot. A row clicked is
 * the answer; the suggested side, which the user did not click, waits for `Use this side`, and so does a side clicked
 * on the part in the view (Side only), which selects and does not answer. Without a flat side: the sentence and Choose
 * another file. The drawer opens only once the analysis has answered: before that the panel is empty.
 */
export function SideStep({
  shown,
  back,
  slots = false,
  stage,
  verb,
  onSelect,
  onFocus,
  onReplace,
  onPrimary,
}: {
  shown: boolean;
  back: BackState | null;
  /** A slot board (Multiboard, openGrid): the suggested side's reason says slots. */
  slots?: boolean;
  /** The stage in flight (`busy?.stage`), null when nothing is. */
  stage: string | null;
  verb: PointerVerb;
  /** A row of the list clicked, or Enter or Space on it: selected, and the step answered. */
  onSelect: (index: number) => void;
  /** The row the list points at (keyboard focus or hover); null for none. */
  onFocus: (index: number | null) => void;
  /** Choose another file: the file picker. */
  onReplace: () => void;
  onPrimary: () => void;
}) {
  const busy = MOUNT_BUSY(stage);
  const face = back && selectedSide(back);
  // skadify cannot tell the back: said for as long as that holds, also once a side is picked, so the list does not jump.
  const unsure = back !== null && back.candidates.length > 0 && sideChoice(back).suggested < 0;
  const panel = (body: ComponentChildren) => (
    <Panel
      step="side"
      shown={shown}
      question={SIDE_QUESTION}
      help={unsure ? sideUnsure(verb) : null}
      testId="mount-step"
      busy={busy}
      stale={busy && back !== null}
      primary={{ label: SIDE_PRIMARY, onClick: onPrimary, disabled: busy || !face, testId: 'side-confirm' }}
    >
      {body}
    </Panel>
  );
  if (!back) return panel(null);
  if (!chosenBack(back)) {
    return panel(
      <div class="side-none">
        <p id="side-none" data-testid="mount-none">
          {SIDE_NONE}
        </p>
        <button type="button" class="button" data-testid="side-replace" aria-describedby="side-none" onClick={onReplace}>
          {SIDE_NONE_BUTTON}
        </button>
      </div>,
    );
  }
  return panel(
    <>
      <SideList back={back} slots={slots} onSelect={onSelect} onFocus={onFocus} />
      {face && (
        // The engine's own words for the side (its axis, its contact) are one disclosure away, never at the primary level.
        <details class="mount-details" data-testid="side-details">
          <summary>{SIDE_DETAILS}</summary>
          <p data-testid="mount-face">{backLine(face.plane.n)}</p>
          <p class="num" data-testid="mount-contact">
            {contactLine(face.contactArea)}
          </p>
          <p data-testid="mount-fit">{FIT_TEXT[face.fit]}</p>
          <p data-testid="mount-confidence">{back.chosen === 'picked' ? MOUNT_PICKED : BACK_FOUND}</p>
        </details>
      )}
    </>,
  );
}
