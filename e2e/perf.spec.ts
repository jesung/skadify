// Performance (DESIGN §11.4): big(n) loaded through the guided flow's file chooser (Choose a file, at `/`) of the deploy
// artefact in headless Chromium; stage times from the status strip, peak memory from the renderer process. A load ends at the first
// analysis label; the analysis that follows it runs from there to READY. Tagged @perf: `npm run e2e`
// skips it and `npm run e2e:perf` runs it, a gate since 2026-12-18 (L10), after `npm run e2e` and never beside it
// (`.mergereceipt/config.json`). It asserts only perf-budget.json's gate column
// and writes what it measured to test-results/perf.json. Nothing leaves the machine: the model is a local file.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { big, bigWithPegs } from '../test/fixtures/gen.ts';
import { askedCard, cardReady, inDrawer, openGuided, seated, viewerReady, workspace } from './helpers.ts';

/** perf-budget.json's gated rows; its `measured` and `recorded` values are written by hand from three runs. */
const BUDGET = JSON.parse(readFileSync(new URL('../perf-budget.json', import.meta.url), 'utf8')) as {
  rows: Record<'load1M' | 'analysis1M' | 'peak1M' | 'build1M', { target: number; gate: number }>;
};
/** The strip's labels of the analysis stages (§4.4), in the order they run; a load ends at the first one shown. */
const ANALYSIS = ['finding flat areas', 'finding openings', 'finding mount faces'];

/** From `stages`: the load (to the first analysis label) and the analysis (from there to READY), in ms. */
function split(stages: Record<string, number>): { load: number; analysis: number } {
  const first = Math.min(...ANALYSIS.map((label) => stages[label] ?? Infinity));
  expect(first, 'an analysis label after the load').toBeLessThan(Infinity);
  return { load: first, analysis: (stages.READY ?? Number.NaN) - first };
}
const RESULTS = new URL('../test-results/perf.json', import.meta.url);

/** Merges `entry` into test-results/perf.json under `name`. */
function record(name: string, entry: Record<string, unknown>): void {
  let all: Record<string, unknown> = {};
  try {
    all = JSON.parse(readFileSync(RESULTS, 'utf8')) as Record<string, unknown>;
  } catch {
    // first entry of this run
  }
  writeFileSync(RESULTS, JSON.stringify({ ...all, [name]: entry }, null, 2));
}

/** Peak memory is read from /proc: elsewhere the loads, stages and banner run, and the memory checks are skipped. */
const PROC = process.platform === 'linux';

/** VmHWM and VmRSS of a process, in bytes; null without /proc. */
function memoryOf(pid: number): { hwm: number; rss: number } | null {
  if (!PROC) return null;
  const status = readFileSync(`/proc/${pid}/status`, 'utf8');
  const kb = (key: string): number => Number(new RegExp(`${key}:\\s+(\\d+)`).exec(status)?.[1] ?? Number.NaN) * 1024;
  return { hwm: kb('VmHWM'), rss: kb('VmRSS') };
}

async function rendererPids(browser: Browser): Promise<number[]> {
  const cdp = await browser.newBrowserCDPSession();
  try {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    return processInfo.filter((p) => p.type === 'renderer').map((p) => p.id);
  } finally {
    await cdp.detach();
  }
}

type Opened = { page: Page; renderer: number; worker: Worker };

/**
 * A page of `context` with the app open, its worker, and the pid of the renderer that runs them: the one renderer
 * not in `before` (the pids read before the context was made), else the one with the largest VmHWM.
 */
async function openMeasured(browser: Browser, context: BrowserContext, before: Set<number>): Promise<Opened> {
  const page = await context.newPage();
  const spawned = page.waitForEvent('worker');
  await openGuided(page);
  await viewerReady(page);
  const worker = await spawned;
  const after = await rendererPids(browser);
  const fresh = after.filter((pid) => !before.has(pid));
  const peak = (pid: number): number => memoryOf(pid)?.hwm ?? 0;
  const renderer = fresh.length === 1 ? (fresh[0] ?? 0) : (after.sort((a, b) => peak(b) - peak(a))[0] ?? 0);
  expect(renderer, 'a renderer process').toBeGreaterThan(0);
  // The WASM heap, read where the engine's glue reads it: each WebAssembly.Memory whose buffer it asks for.
  await worker.evaluate(() => {
    const buffer = Object.getOwnPropertyDescriptor(WebAssembly.Memory.prototype, 'buffer')?.get;
    const seen = new Set<WebAssembly.Memory>();
    Object.defineProperty(globalThis, '__memories', { value: seen });
    Object.defineProperty(WebAssembly.Memory.prototype, 'buffer', {
      configurable: true,
      get(this: WebAssembly.Memory) {
        seen.add(this);
        return buffer?.call(this);
      },
    });
  });
  return { page, renderer, worker };
}

