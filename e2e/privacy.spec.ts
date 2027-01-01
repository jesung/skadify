// The privacy guarantee, tested against the deploy artefact: dist/ served by
// tools/serve-dist.mjs with its _headers applied, and once without them (Flow A'), where a
// worker's attempt would go out instead of being refused unseen (DESIGN §2.4). Flow C
// arrives with OCCT in L6.
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Page, type Request as PwRequest, type Worker } from '@playwright/test';
import { REMEMBER_OFF, SETTINGS_KEY } from '../src/app/settings.ts';
import { objFile, scaled, twoBodies, TWO_BODIES } from '../test/fixtures/gen.ts';
import { storageProblems } from '../test/storageAudit.ts';
import { cancelLargeLoad, dropFile, engineReady, holdableWorker, openGuided, viewerReady } from './helpers.ts';
import type { FlowA } from './flowA/context.ts';
import { inDrawer, seated } from './flowA/context.ts';
import { journey } from './flowA/journey.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Written by the webServers in playwright.config.ts; shared by every test of the run.
const ACCESS_LOG = fileURLToPath(new URL('../test-results/access.log', import.meta.url));
// The second server: the same dist/ without its _headers (a meta-only host).
const META_ONLY_URL = 'http://localhost:4174';
const META_ONLY_ACCESS_LOG = fileURLToPath(new URL('../test-results/access-meta-only.log', import.meta.url));

const PROBE_PATH = '/favicon.svg';
// Spelled out rather than imported from src/names.ts, so a misspelling there cannot pass unnoticed.
const RTC_GLOBALS = ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCSessionDescription', 'RTCIceCandidate'];
const SITE_RESOURCE_TYPES = new Set(['document', 'script', 'stylesheet', 'image', 'other']);
// Sec-Fetch-Dest of the loads a page makes; fetch, XHR and beacon send "empty".
const SITE_FETCH_DESTS = new Set(['document', 'script', 'style', 'worker', 'image']);

interface RequestEntry {
  url: string;
  method: string;
  resourceType: string;
  postData: string | null;
  /** Playwright's failure text once the request failed; "csp" means refused before sending. */
  failure: string | null;
}

interface PrivacyLog {
  requests: RequestEntry[];
  responses: Promise<{ url: string; headers: Record<string, string> | null }>[];
  webSockets: string[];
  serviceWorkers: string[];
  mainFrameUrls: string[];
}

interface InPageRecord {
  calls: { fetch: number; xhrOpen: number; sendBeacon: number; webSocket: number; eventSource: number };
  violations: { directive: string; blockedURI: string }[];
}
type Instrumented = { __privacy: InPageRecord };

/** Runs in the page before its own scripts: counts every call that could send data, and every CSP report. */
function instrumentPage(): void {
  const record: InPageRecord = {
    calls: { fetch: 0, xhrOpen: 0, sendBeacon: 0, webSocket: 0, eventSource: 0 },
    violations: [],
  };
  const { calls } = record;
  Object.defineProperty(window, '__privacy', { value: record });
  window.addEventListener('securitypolicyviolation', (event) => {
    record.violations.push({ directive: event.effectiveDirective, blockedURI: event.blockedURI });
  });
  const fetch0 = window.fetch;
  window.fetch = (...args) => {
    calls.fetch++;
    return fetch0.apply(window, args);
  };
  const open0 = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
    calls.xhrOpen++;
    Reflect.apply(open0, this, args);
  };
  const beacon0 = navigator.sendBeacon;
  navigator.sendBeacon = (...args) => {
    calls.sendBeacon++;
    return beacon0.apply(navigator, args);
  };
  const WebSocket0 = window.WebSocket;
  window.WebSocket = class extends WebSocket0 {
    constructor(...args: ConstructorParameters<typeof WebSocket0>) {
      calls.webSocket++;
      super(...args);
    }
  };
  const EventSource0 = window.EventSource;
  window.EventSource = class extends EventSource0 {
    constructor(...args: ConstructorParameters<typeof EventSource0>) {
      calls.eventSource++;
      super(...args);
    }
  };
}

