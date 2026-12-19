// The later steps' chunk (DESIGN §3.4): the cards of Use, Hooks, Download and after it (ui/GuidedLater.tsx), and the
// Fit and hand-placed Hooks drawers, load on demand. The built first load does not hold them, and the chunk is asked
// for once, on idle, before any model. (A late chunk's card is `test.fixme` below: the card
// that arrives late does not take the focus, TODO GF22.)
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { G_WORKING } from '../src/app/copy/guided.ts';
import { G_AFTER_HELP, G_USE_HELP } from '../src/app/copy/guidedLater.ts';
import { USE_QUESTION } from '../src/app/copy/use.ts';
import { binaryStl, binOnPlate } from '../test/fixtures/gen.ts';
import { entryScript, evaluationOrder, resolveIn } from '../tools/dist-graph.ts';
import { dropTo, openGuided, pickBoardCard, toDownload } from './helpers.ts';

const DIST = new URL('../dist/', import.meta.url);
const STEPS_CHUNK = /^\/assets\/steps-[\w-]+\.js$/;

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
  // The later cards' own words (Use's, and the after card's) are in the chunk's graph and in no file of the first load.
  // They sit in a module the chunk shares with the help page (copy/guidedLater.ts), so in a file the chunk imports.
  const later = evaluationOrder(steps, read).filter((file) => !first.includes(file));
  expect(later).toContain(steps);
  for (const words of [G_USE_HELP, G_AFTER_HELP]) {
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

// Fails on TODO GF22 at `/`: restore with its fix (test.fixme until then; GF1 L2).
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
