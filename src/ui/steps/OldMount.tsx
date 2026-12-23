// The card that removes the connectors a part already has (DESIGN §8.2), its link, and the seat card's lines (§8.4):
// what skadify removed, and what its scan found. In the `steps` chunk. What the card does is app/oldMount.ts, what the
// scan does app/foundMount.ts; their words are app/copy/oldMount.ts.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Controller } from '../../app/controller';
import { BOARD_BETA } from '../../app/copy/board';
import { G_CANCEL } from '../../app/copy/guided';
import * as C from '../../app/copy/oldMount';
import { foundMountOf, foundOf } from '../../app/foundMount';
import { guidedFlags } from '../../app/guided';
import { oldMountOf } from '../../app/oldMount';
import { exampleOf } from '../../app/side';
import type { AppState, RemovalState } from '../../app/store';
import type { FoundMount } from '../../rpc/protocol';
import { Card, Go, Key } from '../GuidedParts';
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
 * on the part reaches `markAt` through the view (App's service). `found`: what the scan found on this part, which names
 * the extra chip while it is that surface.
 */
export function OldMountCard({ removal, found, controller }: { removal: RemovalState; found?: FoundMount | null; controller: Controller }) {
  const mount = oldMountOf(controller);
  const verb = usePointerVerb();
  const { surfaces, picked, selected, working, failed, preview } = removal;
  const removing = working === 'remove';
  const disabled = working !== null || failed !== null || !preview?.removed;
  // Leaving the card by any way ends it: Back, a step opened from the strip, a file, an error. The view draws the card's
  // view while `removal` is set (viewer/Viewer.ts), so this is what keeps the view and the screen together.
  useEffect(() => () => mount.end(), []);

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
      primary={<Go testId="g-old-mount-go" label={C.OLD_MOUNT_GO} icon={false} disabled={disabled} onClick={() => void mount.remove()} />}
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
 * The link that opens the card, on the seat card's detour and on the pick-side card, once a side was found. The card
 * opens on what skadify found, when the scan of this part has found something.
 */
export function OldMountLink({ state, controller }: { state: AppState; controller: Controller }) {
  if (!state.back?.candidates.length) return null;
  return (
    <button type="button" class="g-link" data-testid="g-old-mount-link" disabled={state.busy !== null} onClick={() => oldMountOf(controller).start(foundOf(state)?.surface)}>
      {C.OLD_MOUNT_LINK}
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
 * The seat card's notes (§8.4): the line after a removal, and what the scan found on the part shown (app/foundMount.ts),
 * with the link that opens the marking card on it. This component asks for the scan, once per part, and "Looks good!"
 * waits for its end.
 *
 * The found line is one inline element, there from the first render and empty until there is something to say, so it
 * adds no height before. It looks like the help line and is not one (`.g-help` stays the card's one help line). Its
 * sentence: by the find's tier; after a removal that left connectors one sentence for either tier ("found … already
 * has" under "removed the old connectors" would read as a contradiction); while a scan takes long, that skadify is
 * checking. The find carries the Beta mark, as the marking card does: after a space, so the sentence wraps whole and
 * reads apart from it, and inside the sentence's element, so it is announced with it. That element is a live region
 * only on a note first drawn before the scan ended, so its arrival is announced; one drawn with the answer in hand is
 * read with the card, as the removed line is. The link is left out where it would be a second one or a dead one: on
 * the detour and when no hook fits (the bar has the link that opens the same card), and on a part with no listed side
 * (the card does not open there).
 */
export function SeatNote({ state, controller }: { state: AppState; controller: Controller }) {
  const scans = foundMountOf(controller);
  // "Checking…" comes and goes by the scan's own clock, not by the store. Watched from before the scan is asked for,
  // in the same commit: a page too busy to run a later effect within the scan's first 300 ms still draws it.
  const [, draw] = useState(0);
  useLayoutEffect(() => scans.watch(() => draw((n) => n + 1)), []);
  useLayoutEffect(() => scans.want());
  const found = foundOf(state);
  const live = useRef(false);
  if (found === undefined) live.current = true;
  const removed = Boolean(state.model?.removed);
  const example = exampleOf(state, controller.example());
  // The bar has its own link: the detour's, shown too when the example is ready and no hook fits (ui/Guided.tsx).
  const inBar = guidedFlags().fixing || (example?.status === 'ready' && (example.place?.result.suggestions.length ?? 0) === 0);
  return (
    <>
      {removed && <RemovedNote state={state} controller={controller} />}
      <span class="g-note g-found" data-testid="g-found" data-found={found === undefined ? undefined : (found?.tier ?? 'none')}>
        <span role={live.current ? 'status' : undefined}>
          {found ? (removed ? C.FOUND_STILL : found.tier === 'sure' ? C.FOUND_SURE : C.FOUND_MAYBE) : found === undefined && scans.checking() ? C.FOUND_CHECKING : ''}
          {found && (
            <>
              {' '}
              <span class="g-beta">{BOARD_BETA}</span>
            </>
          )}
        </span>
        {found && !inBar && Boolean(state.back?.candidates.length) && (
          <>
            {' '}
            <button type="button" class="g-link" data-testid="g-found-show" disabled={state.busy !== null} onClick={() => oldMountOf(controller).start(found.surface)}>
              {C.FOUND_SHOW}
            </button>
          </>
        )}
      </span>
    </>
  );
}