const test = base.extend<{ privacy: PrivacyLog }>({
  privacy: async ({ context, page }, use) => {
    const log: PrivacyLog = { requests: [], responses: [], webSockets: [], serviceWorkers: [], mainFrameUrls: [] };
    const entries = new Map<PwRequest, RequestEntry>();
    // Context-level events include the requests of the page's workers.
    context.on('request', (request) => {
      const entry: RequestEntry = {
        url: request.url(),
        method: request.method(),
        resourceType: request.resourceType(),
        postData: request.postData(),
        failure: null,
      };
      entries.set(request, entry);
      log.requests.push(entry);
    });
    context.on('requestfailed', (request) => {
      const entry = entries.get(request);
      if (entry) entry.failure = request.failure()?.errorText ?? 'unknown';
    });
    context.on('response', (response) => {
      const url = response.url();
      log.responses.push(response.allHeaders().then((headers) => ({ url, headers }), () => ({ url, headers: null })));
    });
    context.on('serviceworker', (worker) => log.serviceWorkers.push(worker.url()));
    page.on('websocket', (socket) => log.webSockets.push(socket.url()));
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) log.mainFrameUrls.push(frame.url());
    });
    await page.addInitScript(instrumentPage);
    await use(log);
  },
});

/** The geometry worker, once the page has started it. */
function geometryWorker(page: Page): Worker {
  const worker = page.workers().find((w) => new URL(w.url()).pathname.startsWith('/assets/geom.worker-'));
  if (!worker) throw new Error(`no geometry worker among ${page.workers().map((w) => w.url()).join(', ')}`);
  return worker;
}

/**
 * Runs in the geometry worker once it is up: records the CSP reports it receives. A worker
 * attempt that its own CSP refuses appears in no request log and in no page report.
 */
function instrumentWorker(): void {
  const violations: string[] = [];
  Object.defineProperty(globalThis, '__violations', { value: violations });
  self.addEventListener('securitypolicyviolation', (event) => {
    violations.push(`${event.effectiveDirective} ${event.blockedURI}`);
  });
}

/** "/" plus every file the build recorded and every directory index: the only paths the site may request. */
function allowedPaths(): Set<string> {
  const lines = readFileSync(new URL('../dist/BUILD.txt', import.meta.url), 'utf8').trim().split('\n');
  const paths = lines.map((line) => line.slice(line.indexOf('  ') + 2));
  const indexes = paths.filter((p) => p.endsWith('/index.html')).map((p) => p.slice(0, -'index.html'.length));
  return new Set(['/', ...paths, ...indexes]);
}

/** A binary STL of one triangle with a vertex at x = 123.456: a URL that carried the model's coordinates would show it. */
// The secondary pages, visited in turn through the header's links: [link, path, title].
const PAGES = [
  ['nav-privacy', '/privacy/', 'Privacy'],
  ['nav-help', '/help/', 'Help'],
  ['nav-fit-test', '/fit-test/', 'Fit test'],
] as const;

const isHtmlOrJs = (url: string): boolean => {
  const { pathname } = new URL(url);
  return pathname.endsWith('/') || /\.(html|js)$/.test(pathname);
};

/** A request as Flow A lists it: method, resource type and path. */
const fmt = (r: RequestEntry): string => `${r.method} ${r.resourceType} ${new URL(r.url).pathname}`;

/** The page's in-page record: no CSP report, no call that could send data, no resource hint. */
async function expectPageQuiet(page: Page): Promise<void> {
  const { calls, violations } = await page.evaluate(() => (window as unknown as Instrumented).__privacy);
  expect(violations).toEqual([]);
  expect(calls).toEqual({ fetch: 0, xhrOpen: 0, sendBeacon: 0, webSocket: 0, eventSource: 0 });
  const hints = await page.evaluate(
    () => document.querySelectorAll('link[rel~=dns-prefetch],link[rel~=preconnect],link[rel~=prefetch]').length,
  );
  expect(hints).toBe(0);
}

/**
 * Flow A: load `/`, the guided flow every visitor gets; the journey through every card and the drawers they open
 * (e2e/flowA/journey.ts), cancel a large load and two hard cancels, visit the secondary pages, and the assertions that
 * hold on any host.
 */
