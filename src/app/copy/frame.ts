// The frame's own words: the step names (fable-review §3 L1).
import type { StepId } from '../store';

export const STEP_NAME: Readonly<Record<StepId, string>> = {
  board: 'Board',
  model: 'Model',
  side: 'Side',
  hangs: 'Hangs',
  use: 'Use',
  hooks: 'Hooks',
  fit: 'Fit',
  print: 'Print',
  review: 'Review',
};

/** Slot boards say "slots" where Skadis says "hooks" (change 8). */
export const stepName = (id: StepId, slots: boolean): string => (id === 'hooks' && slots ? 'Slots' : STEP_NAME[id]);
