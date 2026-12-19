# skadify: launch plan

**Launch is Friday 2026-12-18.** Plan written Thursday 2026-12-17 at 07:30 UTC; revised at 08:30 UTC, after the stop, for the stream split. "Launch" means the revamped app live on skadify.app.

There are two workstreams, run in parallel:
- **Stream A**, owned by the coordinator: the engine, integration, and the release itself.
- **Stream B**, owned by a Fable lead agent: the user interface built from the new design.

The owner reviews once, on Friday at about midday, and then goes live.

## 1. Where we are

| Area | State |
|---|---|
| Live site (`main` dd9c7dd) | Skadis, plus Multiboard and openGrid as Beta, the Slot fit control, the support-line fixes and the narrower-hooks warning. This is the pre-revamp design. |
| Dev branch (`claude/admiring-einstein-u0m1kk` 83ab82d) | Everything live, plus the five layout styles, the top-row fixes, the sample bin, undo history (not wired in), the layout comparison facts (not wired in) and the filed market research. |
| In progress (coordinator) | L1 flow frame (critical path); A1 settings and privacy page; A3 connector edit engine; lettered fit plates; the new widest-stance placement method with its review |
| Design inputs | Combined spec, Fable review with the build plan (wave B), prototype, owner decisions 1–16. All are in [design/](design/). |
| Not started | Wave B screens (B1–B7), launch QA, release notes, live check |

## 2. What "ready to launch" means

1. **Flow.** A first-time user goes from the board, through model, side, hangs, use, hooks, fit, print and review, to a 3MF. This must work for Skadis, Multiboard and openGrid, on desktop and on a 390 px phone with touch.
2. **Owner decisions in place:**
   - settings remembered, with a "Forget" button;
   - a link to lock plugs;
   - hook editing with undo;
   - filament in grams;
   - lettered fit plates;
   - the sample bin;
   - full phone support;
   - the new placement method.
3. **Privacy holds.**
   - No request other than the site's own files.
   - The CSP is unchanged.
   - Privacy test Flow A covers every new action.
   - localStorage holds only the board, the fit and the use.
   - The privacy page says exactly what is stored.
4. **Every gate passes on the release commit:** typecheck, unit tests, build, e2e on desktop and on the phone project, and the performance budget.
5. **Physical checks.**
   - The owner prints the lettered plates and they read and fit.
   - One sample bin with a new-method layout prints and hangs.
   - Not covered and stated as such: every new layout shape. The fit harness stands in for those.
6. **No wrong statements on screen.**
   - The notice for models that aren't solid stops promising a separate-parts export.
   - Orange is used only for added parts.
   - The help page, README and privacy page match the app.
7. **After the push:** the live site is checked, there is a rollback path, the version is shown and the release notes are written.

## 3. Stream A: coordinator (engine, integration, release)

