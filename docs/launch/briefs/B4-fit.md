# B4: Fit

Read `COMMON.md` first. Size: M. Needs L1, A1 (`src/app/settings.ts`) and the lettered fit plates with their letter, value and notch map.

## Goal

The user picks how tight the connectors are with three words, sees plainly when that fit is untested, and can settle it with a lettered test piece. The result is saved per board. A user who comes back after printing the test can enter the result without loading a model.

Design: combined-spec §8; fable-review §2 changes 1 and 5; review §3 B4.

## Scope

- Three words: Snug, Normal, Loose. First visit: Normal, untested.
- `Adjust…` shows the one number for this board. A value between the words shows as `Custom`.
- The untested state is always visible, in the warning colour, until a test result is saved or the user keeps Normal.
- The lettered test screen: download the plates, try them, answer with a letter. Each letter also names its notch, so a failed letter print does not block the test.
- The letter, value and notch come from the engine's map. Do not write a second table.
- A remembered fit pre-fills the step, marked `Remembered`. The step still waits for its primary (owner decision 17).
- The result is saved per board with its date through `settings.ts`. Changing the board brings back that board's own value, or untested.
- Entry without a model: `I printed a fit test` on the Model screen and in the board menu opens the lettered test for the chosen board. It also works at `/fit-test/` (`src/pages/fitTest.tsx`).
- After a reload the model is gone and the fit shows as `Remembered`. The model is never kept across a reload.
- `None of them fit` opens `Adjust…` with the line below. There is no second test piece.

## Values

| Board | Snug | Normal | Loose | Adjust |
|---|---|---|---|---|
| Skadis, hook width | 4.8 mm (A) | 4.7 mm (B) | 4.6 mm (C) | 4.4 to 4.9 mm, 0.1 mm steps |
| Multiboard and openGrid, slot fit | −1.0 % (A) | 0 % (B) | +1.0 % (C) | the existing −1.0 % to +7.5 % slider |

If the engine's map differs from this table, the engine wins; report the difference.

## Copy

- Question, Skadis: `How tight should the hooks be?` Slot boards: `How tight should the slots be?`
- Help: `Printers differ a little. Too tight scrapes the board; too loose wobbles.`
- Mark on Normal: `Chosen for you: the usual fit.` and `Not tested on your board.`
- Primary: `Print a short fit test first`. Never "10-minute": the owner has not timed the plate.
- Secondary: `Use Normal, untested`
- Third line: `No board nearby? Keep Normal.` Step value then: `Normal · untested, no board to test on`.
- Small print, Skadis: `Hook 4.7 mm wide for a 5 mm hole. Adjust…` Slot boards: `Slot fit 0 %. Adjust…`
- Return: `Loose · Remembered: tested 16 Dec on your SKADIS board`

Test screen:
1. `Print the test piece.` Button `Download the fit test piece`. Then: `Print it as it lies in the file. No supports needed.`
2. `On your real board, push A, B and C into a hole, one at a time.`
3. `Click the letter that slides in with a little resistance and does not wobble.` (`Tap` on coarse pointers.)
- Letters: `A · 1 notch` · `B · 2 notches` · `C · 3 notches`
- Reading help: `Had to force it: too tight, try the next letter. Rattles or falls out: too loose, go back a letter.`
- Tip, only with a model loaded: `Your part has 4 hooks. If you are between two letters, take the looser one.`
- `None of them fit`, opening Adjust with: `All too tight: move toward Loose. All rattle: move toward Snug.`
- Result: `C fits: hooks set to Loose. Saved for your SKADIS board on this device.`
- Model screen and board menu: `I printed a fit test`

## Files

`src/ui/steps/FitStep.tsx`, `src/ui/FitTest.tsx`, `src/pages/fitTest.tsx`, `src/app/copy/fit.ts`, their css, the Fit region of `src/app/controller.ts`, `e2e/fit.spec.ts`, `e2e/flowA/fit.ts`, a unit test for word ↔ value per board.

The `I printed a fit test` entry on the Model screen is one link inside B1's `ModelStep.tsx`. Add only that link and say so in your report.

## Acceptance

- Unit test: word ↔ value, per board, both ways, with `Custom` between.
- E2E, both projects: C on Skadis gives 4.6 mm and survives a reload as `Remembered` with its date; changing to Multiboard shows that board as untested; the test is reachable and answerable with no model loaded; `None of them fit` opens Adjust.
- The stored JSON holds the fit per board and its date and nothing about the model.
- Flow A adds: pick a word, download the test, answer a letter.

## May slip

1. The gap close-up in the view. Without it the view keeps showing the part.

Never drop the lettered test screen. If the lettered plates have not landed when you start, build against the plates as they are, with the notch names, and report it.

## Screenshots

Fit, untested; Adjust open on Skadis; Adjust on Multiboard; the test screen; the result line; the return state; the test screen with no model loaded.
