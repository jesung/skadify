// The card that removes the connectors a part already has (DESIGN §8.2) and its button; and what the scan for them shows
// (§8.4): the wait for it, the card a sure find brings before the seat card, and the seat card's lines (what skadify
// removed, what its scan found). In the `steps` chunk. What the card does is app/oldMount.ts, what the scan does
// app/foundMount.ts; their words are app/copy/oldMount.ts.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Controller } from '../../app/controller';
import { BOARD_BETA } from '../../app/copy/board';
import { G_CANCEL } from '../../app/copy/guided';
import * as C from '../../app/copy/oldMount';
import { foundMountOf, foundOf } from '../../app/foundMount';
import { oldMountOf } from '../../app/oldMount';
import type { AppState, FoundLead, RemovalState } from '../../app/store';
import { Card, cutPressed, Go, Key } from '../GuidedParts';
import { usePointerVerb } from '../usePointer';

/** Left, Right, Up, Down, Home and End move the focus among the chips; Space and Enter select, as on any button. */
function onChipKey(e: KeyboardEvent): void {
  const chips = [...((e.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
  const at = chips.indexOf(document.activeElement as HTMLElement);
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  const to = step !== 0 ? at + step : e.key === 'Home' ? 0 : e.key === 'End' ? chips.length - 1 : null;
  if (at < 0 || to === null) return;
  e.preventDefault();
  chips[(to + chips.length) % chips.length]?.focus();
}

/**
 * The marking card: the list of surfaces as chips, the status line, "Remove them", and Cancel while it removes. A click
 * on the part reaches `markAt` through the view (App's service). `found`: the find of this part that leads, which names
 * the extra chip while it is that surface.
 */
export function OldMountCard({ removal, found, controller }: { removal: RemovalState; found?: FoundLead | null; controller: Controller }) {
  const mount = oldMountOf(controller);
  const verb = usePointerVerb();
  const { surfaces, picked, selected, working, failed, preview } = removal;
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
  useEffect(() => {
    inside.current = cardOf()?.contains(document.activeElement) ?? false;
    const onFocus = (e: FocusEvent): void => {
      inside.current = cardOf()?.contains(e.target as Node) ?? false;
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);
  // The clicks that hit the part, for the tests (the canvas has its own counts).
  useLayoutEffect(() => cardOf()?.setAttribute('data-marks', String(removal.marks)), [removal.marks]);
  // Focus stays in the card: it is one screen from the list to the removal's end, so the cards' own rule (to the title
  // of a new screen) never fires inside it. When a render disables or removes the control that had the focus, it goes
  // to Cancel, the checked chip or Back, whichever is there first.
  useLayoutEffect(() => {
    const card = cardOf();
    const active = document.activeElement;
    if (!card || !inside.current || (card.contains(active) && !active?.matches(':disabled'))) return;
    const to = ['[data-testid="g-cancel"]', '[aria-checked="true"]', '.g-back'].map((q) => card.querySelector<HTMLElement>(q)).find((el) => el !== null);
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
      title={C.OLD_MOUNT_TITLE}
      help={C.oldMountHelp(verb)}
      notes={<span class="g-beta">{BOARD_BETA}</span>}
      legend={<Key testId="g-key" items={[{ mark: 'remove', name: C.OLD_MOUNT_KEY }]} />}
      testId="g-old-mount"
      // While it removes there is no Back: the removal ends first, or is cancelled.
      back={removing ? undefined : () => mount.end()}
      // No check mark: on the other cards it says "this is right"; this button cuts.
      primary={<Go testId="g-old-mount-go" label={C.OLD_MOUNT_GO} icon={false} disabled={disabled} onClick={remove} />}
    >
      <p class="g-status" role="status" data-testid="g-old-mount-status" ref={line}>
        {C.statusText(removal, verb)}
      </p>
      {ids.length > 0 && (
        <div class="g-answers" role="radiogroup" aria-label={C.OLD_MOUNT_LIST} data-testid="g-old-mount-list" onKeyDown={onChipKey}>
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
 * The card opens on what skadify found, when the scan of this part has found something.
 */
export function OldMountButton({ state, controller }: { state: AppState; controller: Controller }) {
  if (!state.back?.candidates.length) return null;
  return (
    <button
      type="button"
      class="button"
      data-testid="g-old-mount-link"
      disabled={state.busy !== null || state.phase !== 'ready'}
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
 * (app/guided.ts's `scanHeld`). This component asks for the scan, once per part, at each of its renders.
 *
 * A scan that ends within 300 ms shows the spinner, as any wait. One that has been out longer says what it checks and
 * shows how far it is. The sentence's line is a live region that is on the card before its text arrives, so the
 * sentence is announced when it comes: a region mounted together with its text is not announced reliably, and a title
 * that changes under the focus is not announced at all. A wait come back to with the scan already past the 300 ms (Model
 * opened from the step strip and closed again) would mount the two together, so that mount's first commit leaves the
 * line empty and the sentence comes with the next. The bar is named by the sentence. It has no value until the worker's
 * first fraction arrives, and its value never goes back (app/foundMount.ts keeps the highest).
 */
export function ScanWait({ controller }: { state: AppState; controller: Controller }) {
  const scans = foundMountOf(controller);
  // The sentence and the bar go by the scan's own clock and fractions, not by the store. Watched from before the scan
  // is asked for, in the same commit: a page too busy to run a later effect within the scan's first 300 ms still draws
  // them.
  const [, draw] = useState(0);
  useLayoutEffect(() => scans.watch(() => draw((n) => n + 1)), []);
  useLayoutEffect(() => scans.want());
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

/**
 * The card a sure find brings before the seat card (§8.4; owner, 2026-12-24): it asks whether the old connectors come
 * off first, since the side that goes on the board is easier to find without them. A sure find is the find that leads
 * (app/foundMount.ts's `leadOf`): hooks, or a slotted plate the cut can take off. Its primary opens the marking card
 * on the found surface, with the red preview; nothing is removed before "Remove them", so the button has no check mark,
 * as that card's has none. "Keep them" leads to the seat card, with the found line and its link, and lasts for the
 * part as it stands (app/foundMount.ts's `keep`). Back is the file, as the seat card's. Both buttons wait while
 * something is under way. The Beta mark is in the notes, as on the marking card.
 */
export function FoundCard({ state, controller }: { state: AppState; controller: Controller }) {
  const found = foundOf(state);
  const { model } = state;
  if (!found || !model) return null;
  const busy = state.busy !== null;
  return (
    <Card
      title={C.FOUND_TITLE}
      help={`${C.FOUND_SURE} ${C.FOUND_WHY}`}
      notes={<span class="g-beta">{BOARD_BETA}</span>}
      testId="g-found-card"
      found={found.tier}
      back={() => controller.openStep('model')}
      primary={<Go testId="g-found-go" label={C.FOUND_SHOW} icon={false} disabled={busy} onClick={() => oldMountOf(controller).start(found.surface)} />}
    >
      <button type="button" class="button g-decline" data-testid="g-found-keep" disabled={busy} onClick={() => foundMountOf(controller).keep(model)}>
        {C.FOUND_KEEP}
      </button>
    </Card>
  );
}

/**
 * The seat card's notes (§8.4): the line after a removal, and what the scan found on the part shown (app/foundMount.ts),
 * with the link that opens the marking card on it. What is said is the find that leads; a slotted plate the cut can
 * take off is said as a sure find, on the surface it stands on. The seat card is drawn with the scan's answer in hand (the wait
 * card stays until then, `ScanWait`), so the found line is read with the card, as the removed line is: it is no live
 * region and asks for nothing.
 *
 * The found line is one inline element. It looks like the help line and is not one (`.g-help` stays the card's one help
 * line). Its sentence: by the find's tier; after a removal that left connectors one sentence for either tier ("found …
 * already has" under "removed the old connectors" would read as a contradiction). The find carries the Beta mark, as
 * the marking card does: after a space, so the sentence wraps whole and reads apart from it, and inside the sentence's
 * element. A find's sentence always has its link, in every state of the card, though the bar has the button
 * that opens the same card: the line without it sat under a title that asks for another side, and a minimized card,
 * whose notes are folded away, keeps the bar's. On a part with no listed side the card cannot open, so neither the
 * sentence nor the link is drawn there. Where no scan has ended (a seat card shown in the error phase) the line is
 * empty.
 */
export function SeatNote({ state, controller }: { state: AppState; controller: Controller }) {
  const found = foundOf(state);
  const removed = Boolean(state.model?.removed);
  // What is said of a find: nothing where the link could not open the card (no listed side).
  const said = found && state.back?.candidates.length ? found : null;
  return (
    <>
      {removed && <RemovedNote state={state} controller={controller} />}
      <span class="g-note g-found" data-testid="g-found" data-found={found === undefined ? undefined : (found?.tier ?? 'none')}>
        <span>
          {said ? (removed ? C.FOUND_STILL : said.tier === 'sure' ? C.FOUND_SURE : C.FOUND_MAYBE) : ''}
          {said && (
            <>
              {' '}
              <span class="g-beta">{BOARD_BETA}</span>
            </>
          )}
        </span>
        {said && (
          <>
            {' '}
            <button type="button" class="g-link" data-testid="g-found-show" disabled={state.busy !== null} onClick={() => oldMountOf(controller).start(said.surface)}>
              {C.FOUND_SHOW}
            </button>
          </>
        )}
      </span>
    </>
  );
}