async function normalUseSendsNothing(page: Page, privacy: PrivacyLog): Promise<void> {
  const answers = await holdableWorker(page);
  await page.goto('/');
  const origin = new URL(page.url()).origin;
  await engineReady(page);
  // The viewer chunk loads before the drops: a drop never requests it.
  await viewerReady(page);
  const worker = geometryWorker(page);
  await worker.evaluate(instrumentWorker);

  // The journey, card by card (e2e/flowA/): every user action before the cancels, each a store change, a worker round
  // trip or a blob download.
  // The paragraph about this device sits beside the board pictures from the start (owner decision 28), and points at
  // /privacy/.
  const line = page.getByTestId('g-board').getByTestId('device-note');
  await expect(line).toHaveAttribute('data-state', 'on');
  await expect(line).toContainText('Your file stays on this device and nothing is uploaded. Your choices will be remembered here.');
  await expect(line.getByTestId('remember-change')).toHaveAttribute('href', './privacy/#saved');

  const a: FlowA = { page, visit: 'skadis', system: 'skadis', requests: () => privacy.requests.length, memo: {}, marks: {} };
  await journey(a);
  const requestsBeforeDrop = a.marks.beforeDrop ?? 0;
  const canvas = page.getByTestId('viewer-canvas');

  // Read now: a hard cancel below, if a stalled machine made one, would terminate this worker.
  expect(await worker.evaluate(() => Reflect.get(globalThis, '__violations')), 'CSP reports in the worker').toEqual([]);

  // Cancel is a user action that may load a chunk (§13 rule 1). It lands while the worker parses,
  // which paces (§4.4): the cancel is soft and requests nothing. A hard one, on a stalled machine,
  // would terminate the worker, and its replacement would replay the session.
  await cancelLargeLoad(page);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'ready', { timeout: 10_000 });
  const view = page.getByTestId('viewer');
  await expect(view).toHaveAttribute('aria-label', '3D view of tiny.3mf: 30 × 60 × 5 mm, 24 triangles');
  // The session still holds tiny.3mf (a soft cancel leaves it; a hard one restores it by the replay), and the cancel
  // returns to where it was (owner decision 61): the hooks card, its layouts as they were, with no worker call. The
  // next drop is the first round trip after the cancel.
  await expect(page.getByTestId('g-hooks-good')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('g-stopped')).toHaveCount(0);
  await expect(page.getByTestId('status-text')).toHaveText('READY');

  // A part in inches with two bodies: its size question opens Model in the drawer with the units and the body list,
  // where `/` offers them. A body left out is a worker round trip (§13 rule 1).
  await dropFile(page, 'TWO_inches.obj', objFile(scaled(await twoBodies(), 1 / 25.4), TWO_BODIES));
  await inDrawer(page, 'model');
  await expect(page.getByTestId('unit-banner')).toBeVisible();
  await page.getByTestId('body-1').click();
  await expect(canvas).toHaveAttribute('data-model-excluded', '12');
  await expect(page.getByTestId('status-text')).toHaveText('READY');

  // A hard cancel (§4.4), made certain: with the worker's answers held, the cancelled unit change is still
  // unanswered when HARD_CANCEL_MS passes, so the client terminates the worker, spawns another, which requests
  // its script once and runs under that response's CSP, and replays the store's model into it. The new worker is
  // instrumented once it has started, as the first one is: a report raised while its script starts is not seen.
  const requestsBeforeHard = privacy.requests.length;
  await answers.hold();
  const respawned = page.waitForEvent('worker', { timeout: 5_000 });
  await page.getByTestId('model-units-inch').click();
  // Cancel by pointer: Model's drawer leaves the view its own part of the screen (on a phone a sheet under it, owner
  // decision 82), and the status strip with its Cancel is at the view's foot, clear of the drawer.
  await page.getByTestId('cancel').click();
  const spawned = await respawned;
  await spawned.evaluate(instrumentWorker);
  await answers.release();
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await expect(canvas).toHaveAttribute('data-model-excluded', '12');
  // The cancelled update left the model, and so its back face and its size question, as they were (§4.4: the replay
  // keeps main's state).
  await expect(page.locator('[data-testid="mount-step"]:not(.step-stale)')).toHaveCount(1);
  await expect(view).toHaveAttribute('aria-label', '3D view of TWO_inches.obj: 5.9 × 0.8 × 2.4 mm, 24 triangles');
  await expect(page.getByTestId('unit-banner')).toBeVisible();
  expect(privacy.requests.slice(requestsBeforeHard).map(fmt), 'requests of the hard cancel').toEqual([
    expect.stringMatching(/^GET script \/assets\/geom\.worker-[\w-]+\.js$/),
  ]);
  expect(new URL(spawned.url()).pathname).toMatch(/^\/assets\/geom\.worker-[\w-]+\.js$/);
  expect(
    await spawned.evaluate(() => Reflect.get(globalThis, '__violations')),
    'CSP reports in the new worker once instrumented',
  ).toEqual([]);
  // The unit change again, then a cancel inside the analysis that follows it (Side's search, a worker round trip that
  // produces no bytes, §13 rule 1). The update's answer is passed: it is the whole model from the new worker, body 1 left
  // out, which replaces the store's, so the replay gave it main's model; the upload count shows the view has drawn it.
  // The analysis's answer is held, so this cancel is hard too: the one request is the new worker's script.
  const requestsBeforeAgain = privacy.requests.length;
  const uploads = Number(await canvas.getAttribute('data-model-uploads'));
  await answers.hold();
  const respawnedAgain = page.waitForEvent('worker', { timeout: 5_000 });
  await page.getByTestId('model-units-inch').click();
  await expect.poll(answers.answers).toBe(1);
  await answers.pass();
  await expect(page.getByTestId('status-text')).toHaveText('WORKING: finding mount faces');
  await expect(view).toHaveAttribute('aria-label', '3D view of TWO_inches.obj: 150 × 20 × 60 mm, 24 triangles');
  await expect(canvas).toHaveAttribute('data-model-uploads', String(uploads + 1));
  await expect(canvas).toHaveAttribute('data-model-excluded', '12');
  // By keyboard again: the wait card's bar lies over the status strip, on any screen.
  await page.getByTestId('cancel').press('Enter');
  const spawnedAgain = await respawnedAgain;
  await spawnedAgain.evaluate(instrumentWorker);
  await answers.release();
  // The size is answered, so skadify took Model's answer; the search for the side stopped, and the card says so and
  // starts it again.
  await expect(page.getByTestId('g-stopped')).toBeVisible();
  await page.getByTestId('g-retry').click();
  await seated(page);
  expect(privacy.requests.slice(requestsBeforeAgain).map(fmt), 'requests of the analysis\'s hard cancel').toEqual([
    expect.stringMatching(/^GET script \/assets\/geom\.worker-[\w-]+\.js$/),
  ]);
  expect(new URL(spawnedAgain.url()).pathname).toMatch(/^\/assets\/geom\.worker-[\w-]+\.js$/);
  expect(
    await spawnedAgain.evaluate(() => Reflect.get(globalThis, '__violations')),
    'CSP reports in the second new worker once instrumented',
  ).toEqual([]);

  // No drop requests anything. Up to the hard cancel above, the one request allowed is a hard
  // cancel's re-request of the geometry worker's script (§2.4's lazily loaded chunk), which only a
  // stalled machine makes here; the step above requires exactly one.
  const after = privacy.requests.slice(requestsBeforeDrop, requestsBeforeHard).map(fmt);
  expect(
    after.filter((e) => !/^GET script \/assets\/geom\.worker-[\w-]+\.js$/.test(e)),
    'requests after the drop',
  ).toEqual([]);
  expect(after.length).toBeLessThanOrEqual(1);

  // The log is live: it saw the page, its worker, the viewer chunk, the later steps' chunk and the sample shapes load.
  expect(privacy.requests.map((r) => `${r.resourceType} ${new URL(r.url).pathname}`)).toEqual(
    expect.arrayContaining([
      'document /',
      expect.stringMatching(/^script \/assets\/geom\.worker-[\w-]+\.js$/),
      expect.stringMatching(/^script \/assets\/viewer-[\w-]+\.js$/),
      expect.stringMatching(/^script \/assets\/steps-[\w-]+\.js$/),
      expect.stringMatching(/^script \/assets\/sampleShapes-[\w-]+\.js$/),
    ]),
  );
  // The later steps' chunk (the cards from Use on, and the drawers' later panels) is one file, asked for once, and before
  // the first drop (on idle, with the engine's start).
  const stepsRequests = privacy.requests.map(fmt).flatMap((e, i) => (/^GET script \/assets\/steps-[\w-]+\.js$/.test(e) ? [i] : []));
  expect(stepsRequests).toHaveLength(1);
  expect(stepsRequests[0]).toBeLessThan(requestsBeforeDrop);
  // So are the sample shapes (app/sample.ts), asked for beside it, and again by the drop card for its pictures, which the
  // first request answers: a sample click makes no request.
  const shapesRequests = privacy.requests.map(fmt).flatMap((e, i) => (/^GET script \/assets\/sampleShapes-[\w-]+\.js$/.test(e) ? [i] : []));
  expect(shapesRequests).toHaveLength(1);
  expect(shapesRequests[0]).toBeLessThan(requestsBeforeDrop);

  // The app page, before it is left.
  await expectPageQuiet(page);

  // What the visit left in the browser (owner decision 2, app/settings.ts): at most the settings key, holding only
  // board, fit per board and use, and never the sentinel's name or its coordinate. Nothing else is stored.
  const kept = await page.evaluate(async () => ({
    local: Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k) ?? ''])),
    session: sessionStorage.length,
    cookie: document.cookie,
    databases: (await indexedDB.databases()).length,
  }));
  expect(storageProblems(kept.local, { fileNames: ['SENTINEL_cafe.stl'], dimensions: [123.456] })).toEqual([]);
  expect([kept.session, kept.cookie, kept.databases]).toEqual([0, '', 0]);
  // Only after that check: a saved board, changed today, for the privacy page's Forget below (same origin, so it sees
  // it).
  await page.evaluate((key) => {
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    localStorage.setItem(key, JSON.stringify({ board: 'skadis', changed: day }));
  }, SETTINGS_KEY);

  for (const [link, path, title] of PAGES) {
    await page.getByTestId(link).click();
    await expect(page).toHaveURL(origin + path);
    await expect(page.getByTestId('page-title')).toHaveText(title);
    await page.waitForLoadState('load');
    await expectPageQuiet(page);
    const rtcPresent = await page.evaluate((names) => names.filter((n) => Reflect.get(globalThis, n) !== undefined), RTC_GLOBALS);
    expect(rtcPresent, 'lockdown ran on this page').toEqual([]);
    if (path === '/privacy/') {
      // Forget empties the key; the Remember switch (owner decision 28) off keeps only the marker, which the storage
      // audit accepts, and on removes it. None of it asks anything of the network.
      const requestsBeforeForget = privacy.requests.length;
      const stored = (): Promise<string | null> => page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY);
      // The list of what is saved names the board thickness (L4c2a) and its "don't ask" (L4c2b).
      await expect(page.getByTestId('privacy-storage').locator('li')).toContainText([
        'the thickness you set for your Skadis board, if it is not 5 mm;',
        'whether you chose “Don’t ask me again on this device” for that thickness;',
      ]);
      const remember = page.getByTestId('privacy-remember');
      await expect(remember).toBeChecked();
      await page.getByTestId('privacy-forget').click();
      await expect(page.getByTestId('privacy-storage-state')).toHaveAttribute('data-state', 'forgotten');
      expect(await stored()).toBeNull();
      await expect(remember).toBeChecked();
      await remember.click();
      await expect(remember).not.toBeChecked();
      await expect(page.getByTestId('privacy-storage-state')).toHaveAttribute('data-state', 'off');
      expect(await stored()).toBe(REMEMBER_OFF);
      const offStorage = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k) ?? ''])));
      expect(storageProblems(offStorage, { fileNames: ['SENTINEL_cafe.stl'], dimensions: [123.456] })).toEqual([]);
      await remember.click();
      await expect(remember).toBeChecked();
      await expect(page.getByTestId('privacy-storage-state')).toHaveAttribute('data-state', 'none');
      expect(await stored()).toBeNull();
      expect(privacy.requests.slice(requestsBeforeForget).map(fmt), 'requests of Forget and the switch').toEqual([]);
      await expectPageQuiet(page);
    }
  }

  expect(privacy.requests.filter((r) => r.resourceType === 'document').map((r) => new URL(r.url).pathname)).toEqual([
    '/',
    '/privacy/',
    '/help/',
    '/fit-test/',
  ]);
  const allowed = allowedPaths();
  const requestProblems = privacy.requests.flatMap((r) => {
    const url = new URL(r.url);
    return [
      url.origin !== origin && 'another origin',
      r.method !== 'GET' && `method ${r.method}`,
      r.postData !== null && 'a request body',
      !allowed.has(url.pathname) && 'not a file of the build',
      url.search !== '' && 'a query string',
      !SITE_RESOURCE_TYPES.has(r.resourceType) && `resource type ${r.resourceType}`,
    ]
      .filter((problem) => problem !== false)
      .map((problem) => `${r.url}: ${problem}`);
  });
  expect(requestProblems).toEqual([]);

  expect(privacy.webSockets).toEqual([]);
  expect(privacy.serviceWorkers).toEqual([]);

  expect(privacy.mainFrameUrls.length).toBeGreaterThan(0);
  expect(privacy.mainFrameUrls.filter((url) => new URL(url).origin !== origin)).toEqual([]);

  const urls = [...privacy.requests.map((r) => r.url), ...privacy.mainFrameUrls];
  for (const sentinel of ['SENTINEL', 'cafe', '123.456']) {
    expect(urls.filter((url) => url.includes(sentinel)), sentinel).toEqual([]);
  }
}

