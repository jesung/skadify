# skadify

skadify is a browser tool for hanging 3D-printed parts on a wall board. You drop a 3D model;
skadify works out which way is up and the side that goes against the board, adds connectors
so the part hangs on your board, and gives you a file to print. Everything happens in your
browser: the site is static files with no backend. It is live at
[skadify.app](https://skadify.app).

## What it does

- **Boards**: IKEA SKÅDIS (Skadis-compatible hooks), and Multiboard and openGrid
  (Multiconnect-compatible slots, marked Beta).
- **Models**: STL, 3MF and OBJ, up to 5 million triangles, or one of three sample models to try. skadify
  repairs small mesh faults, checks that each body is a closed solid, and asks about the unit
  when the file does not say and the size looks wrong.
- **How it goes**: pick your board, then drop a file or try a sample. skadify picks the side
  and the way up, then where the hooks (or slots) go, and shows each on your part: "Looks
  good!" goes on, "No, this isn't right" lets you change it. On Skadis it asks once how you
  will use the part. Other layouts, and placing hooks by hand with Undo, are one click away.
- **Old connectors**: skadify notices the SKÅDIS-style connectors a part already has. When it
  is sure of them it asks whether to take them off first; when it is not, it says so where it
  shows how the part hangs. "Show what would come off" marks them in red, and nothing is
  removed until you press "Remove them"; then it adds its own. Or point at a surface
  yourself. The side they stood on then goes on the board, if new connectors fit there. Beta.
- **The download** is your part as it lies in your file, with its connectors, as 3MF or STL;
  your slicer decides how to print it. Fit (Snug, Normal or Loose) is not asked: "Hooks too
  tight or loose" ("Slots too tight or loose" on slot boards) on the download card opens it.
- **Fit test**: the `/fit-test/` page makes small lettered test pieces, so you can check the
  fit on your own printer and board before printing the whole part.

skadify makes no load or strength rating: check how your print holds before trusting it with
anything that matters.

The design is in [docs/DESIGN.md](docs/DESIGN.md); the work queue is in [TODO.md](TODO.md);
what changed in each release is in [RELEASE-NOTES.md](RELEASE-NOTES.md). What is planned
is in [ROADMAP.md](ROADMAP.md).

## Privacy

Your model is never uploaded. The site is static files with no backend, no analytics script,
no CDN, no web font and no third-party requests; the host counts requests and visitors from
its own logs ([docs/DESIGN.md §12.3](docs/DESIGN.md)).

Every page is served with the Content-Security-Policy `connect-src 'none'`, so the browser
blocks every connection the page or its workers try to open to send or fetch data (fetch, XHR,
WebSocket, EventSource, beacons). It does not stop the site's own scripts, styles and images
from loading, or a link you click from opening. WebRTC is blocked by the `webrtc 'block'`
directive where the browser supports it, and removed from the page and its workers in our
code everywhere. The geometry engine's WebAssembly ships inside the worker's own JavaScript
file, so it needs no request of its own.

Check it yourself:

- **DevTools**: open the Network panel, drop a file, and watch: nothing is sent.
- **Flight mode**: load the page, wait a few seconds for the geometry engine, go
  offline, and keep using it.
- **Self-test**: click the badge "Your model is never uploaded", then **Run self-test**.
  It tries fetch, XHR, WebSocket and a beacon from the page, checks that WebRTC is switched
  off, tries a fetch from the worker, and shows what the browser refused.

Workers take their policy from the response headers of their own script, so the full
guarantee needs a host that applies `dist/_headers` (Cloudflare, Netlify). What the policy
cannot protect against is listed on the site's privacy page (`/privacy/`) and in
[docs/DESIGN.md §2.3](docs/DESIGN.md).

## Requirements

Node 22.18 or later, and npm. The build's `tools/check-dist.mjs` imports a TypeScript module,
which Node runs without a flag from 22.18 on; on an earlier Node the build stops with
`ERR_UNKNOWN_FILE_EXTENSION`. The end-to-end tests use Playwright's Chromium (`@playwright/test`
1.63.0). On a fresh machine run `npx playwright install chromium` once; to use a
Chromium that is already installed, set `PW_CHROMIUM` to its executable.

## Run, build and test

| Command | What it does |
|---|---|
| `npm ci` | install the exact pinned dependencies |
| `npm run dev` | Vite dev server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | unit tests (Vitest, Node) |
| `npm run build` | production build to `dist/`, Help and Privacy rendered into their HTML (`tools/prerender.ts`), then `tools/check-dist.mjs` (privacy rules, size budgets of [docs/DESIGN.md §3.4](docs/DESIGN.md), `dist/BUILD.txt`) |
| `npm run e2e` | Playwright against `dist/` served with its `_headers` (run `npm run build` first) |
| `npm run e2e:perf` | the load-time and memory checks against `perf-budget.json`; run it alone, on a quiet machine |
| `npm run check` | typecheck, test, build, e2e in order: what a pull request must pass (the project's own landings add `npm run e2e:perf`) |
| `npm run preview` | serve `dist/` with its `_headers` on http://localhost:4173 |
| `npm run verify-live -- <url>` | check that a host serves exactly `dist/` with its headers (default http://localhost:4173); see [docs/HOSTING.md](docs/HOSTING.md) |

The dev server sends no Content-Security-Policy: hot reload needs a websocket, which
the policy forbids. Check anything privacy-related with `npm run build` and
`npm run preview`, never with `npm run dev`.

## Attributions

The Multiboard and openGrid support (Beta) makes a slot compatible with Multiconnect by
David D; its dimensions come from the Multiconnect generator by BlackjackDuck
(QuackWorks), numbers only, no code or files. skadify makes no Multiboard or openGrid
snaps or tiles and is not affiliated with Multiboard or openGrid (openGrid is by David D).
The Skadis connectors are compatible with IKEA SKÅDIS pegboards; skadify is not affiliated
with IKEA. The build writes the licences of the bundled libraries to
`dist/THIRD_PARTY_LICENSES.txt`.

## Licence and contributing

AGPL-3.0-only; see [LICENSE](LICENSE). You may use, change, share and host skadify under
its terms; whoever serves a copy offers its visitors that copy's source. Selling prints
made with it needs no permission. A licence on other terms is available on request; see
[COMMERCIAL.md](COMMERCIAL.md). The name and logo are not part of either licence.

Contributions are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) says how, and a pull
request needs the contributor agreement in [CLA.md](CLA.md). skadify carries no branding
beyond its name. Problems and contributions go through the repository's issues; the
app's Feedback button fills in a new issue with your settings, never your model. The author is at [jesungpark.com](https://jesungpark.com).

## How it is built

Built with mergereceipt: [mergereceipt.com](https://mergereceipt.com). In its loop one model
does the work and a different model checks it; a basic change may land unchecked, with its
reason on record ([AGENTS.md](AGENTS.md)). The research notes and the
development records (each change's checks and receipts) are not part of the public
repository; `.mergereceipt/config.json` is, and configures the same loop for anyone who
installs mergereceipt and has the agent commands it names.