/** big(n) made `s` times as large: every corner's coordinates scaled in place, as a part drawn in another unit. */
async function bigScaled(n: number, s: number): Promise<Uint8Array> {
  const bytes = await big(n);
  const view = new DataView(bytes.buffer);
  for (let t = 0; t < n; t++) {
    for (let i = 0; i < 9; i++) {
      const at = 84 + 50 * t + 12 + 4 * i;
      view.setFloat32(at, view.getFloat32(at, true) * s, true);
    }
  }
  return bytes;
}

/** The file `withBig` writes: big(n) as `big-<n>.stl`, unless a test names another. */
type BigFile = { name: string; bytes: () => Promise<Uint8Array> };

/**
 * Runs `body` with big(n) written to the run's output directory and the app open in a context of its own. However
 * it ends, the context is closed and the file deleted (250 MB at 5 M). The run's output directory has a plain ASCII
 * path: Chromium's file chooser read nothing from a path through a test's own, whose name carries the title's "§".
 * `file`: another model of `n` triangles to write in its place (big(n) drawn in inches; a part with old connectors).
 */
async function withBig(browser: Browser, n: number, body: (path: string, opened: Opened) => Promise<void>, file: BigFile = { name: `big-${n}.stl`, bytes: () => big(n) }): Promise<void> {
  const path = join(test.info().project.outputDir, file.name);
  try {
    writeFileSync(path, await file.bytes());
    const before = new Set(await rendererPids(browser));
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      await body(path, await openMeasured(browser, context, before));
    } finally {
      await context.close();
    }
  } finally {
    rmSync(path, { force: true });
  }
}

const wasmHeap = (worker: Worker): Promise<number> =>
  worker.evaluate(() => Math.max(0, ...[...(Reflect.get(globalThis, '__memories') as Set<WebAssembly.Memory>)].map((m) => m.buffer.byteLength)));

/**
 * Runs `act` and resolves once the strip reads READY after it and the view has drawn the new mesh: ms from the
 * first change event after the call (the file chooser's, or a unit radio's) to each `WORKING: …` label first shown,
 * to READY and to `drawn`, the first frame whose upload count differs from the one before the act.
 */
async function timed(page: Page, act: () => Promise<void>): Promise<Record<string, number>> {
  await page.evaluate(() => {
    const marks: Record<string, number> = {};
    Reflect.set(window, '__marks', marks);
    const start = (): void => void (marks.start ??= performance.now());
    document.addEventListener('change', start, { capture: true, once: true });
    const text = document.querySelector('[data-testid="status-text"]');
    const canvas = document.querySelector('[data-testid="viewer-canvas"]');
    const uploads = canvas?.getAttribute('data-model-uploads');
    // Every label that reached the strip counts, also one shown and replaced within one batch of records (each
    // record's old text, and the removed nodes' text): read only as it stands at the callback, a label and READY in
    // one batch left READY unmarked and the poll waited out its 120 s. READY counts once a label was seen.
    let working = false;
    const mark = (label: string, now: number): void => {
      if (!label.startsWith('WORKING: ')) return;
      marks[label.slice('WORKING: '.length)] ??= now;
      working = true;
    };
    new MutationObserver((records) => {
      const now = performance.now();
      if (marks.start === undefined) return;
      for (const r of records) {
        if (r.type === 'characterData') mark(r.oldValue ?? '', now);
        else for (const n of r.removedNodes) mark(n.textContent ?? '', now);
      }
      const label = text?.textContent ?? '';
      mark(label, now);
      if (label === 'READY' && working) marks.READY ??= now;
    }).observe(text ?? document, { characterData: true, characterDataOldValue: true, childList: true, subtree: true });
    if (canvas) {
      new MutationObserver(() => {
        if (canvas.getAttribute('data-model-uploads') !== uploads) marks.drawn ??= performance.now();
      }).observe(canvas, { attributes: true });
    }
  });
  await act();
  const keys = (): Promise<string[]> => page.evaluate(() => Object.keys(Reflect.get(window, '__marks') as object));
  await expect.poll(keys, { timeout: 120_000 }).toEqual(expect.arrayContaining(['READY', 'drawn']));
  const marks = await page.evaluate(() => Reflect.get(window, '__marks') as Record<string, number>);
  const t0 = marks.start ?? Number.NaN;
  return Object.fromEntries(Object.entries(marks).filter(([k]) => k !== 'start').map(([k, v]) => [k, Math.round(v - t0)]));
}

