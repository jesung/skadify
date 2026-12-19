# Review of the combined prototype (2026-12-17)

Reviewed by using the prototype with Playwright at 1280×800 and at 390×844 with touch, as a first-time Skadis user, a Multiboard user and a returning user, and by reading the spec, brief, owner decisions, gap analysis and the code at `/home/user/skadify` (read-only; HEAD `f1b1945` plus the unlanded top-row / `balanced-tri` working tree).

## 1. Verdict

**The design is sound to build.** The order of questions is right, the "Lifts off if pulled up?" row does the job the brief asks of it, the pose confirm with example hooks is the strongest single screen, and the marks vocabulary holds together. Nothing in it needs a network request.

**It is not buildable at prototype fidelity by Friday.** Section 3 gives a Friday cut that keeps every owner decision in a minimal form and says what slips first.

The three biggest UX risks:

1. **The phone layout is structurally wrong, not untuned.** At 390×844 the view sits above the panel, so the question starts at y 562–753 of 844 on Board, Side, Hangs and Use, while the sticky primary button is always visible. A user can confirm a pose without having seen the question. A new screen keeps the old scroll position (284–499 px in my runs), the layout table is five columns wide, the Print screen overflows sideways (document 420 px wide), and holes are 13×20 px. Full parity (decision 8) needs a different screen order on phones, built into the frame from the first landing.
2. **The lock-plug promise outruns the product.** "No, once the lock plug is in" is the only "No" in the heaviest row, and "I pull things out of it often" steers people to it. We do not make the plug, the code says "plug sizes not verified", and the prototype gives no link and no height. It also draws the hooks in row 3 with "Can swing" after showing "Steady" in the table. In the product, Lock-plug ready holds the same sites as Balanced, so this is a prototype error, but the copy problem is real.
3. **The flow's central promise depends on state the app does not keep.** Today any earlier change (side, turn, board) clears the layout. With Review's `Change` links and hand-placed hooks, a half-built "kept answers" model silently destroys a user's edits. Hand editing must not ship without the jump-back rules in change 9.

Two smaller findings of my own, not in the walkthrough:

- **A user who comes back after printing the fit test has no way to enter the result** without loading a model and passing six steps. The fit test must be reachable without a model.
- **The Print screen contradicts a standing owner decision.** It marks "lying on its side" as chosen. The product's default is the file's own orientation (owner, 2026-12-16, "Print as in the file").

## 2. Design changes before build

In order. "Settles" names the walkthrough defect (W) or brief principle (P).

**1. Remove every [CONFIRM] from user-facing screens; use these values.** Settles W-blocker.

| Placeholder | Resolved value | Source |
|---|---|---|
| Formats | `Reads STL, 3MF and OBJ.` Error: `skadify can't read this file. It reads STL, 3MF and OBJ.` STEP is recognised but not read yet; keep today's STEP and Fusion messages. | `src/io/load.ts`, `DROP_FORMATS` |
| No flat side | The product cannot add a flat back. `skadify needs a flat side to attach to, and this part has none.` Button `Choose another file`. | gap check |
| Use → suggestion | Pulled often → Room for a lock plug. Rarely pulled → Top and bottom hooks, reason `steady; it still lifts off if pulled straight up`. Light, moved around → Top hooks only, reason `quickest to hang and take off; it can swing`. | steadiness 3 / 1 |
| Table cells | Computed from the built layout, never static per style: see change 3. | `styles`, `stability` |
| Pieces, lock | `1, plus lock plugs you print separately` | decision 3 |
| Multiboard / openGrid column | Lifts off: `Yes: it slides up off the snaps`. Swings: `Can turn on one snap` with 1 slot, `Steady` with 2 or more. Pieces: `1, plus Multiconnect snaps for your board (skadify does not make them)`. | `multiconnect.ts` patterns, `strings.ts` line 266 |
| Skadis fit | Snug 4.8 mm, Normal 4.7 mm, Loose 4.6 mm. Small print `Hook 4.7 mm wide for a 5 mm hole.` Adjust: 4.4 to 4.9 mm in 0.1 mm steps (`fitXy`, 0.05 steps). Letters A 4.8, B 4.7, C 4.6. | facts; `skadis.ts` |
| Slot fit | Snug −1.0 %, Normal 0 %, Loose +1.0 %. Adjust: the existing −1.0 % to +7.5 % slider. Letters A −1, B 0, C +1. | facts; `SlotFit.tsx` |
| Fit test supports | `Print it as it lies in the file. No supports needed.` The bed-printed plates need none; "Turn supports on" was wrong. | `COUPONS.hint` |
| Default print position | `As in your file`, marked `Chosen for you: skadify never turns your part by itself.` Auto picks on-its-side only when the hooks reach below the part. | `defaultOrientation` |
| Hook-strength wording | Allowed, from existing copy: `Suggested: on its side. The hooks lie flat, their strongest way.` | `printLine`, `REASON` |
| Skadis positions | `As in your file` · `On its side` · `As it hangs`. No "on its front": it does not exist. | `Orientation` |
| Bed size error | Dropped. The product knows no bed size. | code |
| Multiboard / openGrid hang steps | `1. Push Multiconnect snaps into your board where the slots sit.` `2. Hold the part just above them and slide it down until it stops.` | `strings.ts` line 266, install pose |
| openGrid Lite / Full | Dropped. One openGrid system exists. Cards read `Multiboard · 25 mm grid · Beta` and `openGrid · 28 mm grid · Beta`. | `registry.ts` |
| Narrower offer after a tested fit | Offer it only where supports touch the hooks' sides (`widens`), unticked, with `Your fit test printed flat on the bed. On its side, supports can leave hooks a little wide.` | `widthNote` |
| "10-minute" | **Owner decision needed.** Time the lettered plate in Thursday's test print. Until then every string says `a short fit test`. Options: keep "10-minute" if it slices at 15 minutes or less; otherwise state the real number. | — |

