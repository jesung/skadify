// The later steps' chunk (DESIGN §3.4): the cards of Use, Hooks, Download and after it (ui/GuidedLater.tsx), and the
// Fit and hand-placed Hooks drawers, load on demand. The built first load does not hold them, and the chunk is asked
// for once, on idle, before any model. The seat card waits for the chunk, which holds the scan for connectors the part
// already has, the wait's sentence and bar, and the card that shows and asks (§8.4): until the chunk has brought the
// scan's answer the wait card stays. (A late chunk's card is `test.fixme` below: the card that arrives late does not
// take the focus, TODO GF22.)
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { G_WORKING } from '../src/app/copy/guided.ts';
import { G_AFTER_HELP, G_USE_HELP } from '../src/app/copy/guidedLater.ts';
import { USE_QUESTION } from '../src/app/copy/use.ts';
import { binaryStl, binOnPlate, withOldHooks } from '../test/fixtures/gen.ts';
import { entryScript, evaluationOrder, resolveIn } from '../tools/dist-graph.ts';
import { askedCard, dropFile, dropTo, holdableWorker, openGuided, pickBoardCard, toDownload } from './helpers.ts';

const DIST = new URL('../dist/', import.meta.url);
const STEPS_CHUNK = /^\/assets\/steps-[\w-]+\.js$/;
/** The title of the card that asks and the wait's sentence (copy/oldMount.ts, whose imports need the build's constants). */
const FOUND_TITLE = 'Remove the old connectors first?';
const FOUND_CHECKING = 'Checking for connectors the part already has…';

test('the built first load holds none of the later steps', () => {
  const read = (file: string): string => readFileSync(new URL(file, DIST), 'utf8');
  const chunks = readdirSync(new URL('assets/', DIST)).filter((f) => /^steps-[\w-]+\.js$/.test(f));
  expect(chunks).toHaveLength(1);
  const steps = `assets/${chunks[0]}`;
  const html = read('index.html');
  const entry = entryScript(html);
  if ('problem' in entry) throw new Error(entry.problem);
  const first = evaluationOrder(resolveIn('index.html', entry.src), read);
  expect(first.length).toBeGreaterThan(1);
  expect(first).not.toContain(steps);
  // No hint in the page names it either: the app's `import()` is the only thing that asks for it.
  expect(html).not.toContain(chunks[0]);
  // The later cards' own words (Use's, the after card's, and the title of the card that asks about old connectors) are in the chunk's graph and in no file of the first load. Use's and the after card's sit in a module the
  // chunk shares with the help page (copy/guidedLater.ts), so in a file the chunk imports.
  const later = evaluationOrder(steps, read).filter((file) => !first.includes(file));
  expect(later).toContain(steps);
  for (const words of [G_USE_HELP, G_AFTER_HELP, FOUND_TITLE]) {
    expect(later.filter((file) => read(file).includes(words)), words).not.toEqual([]);
    expect(first.filter((file) => read(file).includes(words)), words).toEqual([]);
  }
});

test('the chunk is asked for once, before any model, by nothing but the app’s import', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (STEPS_CHUNK.test(new URL(request.url()).pathname)) asked.push(`${request.method()} ${request.resourceType()}`);
  });
  await openGuided(page);
  // The engine's start and the chunk's request are one idle task: with the engine up, the request has been made.
  expect(asked).toEqual(['GET script']);
  expect(await page.locator('link[rel~=modulepreload][href*="steps-"], link[rel~=preload], link[rel~=prefetch]').count()).toBe(0);
  await pickBoardCard(page);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  // On to the download card, drawn from the chunk (its title, Ready to print, is the build's).
  await toDownload(page);
  expect(asked).toEqual(['GET script']);
});