/** Opens the privacy popover, runs the self-test and checks each row: [label, verdict, text]. */
async function expectSelfTest(page: Page, expected: ReadonlyArray<readonly [string, string, string]>): Promise<void> {
  await page.getByTestId('privacy-badge').click();
  await page.getByTestId('selftest-run').click();
  const rows = page.getByTestId('selftest-row');
  await expect(rows).toHaveCount(expected.length, { timeout: 15_000 });
  for (const [i, [label, verdict, text]] of expected.entries()) {
    const row = rows.nth(i);
    await expect(row.locator('span').first()).toHaveText(label);
    await expect(row).toHaveAttribute('data-verdict', verdict);
    await expect(row.locator('.selftest-result')).toHaveText(text);
  }
}

const BLOCKED = 'Blocked by the browser';
const PAGE_ROWS_BLOCKED = [
  ['Fetch', 'blocked', BLOCKED],
  ['XHR', 'blocked', BLOCKED],
  ['WebSocket', 'blocked', BLOCKED],
  ['Beacon', 'blocked', BLOCKED],
  ['WebRTC', 'switched-off', 'Switched off by this page'],
] as const;

test('Flow A: normal use sends nothing @phone', async ({ page, privacy }) => {
  test.setTimeout(60_000);
  await normalUseSendsNothing(page, privacy);

  const responses = (await Promise.all(privacy.responses)).filter((r) => isHtmlOrJs(r.url));
  expect(responses.map((r) => r.url).sort()).toEqual(
    privacy.requests.filter((r) => isHtmlOrJs(r.url)).map((r) => r.url).sort(),
  );
  const headerProblems = responses.flatMap(({ url, headers }) => {
    const csp = (headers?.['content-security-policy'] ?? '').split(';').map((directive) => directive.trim());
    return [
      !csp.includes("connect-src 'none'") && "no connect-src 'none'",
      !csp.includes("webrtc 'block'") && "no webrtc 'block'",
      headers?.['x-dns-prefetch-control'] !== 'off' && 'no X-DNS-Prefetch-Control: off',
    ]
      .filter((problem) => problem !== false)
      .map((problem) => `${url}: ${problem}`);
  });
  expect(headerProblems).toEqual([]);
});

