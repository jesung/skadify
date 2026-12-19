import { createContext, type ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { StepView } from '../app/flow';
import type { StepId } from '../app/store';
import './styles/kept.css';

export interface Primary {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  testId: string;
  /**
   * False when the button opens something else instead of answering the step (the step then answers by another
   * button). Read only while the step is reopened from the review: see `ReviewReturn`.
   */
  answers?: boolean;
}

/**
 * A step reopened by the review's Change (B5; `flow.returnTo`), while nothing in it has un-answered a step: the button
 * that answers it reads `label` ("Back to the review") and leads back. The panel's primary is that button: pressed, it
 * answers as the step's own primary does when that is enabled and answers the step, and then `back` closes the step
 * whatever the press did, so the button always goes back. A primary that is disabled with the answer standing, or that
 * opens something else (`Primary.answers` false), is still enabled here and only goes back. A step that answers by
 * another button of its own reads this context for it. Null: every primary reads and acts as its step says.
 */
export interface ReviewReturn {
  step: StepId;
  label: string;
  /** Closes the reopened step: Review, the active step, shows. Answers nothing. */
  back: () => void;
}
export const PrimaryOverride = createContext<ReviewReturn | null>(null);

/**
 * The flow's steps (B6): a panel reads its own step's `asked`, the line of a step that asks again because an earlier
 * answer changed, and shows it under the question until the step is answered.
 */
export const AskedAgain = createContext<readonly StepView[] | null>(null);

/**
 * The primary button a panel draws: the step's own, or, while the step is reopened from the review (`returning`), the
 * button that leads back. That one is always enabled; pressed, it presses the step's own primary where that is enabled
 * and answers the step, and then goes back. A step with no primary of its own gets the way back all the same.
 */
export function primaryOf(step: StepId, primary: Primary | null, returning: ReviewReturn | null): Primary | null {
  if (!returning) return primary;
  const answers = primary !== null && !(primary.disabled ?? false) && primary.answers !== false;
  return {
    label: returning.label,
    testId: primary?.testId ?? `${step}-back`,
    disabled: false,
    onClick: () => {
      if (answers) primary.onClick();
      returning.back();
    },
  };
}

/**
 * One step's panel (fable-review §3 L1): the question, at most one sentence of help, the answers and one primary
 * button, which stays in view (sticky on wide screens, fixed at the foot on phones). Every panel stays mounted and is
 * hidden while another step is shown, so its state is kept. On phones the panel's three parts are placed around the
 * view by the workspace grid (frame.css), in the order question, view, answers, primary.
 */
export function Panel({
  step,
  shown,
  question,
  help,
  primary,
  busy,
  stale,
  testId,
  children,
}: {
  step: StepId;
  shown: boolean;
  question: string;
  help?: string | null;
  primary: Primary | null;
  /** Something this step shows is being worked out (aria-busy). */
  busy?: boolean;
  /** Its answer may be about to change: dimmed (`step-stale`). */
  stale?: boolean;
  /** Defaults to `panel-<step>`; today's steps keep their old ids. */
  testId?: string;
  children?: ComponentChildren;
}) {
  const override = useContext(PrimaryOverride);
  const asked = useContext(AskedAgain)?.find((s) => s.id === step)?.asked ?? null;
  const button = primaryOf(step, primary, override !== null && override.step === step ? override : null);
  return (
    <section
      class={`step-panel step-panel-${step}${stale ? ' step-stale' : ''}`}
      hidden={!shown}
      data-testid={testId ?? `panel-${step}`}
      data-step={step}
      aria-labelledby={`q-${step}`}
      aria-busy={busy ?? false}
    >
      <div class="step-head">
        {/* The focus lands on the question at every step change: a line that says the step asks again is read with it. */}
        <h2 class="step-question" id={`q-${step}`} tabIndex={-1} data-testid={`question-${step}`} aria-describedby={asked !== null ? `asked-${step}` : undefined}>
          {question}
        </h2>
        {help && <p class="step-help">{help}</p>}
        {asked !== null && (
          <p class="step-asked" id={`asked-${step}`} data-testid={`asked-${step}`}>
            {asked}
          </p>
        )}
      </div>
      <div class="step-answers">{children}</div>
      {button && (
        <div class="step-primary">
          <button type="button" class="button button-primary" data-testid={button.testId} disabled={button.disabled ?? false} onClick={button.onClick}>
            {button.label}
          </button>
        </div>
      )}
    </section>
  );
}
