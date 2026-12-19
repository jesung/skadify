# B1: Board and Model

Read `COMMON.md` first. Size: M. Needs L1 and A1 (`src/app/settings.ts`). The sample bin is already on the branch.

## Goal

The first two screens. **Board** asks which board the user has, before anything else, with nothing picked on a first visit. **Model** takes the file or the sample, shows the loading stages where the user is looking, and stops on a size that cannot be right.

Design: combined-spec §2 and §3; fable-review §2 changes 1 and 10; review §3 B1.

## Scope

**Board**
- Three cards and one button, nothing else. The file and sample buttons live on Model.
- First visit: nothing picked; the button is disabled.
- The view shows the chosen board, empty, at true proportions. Focusing or pointing at a card redraws it.
- Return visit: the board comes from `settings.ts` and is picked, marked `Remembered`. The step still waits for its button (owner decision 17).
- Multiboard and openGrid carry a Beta tag. There is one openGrid: no Lite or Full.
- No keys 1–3.
- Picking a board stores it through `settings.ts`. Nothing is written before the user picks.
- Footer line, visible once something is stored: `Saved on this device: board, fit, use · Forget`. `Forget` confirms once, then the visit behaves as a first visit. If A1 already ships this line, use A1's and do not build a second.

**Model**
- `Choose a file…`, `Try a sample model`, and a drop target on the board in the view.
- The sample loads with `controller.loadFile(await sampleFile())` from `src/app/sample.ts`. It is generated in code: no request.
- Loading stages show in the panel, in place of the buttons, from the existing stage labels.
- A plausible size: one line and no size question. The step waits for `Continue` (owner decision 17).
- An implausible size blocks. The test is measured against the chosen board: read as mm, the part is smaller than one hole of this board. Nothing else is active until the user answers. The size rule is a pure function with a unit test.
- Not solid: the notice below. It does not block.
- Unreadable file: the error below; the drop target stays. STEP and Fusion files keep today's messages.

## Copy

Board:
- Question: `Which board do you have?`
- Help: `Connectors made for one board do not fit another, so this comes first.`
- Cards: `IKEA SKADIS · long holes, 40 mm apart diagonally` / `Multiboard · 25 mm grid · Beta` / `openGrid · 28 mm grid · Beta`
- Button: `Pick your board` while disabled; then `Continue with SKADIS` (it names the picked board).
- Under the cards, once: `Your file stays on this device. Nothing is uploaded.`
- Forget, confirming: `Forget your board, fit and usual choices on this device?` Buttons `Forget them` · `Keep them`.

Model:
- Question: `Which model do you want to hang?`
- Drop target: `Drop your 3D file onto the board`
- Small print: `Reads STL, 3MF and OBJ.`
- Size line: `120 × 85 × 40 mm: about 3 holes wide`. Step value: `120 mm wide`.
- Size question: `Is this the real size?`
- Size help: `Your file does not say mm or inches. Read as mm, the part is smaller than one hole in the board.`
- Size buttons: `It was made in inches: make it 120 × 85 × 40 mm`, marked `Suggested: it then covers 3 holes` / `No, it really is this small`
- Not solid: `This model has gaps skadify can't close. You can go on, but skadify cannot make the download for it yet.`
- Unreadable: `skadify can't read this file. It reads STL, 3MF and OBJ.`

Dimensions appear on screen only. They are never stored.

## Files

`src/ui/steps/BoardStep.tsx`, `src/ui/steps/ModelStep.tsx`, `src/app/copy/board.ts`, `src/app/copy/model.ts`, their css, `src/viewer/boardLayer.ts`, the Board and Model regions of `src/app/controller.ts`, `e2e/board.spec.ts`, `e2e/model.spec.ts`, `e2e/flowA/board.ts`, `e2e/flowA/model.ts`, a unit test for the size rule.

## Acceptance

- Unit test for the size rule, per board.
- E2E, both projects: a first visit has nothing picked and the button disabled; a 25.4× small file blocks until answered; the sample loads and Model waits for `Continue`; after a reload the board is picked and `Remembered` and Board still waits for its button; `Forget` returns to a first visit.
- The stored JSON holds only the keys `settings.ts` defines, and never a file name or a dimension.
- Flow A adds: pick a card, load the sample, answer the inches question.

## May slip

1. The speck with the dashed inch outline in the view. The question and its two buttons do not slip.
2. Counts inside the stage text (`Closing 12 small holes…`).

## Screenshots

Board, first visit; Board with Multiboard picked; Model, empty; Model while loading; the size question; the not-solid notice; a return visit opening on Model with the footer line.
