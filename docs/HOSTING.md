# Hosting and releasing skadify

How the site is deployed, how a release goes out, and how to roll one back (DESIGN §12.3, §12.4; LAUNCH-PLAN A-7,
A-8; TODO L10). The site is static files: no backend, no secrets, no environment variables beyond the build's.

## How the site deploys

- **Host**: Cloudflare, a Worker with static assets and no script (`wrangler.jsonc`: name `skadify`,
  `assets.directory` `./dist`, Wrangler's usage reporting off). The live site is **skadify.app**.
- **Builds**: Cloudflare's Workers Builds is connected to the repository and deploys **`main`** (until the release,
  the private `jesung/skadify`; from step 9 of the release checklist, the new public `jesung/skadify`, owner decision
  41). On each push to
  `main` it runs `npm clean-install`, then the build command `npm run build` (Vite, then `tools/check-dist.mjs`, which
  writes `dist/BUILD.txt`), then the deploy command `npx wrangler deploy`, which runs the pinned Wrangler (4.174.0,
  a dev dependency). The build variable `NODE_VERSION` is `22`.
- **Headers**: `dist/_headers` (generated from `tools/csp.ts`, DESIGN §12.2) is applied by Cloudflare to every
  response, the worker chunk included: the Content-Security-Policy and the security headers everywhere,
  `Cache-Control: no-cache` on pages and `public, max-age=31536000, immutable` on `/assets/*`. The host does not serve
  `_headers` itself.
- **The footer's version**: `Version <package.json version> (<commit>)` on every page (`tools/build-info.ts`). On
  Cloudflare the commit comes from `WORKERS_CI_COMMIT_SHA`; elsewhere from git, with `+dirty` when the tree has
  uncommitted changes, or `unknown` outside a checkout.
- **HTTPS**: `.app` is on the HSTS preload list at the TLD level, so the site must serve valid HTTPS from the first
  deploy; Cloudflare's certificate does that, and our header adds `includeSubDomains`.
- **Zone features that must stay off** (DESIGN §12.3): each rewrites HTML or injects a same-origin script under
  `/cdn-cgi/`, which `script-src 'self'` allows and no build check can see. Email Address Obfuscation (on by
  default), Rocket Loader, Web Analytics / RUM, Zaraz, Bot Fight Mode's JavaScript challenge, Automatic HTTPS
  Rewrites, and any HTML minification. Find each by name in the zone's dashboard (Cloudflare moves these pages, so no
  path is given here). `verify-live` catches any of them that changes a served file: the hash differs, and
  `/cdn-cgi/` in any page or script is reported.
- **Visitor numbers** (owner, 2026-12-15: "Let's stick to Cloudflare."): Cloudflare's free zone analytics, computed
  from its own edge logs: requests, unique visitors (by IP address, bots included) and top countries, about 24 hours
  behind, kept 30 days. It needs the domain's DNS on Cloudflare, proxied. Nothing is added to the site for it.

## Checking a deployment: `verify-live`

`npm run verify-live -- <base-url>` (or `node tools/verify-live.mjs <base-url> [--dist <dir>]`) fetches every file
listed in `<dist>/BUILD.txt` (pages at their own URL: `/`, `/privacy/`, …), and fails, with one line per problem, on:
a status other than 200, a body whose sha256 differs from `BUILD.txt`, any header of `<dist>/_headers` for that path
missing or with another value, a wrong content type for a page, script or stylesheet, `/cdn-cgi/` in a page or script,
or a `/BUILD.txt` that differs from the local one. The default URL is `http://localhost:4173`, where `npm run preview`
serves `dist/` with its headers. It is a deploy tool for a developer's machine, not part of the site.

To check skadify.app, `--dist` must hold a build of the deployed commit made as Cloudflare makes it:

```sh
git worktree add --detach ../skadify-check <deployed commit>
cd ../skadify-check && npm ci
WORKERS_CI_COMMIT_SHA=$(git rev-parse HEAD) npm run build
node tools/verify-live.mjs https://skadify.app --dist dist
```

Checked 2026-12-18 against the live site, then the pre-revamp `main` dd9c7dd: a local build of dd9c7dd made this way
matched skadify.app in every file, `BUILD.txt` included, with every header. So Cloudflare's build reproduces a local
one byte for byte, and a later mismatch means another build or a zone feature, not the toolchain.

## Reproducible builds

Two builds of one commit from an empty `dist/` give the same `BUILD.txt` (checked 2026-12-18). The commit is the only
input that changes between the integration branch and the clean-history release commit: the version line embeds it,
so their builds differ by design. The commit string sits in one chunk (`assets/Header-*.js`); chunk names are content
hashes, so the chunks that import it (`index`, `privacy`, `help`, `fit-test`, `steps`, `FitAdjust`, `PageShell`,
`usePointer`) and the four pages are renamed too. The geometry worker, the viewer, the stylesheets and the other files
are unchanged. Built with the same `WORKERS_CI_COMMIT_SHA`, the orphan release commit and the integration commit it
came from give identical `BUILD.txt` files (checked 2026-12-18).

