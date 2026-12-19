# Brief: Fable lead, stream B (the revamped user interface)

You are the lead for **stream B** of skadify's launch on **Friday 2026-12-18**. This brief is self-contained: everything it refers to is in this repository.

Stream A is run by a separate coordinator session at the same time. It owns:
- the engine;
- the L1 flow frame;
- all merges into the integration branch;
- the release to `main`.

The full plan is in [LAUNCH-PLAN.md](LAUNCH-PLAN.md).

## 1. What you deliver

The eight screen landings of the combined design, built into the real app. Each one is a commit of the form `land: …` with a mergereceipt receipt.

| # | Landing | Needs first |
|---|---|---|
| B1 | **Board and Model:** board cards with Beta tags, an empty board in the view, the remembered board, "Try a sample model" (`src/app/sample.ts`), loading stages in the panel, and a blocking inches question measured against the board | L1, A1 |
| B2 | **Side and Hangs:** an outline instead of the teal fill, a front camera showing the part as it hangs, a side list with arrow keys, the unsure state, dashed example connectors, turn and flip, "Yes, this way", and the too-small error | L1 |
| B3a | **Use and compare:** the Use step (skipped on slot boards); the comparison as a table on desktop and swipeable cards on phones; nothing preselected; a preview per option; the lock-plug link and free height; added filament (`src/app/layoutFacts.ts`, `src/build/filament.ts`) | L1 |
| B3b | **Hook editing:** tap a slot to add, move or remove; a hook list; red hooks with a one-click fix; Remove all; Undo; the download blocked while anything is red (`src/placement/edit.ts`, `place.check`, `src/app/history.ts`) | B3a |
| B4 | **Fit:** Snug, Normal and Loose; Adjust; the untested state; the lettered fit-test screen; the result saved per board; reachable without a model | L1, A1, letters |
| B5 | **Print, Review and After:** verdicts per board, review rows with marks, reasons and Change, the attention rows, the hang guide per board, and Feedback | L1 |
| B6 | **Kept answers when going back:** what is kept, what is checked again, and Undo for the change | B3a |
| B7 | **Phone and accessibility sweep,** then a launch check of the interface on desktop and on a 390×844 touch screen | all |

What each landing must do, with exact copy, values and acceptance checks, is in [design/fable-review.md](design/fable-review.md): §2 holds the design changes with resolved values; §3 holds the landings. That is your own review.

### Order and freeze

- **Order:** B2, B5 and B3a start first, then B1 and B4, then B3b and B6, then B7.
- **Freeze:** no new landing after **Friday 11:00 UTC**; after that, fixes only.
- **Dates and checkpoints:** in LAUNCH-PLAN.md §6.

## 2. What you start from

- **Code.** Branch `claude/admiring-einstein-u0m1kk` (the integration branch). Start your work only once it contains the coordinator's commit `merge: Revamp flow frame` (L1). Before then, prepare: write a builder brief per landing, and read the APIs.
- **APIs already on the branch.** Some are not yet wired into the UI.
  - `src/app/sample.ts`: the sample bin, loaded by `controller.loadFile(await sampleFile())`.
  - `src/app/history.ts`: undo and redo of user choices. Its wiring rules are in its header and in DESIGN's decision log.
  - `src/app/layoutFacts.ts` and `src/build/filament.ts`: the comparison rows and the filament in grams.
  - `src/placement/edit.ts` and `src/placement/check.ts`, with the worker op `place.check`: hand-editing connectors.
- **Coming from stream A:**
  - L1: the flow frame. It brings the step model, step list, panel frame, phone order, legend and the shared-file layout.
  - A1: `src/app/settings.ts` and the privacy page.
  - The lettered fit plates, with their letter, value and notch map.
  - The new widest-stance placement method. It changes which layouts the cards show, not the card interface.
- **Design inputs**, all in [design/](design/):
  - fable-review.md (it governs);
  - combined-spec.md;
  - prototype.html, the clickable prototype: a visual reference only, not code to copy;
  - owner-decisions.md: binding;
  - gap-analysis.md;
  - brief.md: the research brief and its principles;
  - comparison.md.
