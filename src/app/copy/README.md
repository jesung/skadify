# Where wave B plugs in

The revamp's L1 built the nine-step frame (DESIGN §9.1, `docs/launch/design/fable-review.md` §3) so that each
wave B landing (B1–B7) touches its own files and merges without conflicts. This is the map. Since GF1 (owner decision
45) `/` shows the guided cards (`src/ui/Guided.tsx`, `src/ui/GuidedLater.tsx`); of the nine panels only Model, Side,
Hooks (placing hooks by hand, and the comparison) and Fit are left, as the cards' drawers. The steps themselves, their
answers and `flow.ts` are as below.

## The files of a step

For step `<step>` (one of `board model side hangs use hooks fit print review`; `<Step>` is its capitalised name):

| What | Where | Notes |
| --- | --- | --- |
| Copy | `src/app/copy/<step>.ts` | The step's question, help, primary and value words, and any new text. |
| Component | `src/ui/steps/<Step>Step.tsx` | Renders one `<Panel>` (`src/ui/Panel.tsx`). Extra components of the step sit beside it, e.g. `HooksCompare.tsx`. |
| Styles | `src/ui/styles/steps/<step>.css` | Imported by the step component only; a stylesheet of a later step (below) is also listed in `src/ui/LaterSteps.tsx`. Frame rules live in `styles/frame.css`; do not edit it. |
| Flow A | `e2e/flowA/<step>.ts` | `pass(a)` does what the panel offers on visit `a.visit`; `e2e/flowA/journey.ts` calls it. |
| Own spec | `e2e/<step>.spec.ts` | Uses `openStep(page, id)` and `advanceTo(page, id)` from `e2e/helpers.ts`. |
| Controller | `src/app/controller.ts`, inside `// ── region: <step> ──` | Add methods only between the step's banner and its `end region` line. |
| State | `src/app/store.ts` | Every planned field already exists (see below); do not add or reshape fields. |

The Hooks and Fit panels load on demand, in the `steps` chunk (DESIGN §3.4): `src/ui/steps/steps.tsx` renders them,
and `App.tsx` never imports them. A new component or logic file of one of these steps is imported from its
step's component (or another file already in the chunk), so it lands in the chunk; what `flow.ts` or the controller
needs from it goes in a file of its own, as `app/layoutPick.ts` is beside `app/compare.ts`.

`src/app/strings.ts` is **frozen**: new copy never goes there. A string your step owns may be moved out of it into
your copy file (update its importers); nothing is added to it.

## Copy rules

- One question per step, a full sentence ending in `?`. Help is at most one sentence.
- The primary says what happens: `Use this side`, `Yes, this way`, `These hooks are right`.
- A word that names a gesture comes from `copy/pointer.ts` (`Tap` on coarse pointers, `Click` otherwise): take a
  `PointerVerb` argument, never write "click" or "tap" literally.
- Slot boards (Multiboard, openGrid) say `slot` where Skadis says `hook`; `copy/frame.ts`'s `stepName` already does
  this for the step name.
- Marks have one word each, in `copy/marks.ts`. A mark is always shown with its word and reason, never colour alone.
- Copy for the review's text comes from `docs/launch/design/fable-review.md` §2 exactly; mark any word you had to
  invent in your report as an owner question.

## The frame's interfaces

- `src/app/flow.ts`: `STEP_IDS`, `stepsFor(system)` (Use is skipped on slot boards), `stepDone(id, state)`,
  `flowView(state)` (`steps` with `status`, `value`, `mark`, `reason`, `attention`; `active`; `shown`; `slots`),
  `reconcile(prev, next)` (drops answers whose ground changed; runs on every store `set`), `answer`, `unanswer`.
  A step that gets a new way to be done or a new value changes its own `case` in `stepDone` and `describe`.
- `flow.answered[step]` is set by the step's primary through the controller's `answerStep(id)` (region `flow`);
  `flow.open` is a done step reopened from the step strip; `flow.returnTo` is the step a reopened step's primary leads to:
  `'review'` for B5's `Back to the review`, `'hangs'` for Model opened from "Your part" in the step names (owner
  decision 84; `openStep(id, returnTo)` sets it, `confirmModel()` reads it, `closeStep()` clears it).
- `<Panel step shown question help primary busy stale testId>`: the question is `h2#q-<step>` with
  `data-testid="question-<step>"`; the primary is sticky and keeps the given `testId`. App moves focus to the question
  and scrolls to the top on every change of the shown step; a step never scrolls or focuses on its own.
