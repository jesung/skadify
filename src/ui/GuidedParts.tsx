// The guided cards' shared pieces (ui/Guided.tsx and, in the later steps' chunk, ui/GuidedLater.tsx).
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { G_BACK, G_CARD_MIN, G_CARD_SHOW, G_LOOKS_GOOD, G_RETRY, G_STOPPED } from '../app/copy/guided';

export const Check = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

/**
 * A guided card (owner, 2026-12-18: the card "ends up covering too much of the model"): the words in a slim heading at
 * the top of the view, and one flat bar along its foot. In the bar: Back on the left, what declines or adjusts in the
 * middle, the one button that goes on at the right.
 */
export function Card({
  title,
  help,
  testId,
  back,
  backId = 'g-back',
  primary,
  legend,
  notes,
  above,
  attention = false,
  children,
}: {
  title: string;
  help?: string | null;
  /** Under the help line: what goes with it (the hooks card's lock-plug notes). */
  notes?: ComponentChildren;
  testId: string;
  /** Back: to the card before, or out of this card's own detour. Absent where there is nothing to go back to. */
  back?: () => void;
  backId?: string;
  /** The button that goes on. */
  primary?: ComponentChildren;
  /** The key to what is coloured on the part. */
  legend?: ComponentChildren;
  /** What sits just above the bar and asks nothing (the after card's tips). */
  above?: ComponentChildren;
  /** The help line says why the primary waits: it stays in sight when the card is minimized. */
  attention?: boolean;
  children?: ComponentChildren;
}) {
  // Minimized (owner decision 74: the card "covers up half my screen without any way to dismiss or minimize"): the
  // heading shows its title only and keeps its width, so the button stays where it was pressed. The bar never changes.
  // A help line that says why the primary waits stays in sight with the title. The next card, or the same card under
  // another title (the seat card's "No, this isn't right" detour), starts whole: reset before the paint, since `Card`
  // keeps its state from one card to the next.
  const [small, setSmall] = useState(false);
  useLayoutEffect(() => setSmall(false), [testId, title]);
  const why = attention && Boolean(help);
  const more = (Boolean(help) && !why) || Boolean(notes) || Boolean(legend);
  const isSmall = more && small;
  return (
    <section class="g-card" data-testid={testId} aria-labelledby="g-title">
      <header class={`g-head${more ? ' g-head-min' : ''}${isSmall ? ' g-head-small' : ''}`} onClick={isSmall ? () => setSmall(false) : undefined}>
        <h2 id="g-title" class="g-title" tabIndex={-1}>
          {title}
        </h2>
        {more && (
          <button
            type="button"
            class="g-min"
            data-testid="g-min"
            aria-expanded={!isSmall}
            aria-controls="g-head-more"
            aria-label={isSmall ? G_CARD_SHOW : G_CARD_MIN}
            title={isSmall ? G_CARD_SHOW : G_CARD_MIN}
            onClick={(e) => {
              e.stopPropagation();
              setSmall(!isSmall);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={isSmall ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'} fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        )}
        {why && <p class="g-help">{help}</p>}
        <div class="g-head-more" id="g-head-more">
          {help && !why && <p class="g-help">{help}</p>}
          {notes}
          {legend}
        </div>
      </header>
      <div class="g-bar">
        {above}
        <div class="g-bar-left">
          {back && (
            <button type="button" class="button g-back" data-testid={backId} onClick={back}>
              <span aria-hidden="true">←</span> {G_BACK}
            </button>
          )}
        </div>
        <div class="g-bar-mid">{children}</div>
        <div class="g-bar-right">{primary}</div>
      </div>
    </section>
  );
}

/** The longest a double click takes: the systems' usual setting. */
export const DOUBLE_PRESS_MS = 500;
let cutAt = Number.NEGATIVE_INFINITY;

/**
 * A press that cuts the part was made now ("Remove them", DESIGN §8.2), or "Keep them" was pressed on the card that
 * asks (§8.4). On a small part the removal is over before the second press of a double click, and "Keep them" brings
 * the seat card at once: the card that follows has its own buttons where this one was.
 */
export function cutPressed(): void {
  cutAt = performance.now();
}

/**
 * True while a press could still be the second of a double click on the button that cut or kept: the card that follows
 * keeps the buttons in that place disabled until then, as the marking card does while it removes. Draws again when it
 * ends.
 */
export function useSecondPress(): boolean {
  const [tick, setTick] = useState(0);
  const left = cutAt + DOUBLE_PRESS_MS - performance.now();
  const held = left > 0;
  // A timer that ran a moment early draws a held button again, and the next tick waits for the rest.
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setTick((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [held, tick]);
  return held;
}

/** The key to the colours on the part: each mark drawn as it is in the view, with its name. */
export function Key({ items, testId }: { items: readonly { mark: 'side' | 'up' | 'hook' | 'example' | 'remove'; name: string }[]; testId: string }) {
  return (
    <ul class="g-key" data-testid={testId}>
      {items.map((item) => (
        <li key={item.mark}>
          <span class={`g-key-mark g-key-${item.mark}`} aria-hidden="true">
            {item.mark === 'up' ? '↑' : ''}
          </span>
          {item.name}
        </li>
      ))}
    </ul>
  );
}

export function Go({ label = G_LOOKS_GOOD, onClick, disabled, testId, icon }: { label?: string; onClick: () => void; disabled?: boolean; testId: string; icon?: ComponentChildren }) {
  return (
    <button type="button" class="g-go" data-testid={testId} disabled={disabled ?? false} onClick={onClick}>
      {icon ?? <Check />}
      {label}
    </button>
  );
}

export const Link = ({ label, onClick, testId }: { label: string; onClick: () => void; testId: string }) => (
  <button type="button" class="g-link" data-testid={testId} onClick={onClick}>
    {label}
  </button>
);


/** Work a card waits for was stopped or failed and nothing is under way: said, with the way to start it again. */
export function Stopped({ onRetry }: { onRetry: () => void }) {
  return (
    <Card
      title={G_STOPPED}
      testId="g-stopped"
      primary={
        <button type="button" class="button button-primary" data-testid="g-retry" onClick={onRetry}>
          {G_RETRY}
        </button>
      }
    />
  );
}

/** The button in the middle of a card that declines what skadify chose ("No, this isn't right"). */
export const Decline = ({ label, onClick, testId, disabled }: { label: string; onClick: () => void; testId: string; disabled?: boolean }) => (
  <button type="button" class="button g-decline" data-testid={testId} disabled={disabled ?? false} onClick={onClick}>
    {label}
  </button>
);