// Under the header CSP a worker's refused attempt leaves no trace in a request log. On a host
// without _headers the worker has no CSP, so the same attempt goes out, and is seen here.
test.describe("Flow A': meta-only host", () => {
  test.use({ baseURL: META_ONLY_URL });

  test('normal use sends nothing, from the page or the worker', async ({ page, privacy }) => {
    test.setTimeout(60_000);
    // From here on; earlier lines include Playwright's own readiness check of the server.
    const logStart = statSync(META_ONLY_ACCESS_LOG).size;
    await normalUseSendsNothing(page, privacy);

    // Every request the server received meanwhile: only page loads of build files.
    const allowed = allowedPaths();
    const received = readFileSync(META_ONLY_ACCESS_LOG).subarray(logStart).toString('utf8').split('\n').filter(Boolean);
    expect(received).toContain('GET / document');
    expect(
      received.filter((line) => {
        const [method, path = '', dest = ''] = line.split(' ');
        return method !== 'GET' || !allowed.has(path) || !SITE_FETCH_DESTS.has(dest);
      }),
    ).toEqual([]);
  });

  test('the self-test shows the worker unprotected, also offline', async ({ page, context }) => {
    await openGuided(page);
    // Offline every attempt fails; only the browser's report may count as blocked.
    await context.setOffline(true);
    await expectSelfTest(page, [
      ...PAGE_ROWS_BLOCKED,
      [
        'Worker fetch',
        'not-blocked',
        'Not blocked: workers take the rule from the host’s response headers, and this host does not send them',
      ],
    ]);
  });
});