/**
 * Looks good!, then the build of card 1 that follows the layouts, then Download (L5a2): ms from the first
 * 'joining connectors to the model' label to READY with the download card built (the build: build.apply), and from the
 * Download click to the download event (the encode: export.encode, the build kept), with the file's size. At `/` Use is
 * answered Not sure, for which skadify picks the engine's card 1 (autoLayout), and Fit and Print are skadify's.
 */
async function buildAndEncode(page: Page): Promise<{ build: number; encode: number; bytes: number }> {
  await page.evaluate(() => {
    const marks: Record<string, number> = {};
    Reflect.set(window, '__build', marks);
    const text = document.querySelector('[data-testid="status-text"]');
    // As in `timed`: a label replaced within one batch still counts, so the build's label is never missed.
    const mark = (label: string, now: number): void => {
      if (label.startsWith('WORKING: ')) marks[label.slice('WORKING: '.length)] ??= now;
    };
    new MutationObserver((records) => {
      const now = performance.now();
      for (const r of records) {
        if (r.type === 'characterData') mark(r.oldValue ?? '', now);
        else for (const n of r.removedNodes) mark(n.textContent ?? '', now);
      }
      const label = text?.textContent ?? '';
      mark(label, now);
      if (label === 'READY') marks.READY = now;
    }).observe(text ?? document, { characterData: true, characterDataOldValue: true, childList: true, subtree: true });
  });
  await cardReady(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-unsure').click();
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  // The build's summary titles the download card.
  await expect(page.getByTestId('g-download')).toContainText('Ready to print', { timeout: 60_000 });
  await cardReady(page, 'g-download-go');
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  const marks = await page.evaluate(() => Reflect.get(window, '__build') as Record<string, number>);
  const joined = marks['joining connectors to the model'] ?? Number.NaN;
  const t0 = Date.now();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByTestId('g-download-go').click()]);
  const encode = Date.now() - t0;
  expect(await download.failure()).toBeNull();
  const bytes = readFileSync(await download.path()).length;
  return { build: Math.round((marks.READY ?? Number.NaN) - joined), encode, bytes };
}

/**
 * Clicks `testId` and resolves once what `until` names holds in the page: ms from the click event to the first change
 * of the page after which it holds. For what no `change` event starts (`timed`) and the status strip may not show.
 * `preview`: the marking card's status line has its sentence of what comes off. `ready`: the strip reads READY after a
 * working label.
 */
async function clickTimed(page: Page, testId: string, until: 'preview' | 'ready'): Promise<number> {
  const elapsed = page.evaluate(
    ([id, until]) =>
      new Promise<number>((resolve) => {
        const text = (testId: string): string => document.querySelector(`[data-testid="${testId}"]`)?.textContent ?? '';
        let t0 = Number.NaN;
        let worked = false;
        document.querySelector(`[data-testid="${id}"]`)?.addEventListener('click', () => void (t0 = performance.now()), { capture: true, once: true });
        const observer = new MutationObserver(() => {
          if (Number.isNaN(t0)) return;
          const label = text('status-text');
          worked ||= label.startsWith('WORKING: ');
          if (until === 'preview' ? !text('g-old-mount-status').startsWith('This removes') : !(worked && label === 'READY')) return;
          observer.disconnect();
          resolve(Math.round(performance.now() - t0));
        });
        observer.observe(document.body, { attributes: true, characterData: true, childList: true, subtree: true });
      }),
    [testId, until] as const,
  );
  await page.getByTestId(testId).click();
  return elapsed;
}

