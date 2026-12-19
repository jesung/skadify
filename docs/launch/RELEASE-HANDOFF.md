# Release handoff: v1.0.0

Written 2026-12-18 for the agent that takes the release over from the coordinator (stream A). It says where things
stand, what is left before the owner's go-ahead, and the rules that hold while doing it. Read it whole before acting.

## State as of 0.9.3 (2026-12-18, later the same day): read this first

The sections below this one were written before the owner had used the build. The owner then reviewed it on the live
site and the product changed. Where this section and a later one disagree, this one holds.

- **The release is under way.** After using 0.9.9 on the live site the owner said, 2026-12-19: "Looks good! Let's go
  for the release" (owner decision 75). `docs/HOSTING.md`'s release checklist is followed from step 1.
- **`main` and skadify.app carry preview versions below 1.0.0** (0.9.0, then 0.9.1 to 0.9.9), each pushed on the
  owner's word so they could use it. The release commit sets 1.0.0 and deletes `RELEASE-NOTES.md`'s Before release
  block (`tools/release-clean-history.sh` refuses a tree with that block, and with its default message, "skadify
  1.0.0", a tree of another version).
- **The default flow at `/` is the guided flow** (owner decisions 35 and 37, `docs/launch/design/owner-decisions.md`):
  board pictures, a drop card, then one flat bar along the foot of the 3D view with Back on the left, the decline in
  the middle and "Looks good!" on the right. skadify answers Model, Side, the layout, Fit and Print itself. Code:
  `src/app/guided.ts`, `src/ui/Guided.tsx`, `GuidedLater.tsx`, `GuidedParts.tsx`; spec `e2e/guided.spec.ts`.
- **The nine-step panels are gone** (GF1, 2026-12-19, in three landings): every e2e spec runs at `/`, and four
  drawers (Model, Side, Fit, and Hooks placed by hand) hold what the cards do not ask. The bugs the port found are
  `TODO.md` GF17 to GF25; the dead code it leaves is GF26.
- **The slicer decides the print position** (decision 37). At `/` the download is the part as it lies in the file,
  nothing names a position or supports, and hooks are the set width always (decision 32's narrowing is off there).
  The help page and the nine-step Print step still say otherwise (`TODO.md` GF8). The release notes' 0.4 mm
  narrowing line is dropped (owner, 2026-12-18: "drop the narrowing line").
- **What is queued:** `TODO.md`, "Guided flow", GF1 onward.
- **The way up first, then the side** (owner decision 38; `bd30c9d`, merged in `9b7a8c2`): another session reworked
  the back-face selector. A part with an opening keeps it facing up and is suggested by a wall of the opening, and
  skadify asked when two readings tied. Its merge left conflict markers in `owner-decisions.md` and numbered the
  decision 37, which was already the print position's. Both are fixed: way-up is 38, the settings store 39. The owner
  stopped that session after its landing; its open questions and follow-ups are `TODO.md` OS1, OS2, OS4 to OS6 and
  SM3. Owner decision 40 (2026-12-18) answered OS3 and goes further: the top-ranked side is always suggested, ties
  included ("if we're wrong, that's an extra click for the user"); nothing is suggested only when no side can hang.
- **The public repository** (owner decision 41, 2026-12-18): at release, `jesung/skadify` is renamed
  `skadify-archive` and stays private; a new, empty public `jesung/skadify` gets only the clean commit, and
  Cloudflare's Git connection moves to it. `docs/HOSTING.md` steps 5a to 5d, 7 to 9 and 10a; re-point `origin` to
  the archive before creating the new repository, or a push of a working branch publishes the history. The owner
  renamed it early, on 2026-12-19 (step 5b), and this clone's `origin` was re-pointed to
  `https://github.com/jesung/skadify-archive.git` the same night (5c; any other clone needs the same). The owner
  creates the empty public repository next (5d). Cloudflare's Git connection stays on the archive until the clean
  commit is in the public repository: the 0.9.x builds cannot go there. If a push to the archive's `main` no longer
  deploys after the rename, reconnect Workers Builds to `skadify-archive` (step 9's steps, with the archive).
- **Done since (2026-12-18, evening, on the integration branch):**
  - the not-solid notice (item 1's line);
  - the 0.1 mm opt-in's leftovers (item 2, SB1 closed);
  - `e2e:perf`'s READY-mark fix: it is now the fifth gate (item 4);
  - G1 closed by owner decision 39 (item 5: the store stays as built, DESIGN §2.2 corrected);
  - DB1 and SM1 closed.
  - GF9: the Spacing slider at both ends, a hook-width drag straight after End, and a 390 px phone viewport broke
    nothing.
- **Gates are five:** `typecheck`, `test`, `build`, `e2e`, `e2e:perf`. `e2e:perf` runs after `e2e` under the
  same lock. Its load ends at the first label of `ANALYSIS` in `e2e/perf.spec.ts` (`finding flat areas`,
  `finding openings`, `finding mount faces`). A rework of the back-face selector that renames those stages must
  update that list.
- **The storyboard pictures** in `docs/launch/design/storyboard/` show the first guided design (a floating card,
  framed example hooks, a print-position link). They are superseded by the build; do not work from them.

Working notes:

- **Other sessions push to this branch and to `main`** (search work, sample models, the roadmap file). Before every
  push: `git fetch`, rebase onto the remote branch, run all five gates on the result, and read the push's own output.
  A push held back by a moved remote is easy to miss.
- **The first load is near its budget:** about 74.1 KB of 75 KB (`tools/check-dist.mjs`; it was 70 KB before the
  guided flow and goes back with GF1). Raised three times now, the last by owner decision 44. Put new cards in the
  later steps' file, or trim, before raising it again; the later steps' stylesheets are in the first load.
- **The checker is Codex** (`.mergereceipt/config.json`: `codex exec -s read-only -`, the owner's default model), on
  the owner's word, 2026-12-18. The earlier landings of that day were worked and checked by the same model in
  separate sessions; the receipt of `guided-flow-0-9-1` calls its checks "different-model", which is wrong.
- **Verifying the live site:** the local build stamps `+dirty` because of the untracked `.claude/`. Build with
  `WORKERS_CI_COMMIT_SHA=$(git rev-parse HEAD) npm run build`, then
  `node tools/verify-live.mjs https://skadify.app --dist dist`.
- **A storyboard is pictures.** The owner rejected a written one; draw screens and show them.

Answered from the review (owner decisions 45 and 47): "the three questions" are Board, the side with its way up, and
Use, as built; the "Did you know" tip is dropped; the nine-step panels go before launch, and the budget returns to
70 KB with them.

## Search visibility: what is left (2026-12-18)

A separate session worked on making the site findable. These are landed and live:
- page descriptions, canonical links, Open Graph tags and the link-preview picture (DESIGN §12.6);
- `robots.txt` and a four-page `sitemap.xml`;
- the three sample models and their pictures (owner decision 36).

`tools/check-dist.mjs` checks the heads, the sitemap and the preview's 1200 × 630 size. Of the three things left, the
owner's two dashboard steps are done:

1. **The www redirect: done** (owner, 2026-12-18; a Cloudflare Redirect Rule, `https://www.*` → `https://${1}`, 301,
   query string kept). Checked the same night: `https://www.skadify.app/help/` answers 301 to
   `https://skadify.app/help/`, a query string is kept, and `http://www…` reaches the apex in two hops (to
   `https://www…`, then the rule).
   - Do not give dashboard steps from memory: menu names given that way were wrong once and cost the owner time. Ask for a screenshot of the screen they are on, and guide from that or from Cloudflare's current docs.
2. **Google Search Console: verified** (owner, 2026-12-18; a Domain property, the `google-site-verification=` TXT
   record published, checked with `dig`). DNS verification only: never a verification file, meta tag or script on
   the site, and the TXT record stays. Left, if not done already: submit `https://skadify.app/sitemap.xml` and
   request indexing of `https://skadify.app/`, best once item 3 is live.
3. **Readable text in the pages' HTML (owner decisions 52, 54, 55, 64): done 2026-12-19** (DESIGN §12.6): Help and
   Privacy rendered at build time, the home page's summary in a `<noscript>`. What follows is the record.
   - The built pages have empty bodies until their scripts run (`index.html`, `help/`, `privacy/`, `fit-test/`; measured on the 0.9.3 build), so a crawler that runs no script sees only the head.
   - Decided (owner decision 52): render Help and Privacy to HTML at build time from the same components, and add a
     short static summary to the home page. Its text goes to the owner before it lands; it is scoped work, so the
     plan check comes first.
   - The page budgets count scripts and stylesheets, not the HTML, so static text does not press on the 75 KB first load.
   - The CSP stays as it is (`style-src 'self'`: no inline styles in the static HTML).

Rules for this work:
- **Page text.** Every description and preview text goes to the owner before it lands. Descriptions say what the tool does and nothing about strength or load.
- **URLs.** Every URL in any built file, heads included, must be in `tools/url-allowlist.txt`; `check-dist` scans them all.
- **The preview picture** (`public/preview.png`) shows the back of the board, where the connectors sit (the owner asked for that view over the front). It must stay the first sample, as the app shows it. DESIGN §12.6 says how to render it again.
- **verify-live straight after a push.** `BUILD.txt` can change before the assets do. On 2026-12-18 the new stylesheet answered 404 for under a minute after `BUILD.txt` matched. Run it again after a minute before calling a deploy broken.

Queued from the samples: `TODO.md` SM1 to SM3.

## Where things stand

- **Integration branch** `claude/admiring-einstein-u0m1kk` at `410b2be` holds everything for launch: the engine, the
  revamped interface (stream B's `rv-ui`, merged in full, its work finished), and the release tooling. All four gates
  pass on it: typecheck, unit tests, build, e2e (desktop and phone).
- **Live site** skadify.app serves `main` at `dd9c7dd` (the pre-revamp build). Cloudflare builds and deploys `main`.
- **Stream B is done.** Its last status is `docs/launch/stream-b-status.md` (Friday 01:50 UTC). The file reservations
  of the two-stream split lapse with it: every file is now the release agent's, unless the owner restarts stream B.
- **Version** 1.0.0 in `package.json`; the footer reads `Version 1.0.0 (<commit>)`.
- **mergereceipt** is 1.1.0 from PyPI (`pip install mergereceipt==1.1.0`); `AGENTS.md` carries its 1.1.0 block.

## What is left before the owner's go-ahead

In order. Each is a normal landing through the loop in `AGENTS.md`.

1. **The Before release block of `RELEASE-NOTES.md`** (done: the release commit deletes it, owner decision 75).
   Stream B shipped three of its lines in `f82de82`; confirm each in the running app, then move it into the notes or
   change it:
   - hooks in a position where supports touch their sides are built 0.4 mm narrower, said beside the print positions
     (`printNarrowed` in `src/app/copy/print.ts`);
   - the Skadis fit-test download holds A to C;
   - the opt-in "Make hooks 0.1 mm narrower" is gone.
   Done 2026-12-18: the not-solid line (the notice now splits on whether a closed body is included) and the opt-in
   line (no built file carries its text). The 0.4 mm line is dropped (owner). Left: A to C and the version. Delete the block last: the clean-history script refuses while it is there.
2. **Done 2026-12-18.** **Engine and records left behind by the 0.1 mm opt-in** (stream B: "Nothing in the app sends the 0.1 mm width
   margin any more"): remove `WIDTH_MARGIN` from `src/geom/tolerances.ts` and the apply guard in `src/build/apply.ts`;
   update DESIGN §6.12 and §9.2 G and TODO SB1, which still describe the opt-in and the eight-piece download.
3. **README and `/help/`**: recheck against the final screens (the help page was reconciled with stream B's wording
   pass at the merge; README was written before it).
4. **Done 2026-12-18: `e2e:perf` is a gate.** **`e2e:perf`**: it passed twice on the release prep but is not a gate. TODO L10 asks for the READY-mark fix in
   `e2e/perf.spec.ts` first; that file is no longer reserved. Fix it, run it twice, then add it to the gates if it
   holds.
5. **Done 2026-12-18 (owner decision 39).** **TODO G1** (release gate on the settings store): check what is now wired and close or narrow it.
6. **Then the release checklist** in `docs/HOSTING.md`, steps 0 to 12: freeze, gates on a quiet machine, live
   readiness, the owner's review, keeping the history, the clean-history commit (`--public`), push, tag,
   verify-live, release page, making a repository public.

## Owner questions still open

Ask these, one clear question each, with a recommendation. Do not decide them.

- None open: the owner answered the consolidated list on 2026-12-18 (owner decisions 45 to 52). Still the owner's
  own: the domain's WHOIS privacy, and a lawyer's read of LICENSE, COMMERCIAL.md and CLA.md (with the imprint
  question). The release go-ahead and the phone check of 0.9.9 were given on 2026-12-19 (owner decision 75).

## Settled (do not reopen)

- v1.0.0 with a clean history (decision 26): one parentless commit, made by
  `tools/release-clean-history.sh <commit> --public`.
- Public tree (decision 34): leaves out `docs/research/` and everything under `.mergereceipt/` except
  `config.json`; author `Jesung Park <5534099+jesung@users.noreply.github.com>`; message `skadify 1.0.0`, blank line,
  `Built with mergereceipt: https://mergereceipt.com` (the one exception to DESIGN §13's no-tool-names rule). README
  carries the same line.
- Hook width 4.6 (decision 30); 0.4 mm narrower where supports touch the sides, confirmed by print (decision 32);
  user fit-test download A to C (decision 33).
- Live domain: skadify.app.

## Rules that hold

- **Privacy is non-negotiable** (CLAUDE.md): no request from the site beyond its own static assets. Outbound links are
  plain anchors with `rel="noreferrer noopener"` `target="_blank"`, each in `tools/url-allowlist.txt`.
- **`main` only on the owner's explicit go-ahead.** The release push is a force push with a lease (HOSTING step 7).
  Never push the private history to a public repository.
- **Commits** (DESIGN §13): neutral subjects (`land:`, `merge:`, `record:`); no tool, model or assistant names and no
  co-author or generated-by trailers, except the release commit's one line above. Each body says what changes on
  screen and the semver class it earns.
- **The loop** (`AGENTS.md`): plan check for scoped work, diff check before committing substantive work, short
  `--unchecked` reasons for basic changes; land with `mergereceipt land <id>` and commit with the staged receipt.
  Never run `mergereceipt audit` unprompted. Push only the integration branch.
- **e2e** uses fixed ports 4173 and 4174: run it under one lock (`flock <lockfile> npm run e2e`) so two runs never
  overlap; run `e2e:perf` after it, never beside it.
- **Third-party models** the owner shares (for example `toilet.3mf`) are licensed: never commit or copy them into the
  repository.

## How the owner works

- Plain, short copy. No overclaiming; no load or strength ratings; say what is untested.
- Never change the user's model without telling them, and say it when the change is made, not at the download.
- Don't ask the user what the tool can work out; don't add steps.
- "Test pieces", never "plates" (that means the print bed).
- Bring evidence and a recommendation; don't hand the owner a task to research.
- The owner prints on a Bambu Lab X2D and reports results; record them in the print log with their words.

## Where to read more

`docs/HOSTING.md` (deploy, checklist, rollback), `RELEASE-NOTES.md`, `docs/launch/LAUNCH-PLAN.md`,
`docs/launch/design/owner-decisions.md`, `docs/launch/stream-b-status.md`, `docs/launch/stream-b-handoff-from-a.md`,
`TODO.md`, `docs/DESIGN.md`.