test('the remembered-choices line follows the privacy switch, in another tab and on coming back', async ({ page, context, privacy }) => {
  await openGuided(page);
  // The paragraph about this device, beside the board pictures (owner decision 28).
  const line = page.getByTestId('g-board').getByTestId('device-note');
  await expect(line).toHaveAttribute('data-state', 'on');
  const before = privacy.requests.length;

  // Another tab: its switch reaches this one through the storage event.
  const other = await context.newPage();
  await other.goto('/privacy/');
  const remember = other.getByTestId('privacy-remember');
  await remember.click();
  await expect(remember).not.toBeChecked();
  await expect(line).toHaveAttribute('data-state', 'off');
  await expect(line).toContainText('Your choices are not remembered.');
  await remember.click();
  await expect(remember).toBeChecked();
  await expect(line).toHaveAttribute('data-state', 'on');
  await expect(line).toContainText('Your choices will be remembered here.');
  await other.close();

  // The same tab: to /privacy/, switch off, and back (pageshow, or a fresh load without the back-forward cache).
  await page.goto('/privacy/');
  await page.getByTestId('privacy-remember').click();
  await expect(page.getByTestId('privacy-remember')).not.toBeChecked();
  await page.goBack();
  await expect(page.getByTestId('g-board').getByTestId('device-note')).toHaveAttribute('data-state', 'off');
  expect(
    privacy.requests.slice(before).filter((r) => r.method !== 'GET' || r.postData !== null).map(fmt),
    'the switch and the line send nothing',
  ).toEqual([]);
});