/**
 * Runs `act` (a file chosen) and resolves once the card that follows the wait can be answered: the seat card with
 * "Looks good!" enabled, or, for a part on which the scan found connectors, the card that asks with "Remove them"
 * enabled (§8.4): that card comes whole, so the scan, the list of surfaces and the first cut's preview are all before
 * it. The clock starts at the first change of the page in which the part is shown as it hangs. The view has no mark of
 * that, so it is the first render in which the step shown is Hangs with the analysis ended: the wait card held for the
 * scan, told from any other wait by the scan's own line (`g-scan`, on the card before its sentence), or the card that
 * follows it, should no wait come first. It is the instant the seat card was first rendered before the wait held it
 * (R1b3). From there, ms to the change that draws the example connectors (`example`: `place.suggest` and
 * `build.preview`) and to the one that brings the card, its primary enabled (`card`, with which card). The scan goes
 * to the worker once the example is drawn, so what the wait holds after it is `card` less `example` (`alone`): the
 * scan alone for a part with nothing found, the scan, the list and the preview for one that is asked. None of them
 * sets `busy`, so the strip the other rows read never shows it.
 */
async function heldTimed(page: Page, act: () => Promise<void>): Promise<{ example: number; card: number; alone: number; screen: string }> {
  await page.evaluate(() => {
    const marks: { hangs?: number; example?: number; card?: number; screen?: string } = {};
    Reflect.set(window, '__held', marks);
    const at = (testId: string): Element | null => document.querySelector(`[data-testid="${testId}"]`);
    new MutationObserver(() => {
      const now = performance.now();
      const seat = at('g-seat');
      const asks = at('g-old-mount');
      if (!at('g-scan') && !seat && !asks) return;
      marks.hangs ??= now;
      if (marks.example === undefined && (at('viewer-canvas')?.getAttribute('data-example-triangles') ?? '0') !== '0') marks.example = now;
      const primary = asks ? at('g-old-mount-go') : seat ? at('g-seat-good') : null;
      if (marks.card !== undefined || (primary as HTMLButtonElement | null)?.disabled !== false) return;
      marks.card = now;
      marks.screen = at('guided')?.getAttribute('data-screen') ?? '';
    }).observe(document.body, { attributes: true, characterData: true, childList: true, subtree: true });
  });
  await act();
  type Marks = { hangs: number; example: number; card: number; screen: string };
  const marks = (): Promise<Partial<Marks>> => page.evaluate(() => Reflect.get(window, '__held') as Partial<Marks>);
  await expect.poll(async () => Object.keys(await marks()), { timeout: 120_000 }).toEqual(expect.arrayContaining(['hangs', 'example', 'card']));
  const { hangs, example, card, screen } = (await marks()) as Marks;
  return { example: Math.round(example - hangs), card: Math.round(card - hangs), alone: Math.round(card - example), screen };
}

/** Chooses `path` through the drop card's Choose a file, the path a user's file takes. */
async function choose(page: Page, path: string): Promise<void> {
  // The drop card comes after the board pictures (B1): on a first visit Board is answered first, by a picture's click.
  if (await page.getByTestId('g-board').isVisible()) {
    await page.getByTestId('g-board-skadis').click();
  }
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('g-choose').click();
  await (await chooser).setFiles(path);
}