- **The owner's decisions** you must honour (owner-decisions.md):
  - settings remembered on this device, with "Forget my settings";
  - a link to lock plugs, never generated plugs;
  - hook editing with undo in the first revamp;
  - filament in grams, with no print time;
  - raised letters A, B, C on the fit plates;
  - our own sample bin;
  - full phone support.

## 3. How you work

1. **You lead; Opus builds.** The repo's checker (`.mergereceipt/config.json`) is `claude-fable-5-2`. A landing written by Fable would be checked by its own model, which defeats the loop. So you do not write product code. Give each landing to an Opus builder, in its own git worktree, with a builder brief you write. A builder brief gives:
   - the scope;
   - the exact copy from fable-review.md §2;
   - the files it may touch;
   - the acceptance checks, including the phone project and Flow A;
   - what may slip;
   - the screenshots it must take at 1280×800 and at 390×844.
2. **What you do yourself:**
   - plan;
   - write copy;
   - settle design forks within the owner's decisions;
   - review every landing's diff and screenshots against the spec before it counts;
   - run a design check of the integrated build at each checkpoint with Playwright, at desktop and phone size.
3. **Every builder follows the repo's loop** (AGENTS.md):
   - `mergereceipt status`;
   - PLAN.md, then `mergereceipt check PLAN.md`;
   - build, and `git add -N` new files;
   - `mergereceipt check`, then route each finding;
   - `mergereceipt land <id>`, then commit `land: <title>`.
4. **Gates:** typecheck, unit tests, build and e2e. Commit messages are neutral, with no trailers (DESIGN §13). Never run `mergereceipt audit`.
5. **The e2e tests use fixed ports.** When builders share a machine, run e2e and `land` one at a time, under a file lock (`flock <lockfile> …`). Under load, run unit tests with `--testTimeout 30000`.
6. **Shared files** (set up by L1):
   - copy goes in `src/app/copy/<step>.ts`; `strings.ts` stays frozen;
   - components in `src/ui/steps/<Step>Step.tsx`, styles in `src/ui/styles/steps/<step>.css`;
   - Flow A in `e2e/flowA/<step>.ts`, specs in `e2e/<step>.spec.ts`;
   - `controller.ts` only inside your step's marked region;
   - stream B never edits engine code: `src/placement`, `src/build`, `src/systems`, `src/geom`.

   If you need an engine change, ask the coordinator.

## 4. Privacy (CLAUDE.md, non-negotiable)

- No network request other than the site's own static files. No CDN, fonts, analytics or telemetry.
- The CSP stays as it is.
- The lock-plug link is a plain `<a>` with `target="_blank" rel="noreferrer noopener"`, and is never fetched.
- localStorage holds only the board, the fit per board with its test date, and the use. It never holds model data, file names or dimensions.
- Every new user action extends privacy e2e Flow A.

## 5. How you hand over

- **Your branch.** Push your landings to your own branch, based on the integration branch. The coordinator merges your branch into `claude/admiring-einstein-u0m1kk` at each checkpoint and runs every gate. Never push to the integration branch or to `main`.
- **Checkpoints** are at Thursday 20:00, Friday 08:00 and the Friday 11:00 freeze, UTC. At each one, write a short note in `docs/launch/stream-b-status.md` on your branch:
  - what has landed, with the head sha;
  - the gate status;
  - the screenshots, committed under `docs/launch/shots/`;
  - what slipped and why;
  - questions for the owner.
- **Design forks.** If one isn't settled by the owner's decisions, take the safer option, keep going, and list it under questions. Don't wait.
- **Slip order**, if time runs short (fable-review.md §3):
  1. side thumbnails;
  2. hover preview;
  3. fit gap close-up;
  4. nearest-hole fix;
  5. Undo outside Hooks;
  6. the fast path for returning users.

  Never drop hook editing, the lettered fit screen or phone support without the owner being told first.
- **Usage limits** can stop agents. Have builders commit work in progress often, and resume a stopped builder rather than starting again.
