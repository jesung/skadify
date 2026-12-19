# B7: Phone and accessibility sweep

Read `COMMON.md` first. Size: M. Friday morning, after every other landing is in. Freeze is Friday 11:00 UTC.

## Goal

Every screen works on a 390×844 touch screen and by keyboard alone. This is owner decision 8, full phone parity, and is never dropped without the owner being told first. You fix what the other landings left; you add no feature.

Design: fable-review §2 change 4; review §3 B7.

## Scope

Walk the whole journey on the phone project for Skadis and for Multiboard, and by keyboard alone on desktop. On every step check, and fix where it fails:

- The order on a narrow screen: compact step line → question and help → view, at most 40 % of the height → answers → sticky primary.
- A step change scrolls to the top and moves focus to the question.
- The question is in the viewport at scroll 0, and the primary button is visible.
- No screen scrolls sideways.
- Every target is at least 44×44 px: buttons, links in the panel, list rows, holes and hooks.
- `Tap`, not `Click`, on coarse pointers. `on this device` everywhere.
- Every canvas action has a working list equivalent.
- Focus is visible and its order follows the screen. Dialogs trap focus and give it back.
- Names and roles: every control has an accessible name; the marks and the red dot are not carried by colour alone; the step list says which step is current.
- Forced colours and dark mode keep every state readable.
- Reduced motion is respected.

## Files

Any `src/ui/steps/*.tsx`, `src/ui/styles/**`, `src/app/copy/*.ts`, and the e2e specs, for fixes only. One new spec, `e2e/sweep.spec.ts`. Keep each fix small and list them all in your report, by step.

## Acceptance

- `e2e/sweep.spec.ts`: the whole journey to a 3MF on the 390×844 touch project for Skadis and for Multiboard, asserting on every step no sideways scroll, the question in view, the primary visible, and no target under 44 px.
- The keyboard-only journey to a 3MF passes on desktop.
- Flow A is still green on both hosts.

## May slip

Nothing is dropped silently. A defect you cannot fix before the freeze goes in your report with the step, what the user sees, and how bad it is.

## Screenshots

Every step at 390×844, for Skadis; the steps that differ, for Multiboard.
