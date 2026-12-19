// Print (step 8; fable-review changes 1 and 6): how the part is printed. At `/` it has no panel: skadify answers it
// with the file's own position (`app/guided.ts`'s `autoStep`), and these are the words `flow.ts` says the answer in.
import type { Orientation } from '../../export/orient';

export const PRINT_POSITION: Readonly<Record<Orientation, string>> = {
  original: 'As in your file',
  'on-side': 'On its side',
  'as-hung': 'As it hangs',
};

/** The reason of `Chosen for you` on the default position (change 1). */
export const PRINT_AUTO_REASON = 'skadify never turns your part by itself.';
