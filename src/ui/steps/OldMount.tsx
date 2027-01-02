// The card that removes the connectors a part already has (DESIGN §8.2), in its two faces, and its button; the wait for
// the scan that looks for them, behind which the card of a find is worked out (§8.4); and the seat card's line after a
// removal. In the `steps` chunk. What the card does is app/oldMount.ts, what the scan does app/foundMount.ts; their
// words are app/copy/oldMount.ts.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Controller } from '../../app/controller';
import { BOARD_BETA } from '../../app/copy/board';
import { G_CANCEL } from '../../app/copy/guided';
import * as C from '../../app/copy/oldMount';
import { foundMountOf, foundOf } from '../../app/foundMount';
import { asksFirst } from '../../app/guided';
import { oldMountOf } from '../../app/oldMount';
import type { AppState, FoundLead, RemovalState } from '../../app/store';
import { Card, cutPressed, Go, Key, useSecondPress } from '../GuidedParts';
import { usePointerVerb } from '../usePointer';

/**
 * Left, Right, Up, Down, Home and End move the focus among the chips and select the chip they land on, as in any radio
 * group: the red on the part then shows which surface the chip is. Space and Enter select again, as on any button.
 * While it removes the focus moves alone (`select` does nothing then).
 */
function onChipKey(e: KeyboardEvent): void {
  const chips = [...((e.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
  const at = chips.indexOf(document.activeElement as HTMLElement);
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  const to = step !== 0 ? at + step : e.key === 'Home' ? 0 : e.key === 'End' ? chips.length - 1 : null;
  if (at < 0 || to === null) return;
  e.preventDefault();
  const chip = chips[(to + chips.length) % chips.length];
  chip?.focus();
  chip?.click();
}

/** The keys that move the focus or press what has it. With Control, Alt or Meta held they are shortcuts, and do not count. */
const NAV_KEYS: readonly string[] = ['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' '];

/**
 * Where the card's focus goes when a render takes the focused control away: the first of these that is there. After a
 * key pressed in the card (`keys`): Cancel, the checked chip, Back. After a pointer, or a press that came with no key:
 * Cancel or the card's title, never a chip, since a chip with the focus draws the whole group.
 */
export const focusAfter = (keys: boolean): readonly string[] =>
  keys ? ['[data-testid="g-cancel"]', '[aria-checked="true"]', '.g-back'] : ['[data-testid="g-cancel"]', '.g-title'];

/**
 * The marking card: the status line, "Remove them", and Cancel while it removes. The red on the part says which surface
 * is chosen, and a click on the part chooses another: it reaches `markAt` through the view (App's service). The
 * surfaces as chips are the way in without a pointer (owner, 2027-01-01: "We should stick to using visuals"): a radio
 * group that stays in the tab order and is read out, out of sight until the focus is inside it (styles/guidedLater.css),
 * where the arrow keys select, so the red follows the focus. `found`: the find of this part that leads, which names the
 * extra chip while it is that surface.
 *
 * Its two faces, by `removal.asked` (§8.2, §8.4; owner, 2027-01-01). Opened by the scan, after the wait, it comes whole,
 * with the found connectors already red, and asks: the title is the question, the help says first why, "Keep them"
 * stands beside "Remove them", and Back is the file, as from the seat card it stands before. Opened by the button it
 * asks nothing: its own title, no "Keep them", and Back closes it. The two answers are one pair in the bar's right-hand
 * slot, "Keep them" first: the chips, while they are drawn, have the bar's middle to themselves, so "Keep them" never
 * reads as one of the surfaces. "Keep them" is drawn disabled while it removes (Cancel, in the bar's middle, is what
 * stops that), and its press is noted as a cut's is: the seat card follows at once, with its own buttons where these
 * stood.
 */
export function OldMountCard({ removal, found, controller }: { removal: RemovalState; found?: FoundLead | null; controller: Controller }) {
  const mount = oldMountOf(controller);
  const verb = usePointerVerb();
  const { surfaces, picked, selected, working, failed, preview, asked } = removal;
  const removing = working === 'remove';
  const disabled = working !== null || failed !== null || !preview?.removed;
  // Leaving the card by any way ends it: Back, a step opened from the strip, a file, an error. The view draws the card's
  // view while `removal` is set (viewer/Viewer.ts), so this is what keeps the view and the screen together. A layout
  // effect: its cleanup runs in the commit that takes the card away. An effect's would run after the next paint, with
  // the view a frame behind the screen and a removal failing in between said on a card nobody sees.
  useLayoutEffect(() => () => mount.end(), []);

  const line = useRef<HTMLParagraphElement>(null);
  const cardOf = (): HTMLElement | null => line.current?.closest<HTMLElement>('.g-card') ?? null;
  /** The focus was last put on something in the card. */
  const inside = useRef(false);
  /**
   * The last input was a key pressed in the card, one that moves the focus or presses what has it: only then may the
   * focus go to a chip, which draws the group. A pointer press anywhere ends it; a key pressed elsewhere too (one
   * between a click on the part and its answer must not show the group); any other key leaves it as it is.
   */
  const keys = useRef(false);
  useEffect(() => {
    inside.current = cardOf()?.contains(document.activeElement) ?? false;
    const onFocus = (e: FocusEvent): void => {
      inside.current = cardOf()?.contains(e.target as Node) ?? false;
    };
    const onKey = (e: KeyboardEvent): void => {
      if (NAV_KEYS.includes(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) keys.current = cardOf()?.contains(e.target as Node) ?? false;
    };
    const onPointer = (): void => void (keys.current = false);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);
  // The clicks that hit the part, for the tests (the canvas has its own counts).
  useLayoutEffect(() => cardOf()?.setAttribute('data-marks', String(removal.marks)), [removal.marks]);
  // Focus stays in the card: it is one screen from its opening to the removal's end, so the cards' own rule (to the title
  // of a new screen) never fires inside it. When a render disables or removes the control that had the focus, it goes
  // where the last input says (`focusAfter`): for a keyboard user to Cancel, the checked chip or Back; for a pointer
  // user to Cancel or the title.
  useLayoutEffect(() => {
    const card = cardOf();
    const active = document.activeElement;
    if (!card || !inside.current || (card.contains(active) && !active?.matches(':disabled'))) return;
    const to = focusAfter(keys.current).map((q) => card.querySelector<HTMLElement>(q)).find((el) => el !== null);
    to?.focus({ preventScroll: true });
  }, [working, failed, disabled]);

  // The press is noted for the card that follows: on a small part the removal is over before a double click's second
  // press, which the disabled button here would no longer be there to take (ui/GuidedParts.tsx).
  const remove = (): void => {
    cutPressed();
    void mount.remove();
  };
  const ids: (number | 'picked')[] = [...(surfaces ?? []).map((_, i) => i), ...(picked ? ['picked' as const] : [])];
  const tab = selected ?? ids[0];
  return (
    <Card
      title={asked ? C.FOUND_TITLE : C.OLD_MOUNT_TITLE}
      help={asked ? `${C.FOUND_WHY} ${C.oldMountHelp(verb)}` : C.oldMountHelp(verb)}
      notes={<span class="g-beta">{BOARD_BETA}</span>}
      legend={<Key testId="g-key" items={[{ mark: 'remove', name: C.OLD_MOUNT_KEY }]} />}
      testId="g-old-mount"
      // While it removes there is no Back: the removal ends first, or is cancelled. From the card that asks Back is the
      // file (the unmount ends the card); from the button's card it is the card the button stands on.
      back={removing ? undefined : asked ? () => controller.openStep('model') : () => mount.end()}
      primary={
        <div class="g-pair">
          {asked && (
            <button
              type="button"
              class="button"
              data-testid="g-found-keep"
              disabled={removing}
              onClick={() => {
                cutPressed();
                mount.keep();
              }}
            >
              {C.FOUND_KEEP}
            </button>
          )}
          {/* No check mark: on the other cards it says "this is right"; this button cuts. */}
          <Go testId="g-old-mount-go" label={C.OLD_MOUNT_GO} icon={false} disabled={disabled} onClick={remove} />
        </div>
      }
    >
      <p class="g-status" role="status" data-testid="g-old-mount-status" ref={line}>
        {C.statusText(removal, verb)}
      </p>
      {ids.length > 0 && (
        <div class="g-answers g-surfaces" role="radiogroup" aria-label={C.OLD_MOUNT_LIST} data-testid="g-old-mount-list" onKeyDown={onChipKey}>
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              class="g-answer"
              role="radio"
              aria-checked={selected === id}
              aria-disabled={removing}
              tabIndex={tab === id ? 0 : -1}
              data-testid={`g-old-mount-row-${id}`}
              onClick={() => mount.select(id)}
            >
              {/* The radio mark tells the checked chip from a hovered or focused one without colour. */}
              <span aria-hidden="true">{selected === id ? '●' : '○'}</span> {id !== 'picked' ? C.surfaceName(id) : found && picked === found.surface ? C.OLD_MOUNT_FOUND : C.OLD_MOUNT_PICKED}
            </button>
          ))}
        </div>
      )}
      {removing && (
        <button type="button" class="button" data-testid="g-cancel" onClick={() => mount.cancel()}>
          {G_CANCEL}
        </button>
      )}
    </Card>
  );
}

/**
 * The button that opens the card, in the bar of every state of the seat card and on the pick-side card, once a side was
 * found. The Beta mark is inside it (DESIGN §13's Beta rule: on a plain part the button is all a user sees of the
 * feature), after a space, so the button's name reads "… already has Beta" and not the two run together. Disabled
 * wherever its press would do nothing: while something is in flight, and under an error banner (`start` refuses both).
 * And held for the 500 ms a double click takes after "Keep them" or "Remove them" (GuidedParts' `useSecondPress`): the
 * seat card comes with this button near where those stood, and the second press would open the card again.
 * The card opens on what skadify found, when the scan of this part has found something.
 */
export function OldMountButton({ state, controller }: { state: AppState; controller: Controller }) {
  // The hook first: the early return below must not come before it.
  const second = useSecondPress();
  if (!state.back?.candidates.length) return null;
  return (
    <button
      type="button"
      class="button"
      data-testid="g-old-mount-link"
      disabled={state.busy !== null || state.phase !== 'ready' || second}
      onClick={() => oldMountOf(controller).start(foundOf(state)?.surface)}
    >
      {C.OLD_MOUNT_LINK} <span class="g-beta">{BOARD_BETA}</span>
    </button>
  );
}

/**
 * The seat card's line after a removal (owner decision 20), with the way back while the part before it is kept. A
 * plain paragraph of the card, read with it when the focus arrives at the card's title: a live region mounted together
 * with its text is not announced reliably.
 */
export function RemovedNote({ state, controller }: { state: AppState; controller: Controller }) {
  const mount = oldMountOf(controller);
  return (
    <p class="g-help g-note" data-testid="g-removed">
      {C.REMOVED_LINE}{' '}
      {state.restore && (
        <button type="button" class="g-link" data-testid="g-put-back" disabled={state.busy !== null} onClick={() => void mount.putBack()}>
          {mount.puttingBack() ? C.PUTTING_BACK : C.PUT_BACK}
        </button>
      )}
    </p>
  );
}

/**
 * The wait for the scan (§8.4), in the bar of the first load's wait card while the seat card is held for it
 * (app/guided.ts's `scanHeld`). This component asks for the scan, once per part, at each of its renders; and, for an
 * answer that asks first (`asksFirst`), for the card that shows the find in red: app/oldMount.ts works it out behind
 * this wait (`start(surface, true)`) and writes it whole, which ends the wait. With nothing in flight only: `start`
 * refuses otherwise, and the sentence's clock (`waitOn`) runs only for a card that is being worked out. A card still
 * being worked out when this wait leaves the screen (a file read, a step opened from the strip, an error) is dropped
 * there and then (`leave`), as the card itself ends with its component; the wait drawn again starts afresh.
 *
 * A wait that ends within 300 ms shows the spinner, as any wait. One that has lasted longer says what it checks and
 * shows how far it is. The sentence's line is a live region that is on the card before its text arrives, so the
 * sentence is announced when it comes: a region mounted together with its text is not announced reliably, and a title
 * that changes under the focus is not announced at all. A wait come back to with the sentence already due (Model
 * opened from the step strip and closed again) would mount the two together, so that mount's first commit leaves the
 * line empty and the sentence comes with the next. The bar is named by the sentence. It has no value until the worker's
 * first fraction arrives, its value never goes back (app/foundMount.ts keeps the highest), and it has none again from
 * the scan's answer to the card: the list and the cut report no fraction.
 */
export function ScanWait({ state, controller }: { state: AppState; controller: Controller }) {
  const scans = foundMountOf(controller);
  // The sentence and the bar go by the scan's own clock and fractions, not by the store. Watched from before the scan
  // is asked for, in the same commit: a page too busy to run a later effect within the scan's first 300 ms still draws
  // them.
  const [, draw] = useState(0);
  useLayoutEffect(() => scans.watch(() => draw((n) => n + 1)), []);
  useLayoutEffect(() => {
    scans.want();
    const found = foundOf(state);
    if (found && state.busy === null && asksFirst(state)) {
      oldMountOf(controller).start(found.surface, true);
      scans.waitOn();
    }
  });
  // Once, at the unmount: a re-render must not drop the run it has just asked for.
  // The sentence's clock stops with it (`waitOff`), so the wait drawn again says nothing before its own 300 ms.
  useLayoutEffect(
    () => () => {
      oldMountOf(controller).leave();
      scans.waitOff();
    },
    [],
  );
  const checking = scans.checking();
  // Mounted with the sentence already due: the line goes first, empty, and its text after this commit.
  const [late, setLate] = useState(checking);
  useEffect(() => setLate(false), []);
  return <ScanShown checking={checking} said={checking && !late} value={scans.progress()} />;
}

/** What `ScanWait` draws: the live line, with the sentence once it is `said`, and the bar or the spinner. */
export function ScanShown({ checking, said, value }: { checking: boolean; said: boolean; value: number | null }) {
  return (
    <>
      <p class="g-status g-scan" role="status" data-testid="g-scan">
        {said ? C.FOUND_CHECKING : ''}
      </p>
      {checking ? (
        <progress class="g-scan-bar" data-testid="g-scan-bar" max={1} value={value ?? undefined} aria-label={C.FOUND_CHECKING} />
      ) : (
        <span class="g-spinner" aria-hidden="true" />
      )}
    </>
  );
}
