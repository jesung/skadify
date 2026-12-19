// The fit test's copy (DESIGN §7.7), moved out of the frozen strings.ts. Owner decision 22 (2026-12-17): "Don't use
// the term plate to refer to individual test pieces. In 3d printing, that will be confused with the print plate." So
// each lettered object is a "test piece"; "build plate" stays the printer's, and the Multiconnect "backing plate" stays
// until the owner rules on it.

// The Skadis hook coupons (§7.7; TODO L5 "Let the owner print early"), in the sidebar until the Export step (L5a2).
export const COUPONS = {
  button: 'Download Skadis hook test coupons',
  working: 'Building the test coupons…',
  failed: (message: string): string => `The test coupons could not be built: ${message}`,
} as const;
const SLOT_COUPONS = {
  button: 'Download Multiconnect slot test coupons',
};
/** The coupon button's label for a system's set (§7.7); Skadis's by default. */
export function couponText(systemId: string | null): { button: string } {
  return systemId === 'multiboard' || systemId === 'opengrid' ? SLOT_COUPONS : COUPONS;
}

// How to read each set, one line per group of test pieces: the fit test's pop-up (ui/FitTestDetails.tsx) lists them in
// the Fit step, on Review, in the dialog of "I printed a fit test" and on /fit-test/. The numbers are the engine's at
// its defaults; test/unit/coupon.test.ts holds them to it.
// Skadis: the three pieces a user's download holds (owner decision 33, `USER_SKADIS_PIECES`).
const HOOK_COUPON_HINT: readonly string[] = [
  'Each test piece has a raised letter. If a letter printed badly, count the notches in its bottom edge.',
  'A, B and C (1, 2 and 3 notches) go from tighter to looser: hooks 4.7, 4.6 and 4.5 mm wide, fit −0.05, 0 and +0.05 mm.',
];
const SLOT_COUPON_HINT: readonly string[] = [
  'Each test piece has one slot and a raised letter. If a letter printed badly, count the notches in its top edge.',
  'They go from tighter to looser: A · 1 notch is Slot fit −1.0% (opening 15.15 mm), B · 2 notches 0% (15.30 mm), C · 3 notches +1.0% (15.45 mm).',
  'Multiboard and openGrid use the same test pieces: both hang on Multiconnect snaps.',
];
/** The reading instructions of a system's set, line by line; Skadis's by default. */
export const couponHintLines = (systemId: string | null): readonly string[] => (systemId === 'multiboard' || systemId === 'opengrid' ? SLOT_COUPON_HINT : HOOK_COUPON_HINT);
/** The same as one text. */
export const couponHint = (systemId: string | null): string => couponHintLines(systemId).join(' ');

// Step 1's Slot fit help (owner, 2026-12-16: "give the user the ability to change settings via slider/text box").
export const SLOT_FIT_HELP =
  'If the slot wiggles on your board, go tighter (−); if it won’t slide on, looser (+). The fit test has −1.0%, 0 and +1.0% test pieces.';
