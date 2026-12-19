# Stream B builder brief: rules every landing shares

You are building one landing of skadify's revamped interface. Your landing's own brief (`B*.md`, next to this file) gives the scope. This file gives the rules. Read both, then read the parts of the design they point to.

## Read first

1. `CLAUDE.md` and `AGENTS.md`: the privacy rule and the mergereceipt loop.
2. `docs/launch/design/fable-review.md`: it governs. §2 holds the resolved copy and values; §3 holds your landing's files and acceptance checks.
3. `docs/launch/design/combined-spec.md`: the screen your landing builds. Where it disagrees with fable-review.md, the review wins. Anything marked [CONFIRM] is resolved in the review's change 1; no [CONFIRM] text reaches the screen.
4. `docs/launch/design/owner-decisions.md`: binding.
5. `docs/launch/design/prototype.html`: a visual reference only. Do not copy its code, and build none of its test mode (review §4).
6. The frame you build inside: `src/app/flow.ts`, `src/app/store.ts`, your step's marked region in `src/app/controller.ts`, and the step stub L1 left for you.

## The frame as it landed

`src/app/copy/README.md` is the map of the frame, written by its builder. Where it and a brief disagree about a file name, a store field or an interface, the README wins; report the difference. The points the briefs were written without:

- Controller regions are marked `// ── region: <step> ──` … `// ── end region: <step> ──`.
- Every store field you need already exists, with its owner, in the README's table (`use`, `fit`, `remembered`, `sample`, `hookEdit`, `comparePreview`, `layoutKind`, `reviewAcks`, `downloaded`, `kept`). A step that gets a new way to be done or a new value changes its own `case` in `stepDone` and `describe` in `src/app/flow.ts`, and nothing else there.
- `Click` and `Tap` come from `src/app/copy/pointer.ts`: take a `PointerVerb`, never write either word literally. Where a brief's copy says `Click`, it means the pointer verb.
- The step renders one `<Panel>`. The frame moves focus and scrolls on a step change; a step never does. Do not edit `src/ui/styles/frame.css`.
- A string your step owns may be moved out of `strings.ts` into your copy file, with its importers updated. Nothing is added to `strings.ts`.
- A spec that already covers your step (`e2e/model.spec.ts`, `e2e/mount.spec.ts`, `e2e/frame.spec.ts`) is yours to extend or split for your step's part; keep every check that still holds.
- The nine steps have no "after" step. The After screen shows when `downloaded` is set.
- The fit plates' letter, notch and value map is `COUPON_LETTERS` in `src/build/coupon.ts`. Read it; never copy its numbers.
- A new legend row goes in `LEGEND` in `src/app/copy/frame.ts`: that one entry is the only edit a step makes to that file.

## The loop

1. `mergereceipt status`.
2. Write `PLAN.md` at the worktree root, then `mergereceipt check PLAN.md`. A finding you reject is one line under `## Settled`.
3. Build. `git add -N` each new file so the check sees it. Commit work in progress often (`wip: …`), so a stopped session can be resumed; squash the wip commits before landing.
4. `mergereceipt check`, then route every finding as AGENTS.md says. Ten checks on one landing: stop and report.
5. `mergereceipt land <id>`, then commit `land: <title>` with the staged receipt. Stage by explicit pathname, never `git add -A`.
6. Never run `mergereceipt audit`. Never push. Never touch `main` or the integration branch. The lead collects your commit from your worktree branch.

Commit messages are neutral (DESIGN §13): they describe the change and nothing else. No tool, assistant or model names, no generated-by lines, no trailers.

## Gates

`npm run typecheck`, `npm run test`, `npm run build`, `npm run e2e`. All four pass before you land.

Builders share this machine and the e2e servers use fixed ports. Run e2e and `mergereceipt land` only under the lock:

```
flock /tmp/skadify-e2e.lock npm run e2e
flock /tmp/skadify-e2e.lock mergereceipt land <id>
```

While other builders run, use `npx vitest run --testTimeout 30000` for the unit tests.

## Shared files

- Copy: `src/app/copy/<step>.ts`. `src/app/strings.ts` is frozen: read it, never edit it.
- Components: `src/ui/steps/<Step>Step.tsx`. Styles: `src/ui/styles/steps/<step>.css`.
- Flow A: `e2e/flowA/<step>.ts`. Your own spec: `e2e/<step>.spec.ts`.
- `src/app/controller.ts`: add methods only inside your step's marked region.
- `src/app/store.ts`: L1 added the planned fields. If you need a field it lacks, stop and report it to the lead; do not add one.
- Never edit engine code: `src/placement`, `src/build`, `src/systems`, `src/geom`. If you need an engine change, stop and report what you need and why.
- Touch only the files your landing's brief lists. If you need another, say so in your report.

## Privacy (non-negotiable)

- No network request other than the site's own static files. No CDN, fonts, analytics or telemetry. The CSP stays as it is.
- Outbound links are plain `<a target="_blank" rel="noreferrer noopener">`. Nothing is ever fetched from them.
- localStorage holds only the board, the fit per board with its test date, and the use, and only through `src/app/settings.ts`. Never model data, file names or dimensions.
- Every user action your landing adds is added to privacy Flow A in your `e2e/flowA/<step>.ts`, and Flow A stays at zero violations with the request list unchanged apart from your landing's own static files.

## Rules that hold on every screen

- One question, at most one sentence of help, the answers, one primary button that is visible without scrolling.
- Every step asks (owner decision 17). A step waits for its own primary press. A remembered or suggested value pre-fills the step and never answers it. After an answer the flow moves exactly one step. A step component never calls an answer on its own. Where the combined spec says a step is "passed without stopping" or "ticks itself", decision 17 wins.
- Marks: `Suggested` (offered, with its reason), `Chosen for you` (applied, with its reason and `Change`), `You chose`, `Remembered` (with where it came from). Use the `Mark` component from L1.
- Orange is only for parts skadify adds. No orange buttons, rings or highlights.
- The primary level never says: coupon, tab, standoff, tolerance, axis names, contact area.
- Multiboard and openGrid say `slot`, `backing plate` and `snap`, never `hook` (review change 8).
- `Tap` in place of `Click` on coarse pointers. `on this device`, never `on this computer`.
- Rows of holes are `row 1 (top)`, `row 2`, ….
- Every canvas action has a list equivalent in the panel, reachable with Tab and arrow keys.
- Phone (390×844, touch): the question comes before the view, no screen scrolls sideways, every target is at least 44×44 px. Your e2e spec runs on both Playwright projects.

## Screenshots

Take them with Playwright from the built app, at 1280×800 and at 390×844 with touch, one per state your brief lists. Save them as `docs/launch/shots/<landing>/<state>-desktop.png` and `<state>-phone.png`, and commit them with the landing.

## Your report

When you finish or stop, report:
- the branch and the head sha;
- the status of each gate;
- each acceptance check, passed or not;
- what slipped and why;
- every place you departed from the design, and every question you could not settle (you took the safer option and went on);
- anything you needed outside your file list.

Report failures plainly. A landing with a known gap, stated, is worth more than one that claims to be complete.