## Release checklist (v1.0.0, in order)

Owner decision 26: "Version number for launch will be v1.0.0 with a clean history." Owner decision 41: the private
repository is renamed `skadify-archive` and the clean commit goes to a new public `jesung/skadify` (steps 5b to 5d).
Nothing here touches a repository before step 5, and only the owner says go.

0. **Before publishing** (DESIGN §12.4 step 0): the owner's hook test-piece results are recorded and the tuned
   defaults have landed (decisions 30 and 32 did this for the Skadis hook width). The licence section's URLs are in
   `src/app/site.ts` (owner decision 69; they, the issues and the source URLs keep their address: the new repository
   takes the name, decision 41); the CLA workflow file and `CLA.md` are in the release commit (TODO L10), while its
   repository setup waits for the new repository (step 10a); check what the registrar's RDAP/WHOIS shows for the
   domain and turn on its privacy setting (checked 2026-12-19: the registrar's RDAP gives Porkbun's "Whois Privacy",
   Private by Design, LLC, for the registrant and technical contacts); the owner checks whether an imprint rule
   applies where they live.
1. **Freeze** (done 2026-12-19, in the release commit, owner decision 75): no new landing; the interface branch
   merged into the integration branch. Go through the **Before release** block of `RELEASE-NOTES.md`: confirm or
   change each line, then delete the block (the clean-history script refuses while it is there). README and the help
   page match the app (LAUNCH-PLAN §2 item 6).
2. **Gates on the release commit**, on a quiet machine: `npm ci && npm run check` (typecheck, unit tests, build, e2e
   on desktop and phone). Then, after it and never beside it (its 5 M load peaks at about 3.1 GB),
   `npm run e2e:perf` against `perf-budget.json`.
3. **Live readiness**: build twice from an empty `dist/` and compare `BUILD.txt`; `npm run preview` and
   `npm run verify-live` pass.
