// "Did you know?" on the after card (owner decisions 29, 58 and 72; TODO GF15): in the `steps` chunk, imported only from
// ui/GuidedLater.tsx.
import { useState } from 'preact/hooks';
import { TIPS_CLOSE, TIPS_NEVER, TIPS_NEXT, TIPS_NOT_REMEMBERED, TIPS_NOT_SAVED, TIPS_SOURCE, TIPS_TITLE, tipsFor } from '../app/copy/tips';
import type { Controller } from '../app/controller';
import { editView, lockLineNow } from '../app/hookEdit';
import { pickedSuggestion } from '../app/layoutPick';
import { createSettingsStore, loadSettings, type SaveStatus } from '../app/settings';
import type { AppState } from '../app/store';

/** Hidden for the rest of this visit by the × or "Don't show tips again". */
let hidden = false;
/** How many after cards have shown tips this visit: each download starts on the next tip. */
let shows = 0;


/**
 * Whether the lock-plug tip belongs to this download: the layout as it stands leaves a lock plug its room (GF14's
 * `lockLineNow`, which the hooks card and the drawer's summary read too), and the answer was not "I pull things out of
 * it often", whose hooks card says it already.
 */
export function plugTip(state: AppState): boolean {
  if (state.use === 'often') return false;
  return lockLineNow(state, state.phase === 'ready' ? editView(state) : null) !== null;
}

/** Whether the two hook tips belong to this download: the picked layout's connector is the Skadis hook. */
export function hookTips(state: AppState): boolean {
  return pickedSuggestion(state)?.placement.connectorId === 'skadis.hook';
}

/**
 * One tip at a time, just above the after card's bar, with Next tip, which wraps, "Don't show tips again", and an ×
 * that hides the tips for this visit. It blocks nothing: Back and "Hang another part" stay where they are. External
 * links are plain anchors in a new tab; the page requests none of them.
 * "Don't show tips again" (owner decision 72) also stores `tips: 'off'` through a store of its own, as the Print
 * panel's tips did, which happens only while this device remembers choices (decision 28) and which Forget now clears;
 * then `controller.settingsChanged()` draws the app again, so the paragraph about this device names "tips hidden".
 * When it could not be stored, a line in the box's place says the tips are hidden for this visit only.
 */
export function GuidedTips({ state, controller }: { state: AppState; controller: Controller }) {
  const tips = tipsFor(plugTip(state), hookTips(state));
  const [index, setIndex] = useState(() => shows++);
  const [closed, setClosed] = useState(() => hidden || loadSettings().settings.tips === 'off');
  const [unsaved, setUnsaved] = useState<Exclude<SaveStatus, 'saved'> | null>(null);
  const close = (): void => {
    // The tip goes with the button that closed it: the focus moves to the card's title, not to the page.
    document.getElementById('g-title')?.focus({ preventScroll: true });
    hidden = true;
    setClosed(true);
  };
  const never = (): void => {
    const store = createSettingsStore(undefined, null);
    const status = store.update({ tips: 'off' });
    store.dispose();
    setUnsaved(status === 'saved' ? null : status);
    close();
    // Saved, the paragraph about this device names "tips hidden"; failed, the write removed the whole record
    // (settings.ts's saveSettings), so the marks of what was remembered go too. Either way what is stored changed.
    controller.settingsChanged();
  };
  if (closed) {
    return unsaved ? (
      <p class="g-tips g-tips-hidden" role="status" data-testid="g-tips-hidden">
        {unsaved === 'off' ? TIPS_NOT_REMEMBERED : TIPS_NOT_SAVED}
      </p>
    ) : null;
  }
  const tip = tips[index % tips.length];
  if (!tip) return null;
  return (
    <aside class="g-tips" aria-labelledby="g-tips-title" data-testid="g-tips">
      <h3 id="g-tips-title" class="g-tips-title">
        {TIPS_TITLE}
      </h3>
      <button type="button" class="g-tips-close" aria-label={TIPS_CLOSE} title={TIPS_CLOSE} data-testid="g-tips-close" onClick={close}>
        <span aria-hidden="true">×</span>
      </button>
      <div aria-live="polite" data-testid="g-tip" data-tip={tip.id}>
        <p class="g-tip-title">{tip.title}</p>
        <p class="g-tip-text">
          {tip.text}
          {tip.link && (
            <>
              {' '}
              <a href={tip.link.href} target="_blank" rel="noreferrer noopener" data-testid="g-tip-link">
                {tip.link.label}
              </a>
            </>
          )}
        </p>
        {tip.source && (
          <p class="g-tip-source">
            {TIPS_SOURCE}{' '}
            <a href={tip.source.href} target="_blank" rel="noreferrer noopener" data-testid="g-tip-source">
              {tip.source.label}
            </a>
          </p>
        )}
      </div>
      <div class="g-tips-foot">
        <button type="button" class="button g-tips-next" data-testid="g-tip-next" onClick={() => setIndex((i) => i + 1)}>
          {TIPS_NEXT}
        </button>
        <button type="button" class="link-button g-tips-never" data-testid="g-tips-never" onClick={never}>
          {TIPS_NEVER}
        </button>
      </div>
    </aside>
  );
}