test('Flow B: the lock bites', async ({ page, privacy }) => {
  await openGuided(page);
  const requestsBeforeProbes = privacy.requests.length;

  // Each attempt in turn, with the CSP reports it caused. The report is the evidence where the
  // outcome alone proves nothing: a refused beacon may still return true, and a socket to a
  // host that cannot exist fails either way.
  const attempts = await page.evaluate(async (probePath) => {
    const { violations } = (window as unknown as Instrumented).__privacy;
    const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    const attempt = async (run: () => Promise<string> | string) => {
      const before = violations.length;
      let outcome: string;
      try {
        outcome = await Promise.race([run(), sleep(3000).then(() => 'no outcome within 3 s')]);
      } catch (error) {
        outcome = `threw ${error instanceof Error ? error.name : String(error)}`;
      }
      await sleep(100); // reports are delivered asynchronously
      return { outcome, directives: violations.slice(before).map((v) => v.directive) };
    };
    return {
      fetch: await attempt(() => fetch(probePath, { cache: 'no-store' }).then(() => 'resolved', () => 'rejected')),
      xhr: await attempt(
        () =>
          new Promise<string>((resolve) => {
            const xhr = new XMLHttpRequest();
            xhr.onload = () => resolve('loaded');
            xhr.onerror = () => resolve('error');
            xhr.open('GET', probePath);
            xhr.send();
          }),
      ),
      webSocket: await attempt(
        () =>
          new Promise<string>((resolve) => {
            const socket = new WebSocket('wss://example.invalid');
            socket.onopen = () => resolve('open');
            socket.onerror = () => resolve('error');
          }),
      ),
      beacon: await attempt(() => String(navigator.sendBeacon(probePath, 'probe'))),
      blobWorker: await attempt(
        () =>
          new Promise<string>((resolve) => {
            const url = URL.createObjectURL(new Blob(['postMessage("ran")'], { type: 'text/javascript' }));
            const worker = new Worker(url);
            worker.onmessage = () => resolve('ran');
            worker.onerror = () => resolve('error');
          }),
      ),
    };
  }, PROBE_PATH);
  expect(attempts.fetch.outcome).toBe('rejected');
  expect(attempts.fetch.directives).toContain('connect-src');
  expect(attempts.xhr.outcome).toBe('error');
  expect(attempts.xhr.directives).toContain('connect-src');
  expect(attempts.webSocket.outcome).not.toBe('open');
  expect(attempts.webSocket.directives).toContain('connect-src');
  expect(
    attempts.beacon.outcome === 'false' || attempts.beacon.directives.includes('connect-src'),
    `beacon ${JSON.stringify(attempts.beacon)}`,
  ).toBe(true);
  expect(attempts.blobWorker.outcome).not.toBe('ran');
  expect(attempts.blobWorker.directives).toContain('worker-src');

  const rtcInPage = await page.evaluate(
    (names) =>
      names.map((name) => {
        const before = typeof Reflect.get(globalThis, name);
        try {
          (globalThis as Record<string, unknown>)[name] = function replaced() {};
        } catch {
          // non-writable: assignment throws in strict code
        }
        try {
          Object.defineProperty(globalThis, name, { value: function replaced() {} });
        } catch {
          // non-configurable: redefinition throws
        }
        return `${name}: ${before}, after reassigning: ${typeof Reflect.get(globalThis, name)}`;
      }),
    RTC_GLOBALS,
  );
  expect(rtcInPage).toEqual(RTC_GLOBALS.map((name) => `${name}: undefined, after reassigning: undefined`));

  // The geometry worker runs under the real response headers of its own script, and reports
  // its own violations.
  const inWorker = await geometryWorker(page).evaluate(
    async ({ names, probePath }) => {
      const directives: string[] = [];
      self.addEventListener('securitypolicyviolation', (event) => directives.push(event.effectiveDirective));
      const outcome = await fetch(probePath, { cache: 'no-store' }).then(() => 'resolved', () => 'rejected');
      await new Promise((resolve) => setTimeout(resolve, 100)); // reports are delivered asynchronously
      return { outcome, directives, rtcPresent: names.filter((name) => Reflect.get(globalThis, name) !== undefined) };
    },
    { names: RTC_GLOBALS, probePath: PROBE_PATH },
  );
  expect(inWorker).toEqual({ outcome: 'rejected', directives: ['connect-src'], rtcPresent: [] });

  await expectSelfTest(page, [...PAGE_ROWS_BLOCKED, ['Worker fetch', 'blocked', BLOCKED]]);

  // Chromium lists a refused XHR as a request and then fails it with "csp" before anything is
  // sent; the other attempts never appear. Any other entry would be a request that went out.
  await expect
    .poll(() => privacy.requests.slice(requestsBeforeProbes).filter((r) => r.failure !== 'csp'))
    .toEqual([]);
  expect(privacy.webSockets).toEqual([]);

  // What reached the server. Fetch, XHR and beacon send Sec-Fetch-Dest "empty"; the icon load of
  // the same file sends "image". Other tests share the log, so only the probe signature counts.
  const received = readFileSync(ACCESS_LOG, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' '));
  expect(received).toContainEqual(['GET', '/', 'document']);
  const probesReceived = received.filter(
    ([, path = '', dest]) => new URL(path, 'http://localhost').pathname === PROBE_PATH && dest === 'empty',
  );
  expect(probesReceived).toEqual([]);
});