- The view's colours: orange is for added parts only. Used board holes are a dark neutral (`USED_HOLE_COLOR`). At `/`
  each card's key (`Key`, `src/ui/GuidedParts.tsx`) names what its view shows.

## Store fields, and which landing owns them

| Field | Owner | Meaning |
| --- | --- | --- |
| `flow` | L1 | answers, the reopened step, `returnTo` (B5; Model from "Your part", owner decision 84) |
| `use` | L1 stub, B3a | the Use answer |
| `fit` | B4 | word, value, test date, no board nearby |
| `remembered` | A1, B1, B4 | which values came from storage |
| `hookEdit` | B3b | the edited placement (items carry A3's `user` flag), the selected hook by site, moving |
| `comparePreview` | B3a | the comparison column previewed |
| `layoutKind` | B3a, B6 | the style the user picked |
| `downloaded` | B5 | the After screen shows |
| `kept` | B6 | what a change of an earlier answer kept and could not keep (`flow.reconcile` writes it) |

## Kept answers when going back (B6)

- `flow.reconcile` writes `kept` whenever an update drops answers the user had given: the step that changed, the later
  steps whose value came through, the later steps whose value did not, and the hand-placed hooks that went. Nothing else
  writes it. A step of `kept` leaves it when the user changes that value themselves.
- `flowView` turns it into three fields of each `StepView`: `kept` (a kept value, while a step the change asks again
  still waits), `asked` (the line `Panel` shows under the question of a step that asks again, until its own primary
  answers it; `Panel` reads it from the `AskedAgain` context App provides) and `changed` (what became of a value that
  was not kept). The words are in `copy/kept.ts`, in the first load. Since GF1 no screen shows `kept` or `changed`
  (the step list and Review's notes went); `asked` shows in the drawers.
- A step needs nothing for this: its `Panel` shows the line. A new value that a change of an earlier answer can take
  away gets its case in `keptAfter` and, where skadify replaces it, its sentence in `flowView`.
- The controller's `place()` chooses the layout of the picked kind (`layoutKind`) among new layouts, so the kind is kept
  over a new side, turn or board; Hooks still asks.

## Hook editing (B3b): what is in the first load, and what loads with the later steps

Hand editing of the picked layout is split so that the first load holds only what it reads before Hooks is shown:

- `src/app/hookGround.ts` is in the first load, and is kept small. It holds what `flow.ts`, the board, the review and the
  controller's `build` and `exportFile` read of an edit (`editGround`, `editReady`, `hookAttention`, the check and the
  drawing recorded for a placement), and the seam to the editing: `provideHookEditing` / `hookEditingFor`.
- `src/app/hookEditing.ts` (the `HookEditor`: the undo history, the edits, what follows them), `src/app/hookEdit.ts` (what
  the edit screen shows), `src/app/history.ts` and `src/placement/edit.ts` load with the `steps` chunk.
  `hookEditing.ts` provides itself through the seam as the chunk loads; the controller keeps `hookEditing()`,
  `placementToBuild` and nothing else of it. Nothing in the first load may import these files except as types; code in
  the chunk and tests reach the editor with `hookEditorOf(controller)`.
- Copy: `copy/hooks.ts`'s B3b block holds only the sentences the first load reads (a blocking hook's or layout's, the
  edited layout's name). The edit screen's own words are in `copy/hooksEdit.ts`, which only files of the chunk import.
- A new method or sentence of hook editing goes in the chunk's files. Add to `hookGround.ts` or to `copy/hooks.ts` only
  what the flow, the board, the review or a build must read, and check the first load's size after (`npm run build`).

## Undo (A6, `src/app/history.ts`)

Wire undo by the six rules in the header of `src/app/history.ts`: the history is the single writer of the user's
choices; choices are plain data with stable identities (a layout by style or key, a hook by lattice site, never an
index into a derived list); `adapter.apply` writes every field before its first await and never rejects; one `apply`
per user action (a slider on release); `clear()` on every model change; nothing writes choices from inside `apply` or
a listener.

## A clicked answer moves on (owner, 2026-12-17 evening)

- A click, tap, Enter or Space on an answer option answers the step and moves one step (`controller.answerBoard`,
  `answerUse`, `answerSide`). Focus and hover never answer.
- A step keeps its primary button only for a value the user did not just click (remembered, suggested, kept), or
  where the user adjusts before going on (Model, Hangs, Hooks, Fit's words and Adjust). skadify never answers a step itself.
- On Fit, the step's fit-test button opens the fit test with its pop-up by the same press, and a clicked letter saves
  the fit and answers the step (`controller.answerFitLetter`); `None of them fit` opens Adjust and waits.
- The fit test is offered as one sentence and one button, `<FitTestOffer />` (`src/ui/FitTestDetails.tsx`); its
  details and its download are in the pop-up. Do not put the details back on a screen.

## Remembering (owner decisions 2 and 28, `src/app/settings.ts`)

- Everything a screen says about this device is one paragraph, `<DeviceNote />` (`src/ui/DeviceNote.tsx`, copy in
  `copy/remember.ts`; owner, 2026-12-17 evening): the file stays here, whether choices are remembered and which, then
  `Change` (the switch on /privacy/) and, while something is stored, `Forget now`. One place per screen: Board, Use and
  Fit show it in their panel beside the remembered control, from the start; the other screens show it at the foot of
  the column while something is stored. Do not add a second line about storage or uploading to a screen.
- While remembering is off nothing is saved (`update` / `setFit` return `'off'`), nothing pre-fills, `storedKeys()` is
  empty so the paragraph names nothing and has no `Forget now`, and no line may say a value was saved.
- A stored record carries its `changed` day and reads as a first visit 12 months on; a test that seeds storage dates it.
- Forget's words are `FORGET_BUTTON` and `FORGET_AFTER` of `copy/remember.ts`, in the app and on /privacy/.
- `controller.settingsChanged()` is called when storage changed outside the controller (another tab, the back-forward
  cache, the tips' "Don't show tips again", an applied board thickness).
- The SKADIS board thickness (L4c2a; owner, 2026-12-24) is its own stored item, `thickness`, named "board thickness"
  in the paragraph. The user's own change is saved and applied in one place, `applyBoardThickness`
  (`src/app/boardThicknessAsk.ts`), reached only from the control's `Use` button, Enter, or Reset (back to 5 mm,
  unasked): the box and the slider are drafts. A stored value is put in use at start-up by `controller.restoreFit`.
  Nothing typed is clamped, snapped, reverted or rewritten, before or after it is applied (owner: "we shouldnt be
  auto adjusting anything without telling the user"); a value that cannot be used is refused in words
  (`BOARD_T_REFUSED`, `copy/boardThickness.ts`). Leaving 5 mm is asked in the pop-up
  (`src/ui/BoardThicknessAsk.tsx`). A thickness that is not 5 mm is named with `boardTBuilt` in
  `class="card-warning" role="note"` wherever a build is named. All of it is in the `steps` chunk.
- "My model will be printed sideways with supports" (owner decision 85) is `copy/sideways.ts`: the button's words
  (`SIDEWAYS`, the owner's own) and the sentence of a narrowed build (`sidewaysBuilt`, "Hooks built 4.2 mm wide, 0.4
  mm narrower."), on the download card and in the Fit drawer only. A file of its own in the `steps` chunk, not in
  `copy/guidedLater.ts`, which the help page loads. The numbers are the shown build's (`narrowedWidth`,
  `src/app/guidedLater.ts`), never the button's state.
- A remembered thickness is asked about again once per load of the page (L4c2b; owner, 2026-12-24: "Use it, ask
  again, with the option to dismiss this popup"), by the one host `<BoardThicknessAgain />`
  (`src/ui/BoardThicknessAgain.tsx`, rendered by `GuidedLater` beside its card), over the first card that names it.
  Give a card the line only through `GuidedLater`'s `thickNote()`, which is what tells the host the card names it. The
  pop-up adjusts nothing by opening or closing; only "Use the standard 5 mm" changes the thickness. "Don't ask me
  again on this device" is its own stored item, `thicknessAsk`, named "thickness question off" in the paragraph; it
  stands only beside the thickness it was pressed for, and every `applyBoardThickness` clears it. Do not add a second
  host, and never one inside a `Panel` (hidden, not unmounted: `showModal()` under a hidden ancestor).

The "Did you know?" tips (owner decisions 29, 58 and 72; `src/ui/GuidedTips.tsx`, `copy/tips.ts`) are on the after
card, in the `steps` chunk; their rules are in `styles/guidedLater.css`, with the later cards'.

## Privacy

Every new user action extends Flow A in its step's `e2e/flowA/<step>.ts`. No step adds a network request; a link to
another site is a plain `<a target="_blank" rel="noreferrer noopener">` that the app never fetches.