**2. Lock plug: link, free height, honest wording.** Settles W-major (dead end; inconsistent column), decision 3, P9.
- Column cell and summary: `No, once a lock plug is in`.
- Under the column and in 7b: `About 5.0 mm is free above each top hook.` (the app's own `lockFreeIn`, rounded down to 0.5) then a plain anchor `Lock plugs that fit (MakerWorld, opens in a new tab)` to `https://makerworld.com/en/models/92747`, `rel="noreferrer noopener"`, then `skadify has not test-printed these plugs.`
- **Owner to confirm** the link target covers plugs of about 5 mm; I could not open it.
- Hooks sit in the top row, with the plug drawn in the same hole directly above each hook, never in another row.
- After-download step 3: `Push a lock plug into each hole above the top hooks. Now it cannot lift off.` with the same link.

**3. One source for the comparison values.** Settles W-major (Steady / Can swing), W-minor (row counts), P3.
- Rows, in this order: `Lifts off if pulled up?` · `Swings or tips?` · `Added filament` · `Pieces to print` · `Fits your part?`. Drop "Hanging it": it is unmodelled copy and costs a row on phones.
- `Swings or tips?` comes from the built layout's steadiness: 3 `Steady`; 2 `Does not swing` (feet stop swing, not lift); 1 `Can swing`; one hook `Swings: one hook`. The table and the 7b summary read the same function.
- `Added filament`: `about 3 g`, small print `PLA, connectors only`. Volume × 1.24 g/cm³. No print time (decision 5).
- Columns that do not fit move to the end. The suggested column comes first.
- Rows are named `row 1 (top)`, `row 2`, … everywhere; no mixed "top row / row 3".

**4. Phone layout, built into the frame.** Settles the five phone W-majors and W-minor (step list, "Click"), P11, decision 8.
- Order on narrow screens: compact step line (`Step 4 of 9 · Hangs ▾`, opening the full list) → question and help → view, at most 40 % of the height → answers → sticky primary.
- Every step change scrolls to the top and moves focus to the question.
- The primary button is disabled until the question has been on screen.
- Layout comparison becomes swipeable cards, one option per card with the same rows; the card in view is the one previewed on the model.
- In Hooks the view zooms to the part plus one hole of margin. Every hole and hook has a hit area of at least 44×44 px. The hook list stays as the equivalent.
- `Tap` replaces `Click` on coarse pointers. `on this device` replaces `on this computer` everywhere.
- No screen may scroll sideways.

**5. Fit test reachable without a model.** Settles my finding 1, P10.
- Model screen and board menu: `I printed a fit test` opens the lettered test for the chosen board. The result is saved per board with its date.
- Fit state is never kept across a reload with the model; after a reload the user drops the file again and the fit is `Remembered`.
- Friday cut: `None of them fit` opens `Adjust…` with `All too tight: move toward Loose. All rattle: move toward Snug.` No second piece.
- On screen each letter also names its notch: `A · 1 notch`. The plates keep notches as well as raised letters, so a failed letter print does not block the test (decision 6).

**6. Print screen follows the product.** Settles my finding 2, P13.
- Verdict, Skadis: `Print it as it lies in your file. The hooks need supports; they do in every position.`
- Other positions each with one line from the existing print lines. Slicer note unchanged.
- Multiboard / openGrid: the verdict for the chosen position from the existing plate lines; no three-way radio that changes nothing.
- No board-to-bed animation and no computed hatching: a static picture per position.

**7. Marks stay true.** Settles W-minor ("Chosen for you" after confirming), P3.
- After `Yes, this way`: `Hangs · You confirmed`. After a turn: `You chose`.
- The pose reason uses what the engine knows. `gOpen` is not computed yet, so never `the opening faces up`; use `as it stands in your file` or no reason plus `Turn it until the arrow points to the top.`

**8. Board-specific words.** Settles W-major (Multiboard guide), W-minors ("hooks" on Multiboard; Use does nothing).
- Multiboard / openGrid say `slot`, `backing plate` and `snap` throughout: `The dashed plate shows where it will hold on.` `Tap an empty hole to add a slot.`
- The Use step is skipped on Multiboard / openGrid; the list shows eight steps.

**9. Jump-back rules, minimal and honest.** Settles risk 3, P2.
- A change of side, top or board keeps use, layout kind, fit and print position, then re-runs the layout.
- If the layout kind no longer fits, Hooks gets the red dot and its reason.
- Hand-placed hooks: Friday removes them and says so: `Your hand-placed hooks were removed because the side changed.` with `Undo this change`. Keeping those that still land is later work.

**10. Smaller fixes.**
- Hangs: one set of turn buttons, in the panel. Drop the draggable TOP arrow. Move `Example hooks` into the legend as `Dashed: example only`. (W-minors: duplicates; illegible label.)
- Use, second answer: `Things sit in it; I rarely pull at it`. (W-minor: "mostly stay put".)
- Sample: our own bin, `sample-bin`, generated in code, no label text. (W-minor; decision 7.)
- Board screen: cards and one button only. File and sample buttons live on Model. Drop keys 1–3: single-character shortcuts are an accessibility risk.
- `Forget my settings` is always visible once something is stored, as a footer line: `Saved on this device: board, fit, use · Forget`. (Decision 2 says visible; the prototype hides it in a menu.)
- Store only board, fit per board with test date, and use. Layout kind and print position are not in decision 2. **Owner decision needed** to add them; default is no.
- Feedback keeps today's GitHub issue link: `Opens a GitHub form in a new tab, filled in with your board and settings only. Your model is never attached.` No mailto.
- Orange only for added parts: used board holes get a dark neutral ring. In Hooks, hooks draw at full orange over an outlined part; they read pale through the see-through part today. (P6.)
- Not-solid notice: `This model has gaps skadify can't close. You can go on, but skadify cannot make the download for it yet.` The current copy promises an export that is not built.
- Undo appears only where it works (see L-A6).

## 3. Build plan for Friday

Sizes: **S** up to 3 worker-hours, **M** up to 8, **L** more. Each landing goes through the mergereceipt loop. **Flow A rule:** every landing that adds a user action adds it to its own file under `e2e/flowA/` and keeps "zero violations; request list unchanged apart from this landing's own static files".

**Shared-file rules (set up by L1, the reason parallel work is possible):**
- Copy: one file per step, `src/app/copy/<step>.ts`. `strings.ts` is frozen after L1.
- Components `src/ui/steps/<Step>Step.tsx`, styles `src/ui/styles/steps/<step>.css`, Flow A `e2e/flowA/<step>.ts`, own spec `e2e/<step>.spec.ts`.
- `store.ts`: L1 adds every planned field at once. `controller.ts`: L1 adds one marked region per step; workers add methods only inside their region.
- Merge order: L0, L1, then wave B in the order listed.

### Serial, first

**L0. Land the top-row / `balanced-tri` working tree.** Must-have. S.
- Files: the nine modified files already in the tree. Dependencies: none.
- Accept: existing unit tests, `searchTopRow.test.ts`; narrow-topped part gives one hook on top and two below.

**L1. Flow frame, no new features.** Must-have, critical path, due Thursday midday. M–L.
- Scope: nine-step model, step list with values and marks, question / help / answers / sticky primary panel, phone order from change 4, scroll-to-top and focus, legend, the shared-file layout above. Existing functions are re-housed: system select → Board, MountStep split into Side and Hangs, cards → Hooks, orientation controls → Print, download → Review. Use is the new trivial step.
- Files: new `src/app/flow.ts`, `src/app/copy/*`, `src/ui/StepList.tsx`, `Mark.tsx`, `Legend.tsx`, step stubs, `App.tsx`, `store.ts`, `controller.ts` (regions only), `styles/`, all e2e specs, `playwright.config.ts` (adds a 390×844 touch project), DESIGN decision log, TODO (records roadmap item 9).
- Accept: unit tests for `flow.ts` (active step, values, marks, skipped Use on slot boards). E2E on both projects: full journey to a 3MF; on every step the question is in the viewport at scroll 0, the primary is visible, no sideways scroll. Flow A re-expressed step by step and green on both hosts.

### Wave A: start now, no UI, no dependency on L1

**A1. Settings and privacy page.** Must-have (decision 2). S.
- Files: new `src/app/settings.ts`, `src/pages/privacy.tsx`, unit tests.
- Accept: nothing written before a setting changes; Forget empties the key; schema holds only board, fit per board with date, use. Flow A asserts the stored JSON has only those keys and never the sentinel file name or a dimension.

**A2. Lettered fit plates.** Must-have (decision 6); **start first, the owner prints it Thursday.** S–M.
- Scope: raised A / B / C on the three bed-printed plates per board, notches kept; strokes at least 0.8 mm wide, letters at least 6 mm tall, on the face that prints upward.
- Files: `src/build/coupon.ts`, new `src/build/glyphs.ts` (three stroke letters, no font), unit tests.
- Accept: plates are manifold, letters add volume, no overhang in the print pose, file name unchanged. Flow A already downloads the coupons.

**A3. Hook edit engine.** Must-have (decision 4). M.
- Scope: add, move, remove on a placement; per-item status (ok, over a hollow, off the part); nearest good hole; lock-room recheck; user-owned flag.
- Files: new `src/placement/edit.ts`, an export of `checkItems` from `search.ts`, rpc protocol and worker op, unit tests.
- Accept: unit tests for each edit, for a hook over a hollow, for the nearest-hole answer, and that user-owned items are never moved.

**A4. Layout facts and filament.** Must-have (decision 5). S.
- Files: new `src/app/layoutFacts.ts`, `src/build/filament.ts`, unit tests.
- Accept: the five rows for every style and for one to three slots; steadiness maps as in change 3; grams from volume.

**A5. Sample bin.** Must-have (decision 7). S.
- Files: new `src/app/sample.ts`, generated in code so no new request exists. Accept: unit test that it is solid and gets a confident back; wired by B1.

**A6. History for Undo.** Must-have for Hooks; the rest can slip. M.
- Scope: a log of choices, not geometry; undo restores choices and lets the controller re-derive.
- Files: new `src/app/history.ts`, unit tests. Needs L1's state shape agreed, not landed.
- Accept: unit tests for add, move, remove, remove all, layout pick, turn.

### Wave B: after L1, one worker per landing

**B1. Board and Model.** Must-have. M. Depends on L1, A1, A5.
- Scope: board cards with Beta tags, empty board in the view, remembered board, sample button, stages in the panel, blocking inches question measured against the board.
- Files: `BoardStep`, `ModelStep`, their copy, css and Flow A files, `viewer/boardLayer.ts`.
- Accept: unit test for the size rule. E2E: first visit has nothing picked; a 25.4× small file blocks until answered. Flow A adds: pick a card, load the sample, answer the inches question.

**B2. Side and Hangs.** Must-have. M–L. Depends on L1.
- Scope: outline in place of the teal fill, front-as-it-hangs camera, side list with arrow keys, unsure state, dashed example connectors from the top-only search, turn and flip, `Yes, this way`, too-small error. Owns `Viewer.ts` camera work.
- Files: `SideStep`, `HangsStep`, `viewer/mountLayer.ts`, `connectorLayer.ts`, `Viewer.ts`, `controller.ts` regions.
- Accept: E2E: picking a side never changes the top; flip moves the example hooks; a cube preselects nothing. Flow A adds: pick a side from the list, flip, confirm.
- Can slip: side thumbnails, "from the side" inset.

**B3a. Use and compare.** Must-have. M. Depends on L1, A4.
- Scope: Use step; table on desktop, cards on phone; nothing preselected; previews per style; lock link and free height; added filament.
- Files: `UseStep`, `HooksCompare.tsx`, copy, css, Flow A file, `controller.ts` hooks region.
- Accept: E2E: no way forward without a pick; the lock column shows the height and an anchor with `rel="noreferrer noopener"`; the main frame never leaves the origin. Flow A adds: answer Use, preview two options, pick one.
- Can slip: hover preview on desktop (falls back to focus and pick).

**B3b. Hook editing.** Must-have (decision 4). L. Depends on B3a, A3, A6.
- Scope: hole picking, hook list with Move and Remove, red hook, `Remove all`, Undo, download blocked while red.
- Files: `HooksEdit.tsx`, new `viewer/holeLayer.ts`, copy, css, Flow A file.
- Accept: E2E on both projects: add by tap, move, remove, undo each; targets at least 44 px on the phone project. Flow A adds: add, move, remove, undo, then download.
- Can slip: the one-click nearest-hole fix (falls back to red plus Remove).

**B4. Fit.** Must-have. M. Depends on L1, A1, A2.
- Scope: three words with the values in change 1, Adjust, untested state, lettered test screen, result saved per board, entry without a model (change 5).
- Files: `FitStep`, `FitTest.tsx`, `src/pages/fitTest.tsx`, copy, css, Flow A file.
- Accept: unit test for word ↔ value per board. E2E: C on Skadis gives 4.6 mm and survives a reload as `Remembered`. Flow A adds: pick a word, download the test, answer a letter.
- Can slip: the gap close-up.

**B5. Print, Review, After.** Must-have. M. Depends on L1.
- Scope: Print per change 6; review rows with marks, reasons, `Change` and `Back to the review`; attention rows; hang guide per board with static pictures; feedback link.
- Files: `PrintStep`, `ReviewStep`, `AfterStep`, copy, css, Flow A files.
- Accept: E2E: every row's `Change` returns to the review; untested fit shows the open row; the Multiboard guide shows snap steps. Flow A adds: change position, tick narrower, both downloads, open the guide.

**B6. Kept answers.** Must-have with B3b. M, medium risk. Depends on B3a.
- Scope: change 9. Files: `controller.ts` (reframe, setChoice), `flow.ts`, a note component.
- Accept: unit tests for kept and broken cases. E2E: from Review, change the side and return; layout kind, fit and position survive; the note lists them.

**B7. Phone and accessibility sweep.** Must-have (decision 8). M. Friday morning, after the others.
- Accept: the whole journey passes on the 390×844 touch project for Skadis and Multiboard; no target under 44 px; keyboard-only journey passes on desktop.

### If time runs out

The coherent floor for the owner's review is **L0, L1, A1, A5, B1, B2, B5**: the new frame, board first, side then pose, review, memory with Forget. Next in value: B3a with A4, B4 with A2, then B3b with A3, A6 and B6.

Slip in this order: thumbnails and inset; hover preview; gap close-up; nearest-hole fix; Undo outside Hooks; the returning-user fast path to the review.

**Decisions 4, 6 and 8 are the ones at risk.** If hook editing, the lettered plates or the phone sweep cannot land, the coordinator tells the owner before the review; none is dropped silently. Stop new landings Friday midday so the review sees one build.

## 4. What to keep out of the real app

- **Test mode**: the `?test` switch, facilitator bar, traps, planted models and session log. It exists to run sessions on a prototype, and a hidden mode that plants a wrong suggestion has no place in a shipped tool. Keep the four model shapes as test fixtures.
- **Prototype scaffolding**: the fake file list, `(Prototype: no file was saved.)`, the footer line, every [CONFIRM].
- **Things the product cannot do yet**: adding a flat back, "on its front" for Skadis, the bed-size error, openGrid Lite / Full, the second fit piece, print time, the generated lock plug, a separate-parts download for non-solid models.
- **Keeping the model across a reload.** It would put model data at rest in the browser, against DESIGN §2.2.
- **Decoration that costs build time**: the board-to-bed animation, computed support hatching, the draggable TOP arrow, keys 1–3.
- **mailto feedback**: the GitHub link exists and the privacy page already describes it.
- **Roadmap, not Friday**: swapping an existing connector (decision 9), recorded in TODO by L1.
