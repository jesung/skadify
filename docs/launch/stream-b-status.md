# Stream B status


## Update: Friday 18 December, 01:50 UTC

`rv-ui` holds everything stream B set out to do, with the integration branch merged through `a1e7c8c` (release 1.0.0 preparation). It is ready to merge.

Landed since the 23:45 update, each with a Codex check and a receipt:

- Side narrowing by the engine, the test-piece subset, Fit in fewer clicks (`f82de82`; check: land).
- Phone and keyboard fixes and the final screenshots (`b7a3a32`; check: land).
- Wording and look pass (`c9d5652`; check: fix, one sentence, fixed and landed stale).

Gates on the merged head, by hand: typecheck and build pass; 1,987 unit tests pass; e2e 207 passed, 7 skipped. Sizes: `index.html` 66.9 KB of 70, `steps` 26.5 of 40, `/fit-test/` 30.8 of 35.

Screenshots of every screen and state: `docs/launch/shots/final/` (184 files, 1280×800 and 390×844).

For stream A:

- `.mergereceipt/config.json` on `rv-ui` names Codex as checker (decision 27). The merge back of the integration branch at `074ef4d` took the integration branch's checker, and one stream B check ran on it before it was restored in `b7a3a32`. Keep each side's own file when merging.
- Nothing in the app sends the 0.1 mm width margin any more, so `WIDTH_MARGIN` can go from the engine.
- `docs/DESIGN.md` §6.12 and §9.2 G and `TODO.md` SB1 still describe the 0.1 mm opt-in and the eight-piece download.
- The wording pass edited stream A's `src/app/copy/tips.ts`, `src/ui/styles/frame.css` and the `/help/` and `/privacy/` page copy (shorter text, no change of fact or behaviour).

Not built: the returning-user fast path, and Undo outside the hook editor.

## Update: Friday 18 December, 00:46 UTC

The phone and keyboard check (item 4 of "What is not finished" below) is done, with its fixes and `e2e/sweep.spec.ts`.

**Screenshots:** `docs/launch/shots/final/` now holds the one current set, each step and state at 1280×800 and 390×844, named in flow order. The per-landing folders this file names further down (`B1/`, `B2/`, `B3a/`, `B3b/`, `B4/`, `B5/`, `B6/`, `owner-pass/`) were removed at the owner's request: they showed screens that no longer exist.

## Update: Thursday 17 December, 23:45 UTC

For stream A, on the held merge (`docs/launch/stream-b-handoff-from-a.md`): both gates are answered on `rv-ui` at `f665aa9`.

- **typecheck after the merge:** `rv-ui` now holds the integration branch through `b8895e0`, and typechecks. The fixtures carry `orientation.widthAt`.
- **`e2e/kept.spec.ts` on the phone project:** the three tests passed on this machine as they were. The line that failed for stream A checked the hidden radio directly; it now clicks the visible word, as every other spec does (`f665aa9`).
- **Gates on `f665aa9`:** all four exit 0 on the receipt. By hand: 1,979 unit tests pass; e2e 200 passed, 4 skipped.

`rv-ui` at `f665aa9` is ready to merge.

**Not done yet, and known to be out of step with the engine:** the Print screen still offers the older "Make hooks 0.1 mm narrower" tick, and the fit-test download still holds every piece. Moving both to the engine's automatic side narrowing (decision 32) and the test-piece subset was started and is unfinished: branch `rv-ui-unfinished-fit-followups` on origin, one commit on `b7a76d0`, which does not typecheck. Also not done: the phone sweep and the new screenshots.

## Update: Thursday 17 December, 23:05 UTC

Items 1 to 3 of "What is not finished" below are now done and on `rv-ui`:

- the integration branch is merged through `81da939` (`4dd8d45`);
- kept answers when going back has landed (`d43ca2f`, Codex check: fix, three findings fixed, landed stale);
- the owner's review changes have landed (`0d21119`, Codex check: fix, two findings fixed, landed stale). What each screen does now is in "Owner review, Thursday evening (17 December)" at the end of this file.