4. **Owner's review and go-ahead** (Friday about 12:00 UTC).
5. **Keep the history** (owner decision 73): one annotated tag on the release commit in the private repository,
   `git tag -a v1.0.0-private -m 'skadify 1.0.0, the full history' <release commit>`, then `git push origin
   v1.0.0-private`. Every preview and landing is its ancestor (the previews moved `main` on from dd9c7dd, so a tag
   there would miss most of the history). `origin` is the private `jesung/skadify-archive` (5c); never push it to
   `public`.
   - 5a. **No other pushes from here on.** Stop every other session working in this clone: its worktrees share
     `origin`, which steps 5b to 5d move.
   - 5b. **Rename the private repository** (done 2026-12-19, by the owner, ahead of the release) `jesung/skadify` to
     `skadify-archive`: `gh repo rename --repo jesung/skadify skadify-archive` (always with `--repo`: without it gh
     renames whatever repository the current remote names), or on GitHub, the repository's **Settings**, the
     **Repository Name** field, **Rename** (GitHub's "Renaming a repository", read 2026-12-18). It stays private, with
     every branch, tag and receipt.
   - 5c. **Re-point this clone before anything else** (done 2026-12-19 for the owner's working clone): `git remote
     set-url origin https://github.com/jesung/skadify-archive.git`, then `git remote -v` shows only the archive. The
     same in any other clone (another machine). Why first: GitHub's page says that if a new repository reuses the old
     name, "redirects to the renamed repository will no longer work". `origin` left as `jesung/skadify` would then
     name the new public repository, and the next push of a working branch would publish the private history.
   - 5d. **Create the new repository, empty**: `gh repo create jesung/skadify --public --description "<one line>"`.
     Pass no `--source`, `--push`, `--add-readme`, `--license` or `--gitignore`: `--push` pushes local commits
     (`gh repo create --help`, gh 2.108.0), and a README or licence would give the repository a first commit the clean
     one does not descend from. Then `git remote add public https://github.com/jesung/skadify.git`. The issues URL in
     `src/app/site.ts` and `tools/url-allowlist.txt` is unchanged: the new repository takes the name.
6. **Clean-history commit**: `tools/release-clean-history.sh <release commit> --public`. It makes a commit with no
   parent on the local branch `release/v1.0.0` whose tree is the release commit's minus exactly what decision 34
   leaves out: `docs/research/` and every file under `.mergereceipt/` except `.mergereceipt/config.json` (owner:
   "Leave out .mergereceipt and docs/research from the public repo", then "Ship config only"), listed from the
   release commit's own tree, so a file added there later is left out too. It checks the result before committing,
   prints both tree hashes and the excluded list, and refuses if the trees differ by anything else. The author and
   committer are `Jesung Park <5534099+jesung@users.noreply.github.com>` (owner: "Use noreply address") and the message
   is exactly `skadify 1.0.0`, a blank line, and `Built with mergereceipt: https://mergereceipt.com`. The owner reads
   the printed author and message before pushing: after step 7 they cannot change without a force push. It prints
   the push and tag commands, to the remote `public`, without running them. Without `--public` it refuses unless given `--author`, so
   git's configured identity never reaches a public commit. Since files are left out, check out the new commit
   (`git worktree add --detach ../skadify-release-tree release/v1.0.0`) and run step 2's gates there before pushing.
7. **Push `main`** to the new repository (owner's approval): `git push public release/v1.0.0:main`. A plain push:
   the repository is empty, so nothing is forced and the archive's `main` (the release commit, step 5) is left as it is.
8. **Tag**: the command step 6 printed,
   `GIT_COMMITTER_NAME=Jesung\ Park GIT_COMMITTER_EMAIL=5534099+jesung@users.noreply.github.com git tag -a v1.0.0 -m 'skadify 1.0.0' <the new commit>`,
   then `git push public v1.0.0`. An annotated tag records a tagger, taken from the committer identity: the variables
   keep the machine's own identity (from the environment or git config) off the published tag.
9. **Move Cloudflare's Git connection to the new repository**, then it builds and deploys `main`. From Cloudflare's
   Workers Builds docs, read 2026-12-18: "If you want to switch to a different repository for your Worker, you must
   first disable builds, then reconnect to select the new repository."
   - Before disconnecting, note the Worker's build settings as the dashboard shows them (the docs do not say whether
     a reconnect keeps them): build command `npm run build`, deploy command `npx wrangler deploy`, build variable
     `NODE_VERSION` `22`, production branch `main`, root directory the repository's root (this section's "How the
     site deploys").
   - If the Cloudflare Workers & Pages GitHub App was installed with **Only select repositories**, add the new
     repository to it at https://github.com/settings/installations (its **Configure**, **Repository access**).
   - **Workers & Pages**, the `skadify` Worker, **Settings**, **Builds**, **Disconnect**; then **Connect** and follow
     the prompts to the new `jesung/skadify`. The Worker's name must match `wrangler.jsonc`'s `name`, `skadify`, or
     the build fails.
   - Check the settings noted above; in **Settings**, **Build**, **Branch control**, uncheck **Enable Preview Builds**
     (the repository is public; only `main` builds).
   - The build log shows the new commit; the footer then reads `Version 1.0.0 (<first 7 of the new commit>)`.
   - Unverified, since the docs do not say: what the rename in 5b does to the old connection, and whether connecting
     starts a build. The live site stays up meanwhile ("previous deployments will continue to be hosted"). If no
     build starts or a screen differs from these names, stop and ask rather than try another path.
10. **verify-live on skadify.app**, against a build of the new commit made as above
    (`WORKERS_CI_COMMIT_SHA` set to it). Every line `ok`, or roll back.
    - 10a. **The CLA's repository setup**, on the new public repository (not the archive, which would keep it):
      create the `cla-signatures` branch and leave it unprotected, read the action's source at the pinned commit, make
      the CLA check required on the default branch, and sign once as a test (TODO L10).
11. **Release page**: a GitHub release for `v1.0.0` with `RELEASE-NOTES.md`'s 1.0.0 section, and `skadify-dist.zip`
    of the verified `dist/` for a local copy (DESIGN §12.5).
12. **Feedback**: the repository is public from step 5d. Check that the site's Feedback link opens the new
    repository's issue form.

This checklist is the 1.0.0 release's own. What every release since has after it, for each feature it brings, is the
next section: the feature goes out marked Beta, and the owner's check on the live site takes the mark off.

## After a release: verify live, then a patch bump

The standing process since 1.1.0 (owner, 2026-12-23; DESIGN §13's third rule). A new feature can only be tested for
real on the live site, so it goes out marked Beta, and losing the mark is a release step of its own:

1. A feature the owner has not yet verified on skadify.app lands with the **Beta** mark on what the user sees of it,
   and its lines in `RELEASE-NOTES.md` and on the help page say Beta. `TODO.md` holds one line per feature awaiting
   the owner's live check.
2. The owner **verifies the feature on skadify.app**, with real files, once its deploy is live (the footer's version
   line names the commit).
3. A small landing then **removes that feature's Beta mark** (the mark on screen, the help page's and the README's
   word) and **bumps the patch number** (1.1.0 → 1.1.1) in `package.json` and `package-lock.json` (both places), with
   one line under a new heading in `RELEASE-NOTES.md` and the feature's line struck from `TODO.md`. The item under the
   earlier heading keeps its "Beta.": it says what that version was, and the new heading's line says the feature is
   verified. Nothing else rides in that landing.
4. After its deploy the footer reads the new version: the mark is gone for visitors from that version on.

## Rollback

What was live before 1.0.0 is dd9c7dd. Two ways back, in order of preference:

1. **Cloudflare's own rollback**, which leaves git alone. Each deploy is a version of the `skadify` Worker, and a
   version carries its static assets. In the dashboard: the `skadify` Worker's Deployments, then roll back to the
   earlier deployment. Or, signed in to Cloudflare, `npx wrangler deployments list` to find it and
   `npx wrangler rollback <version-id> --message "<why>"` (both exist in the pinned Wrangler 4.174.0). The next push
   to `main` deploys again over it, so fix forward before pushing. Then run `verify-live` against a build of the
   commit rolled back to.
2. **Re-point `main`** (owner's force-push approval). Before the clean history this was re-pushing the previous
   `main` sha. After it, the previous release dd9c7dd is not an ancestor of `main`, and pushing dd9c7dd itself would
   publish the whole working history it carries. Instead, make a parentless commit of dd9c7dd's tree and push that:
   `tools/release-clean-history.sh dd9c7dd --public --branch rollback/pre-1.0.0 --message "skadify pre-1.0.0"`.
   `--public` leaves out the same files as 1.0.0 did, listed from dd9c7dd's own tree (checked 2026-12-18 in a scratch
   clone: 124 files under `.mergereceipt/` and `docs/research/`, `.mergereceipt/config.json` kept). dd9c7dd's
   `AGENTS.md` is the mergereceipt 0.10.2 text, so the rollback tree carries `config.json` beside older loop
   instructions, not the 1.1.0 text that "Ship config only" was answered with. Run step 2's gates on a checkout of the
   new commit, as in step 6 with
   `rollback/pre-1.0.0` for `release/v1.0.0`. Then
   `git push --force-with-lease=main:<the 1.0.0 commit> public rollback/pre-1.0.0:main` (to the public repository;
   the script prints it). Cloudflare then
   builds and deploys it. For releases after 1.0.0, whose commits descend from the 1.0.0 commit, a `git revert` on
   `main` rolls back without a force push.

## Settled (owner decision 34, 2026-12-18)

- **What the public tree leaves out**: `docs/research/` and everything under `.mergereceipt/` but `config.json`
  (`--public`, step 6). mergereceipt is published (PyPI 1.1.0, https://mergereceipt.com), so a cloner who installs it
  gets a working loop from `config.json` (checked: `mergereceipt status` runs in a checkout of the `--public` commit);
  `checks/` and `receipts/` are the private working history. Since 2026-12-23 work in the public repository does not commit them either (owner:
  "leave out the check records"): `mergereceipt land` stages them, they are unstaged before the commit
  (`git restore --staged .mergereceipt/checks .mergereceipt/receipts`) and kept outside the repository. They cannot be
  git-ignored: `land` stops when git refuses to add them. `docs/launch/`, `AGENTS.md`, `CLAUDE.md`, `TODO.md` and
  `.mergereceipt/config.json` stay. What now points at nothing in the public tree: DESIGN's citations of
  `docs/research/…`, and the source comments and notes that cite it (`src/app/copy/printadvice.ts`, `remember.ts`,
  `src/build/printOrient.ts`, `src/systems/skadis.ts`'s `lipT` and `coreHole` notes,
  `test/unit/placementFixtures.ts`), and TODO's print-log path (open question 1). No build or test reads either excluded
  path (the gates passed on a checkout of
  the `--public` commit, 2026-12-18).
- **Author and message**: `Jesung Park <5534099+jesung@users.noreply.github.com>`; `skadify 1.0.0`, a blank line,
  `Built with mergereceipt: https://mergereceipt.com` (an exception to DESIGN §13's no-tool-names rule for this one
  commit).
- **The domain**: skadify.app, the live site, deployed from `main`. DESIGN follows.
- **A new public repository** (owner decision 41, 2026-12-18: "we can rename to skadify-archive and create a new
  repo"; on keeping a private one, "We will be working in public after the launch"). Making `jesung/skadify` public
  would show every branch and tag, and GitHub keeps commits no branch holds fetchable by sha, so the working history
  stays in the renamed private `jesung/skadify-archive` and the new `jesung/skadify` starts at the clean commit
  (release checklist, steps 5b to 5d and 9).

## Open questions for the owner

1. **Where print logs go after 1.0.0.** Answered (owner decision 51): in the private `skadify-archive` only. DESIGN
   §12.4 step 0 and TODO (L5b's gate) record print results in `docs/research/print-log.md`; later releases descend
   from the 1.0.0 commit, so a log committed to the public repository would bring `docs/research/` back.
