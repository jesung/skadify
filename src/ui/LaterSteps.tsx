import { useEffect, useState } from 'preact/hooks';
import type { Controller } from '../app/controller';
import { stepName } from '../app/copy/frame';
import { HOOKS_WAITING } from '../app/copy/hooks';
import { RELOAD_ACTION } from '../app/errors';
import type { FlowView } from '../app/flow';
import { setGuidedFlags } from '../app/guided';
import type { AppState, StepId } from '../app/store';
import { Panel } from './Panel';
// The later steps' styles stay in the first load's stylesheet, where they were: a stylesheet of the chunk's own would be
// a second file, fetched by a bundler helper that runs ahead of the lockdown chunk (the build refuses it). A step in the
// chunk still imports its own stylesheet; a new one is added to this list as well.
import './styles/steps/hooks.css';
import './styles/steps/fit.css';
import './styles/fitTest.css';
import './styles/fitAdjust.css';
import './styles/guidedLater.css';

/** What the `steps` chunk gives (ui/steps/steps.tsx): types only here, so nothing of it is in the first load. */
export type Later = typeof import('./steps/steps');

/** The steps whose cards and panels are in the `steps` chunk (DESIGN §3.4). Board's, Model's, Side's and Hangs' are
 * not. */
const LATER_STEPS: readonly StepId[] = ['use', 'hooks', 'fit', 'print', 'review'];
export const isLaterStep = (step: StepId): boolean => LATER_STEPS.includes(step);

type Status = 'idle' | 'loading' | 'ready' | 'failed';
let status: Status = 'idle';
let later: Later | null = null;
const listeners = new Set<() => void>();
const tell = (next: Status): void => {
  status = next;
  // With a chunk that failed no scan for old connectors will come, and the seat card waits for none (app/guided.ts's
  // `scanHeld`). Written at every change: a chunk asked again after a failure may arrive, and then the wait and the
  // scan are back.
  setGuidedFlags({ unscanned: next === 'failed' });
  for (const listener of [...listeners]) listener();
};

/**
 * Asks for the `steps` chunk, once: one more static file of the site, by `import()` only (no resource hint; DESIGN
 * §2.2). App asks on idle after the first paint, so the chunk is there long before a step in it can be shown, and no
 * drop requests it. A request that failed is made again at the next call (App calls when a model starts loading and
 * when the shown step changes), which helps only where the browser fetches a failed module again: Chromium keeps the
 * failure for the page's life, so the panel says to reload.
 */
export function requestLaterSteps(): void {
  if (status === 'loading' || status === 'ready') return;
  tell('loading');
  import('./steps/steps').then(
    (module) => {
      later = module;
      tell('ready');
    },
    () => tell('failed'), // the chunk did not load
  );
}

/** The `steps` chunk once it has arrived, else null, read outside a component (the view's services in App). */
export const laterSteps = (): Later | null => later;

/** The chunk could not be loaded: a reload is what helps (see `requestLaterSteps`). Read while rendering under `useLaterSteps`. */
export const laterStepsFailed = (): boolean => status === 'failed';

/** The `steps` chunk once it has arrived, else null; re-renders when that changes. */
export function useLaterSteps(): Later | null {
  const [, setStatus] = useState(status);
  useEffect(() => {
    const listener = (): void => setStatus(status);
    listeners.add(listener);
    listener(); // it may have arrived between the render and this effect
    return () => void listeners.delete(listener);
  }, []);
  return later;
}

/**
 * The later steps' panels. Until their chunk has arrived they are not there; if one of them is the shown step by then
 * (a slow connection), its panel holds the step's name and one quiet working line, so the frame has a question to
 * focus, and App moves the focus again when the step itself arrives.
 */
export function LaterStepsHost({
  later,
  state,
  view,
  controller,
}: {
  later: Later | null;
  state: AppState;
  view: FlowView;
  controller: Controller;
}) {
  if (later) return <later.LaterSteps state={state} view={view} controller={controller} />;
  if (!isLaterStep(view.shown)) return null;
  const failed = status === 'failed';
  return (
    <Panel step={view.shown} shown question={stepName(view.shown, view.slots)} primary={null} busy={!failed} testId="steps-waiting">
      <p class="step-note" role="status" data-testid="steps-waiting-line" data-state={failed ? 'failed' : 'loading'}>
        {failed ? RELOAD_ACTION : HOOKS_WAITING}
      </p>
    </Panel>
  );
}