| # | Item | Due (UTC) | Notes |
|---|---|---|---|
| A-1 | Land L1, the flow frame, and merge it into dev | Thu 12:00 | Unblocks stream B. |
| A-2 | Land A1 settings and A3 edit engine, and merge both | Thu 14:00 | B3b and B4 depend on them. |
| A-3 | Lettered plates: land them, merge them, and send the owner the 3MFs | Thu, as soon as possible | The owner prints them on Thursday. |
| A-4 | New placement method: build, review, fix, merge | Thu 18:00 | The goldens change. Screenshots for the owner. |
| A-5 | Wording fixes outside the step screens: the notice for models that aren't solid, plus the TODO and decision-log entries (decisions 9–16) | Thu | Small landings. |
| A-6 | Integration: merge stream B's branch into dev at each checkpoint, then run every gate | Thu 20:00, Fri 08:00, Fri 11:00 | The coordinator is the only one who merges into dev. |
| A-7 | Performance and live readiness: `e2e:perf`, `verify-live` against `serve-dist`, BUILD.txt reproducible | Fri 09:00 | `verify-live` landed and passes against `serve-dist`; a local build of dd9c7dd matches skadify.app byte for byte with every header; BUILD.txt reproducible. `e2e:perf` run, not yet a gate: the spec's READY-mark fix (TODO L10) is in stream B's files. |
| A-8 | Release: version number (owner's call), release notes, fast-forward `main` after the owner's go-ahead, tag, verify-live on skadify.app, rollback (re-push the previous `main` sha) | Fri, after the review | Prepared: version 1.0.0, `RELEASE-NOTES.md` (its Before release block still open), `docs/HOSTING.md` with the checklist, rollback and open questions, `tools/release-clean-history.sh` (`--public`: decision 34's excludes, author and message). With the clean history, `main` cannot fast-forward: it is a force push, and rollback is as HOSTING.md says. Push, tag and live check wait for the owner's go. |

## 4. Stream B: the Fable lead (user interface)

The Fable lead runs in its own session. Its self-contained brief is [FABLE-LEAD-BRIEF.md](FABLE-LEAD-BRIEF.md), and the brief governs where it differs from this summary.

**The Fable lead owns:**
- building the wave B screens from the Fable review §3 (B1–B7);
- design consistency across them;
- a launch QA pass on the user interface.

**It does not own:**
- engine code (`src/placement`, `src/build`, `src/systems`, `src/geom`);
- merges into dev;
- anything that touches `main`.

| # | Landing | Depends on | Must have? |
|---|---|---|---|
| B1 | Board and Model: cards, sample button, inches question | L1, A1, A5 (done) | Yes |
| B2 | Side and Hangs: outline, camera, side list, turn and flip, confirm with example hooks | L1 | Yes |
| B3a | Use and compare: Use step, table and phone cards, lock link and free height, filament | L1, A4 (done) | Yes |
| B3b | Hook editing: tap a slot, hook list, red hooks, Remove all, Undo | B3a, A3, A6 (done) | Yes (decision 4) |
| B4 | Fit: Snug/Normal/Loose, Adjust, lettered test screen, entry without a model | L1, A1, letters | Yes |
| B5 | Print, Review, After: per-board verdicts, review rows with reasons, hang guide, feedback | L1 | Yes |
| B6 | Kept answers on jump-back | B3a | Yes, with B3b |
| B7 | Phone and accessibility sweep, then UI launch QA | all | Yes (decision 8) |

**Rules for stream B:**
- **Who builds.** Implementation goes to Opus builder sub-agents, one per landing, each in its own worktree. The lead itself does not write product code. Reason: the repo's checker is Fable, so a landing written by Fable would be checked by the same model.
- **What the lead does:**
  - plans and briefs each landing;
  - reviews every landing's screenshots against the spec and the review before it counts as done;
  - resolves design questions inside the owner's decisions;
  - writes the copy.
- **Branching.** The lead pushes its landings to its own branch, based on dev once L1 is merged. The coordinator merges that branch into dev at the checkpoints in A-6.
- **Order.**
  - B2, B5 and B3a start as soon as L1 lands.
  - B1 and B4 follow once A1 and the letters have landed.
  - B3b and B6 come after B3a.
  - B7 runs on Friday morning.
- **Freeze.** No new landing after Friday 11:00 UTC. After that, fixes only.
- **Questions.** When something needs the owner, the lead takes the safer option, keeps going, and lists the question in its checkpoint report. It never waits.

## 5. Owner (Jesung)

| When | What |
|---|---|
| Thu | Print the lettered plates and report: do A, B and C read clearly? Which fits? Also note the print time, for the wording "a short fit test". |
| Thu | Confirm that MakerWorld model 92747 covers plugs about 5 mm tall. Otherwise send another plug link. |
| Thu–Fri | Print one sample bin (or a part of your own) with the new-method Balanced layout and hang it. |
| Fri ~12:00 UTC | One review of the revamp on the dev build (desktop and phone). Then decide: go live, or go live with a list of fixes. |
| Fri | Version number for the release. Make the repo public now, or later with the clean slate? Feedback uses GitHub issues, so it needs the repo to be public. |
| Later | Launch posts and gallery, the competitor benchmark, and the pre-public roadmap with the clean slate. |

## 6. Timeline (UTC)

- **Thu 12:00:** L1 in dev. Stream B starts B2, B5 and B3a.
- **Thu 14:00:** A1 and A3 in dev. B1 and B4 start.
- **Thu 18:00:** new placement method in dev.
- **Thu 20:00:** checkpoint 1. `rv-ui` is merged and the gates run. The coordinator sends the owner a progress note with screenshots.
- **Fri 08:00:** checkpoint 2. B3b and B6 are in. B7 starts.
- **Fri 11:00:** freeze; checkpoint 3. Release candidate, then the full gates, perf and live check.
- **Fri ~12:00:** owner review.
- **Fri afternoon:** go live. Release notes, tag, verify-live.

## 7. Risks and what we do about them

| Risk | What we do |
|---|---|
| Usage limits stop the agents (6 h were lost overnight) | Workers commit work in progress at every step. The coordinator restarts stopped agents straight away. We run fewer agents at once so we stay under the limit. |
| Machine load makes unit tests time out | `--testTimeout 30000` for runs while workers are active. The release gate runs on a quiet machine. Each stream runs at most three builders at a time. |
| New placement method changes half the layout cards just before launch | An adversarial review on more than 15 new shapes, the fit harness for every new shape, and the owner's sample print. Fallback: dev keeps the previous method (83ab82d) as a revert point. |
| The UI revamp isn't complete by the freeze | Slip order from the Fable review §3: thumbnails, then hover preview, then gap close-up, then nearest-hole fix, then Undo outside Hooks, then the fast path for returning users. Decisions 4, 6 and 8 are never dropped without telling the owner first. |
| Merge conflicts across many branches | Single integrator. The shared-file rules from L1 (per-step copy, components, styles and Flow A files). Stream B never edits engine files. |
| A privacy regression | Flow A on every landing. A CSP-unchanged check at the freeze. The plug link is a plain anchor. |
| A physical fit we haven't tested | Say it on screen ("not tested on your board") and send people to the fit test. |