test.describe('performance @perf', () => {
  test.beforeEach(() => {
    if (!PROC) test.info().annotations.push({ type: 'skipped', description: 'peak memory is read from /proc' });
  });

  // No unit is applied: at `/` the units are offered only where Model asks something (the size question or a notice, in
  // its drawer), and this part asks nothing. perf-budget.json's recorded setUnit1M is measured on a part that asks, below.
  test('loads and analyses big(1_000_000) within the gates of §11.4, builds card 1 and downloads it', async ({ browser }) => {
    test.setTimeout(120_000);
    await withBig(browser, 1_000_000, async (path, { page, renderer, worker }) => {
      const stages = await timed(page, () => choose(page, path));
      const { load: loaded, analysis } = split(stages);
      // Model's table (its panel, which shows only as a drawer at `/`) and Side's: solid, every triangle, the back found.
      await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
      await expect(page.getByTestId('model-triangles')).toHaveText('1,000,000');
      await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
      const load = memoryOf(renderer);
      // The page holds the file: a smaller peak is another process's.
      if (load) expect(load.hwm).toBeGreaterThan(50_000_084);
      const heap = await wasmHeap(worker);
      expect(heap, 'the WASM heap, seen').toBeGreaterThan(0);

      // Nothing to ask of a solid part of a plausible size: skadify answers Model and Side, and the seat card asks.
      await expect(workspace(page)).not.toHaveAttribute('data-drawer');
      await expect(page.getByTestId('viewer')).toHaveAttribute('aria-label', '3D view of big-1000000.stl: 120 × 64 × 120 mm, 1,000,000 triangles');
      const built = await buildAndEncode(page);
      record('build1M', built);
      record('load1M', {
        stages,
        load: loaded,
        analysis,
        rendererHwm: load?.hwm ?? null,
        rendererRss: load?.rss ?? null,
        wasmHeap: heap,
      });
      expect(loaded, 'drop → first analysis label, ms').toBeLessThanOrEqual(BUDGET.rows.load1M.gate);
      expect(analysis, 'first analysis label → READY, ms').toBeLessThanOrEqual(BUDGET.rows.analysis1M.gate);
      if (load) expect(load.hwm, 'renderer peak, bytes').toBeLessThanOrEqual(BUDGET.rows.peak1M.gate);
      expect(built.build + built.encode, 'build of card 1 + encode of its 3MF, ms').toBeLessThanOrEqual(BUDGET.rows.build1M.gate);
    });
  });

  // perf-budget.json's recorded setUnit1M (not gated): at `/` a unit is applied where Model asks, so the part is big(1 M)
  // drawn in inches (4.7 mm long read in mm, smaller than a hole): its size question opens Model in the drawer, and the
  // inch is clicked there and timed to READY, the analysis of the part at its new size included. Only the inch: once it
  // is applied nothing is in question, skadify answers Model and the drawer goes, and `/` offers the units of a part that
  // asks nothing nowhere, so the old run's mm click back has no way in.
  test('applies a unit to big(1_000_000) drawn in inches: the inch, from the size question, to READY', async ({ browser }) => {
    test.setTimeout(120_000);
    await withBig(
      browser,
      1_000_000,
      async (path, { page, renderer }) => {
        await timed(page, () => choose(page, path));
        await inDrawer(page, 'model');
        await expect(page.getByTestId('unit-banner')).toBeVisible();
        await expect(page.getByTestId('model-size')).toHaveText('4.7 × 2.5 × 4.7 mm');
        await expect(page.getByTestId('model-units-mm')).toBeChecked();
        const inch = await timed(page, () => page.getByTestId('model-units-inch').click());
        await expect(page.getByTestId('viewer')).toHaveAttribute('aria-label', '3D view of big-1000000-inches.stl: 120 × 64 × 120 mm, 1,000,000 triangles');
        // Nothing left to ask: skadify answers Model, and the seat card asks for the side it found.
        await expect(workspace(page)).not.toHaveAttribute('data-drawer');
        await seated(page);
        await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
        record('setUnit1M', { inch, afterUnitHwm: memoryOf(renderer)?.hwm ?? null });
      },
      // big(n) drawn in inches, 25.4 times smaller.
      { name: 'big-1000000-inches.stl', bytes: () => bigScaled(1_000_000, 1 / 25.4) },
    );
  });

  // perf-budget.json's recorded removal1M (not gated; R1a2): a part of 1 M triangles with old connectors on its back.
  // The scan finds them, so the card that asks comes after the wait, with the red already on the part (R1h2). "Keep
  // them" there, then the seat card's button, "Remove connectors the part already has", opens the marking card on the
  // found surface: the card's list and previews take no `busy`, so the strip the other rows read never shows them, and
  // the first preview is timed on the card's own status line, from that click (the same list and cut the wait has
  // already paid for once, asked again on the card). "Remove them" is timed on the strip, to READY, the analysis of
  // the cleaned part included. What the row shows is what DESIGN §8.2's rule costs: nothing of the card is aborted, so
  // a call left in flight runs this long before the worker takes the next.
  test('removes the old connectors of bigWithPegs(1_000_000): Keep them, the seat card’s button to the first preview, then Remove them to READY', async ({ browser }) => {
    test.setTimeout(180_000);
    await withBig(
      browser,
      1_000_000,
      async (path, { page, renderer, worker }) => {
        await timed(page, () => choose(page, path));
        await expect(page.getByTestId('viewer')).toHaveAttribute('aria-label', '3D view of pegs-1000000.stl: 120 × 74 × 120 mm, 1,000,000 triangles');
        await askedCard(page, 120_000);
        const line = page.getByTestId('g-old-mount-status');
        await expect(line).toHaveText('This removes 4 pieces that stick out up to 10 mm.');
        await page.getByTestId('g-found-keep').click();
        await seated(page);
        await cardReady(page, 'g-old-mount-link');
        const preview = await clickTimed(page, 'g-old-mount-link', 'preview');
        // The hooked back is the found surface: the row times the cut that the removal then makes.
        await expect(line).toHaveText('This removes 4 pieces that stick out up to 10 mm.');
        await expect(page.getByTestId('g-found-keep')).toHaveCount(0);
        const remove = await clickTimed(page, 'g-old-mount-go', 'ready');
        await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
        await seated(page);
        await expect(page.getByTestId('viewer-canvas')).not.toHaveAttribute('data-model-triangles', '1000000');
        record('removal1M', { preview, remove, rendererHwm: memoryOf(renderer)?.hwm ?? null, wasmHeap: await wasmHeap(worker) });
      },
      { name: 'pegs-1000000.stl', bytes: () => bigWithPegs(1_000_000) },
    );
  });

  // perf-budget.json's recorded detect1M (not gated; R1b2): what the wait holds between the part shown as it hangs and
  // the card that follows it, on §11.4's part, which has no connectors and gets the seat card after the scan alone
  // (§8.1), and on one that has four and gets the card that asks after the scan, the list of surfaces and the first
  // cut's preview (R1h2).
  test('scans big(1_000_000) and bigWithPegs(1_000_000) for old connectors: the part as it hangs to its example, and to the card that follows the wait', async ({ browser }) => {
    test.setTimeout(240_000);
    let plain: Awaited<ReturnType<typeof heldTimed>> | null = null;
    await withBig(browser, 1_000_000, async (path, { page }) => {
      plain = await heldTimed(page, () => choose(page, path));
      expect(plain.screen).toBe('seat');
      await expect(page.getByTestId('g-old-mount')).toHaveCount(0);
      await seated(page);
    });
    await withBig(
      browser,
      1_000_000,
      async (path, { page, renderer, worker }) => {
        const pegs = await heldTimed(page, () => choose(page, path));
        expect(pegs.screen).toBe('old-mount');
        await askedCard(page);
        await expect(page.getByTestId('g-old-mount').locator('#g-title')).toHaveText('Remove the old connectors first?');
        await expect(page.getByTestId('g-old-mount-status')).toHaveText('This removes 4 pieces that stick out up to 10 mm.');
        record('detect1M', {
          big: plain,
          pegs,
          rendererHwm: memoryOf(renderer)?.hwm ?? null,
          wasmHeap: await wasmHeap(worker),
        });
      },
      { name: 'pegs-1000000.stl', bytes: () => bigWithPegs(1_000_000) },
    );
  });

  test('loads big(5_000_000) as one solid body, drawn by its proxy', async ({ browser }) => {
    test.setTimeout(180_000);
    await withBig(browser, 5_000_000, async (path, { page, renderer, worker }) => {
      const stages = await timed(page, () => choose(page, path));
      // The simplified view is a notice: Model asks in the drawer, its table and the banner there.
      await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
      await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
      await expect(page.getByTestId('model-triangles')).toHaveText('5,000,000');
      await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-model-triangles', '638184');
      const banner = page.getByTestId('proxy-banner');
      await expect(banner).toHaveRole('status');
      await expect(page.getByTestId('proxy-banner-message')).toHaveText(
        'Large model: the view shows a simplified copy of 638,184 triangles; the model has 5,000,000.',
      );
      await expect(page.getByTestId('proxy-banner-action')).toHaveText('Measurements and connectors use every triangle.');
      const load = memoryOf(renderer);
      if (load) expect(load.hwm).toBeGreaterThan(250_000_084);
      record('load5M', { stages, ...split(stages), rendererHwm: load?.hwm ?? null, rendererRss: load?.rss ?? null, wasmHeap: await wasmHeap(worker) });
      // Focus passes to the unit before the banner goes (§9.8); with nothing left to ask, skadify answers Model, the
      // drawer goes and the focus moves on to the seat card's title, not to the page.
      await page.getByTestId('model-units-mm').evaluate((unit) => unit.addEventListener('focus', () => Reflect.set(window, '__unitFocused', true), { once: true }));
      await page.getByTestId('proxy-banner-dismiss').click();
      await expect(banner).toHaveCount(0);
      expect(await page.evaluate(() => Reflect.get(window, '__unitFocused'))).toBe(true);
      await expect(workspace(page)).not.toHaveAttribute('data-drawer');
      await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
    });
  });
});