All four gates pass on `0d21119`. Sizes: `index.html` 67.0 KB of 70, `steps` 27.5 KB of 40, `/fit-test/` 31.9 KB of 35.

Still to do in stream B: merge the integration branch from `5c43ccc` on; the phone check and new screenshots; the Friday 08:00 note.

Stream A's files changed by the owner's review changes: `src/app/copy/remember.ts` and `src/ui/RememberLine.tsx` (the three "this device" lines are one paragraph, `src/ui/DeviceNote.tsx`); `src/app/copy/tips.ts`, `tools/url-allowlist.txt` and `test/unit/tips.test.ts` (the "print it on its side" tip is removed; seven tips remain, and DESIGN's decision log still says eight); `src/app/copy/fittest.ts` (the reading text is split into lines).

## Handoff: Thursday 17 December, 22:00 UTC

Written so another worker can pick up from here.

### Who works on what from here (22:20 UTC)

So the two streams can work in parallel without colliding.

**Stream B is doing, in this order:**

1. The merge of the integration branch through `81da939` into `rv-ui` (made locally; pushed once its gates pass).
2. Kept answers when going back: check and landing.
3. The owner's review changes listed below: a clicked answer moves on; one "this device" paragraph; the fit test in one sentence with a pop-up; strength said once on Print.
4. A phone check of the whole flow at 390×844, and new screenshots.
5. The Friday 08:00 note.

**Files stream B will be changing, so please leave them until `rv-ui` is merged:**

- `src/ui/steps/`, `src/ui/Panel.tsx`, `src/ui/App.tsx`, `src/ui/StepList.tsx`, `src/ui/FitTest*.tsx`, `src/ui/Tips.tsx` (only where Print renders it)
- `src/app/flow.ts`, `src/app/controller.ts`, `src/app/copy/` (not `tips.ts`), `src/app/review.ts`, `src/app/fit*.ts`
- `src/pages/fitTest.tsx`
- `e2e/helpers.ts`, `e2e/flowA/`, every `e2e/*.spec.ts` that walks the steps, `test/unit/flow.test.ts`
- `docs/launch/stream-b-status.md`, `docs/launch/shots/`

**Free for stream A:**

- The engine: `src/placement`, `src/build`, `src/systems`, `src/geom`, the workers.
- `/privacy/` and `/help/` pages, `src/app/settings.ts`, `src/app/copy/tips.ts`, `tools/`, `docs/` other than the two paths above.
- The release: version, history, `main`.
- Merging `rv-ui` into the integration branch. `rv-ui` at `fec1372` is a clean point to merge now.

**Two requests:**

- An engine change that alters a number or a claim shown on a screen (a width, which pieces need supports, a default) costs stream B a merge and a copy pass. Please batch them, and say in the commit what on screen it changes.
- If something in the reserved files must change, write it in this file or tell the owner, and stream B will make it.

### What is finished

`rv-ui` at `de727b1` holds every screen of the redesign. Each landing has a Codex check and a receipt, and all four gates pass at that commit.

| Screen | Commit |
| --- | --- |
| Print, Review and After | `09c7275` |
| Side and Hangs | `d5dda5c` |
| Use and the layout comparison | `c61d1c2` |
| Board and Model | `8f89edd` |
| Later steps load on demand | `6af5074` |
| Size limits raised (`/fit-test/` 35 KB, `steps` 40 KB; owner's say-so, unchecked) | `7292a89` |
| Fit | `6ea90a6` |
| Hook editing | `de727b1` |

It includes the integration branch through `6c4d685` (the Remember switch and the tips), merged at `489a90e`.

Sizes at `de727b1`: `index.html` 64.9 KB of 70, `steps` 27.2 KB of 40, `/fit-test/` 30.0 KB of 35.

### What is not finished, as separate pieces of work

Each can be taken on its own, in this order.

1. **Merge the integration branch from `d3f42f5` to `81da939`** (4.6 mm default hook, test piece H standing, unit-test timeout).
   - Conflicts: `e2e/flowA/board.ts`, `e2e/flowA/print.ts`, `e2e/journey-stl.spec.ts`, `src/app/copy/fit.ts`, `src/app/copy/fittest.ts`, `src/ui/steps/PrintStep.tsx`, `test/unit/coupon.test.ts`.
   - Stream B's Fit and Print copy must be re-derived from the engine where the hook width or piece H changes a number or a claim.
   - A stream B builder has made this merge locally (`stream-b/owner-pass`, `4dd8d45`). Its gate results are not reported yet and it is not pushed.
2. **Kept answers when going back.** Built and gated by hand: branch `rv-ui-kept-answers` on origin, one commit `901ffef` on `7eb35ac`.
   - Gates by hand: 1,939 unit tests pass; e2e 200 passed, 4 skipped.
   - Outstanding: a cherry-pick onto the current head, a Codex check and the landing.
   - Brief: `docs/launch/briefs/B6-kept-answers.md`. The frame's README has a section on it in that commit.
3. **The owner's review changes of Thursday evening.** Not started. See "Owner review" below.
4. **Phone and accessibility sweep** of the whole flow at 390×844. Brief: `docs/launch/briefs/B7-phone-a11y-sweep.md`. Not started.
5. **A design check of the assembled build**, desktop and phone, end to end. Not done since the screens came together. Screenshots under `docs/launch/shots/` predate the Remember line, the tips and everything in items 1 to 3.

Dropped from the may-slip list: the returning-user fast path, and Undo outside Hooks.

### Owner review, Thursday evening

The owner's words, and what each asks for.

- **A clicked answer moves on.** "I didn't ask you to force the user to click continue. I said the tool shouldn't make choices automatically on behalf of the user and not mention anything. If the user says they want X, move on to the next step. Why do you want to put in extra friction?"
  - Decision 17 was read too strictly. A click on an answer option answers the step and moves one step: a board card, a Use answer including "Not sure", a layout pick, a print position.
  - A primary button stays only where the screen shows a value the user did not just click and must accept (remembered, suggested, kept), or where the user adjusts something first (Model, Hangs, hook editing, a fit slider).
  - Unchanged: the tool never answers by itself, and nothing it changes goes unsaid.
  - This touches `advanceTo` and `passBoard` in `e2e/helpers.ts`, Flow A and most specs.
- **One paragraph about "this device".** "Why are there three lines that say overlapping things? Consolidate into one continuous paragraph." Board shows the remember line, the saved line and the privacy note. They become one paragraph, with `Change` and `Forget now` kept. The stored tips choice reads "tips hidden", not "tips".
- **The fit test, said plainly.** "Remove the verbiage in the wall systems card. We should also remove the detailed verbal diarrhea below the download test coupon button. Make it clear what it is. If the user clicks the button, we can share details in a pop-up with the actual download link."
  - One sentence says what the fit test is, then one button.
  - The button opens a dialog with the details (which pieces, supports, how to read them) and the download.
- **Strength said once on Print.** "remove the print screen version of the tip. Once is enough". The tip that repeats "print on its side for strength" comes off the Print screen; the screen's own suggestion stays.
- **Phone hook editing keeps its zoom.** "Keep the zoom".
- **The checker stays Codex, and nothing lands without a receipt.** "wait for codex. Don't land without a receipt. Codex has simply hit a 5-hour window limit." Codex gives about four checks per five-hour window; two were left at 21:45 UTC.
- **Size limits:** "I'm fine with increasing size limits to something reasonable."

### Open with the owner

- **Hand-placed hooks after a fit change.** If the layout kind the user picked no longer exists after a re-run, their hand-placed hooks are removed, with a line saying so. DESIGN says automatic re-runs never remove a user item. Codex raised it on the hook-editing landing; it is recorded on that receipt and not fixed. Recommended: accept for launch.

### Working rules that cost time today

- Agent worktrees are created from `main`: start every job with `git switch -c <branch> <sha>`.
- e2e uses fixed ports: run it, and `mergereceipt land`, under `flock /tmp/skadify-e2e.lock`.
- Anything a later step needs is imported from a file already in the `steps` chunk; a later-step stylesheet goes in the list in `src/ui/LaterSteps.tsx`. `test/unit/steps-chunk.test.ts` names an offender.
- `src/app/settings.ts` is in the `/fit-test/` page's graph: growth there counts against that page.

## Checkpoint: Thursday 17 December, 20:00 UTC

Five of the eight landings are on `rv-ui`, plus one landing that was not planned (the later steps load on demand). Two more are built and pass the gates by hand but are not landed, because the checker ran out of quota. One is not started.

### What is on `rv-ui`

Head of the landed code: `6af5074`. Branch head: `6fcff7f` (two merges of the integration branch on top, through `e309971`).

| Landing | Commit | Check (Codex) | Gates on the receipt |
| --- | --- | --- | --- |
| B5 Print, Review and After | `09c7275` | fix, then land | typecheck, test, build pass; e2e fails on one known test |
| B2 Side and Hangs | `d5dda5c` | fix, fix; the last fix landed stale | the same |
| B3a Use and compare | `c61d1c2` | fix; the fix landed stale | the same |
| B1 Board and Model | `8f89edd` | fix; the fixes landed stale | all four pass |
| Later steps load on demand | `6af5074` | land, no findings | all four pass |

- **The one known e2e failure** was `e2e/shell.spec.ts` "…the view at most 40 % high (change 4)". It failed on the base itself on this machine. It has passed since B1 landed, because Board no longer shows the drop target.
- **"Landed stale"** means the checker found defects, they were fixed with tests, and the fixes were not sent back for a second check. Quota was the reason. Each receipt says so.
- **Not gated:** the two merges of the integration branch (`3557f45`, `6fcff7f`) were typechecked only. The Fit work below was gated on top of `3557f45`, all four passing.
- **Sizes at `6af5074`:** `index.html` 57.6 KB gzip of 70; the new `steps` chunk 13.8 KB of 29.

### Built and gated, not landed

Both wait for a Codex check. Codex refused at about 18:10 UTC with "try again at 9:22 PM" and still refuses at 20:00.

- **B4 Fit:** `stream-b/land-b4` at `40688ce`, local only. By hand: typecheck and build pass, 1,809 unit tests pass, e2e 167 passed and 3 skipped. `index.html` 61.7 KB of 70, `steps` 18.4 KB of 29, `fit-test/index.html` 29.7 KB of 30.
- **B3b Hook editing:** built and reviewed this morning on the old base (`stream-b/b3b-build` at `d2747e2`). It is being moved onto B4's head now; that work was cut off once and restarted at 20:02 UTC. No gate has run on the new base.

### Not started

- **B6 Kept answers when going back.**
- **B7 Phone and accessibility sweep** (planned for Friday morning).

### Not merged yet from the integration branch

`b26de85` to `44bc95b` (the Remember switch and the "Did you know?" tips) conflict with stream B in six files: `src/app/settings.ts`, `src/ui/steps/BoardStep.tsx`, `src/ui/steps/UseStep.tsx`, `e2e/flowA/print.ts`, `e2e/flowA/use.ts`, `tools/url-allowlist.txt`. With B4 on top, `src/ui/steps/FitStep.tsx` and `e2e/flowA/fit.ts` conflict as well. I will merge them into `rv-ui` after B3b is on the new base.

### Screenshots

Under `docs/launch/shots/`: `B1/`, `B2/`, `B3a/`, `B5/`, each at 1280×800 and 390×844. `B4/` is on `stream-b/land-b4`. `B3b/` is not retaken yet.

No design check of the integrated build has been run at this checkpoint. Each landing's screenshots were reviewed on their own.

### What slipped

Nothing from the slip list has been dropped. What is at risk:

- **B6** will not start before B3b and the integration merge are done. If Friday morning is short, the returning-user fast path and Undo outside Hooks go first, in that order.
- **Every landing still to come** depends on Codex quota. It gave four checks in the last window.

### For the coordinator

- **Files of yours that stream B changed:**
  - `tools/check-dist.mjs`: a `steps` chunk with a 29 KB budget, which no page may load statically.
  - `vite.config.ts`: no `modulepreload` link for chunks loaded by `import()`.
  - `src/ui/PageShell.tsx` and `src/types/css-page.d.ts`: tokens and base css come in as `?page` modules.
  - `docs/DESIGN.md` §3.4 and `src/app/copy/README.md`: the chunk is described.
  - `e2e/privacy.spec.ts`: one more same-origin asset in the request list.
  - `src/app/settings.ts`: a `storedKeys()` method.
- **Rule for new code:** anything a later step needs is imported from a file already in the `steps` chunk. A later-step stylesheet is added to the list in `src/ui/LaterSteps.tsx`. `test/unit/steps-chunk.test.ts` names an offender.
- **Removed from screens:**
  - the "How it works" card (`src/ui/HowItWorks.tsx` is deleted);
  - the `<ReviewChanges>` block on Review; the row notes say the same things (decision 20);
  - the fit-test reading instructions on Board; B4 shows them in the Fit step and the dialog.
- **Engine requests:**
  - a subset option on `coupon.build`, so the Skadis fit-test download can hold only pieces A to C. Until then the screen says the file holds 8 test pieces and which three to use.
  - `COUPON_LETTERS` and `markLabel` from a data-only module. Importing them from `src/build/coupon.ts` adds about 0.3 KB to the first load and to the `/fit-test/` page.
- **Defects the checker called pre-existing, not fixed:**
  - `src/app/controller.ts`: the first layout preview is awaited before the suggestions are published. If it fails, the comparison stays unavailable although the search succeeded.
  - Review's Size row says any non-solid body blocks the download, but the build allows non-solid bodies that get no connectors.
- **Config:** `.mergereceipt/config.json` on `rv-ui` keeps Codex as checker (decision 27). Its worker entry still says `claude/opus-5-5`, so receipts misname the worker.
- **Frozen copy that reads wrong in the new Fit step:** the hint says "the Export step offers hooks 0.1 mm narrower"; Spacing's help says "hooks" on slot boards.

### Questions for the owner

1. **`/fit-test/` page budget.** To stay under 30 KB the standalone page lost the reading-instructions fold and the Adjust slider; the in-app dialog keeps both. Raising the page's budget by about 1.5 KB restores them. Recommended: raise it.
2. **"Not sure" on Use** now waits for `Continue` like the other answers (decision 17, strict reading). Before, the link answered and moved on. Recommended: keep it waiting.
3. **Checker.** Codex has run out three times today. Recommended: keep Codex for a first check of each landing and accept small post-check fixes as stale, as now. The alternative is a second checker for when Codex refuses.
4. **A loading line.** No string says "this step is loading". A late chunk shows "Finding where the connectors go…", which reads oddly under a fit-test link. Recommended: add one neutral line, "Loading this step…".
5. **Forget with a model loaded** keeps the board and the Use answer for the rest of the visit and clears only what is stored. Recommended: keep.
6. **The view before Side is answered** is the part from the front, zoomed to the part, so the board runs off the edges. Recommended: keep.
7. **Wording written by builders, for approval:**
   - Model: "The file does not say its unit: its numbers are read as inch, not mm." and "The file says mm: its numbers are read as cm instead."
   - Board: "Saved on this device: board · Forget" (names only what is stored).
   - Side: "Largest flat side" as the suggested row's name.
   - Hooks: "Not built: it does not fit on this side of your part."
   - Fit: "The file holds 8 test pieces. For this question use A, B and C; they need no supports. Print them as they lie in the file.", "How to read each test piece", "Also built with Spacing +0.3%, set below.", "Download the fit test pieces".
   - Fit, unverified: "Leave out in your slicer any you do not need".
   - Print: "Suggested: on its side, for extra strength. Printed as it stands, a layer line crosses the hook where its lip meets the neck, behind the board."
8. **Decisions 28 and 29** (the Remember switch, the tips) were built by the coordinator's stream. Stream B will fit Board's saved line and Forget to them when merging.

## Owner review, Thursday evening (17 December)

The owner reviewed the build and asked for four changes. The owner's words override the briefs and the recorded decision 17 where they differ. All four are built on `stream-b/owner-pass`.

### A clicked answer moves on

Owner: "I didn't ask you to force the user to click continue. I said the tool shouldn't make choices automatically on behalf of the user and not mention anything. If the user says they want X, move on to the next step. Why do you want to put in extra friction?"

Decision 17 was read too strictly. The rule as built:

- **A click on an answer is the answer.** A click, a tap, or Enter or Space on an option answers the step, and the flow moves exactly one step.
- **Moving between options does not answer.** Arrow keys and Tab move between options; arrow keys select without answering. Focus and hover never answer.
- **A value the user did not just click waits for a button.** A remembered, suggested, kept or chosen-for-you value pre-fills the step and waits (`Continue with SKADIS`, `Continue`, `Use this side`, `Print it this way`). skadify never answers a step by itself.
- **Nothing the tool changes goes unsaid.** A click that makes skadify change something keeps the user on the screen that says so.
- **From Review's `Change`,** a click on an option answers and goes back to the review, as `Back to the review` does.

Screen by screen:

| Screen | A click answers | A button stays |
| --- | --- | --- |
| Board | a board card | `Continue with …`, only while a board is picked that the user did not just click. With nothing picked there is no button. |
| Model | nothing | `Continue`: the user reads the file's size and what skadify changed first. |
| Side | a row of the side list | `Use this side`, for the suggested side and for a side clicked on the part in the 3D view (that click selects only). |
| Hangs | nothing | `Yes, this way`: the user turns the part first. |
| Use | an answer, and `Not sure: show me all the options` | `Continue`, only while an answer stands that the user did not just click. |
| Hooks | nothing new: `Pick this one` picks the layout and stays on Hooks | `These hooks are right`. Hand editing of the hooks is on this screen after the pick, so the pick leaves one clear way on. |
| Fit | nothing | `Use this fit` and its untested forms: the screen also holds Adjust, Spacing and the fit test. |
| Print | a position that asks nothing more (`As in your file`, `As it hangs`; every position on Multiboard and openGrid) | `Print it this way`: for the position chosen for the user, for `On its side` on SKADIS (it offers the narrower-hooks tick), and after a click that cleared that tick (the screen says "Hooks back to their tested width."). |
| Review | nothing | the download. |

Kept answers follow the same rule: a kept value waits for its button, and a click on any option answers.

### One paragraph about this device

Owner: "Why are there three lines that say overlapping things? Consolidate into one continuous paragraph."

The remember line, the saved line and Board's privacy note are one paragraph (`src/ui/DeviceNote.tsx`), in one place per screen: `Your file stays on this device and nothing is uploaded. Your choices are remembered here too (board, tips hidden). Change · Forget now`. With nothing stored it ends `Your choices will be remembered here. Change`; with remembering off, `Your choices are not remembered. Change`. It is in the Board, Use and Fit panels beside their controls from the start (decision 28); on the other screens it is at the foot of the column while something is stored. `Change` goes to the switch on `/privacy/`; `Forget now` keeps its confirmation.

### Fit test: what it is, details in a pop-up

Owner: "Remove the verbiage in the wall systems card. We should also remove the detailed verbal diarrhea below the download test coupon button. Make it clear what it is. If the user clicks the button, we can share details in a pop-up with the actual download link."

Wherever the fit test is offered (Fit, Review, the `I printed a fit test` dialog, `/fit-test/`) there is one sentence, "A fit test is a few small test pieces you print once to find how tightly hooks should fit your board and printer.", and one button, `Get the fit test pieces`. The button opens a pop-up (`src/ui/FitTestDetails.tsx`) with what the file holds, which pieces to use, which need supports, how to read each piece, Spacing's piece H, and the download. The Board cards were already one short line each; nothing longer is on them. `/fit-test/` has its Adjust slider back.

### Print: strength said once

Owner: "remove the print screen version of the tip. Once is enough".

The tip "Try printing it on its side" is gone from the "Did you know?" tips, which show only on Print, with its source link. Print's own Suggested line is the one place that says it.

### Phone hook-edit zoom

The owner asked to keep the zoom. No change.
