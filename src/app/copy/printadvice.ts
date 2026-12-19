// Print advice for the hook (owner decision 23, 2026-12-17): printed upright, the layer line at risk is where the
// lip meets the neck behind the board, not the neck (docs/research/hook-strength-upright-2026-12-17.md §2). Moved out
// of the frozen strings.ts; the text itself lives in build/printOrient.ts, which the build reports from and which may
// not import app code.
import { ON_SIDE_REASON } from '../../build/printOrient';

/** The `needs-side-print` warning's words: the same sentence as the build's on-side reason. */
export const NEEDS_SIDE_PRINT = ON_SIDE_REASON;