test('a late chunk: the wait card stays, plain, until the chunk has brought the scan’s answer; then the card that asks', async ({ page }) => {
  // The chunk's response is held: a slow connection, deterministically.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let requests = 0;
  await page.route((url) => STEPS_CHUNK.test(url.pathname), async (route) => {
    requests++;
    await held;
    await route.continue();
  });
  await openGuided(page);
  await pickBoardCard(page);
  await dropFile(page, 'hooked.stl', binaryStl(await withOldHooks()));
  // The example needs nothing of the chunk: it is drawn, and nothing is under way.
  await expect(page.getByTestId('viewer-canvas')).not.toHaveAttribute('data-example-triangles', '0', { timeout: 30_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  // Nothing has looked for old connectors yet, so no card can say what was found: the wait card stays, as it is in
  // the first load, with its spinner. The scan's clock, its sentence and its bar are the chunk's.
  const wait = page.getByTestId('g-wait');
  await expect(page.getByTestId('guided')).toHaveAttribute('data-screen', 'wait');
  await expect(wait.locator('#g-title')).toHaveText(G_WORKING);
  await expect(wait.locator('#g-title')).toBeFocused();
  await expect(wait.locator('.g-spinner')).toHaveCount(1);
  for (const id of ['g-scan', 'g-scan-bar', 'g-cancel', 'g-seat', 'g-seat-good', 'g-old-mount', 'g-found-keep']) await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  release();
  // The chunk asks for the scan, and its answer brings the card, with the focus on its title.
  await askedCard(page);
  const card = page.getByTestId('g-old-mount');
  await expect(card.locator('#g-title')).toHaveText(FOUND_TITLE);
  await expect(card.locator('.g-help')).toContainText('The side that goes on the board is easier to find without them.');
  await expect(card.locator('#g-title')).toBeFocused();
  await expect(page.getByTestId('g-old-mount-status')).toHaveText('This removes 4 pieces that stick out up to 10.6 mm.');
  await expect(page.getByTestId('g-seat')).toHaveCount(0);
  expect(requests).toBe(1);
});

test('a late chunk on a busy page: the card still says it is checking for old connectors', async ({ page }) => {
  // The scan's answer is held, and the page is kept busy for 400 ms from the moment it posts the scan: longer than the
  // 300 ms after which the wait card says it is checking. With a late chunk the scan is posted in the very commit that
  // first draws the wait's line, so the line must be listening for the scan's clock by then, not from a later effect.
  const worker = await holdableWorker(page);
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]): void {
      if ((args[0] as { op?: string } | null)?.op === 'analyze.existing') {
        Object.assign(window, { scanPosted: true });
        for (const until = performance.now() + 400; performance.now() < until; );
      }
      (post as (...a: unknown[]) => void).apply(this, args);
    } as typeof post;
  });
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route((url) => STEPS_CHUNK.test(url.pathname), async (route) => {
    await held;
    await route.continue();
  });
  await openGuided(page);
  await pickBoardCard(page);
  await dropFile(page, 'hooked.stl', binaryStl(await withOldHooks()));
  await expect(page.getByTestId('viewer-canvas')).not.toHaveAttribute('data-example-triangles', '0', { timeout: 30_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  const wait = page.getByTestId('g-wait');
  await expect(wait.locator('#g-title')).toHaveText(G_WORKING);
  await expect(page.getByTestId('g-scan')).toHaveCount(0);
  await worker.hold();
  release();
  await expect.poll(() => page.evaluate(() => (window as unknown as { scanPosted?: boolean }).scanPosted === true), { timeout: 30_000 }).toBe(true);
  // The sentence and its bar, on the wait card, which is still the card.
  await expect(wait.getByTestId('g-scan')).toHaveText(FOUND_CHECKING);
  await expect(wait.getByTestId('g-scan-bar')).toBeVisible();
  await expect(wait.locator('#g-title')).toHaveText(G_WORKING);
  await expect(page.getByTestId('guided')).toHaveAttribute('data-screen', 'wait');
  for (const id of ['g-seat', 'g-old-mount']) await expect(page.getByTestId(id), id).toHaveCount(0);
  await worker.release();
  await askedCard(page);
  await expect(page.getByTestId('g-old-mount').locator('#g-title')).toHaveText(FOUND_TITLE);
  await expect(page.getByTestId('g-found-keep')).toBeEnabled();
  await expect(page.getByTestId('g-scan')).toHaveCount(0);
});

// Fails on TODO GF22 at `/`: restore with its fix (test.fixme until then; GF1 L2). Since the seat card waits for the
// chunk (§8.4) the press below is no longer possible with the chunk held: GF22's state is reached from a later card
// only, and the test is rewritten for that card with its fix.
test.fixme('a late chunk: the working card, then the card with the focus on its title, and on to the download', async ({ page }) => {
  test.setTimeout(90_000);
  // The chunk's response is held: a slow connection, deterministically.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let requests = 0;
  await page.route((url) => STEPS_CHUNK.test(url.pathname), async (route) => {
    requests++;
    await held;
    await route.continue();
  });
  await openGuided(page);
  await pickBoardCard(page);
  // Board, the drop card and the seat card need nothing of the chunk.
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await page.getByTestId('g-seat-good').click();
  const waiting = page.getByTestId('g-wait');
  await expect(waiting).toBeVisible();
  await expect(waiting.locator('#g-title')).toHaveText(G_WORKING);
  await expect(waiting.locator('#g-title')).toBeFocused();
  await expect(page.getByTestId('g-use')).toHaveCount(0);
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  // The user scrolls and looks elsewhere meanwhile; the card's arrival is a new question: top of the page, focus on it.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  release();
  const use = page.getByTestId('g-use');
  await expect(use.locator('#g-title')).toHaveText(USE_QUESTION);
  await expect(waiting).toHaveCount(0);
  await expect(use.locator('#g-title')).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(use.locator('.g-answer')).toHaveCount(3);
  await expect(page.getByTestId('g-use-rarely')).toBeVisible();
  // The rest of the journey, as with a chunk that came in time.
  await toDownload(page);
  await expect(page.getByTestId('g-download').locator('#g-title')).toBeFocused();
  expect(requests).toBe(1);
});

test('a chunk that did not load: the card says to reload, and the first cards still work', async ({ page }) => {
  await page.route((url) => STEPS_CHUNK.test(url.pathname), (route) => route.abort('connectionfailed'));
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await page.getByTestId('g-seat-good').click();
  const card = page.getByTestId('guided');
  await expect(card).toContainText('Reload the page.', { timeout: 15_000 });
  await expect(card.locator('#g-title')).toBeFocused();
  await expect(card.locator('#g-title')).not.toHaveText(G_WORKING);
  await expect(page.getByTestId('g-reload')).toBeVisible();
  // An earlier card reopens and comes back as ever.
  await page.getByTestId('g-step-part').click();
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  await page.getByTestId('g-seat-good').click();
  await expect(card).toContainText('Reload the page.');
});
