# Contributing to skadify

Problems, fit reports and ideas go to the repository's issues. That is the project's
contact route (a licence on other terms: [COMMERCIAL.md](COMMERCIAL.md)); there is no
e-mail address. Open an issue before a large change.

## Licence

- **In and out: AGPL-3.0-only.** skadify is published under the GNU Affero General
  Public License, version 3 only ([LICENSE](LICENSE)); what you contribute is published
  under it too.
- **The CLA is required.** Before a pull request can merge, each author of its commits
  agrees to [CLA.md](CLA.md). You keep your copyright; you give the copyright holder
  the right to license your contribution under the AGPL and under other terms, which is
  what lets the commercial licence of [COMMERCIAL.md](COMMERCIAL.md) exist.
- **How to sign.** Open the pull request. From launch, a workflow posts a comment; reply on the pull
  request with the sentence it quotes, "I have read the CLA Document and I hereby sign
  the CLA". Your GitHub user name is recorded in this repository, on the public
  `cla-signatures` branch. Once is enough.

## Work that is not yours

Contribute only what you wrote and may license. If part of a change comes from somewhere
else, say so in the pull request: where from, and under which licence.

- **Third-party connector and board designs contribute numbers only.** No meshes, CAD
  files, profiles traced from a model, or generator source. Give each dimension with its
  source (a link) and an evidence grade: (a) official, (b) generator source,
  (c) community-measured, (d) inference. A number you measured yourself is (c): say what
  you measured and with what. One line per number, in this form:
  `slot width: <value> mm; (c) measured with calipers on <how many> slots of my board, <lowest> to <highest> mm`.
- **Third-party code**: ask in an issue first. Only a permissive licence (MIT, BSD, ISC,
  Apache-2.0) can be considered, and a new runtime dependency is rarely accepted.

## What every change must keep

All processing happens in the browser. A change that adds a network request other than
loading the site's own static files, an analytics script, a remote font or any other
third-party asset is a defect and will not be merged. See [CLAUDE.md](CLAUDE.md) and
[docs/DESIGN.md](docs/DESIGN.md) section 2.

## Running the gates

Node 22.18 or later. `npm ci` installs the pinned dependencies;
`npx playwright install chromium` once for the end-to-end tests.

| Command | What it checks |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | unit tests (Vitest) |
| `npm run build` | production build to `dist/`, then the privacy rules and size budgets |
| `npm run e2e` | Playwright against the built `dist/`; run `npm run build` first |
| `npm run check` | all four, in that order |

A pull request passes `npm run check`. Anything touching privacy is checked with
`npm run build` and `npm run preview`, never with `npm run dev` ([README](README.md)).

## How work lands

The design is [docs/DESIGN.md](docs/DESIGN.md); the queue is [TODO.md](TODO.md). The
project's working loop is in [AGENTS.md](AGENTS.md). Its check records and receipts
(`.mergereceipt/checks/`, `.mergereceipt/receipts/`) are not committed here: they are left out of each commit
([docs/HOSTING.md](docs/HOSTING.md), Settled). A pull request follows
[the template](.github/pull_request_template.md).
