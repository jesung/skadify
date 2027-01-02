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
  `flow.open` is a done step reopened from the step strip; `flow.returnTo` is reserved for B5's `Back to the review`
  (L1 never sets it; `closeStep()` is where it is read).
- `<Panel step shown question help primary busy stale testId>`: the question is `h2#q-<step>` with
  `data-testid="question-<step>"`; the primary is sticky and keeps the given `testId`. App moves focus to the question
  and scrolls to the top on every change of the shown step; a step never scrolls or focuses on its own.
- The view's colours: orange is for added parts only. Used board holes are a dark neutral (`USED_HOLE_COLOR`). At `/`
  each card's key (`Key`, `src/ui/GuidedParts.tsx`) names what its view shows.

## Store fields, and which landing owns them

| Field | Owner | Meaning |
| --- | --- | --- |
| `flow` | L1 | answers, the reopened step, `returnTo` (B5) |
| `use` | L1 stub, B3a | the Use answer |
| `fit` | B4 | word, value, test date, no board nearby |
| `remembered` | A1, B1, B4 | which values came from storage |
| `hookEdit` | B3b | the edited placement (items carry A3's `user` flag), the selected hook by site, moving |
| `comparePreview` | B3a | the comparison column previewed |
| `layoutKind` | B3a, B6 | the style the user picked |
| `downloaded` | B5 | the After screen shows |
| `kept` | B6 | what a change of an earlier answer kept and could not keep (`flow.reconcile` writes it) |
| `removal` | R1a2 | the card that removes a part's own connectors, while it is open; optional, absent from `initialState` |
| `restore` | R1a2 | the model before the first removal, while "Put them back" can restore it; optional, absent from `initialState` |
| `found` | R1b2, R1b4 | the scan's answer for connectors the part already has, with the model object it was asked for and `kept` once the user said to keep them; optional, absent from `initialState` |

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

## Finding and removing a part's own connectors (R1a2, R1b2, R1b3, R1b4, R1h): what is in the first load, and what loads with the later steps

The card that removes the connectors a part already has, in its two faces (the scan's, which asks, and the button's),
the wait for the scan that looks for them and for that card, and the button on the seat card (DESIGN §8.2, §8.4) are
reached on Side and Hangs, but only once the `steps` chunk is there, so all of it but a seam is in the chunk:

- First load: the three store fields (types), the screen `old-mount` in `app/guided.ts` with the rule that holds the
  seat card (`scanHeld`: the wait card stays while the store's `found` is not of the model on screen, so it waits for
  the scan and, with it, for the chunk; and, since R1h2, while that answer asks first, `asksFirst`: a find that leads,
  on a part neither kept nor cut, until the chunk has written the card that shows it; a chunk that failed to load is
  not waited for, the flag `unscanned` that `ui/LaterSteps.tsx` writes), the controller's model update of kind `'part'` with the one seam
  method `modelHost()`, the view's `mark` step (the viewer chunk), and four slots in `ui/Guided.tsx` that draw the
  chunk's own components through `later` (`OldMountButton` twice, on the pick-side card and in the seat card's bar on
  every state, a link until R1h1; `RemovedNote`, the seat card's line after a removal; `ScanWait`, in the held wait
  card's bar), with the screen `old-mount` handed to `later.GuidedLater`. Three
  sentences of the feature are in first-load files, and no other word of it:
  `CHANGE_REMOVED` (`copy/spacing.ts`) for Model's list, which `copy/model.ts`'s `changesOf` builds, and since R1b3
  the two that say the cut side was picked, `G_SEAT_CUT` (`copy/guided.ts`, the seat card's help) and `SIDE_REASON_CUT`
  (`copy/side.ts`, Side's reason), which the first load's own cards read (DESIGN §3.4, §6.6).
- The chunk: `src/app/oldMount.ts` (`OldMount`, reached with `oldMountOf(controller)`: the keyboard's list, the click, the
  previews, "Remove them", "Put them back"; `start(found)` opens the card on a found surface, and `start(found, true)` works
  the scan's card out behind the wait and writes it once, whole; `keep()` is "Keep them"), `src/app/foundMount.ts`
  (`FoundMounts`, reached with `foundMountOf(controller)`: the scan asked once per model object, after the seat
  card's example, the one re-ask, the write of `found` at every end and its reset, the 300 ms before the wait card
  says it is checking (from the scan's answer on too, while the card is worked out, and on a later wait: `waitOn()`),
  how far the scan is (`progress()`), and the parts whose connectors the user keeps (`keep`);
  `foundOf(state)` reads the answer for the model on screen), `src/ui/steps/OldMount.tsx` (the marking card, the button
  that opens it, the wait, the seat card's line after a removal) and `src/app/copy/oldMount.ts` (every
  sentence, and `statusText` for the card's status line). The three strings of the card that asks are there:
  `FOUND_TITLE` "Remove the old connectors first?", its title; `FOUND_WHY` "The side that goes on the board is easier
  to find without them.", the first sentence of its help; and `FOUND_KEEP` "Keep them", its second answer (the name is
  in `oldMountNames.ts`). Its primary is the marking card's own, "Remove them".
- `src/app/copy/oldMountNames.ts` holds the three names the help page quotes (the button's, the primary's and "Keep
  them"), apart from the card's sentences, so the help page does not carry them: a module is in one chunk whole.
- The chunk writes `found`, for the model object its scan was asked for, and sets it to null in the notification that
  changes the model; nothing else writes it, and the first load only reads it (its `model`, whether a find leads and
  `kept`).
- The controller only ever sets `removal` to null (a unit or body click, a file, a model set); the chunk writes it,
  and only over its own last write. `restore` is written by the chunk after its own removal and set to null by every
  model update that succeeds and every file that loads.
- A new method or sentence of the removal goes in the chunk's files; check the first load's size after (`npm run build`).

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
  cache, the tips' "Don't show tips again").

The "Did you know?" tips (owner decisions 29, 58 and 72; `src/ui/GuidedTips.tsx`, `copy/tips.ts`) are on the after
card, in the `steps` chunk; their rules are in `styles/guidedLater.css`, with the later cards'.

## Privacy

Every new user action extends Flow A in its step's `e2e/flowA/<step>.ts`. No step adds a network request; a link to
another site is a plain `<a target="_blank" rel="noreferrer noopener">` that the app never fetches.