// Informational, never a failure (DESIGN §2.4): on a host that sends no _headers, does the
// worker still refuse to fetch? The answer is an annotation on the test.
test.describe('Flow D: meta-only host', () => {
  let server: ChildProcess | undefined;
  let port: number | undefined;
  let startFailure = '';

  test.beforeAll(async () => {
    try {
      const child = spawn(process.execPath, ['tools/serve-dist.mjs', '--no-headers', '--port', '0'], {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      server = child;
      let output = '';
      port = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no "listening on" line within 10 s: ${output}`)), 10_000);
        child.on('error', reject);
        child.on('exit', (code) => reject(new Error(`exited with code ${code}: ${output}`)));
        child.stderr.on('data', (chunk) => (output += String(chunk)));
        child.stdout.on('data', (chunk) => {
          output += String(chunk);
          const match = /listening on (\d+)/.exec(output);
          if (match) {
            clearTimeout(timer);
            resolve(Number(match[1]));
          }
        });
      });
    } catch (error) {
      startFailure = error instanceof Error ? error.message : String(error);
    }
  });

  test.afterAll(() => {
    server?.kill();
  });

  test('records whether the worker fetch is blocked without _headers', async ({ page }) => {
    test.setTimeout(60_000);
    const note = (description: string): void => {
      test.info().annotations.push({ type: 'flow-d', description });
    };
    if (port === undefined) {
      note(`not measured: serve-dist --no-headers did not start (${startFailure})`);
      return;
    }
    try {
      await page.goto(`http://localhost:${port}/`, { timeout: 10_000 });
      await engineReady(page, 20_000);
      const probe = geometryWorker(page).evaluate(async (probePath) => {
        try {
          await fetch(probePath, { cache: 'no-store' });
          return false;
        } catch {
          return true;
        }
      }, PROBE_PATH);
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('worker probe timed out')), 5_000));
      const blocked = await Promise.race([probe, timeout]);
      note(
        blocked
          ? 'meta CSP only: the in-worker fetch was blocked'
          : 'meta CSP only: the in-worker fetch was NOT blocked (a worker takes its CSP from its own response headers)',
      );
    } catch (error) {
      note(`not measured: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
});
