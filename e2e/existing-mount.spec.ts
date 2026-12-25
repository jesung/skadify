// Removing the connectors a part already has (DESIGN §8.1 to §8.4, §11.3): the seat card's line about the ones skadify
// found and its link, the link on the seat card's detour, the marking card with its list, its click on the part and its
// red preview, "Remove them", what is said afterwards and "Put them back"; the side the connectors were cut off as the
// seat afterwards (§6.6), and the card that asks for another side, with the line, both links and its click (§8.4). At
// `/`, the one page visitors get.
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { NO_PACE } from '../src/geom/pace.ts';
import { LIMITS } from '../src/io/limits.ts';
import { parse3mf } from '../src/io/threemf/read.ts';
import { bigWithPegs, binaryStl, boundsOf, hooksNoSeat, hooksOnSmallSide, hooksOnThinSide, objFile, scaled, slab, solidOf, withOldHooks, withOldHooksAndOpen, withOldHooksLip, withStackedTabs, withThirdPartyPegs } from '../test/fixtures/gen.ts';
import { answerUse, built, cardReady, dropFile, dropTo, found, holdableWorker, inDrawer, looksGood, markOnPart, oldMountReady, openGuided, openHandPlacement, openOldMount, pickBoardCard, seated, showFound, toDownload, viewerReady } from './helpers.ts';

type File = { name: string; bytes: Uint8Array };
const hooked = async (): Promise<File> => ({ name: 'hooked.stl', bytes: binaryStl(await withOldHooks()) });

const canvasOf = (page: Page): Locator => page.getByTestId('viewer-canvas');
const status = (page: Page): Locator => page.getByTestId('g-old-mount-status');
const chip = (page: Page, id: number | 'picked'): Locator => page.getByTestId(`g-old-mount-row-${id}`);
const go = (page: Page): Locator => page.getByTestId('g-old-mount-go');
/** What the view draws of the step under the card: each is 0 while the card is open. */
const UNDER = ['data-filled', 'data-arrow', 'data-board', 'data-side-outlines', 'data-hover-tint', 'data-example-triangles', 'data-connector-triangles'];

const SURE = 'skadify found connectors this part already has.';
const MAYBE = 'This part may already have connectors.';
const STILL = 'This part may still have connectors.';
const CHECKING = 'Checking for connectors the part already has…';
const LINK = 'Show what would come off';
/** A find as its element says it: the sentence, a space, and the Beta mark, which is announced with it. */
const withBeta = (sentence: string): string => `${sentence} Beta`;
const note = (page: Page): Locator => page.getByTestId('g-found');
/** The sentence's own element: a live region when the card was drawn before the scan ended. */
const said = (page: Page): Locator => note(page).locator('> span').first();
const show = (page: Page): Locator => page.getByTestId('g-found-show');
const focusOf = (page: Page): Promise<string> => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.id ?? document.activeElement?.tagName ?? 'none');
/** How many scans for a part's own connectors the page has sent its worker (`analyze.mounts`; counted in the page). */
const scans = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { scansAsked: number }).scansAsked);

type Held = Awaited<ReturnType<typeof holdableWorker>>;
let worker: Held;
// The page counts the worker's answers: `markOnPart` reads a click only once its ray has answered. It also counts the
// scans it asks for, where they are posted; nothing leaves the page.
test.beforeEach(async ({ page }) => {
  worker = await holdableWorker(page);
  await page.addInitScript(() => {
    Object.assign(window, { scansAsked: 0 });
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]): void {
      if ((args[0] as { op?: string } | null)?.op === 'analyze.mounts') (window as unknown as { scansAsked: number }).scansAsked++;
      (post as (...a: unknown[]) => void).apply(this, args);
    } as typeof post;
  });
});

/** `/` with Skadis picked and `file` dropped: the seat card, ready. */
async function dropped(page: Page, file: File): Promise<void> {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, file);
}

/**
 * `file` dropped with the worker's answers held, and passed one by one until the seat card's example is drawn: the scan
 * is then with the worker, its answer held until `worker.release()`.
 */
async function droppedToHeldScan(page: Page, file: File): Promise<void> {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await worker.hold();
  await dropFile(page, file.name, file.bytes);
  const canvas = canvasOf(page);
  for (let passed = 0; ; passed++) {
    if (passed > 40) throw new Error('the seat card’s example was never drawn');
    await expect.poll(worker.answers, { intervals: [20, 50, 100], timeout: 30_000 }).toBeGreaterThan(0);
    // What the last answer changed is drawn, and what it led to is posted, a frame later.
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
    if ((await canvas.getAttribute('data-example-triangles')) !== '0' && (await scans(page)) > 0) break;
    await worker.pass();
  }
  expect(await scans(page)).toBe(1);
}

/** "Remove them", and the seat card back with its line about the removal. */
async function removed(page: Page): Promise<void> {
  await expect(go(page)).toBeEnabled();
  await go(page).click();
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  await seated(page);
}

/** The downloaded 3MF, read back: its solid, its box and its objects' names. */
async function downloaded(page: Page) {
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  expect(await saved.failure()).toBeNull();
  const read = await parse3mf(new Uint8Array(readFileSync(await saved.path())), LIMITS, NO_PACE);
  return { solid: await solidOf(read.mesh), box: boundsOf(read.mesh), names: read.bodies.map((b) => b.name) };
}

/** The same journey on the plain slab, on a fresh page load: what a part with its old connectors removed must equal. */
async function slabJourney(page: Page) {
  await dropped(page, { name: 'slab.stl', bytes: binaryStl(await slab()) });
  await toDownload(page);
  return downloaded(page);
}

/** `got` is the slab's own download: one solid, its volume within 0.5 % and its box within 0.01 mm. */
function expectAsSlab(got: Awaited<ReturnType<typeof downloaded>>, plain: Awaited<ReturnType<typeof downloaded>>): void {
  expect(got.solid).toMatchObject({ status: 'NoError', components: 1 });
  expect(Math.abs(got.solid.volume / plain.solid.volume - 1)).toBeLessThan(0.005);
  for (const corner of ['min', 'max'] as const) for (const k of [0, 1, 2]) expect(Math.abs((got.box[corner][k] ?? NaN) - (plain.box[corner][k] ?? NaN)), `${corner} ${k}`).toBeLessThan(0.01);
}

test('one press shows it, one press removes it; the download says it', async ({ page }) => {
  test.setTimeout(90_000);
  await dropped(page, await hooked());
  await openOldMount(page);
  await expect(page.getByTestId('guided')).toHaveAttribute('data-screen', 'old-mount');
  const card = page.getByTestId('g-old-mount');
  await expect(card.locator('#g-title')).toHaveText('Which surface has the old connectors?');
  await expect(card.locator('.g-help')).toHaveText('Click the flat surface they stand on, or pick one from the list.');
  await expect(card.locator('.g-beta')).toHaveText('Beta');
  await expect(card.getByTestId('g-key')).toHaveText('Comes off');
  await expect(page.getByTestId('g-old-mount-list')).toHaveAccessibleName('Surfaces with something sticking out');
  await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'true');
  await expect(chip(page, 0)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText('This removes 4 pieces that stick out up to 10.6 mm.');
  // What would come off is drawn, and nothing of the step underneath.
  const canvas = canvasOf(page);
  expect(Number(await canvas.getAttribute('data-removal-triangles'))).toBeGreaterThan(0);
  for (const hook of UNDER) await expect(canvas, hook).toHaveAttribute(hook, '0');
  await expect(go(page)).toHaveText('Remove them');

  await removed(page);
  await expect(page.getByTestId('g-removed')).toContainText('skadify removed the old connectors.');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  await toDownload(page);
  // Said with the file that lacks them (owner decision 20), beside what the card says of every part.
  await expect(page.getByTestId('g-download-removed')).toHaveText('skadify removed the old connectors from this part.');
  await expect(page.getByTestId('g-download')).toContainText('The part lies as it does in your file.');
  const got = await downloaded(page);
  expect(got.names).toHaveLength(1);
  expect(got.names[0]).toMatch(/ · old connectors removed$/);

  const plain = await slabJourney(page);
  await expect(page.getByTestId('g-download-removed')).toHaveCount(0);
  expectAsSlab(got, plain);
});

test('by keyboard alone', async ({ page }) => {
  test.setTimeout(90_000);
  await dropped(page, { name: 'lip.stl', bytes: binaryStl(await withOldHooksLip()) });
  const canvas = canvasOf(page);
  // The pointer is left resting over the part, where the detour tints the side under it.
  await page.getByTestId('g-seat-no').press('Enter');
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(canvas).not.toHaveAttribute('data-hover-tint', '0');
  // From here on no pointer event reaches the canvas.
  await canvas.evaluate((el) => {
    const count = (): void => void (el.dataset.testPointer = String(Number(el.dataset.testPointer ?? 0) + 1));
    for (const type of ['pointerdown', 'pointerup', 'pointermove', 'click']) el.addEventListener(type, count);
  });
  await cardReady(page, 'g-old-mount-link');
  await page.getByTestId('g-old-mount-link').press('Enter');
  await oldMountReady(page);
  await expect(canvas).toHaveAttribute('data-hover-tint', '0');

  const [a, b] = [chip(page, 0), chip(page, 1)];
  // The card opens on the surface skadify found, the back wall, not on the list's first: the lip.
  const radios = page.getByTestId('g-old-mount-list').getByRole('radio');
  await expect(radios).toHaveText(['○ Surface A', '● Surface B']);
  await expect(b).toHaveAttribute('aria-checked', 'true');
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 10.6 mm.');
  // Surface A by Home and Enter; the keys are gone through from there.
  await b.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(radios).toHaveText(['● Surface A', '○ Surface B']);
  await expect(a).toHaveAttribute('aria-checked', 'true');
  const ofA = 'This removes 2 pieces that stick out up to 2.6 mm.';
  await expect(status(page)).toHaveText(ofA);
  // The group is one tab stop, on the checked chip: Back, the group, the primary.
  await page.getByTestId('g-back').focus();
  await page.keyboard.press('Tab');
  await expect(a).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(go(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(a).toBeFocused();
  // The arrow keys, Home and End move the focus and select nothing.
  for (const [key, to] of [['ArrowRight', b], ['ArrowLeft', a], ['End', b], ['Home', a], ['ArrowDown', b], ['ArrowUp', a], ['ArrowLeft', b]] as const) {
    await page.keyboard.press(key);
    await expect(to).toBeFocused();
    await expect(a).toHaveAttribute('aria-checked', 'true');
    await expect(status(page)).toHaveText(ofA);
  }
  // Space and Enter select.
  await page.keyboard.press('Space');
  await expect(b).toHaveAttribute('aria-checked', 'true');
  await expect(b).toHaveText('● Surface B');
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 10.6 mm.');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(a).toHaveAttribute('aria-checked', 'true');
  await expect(status(page)).toHaveText(ofA);
  await page.keyboard.press('End');
  await page.keyboard.press('Space');
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 10.6 mm.');
  await page.keyboard.press('Tab');
  await expect(go(page)).toBeFocused();
  // From the first frame after the press, and at every frame until the seat card is back, the focus is on Cancel or on
  // a card's title, never on nothing.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { focusSeen: seen });
    const sample = (): void => {
      const el = document.activeElement;
      seen.push(el?.getAttribute('data-testid') ?? el?.id ?? el?.tagName ?? 'none');
      requestAnimationFrame(sample);
    };
    document.querySelector('[data-testid="g-old-mount-go"]')?.addEventListener('click', () => requestAnimationFrame(sample), { once: true });
  });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  const focus = await page.evaluate(() => [...new Set((window as unknown as { focusSeen: string[] }).focusSeen)]);
  expect(focus.length).toBeGreaterThan(0);
  expect(focus.filter((id) => id !== 'g-cancel' && id !== 'g-title')).toEqual([]);

  // On to the download by keyboard.
  await seated(page);
  await page.getByTestId('g-seat-good').press('Enter');
  await page.getByTestId('g-use-unsure').press('Enter');
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').press('Enter');
  await toDownload(page);
  expect(await canvas.getAttribute('data-test-pointer')).toBeNull();
  const got = await downloaded(page);
  expectAsSlab(got, await slabJourney(page));
});

test('a click marks another surface', async ({ page }) => {
  await dropped(page, await hooked());
  await openOldMount(page);
  const canvas = canvasOf(page);
  const ofA = 'This removes 4 pieces that stick out up to 10.6 mm.';
  await expect(status(page)).toHaveText(ofA);
  await go(page).focus();
  // The first of the part under the heading, at the canvas's centre: the slab's top.
  await markOnPart(page);
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await expect(chip(page, 'picked')).toHaveText('● The surface you picked');
  await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'false');
  await expect(status(page)).toHaveText('Nothing sticks out of this surface.');
  await expect(go(page)).toBeDisabled();
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  // The primary was disabled under the focus: it went to the chip checked then, not to nothing.
  expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="g-old-mount-list"]') !== null && document.activeElement?.getAttribute('role') === 'radio')).toBe(true);

  // Surface A again previews again; the picked chip stays, and can be chosen again.
  await chip(page, 0).click();
  await expect(status(page)).toHaveText(ofA);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'false');
  await chip(page, 'picked').click();
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await expect(status(page)).toHaveText('Nothing sticks out of this surface.');

  // An orbit is the user's own view: the checked chip pressed again changes only the status line, not the camera.
  const box = (await canvas.boundingBox())!;
  const from = await canvas.getAttribute('data-camera-from');
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.55);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.65, { steps: 6 });
  await page.mouse.up();
  await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
  const orbited = await canvas.getAttribute('data-camera-from');
  await chip(page, 'picked').click();
  await oldMountReady(page);
  await expect(status(page)).toHaveText('Nothing sticks out of this surface.');
  // Two frames on, the camera is where the drag left it.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(canvas).toHaveAttribute('data-camera-from', orbited ?? '');
});

/** The rows five chips take in the card's bar, by the width of the screen, as measured (DESIGN §9.9 states them). */
const CHIP_ROWS: Record<number, number> = { 390: 2, 360: 3 };

test('on a phone the card fits: the bar, its chips and the part above it @phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  // The desktop project runs it at the phone's sizes with a mouse: it has no touch to tap with.
  const touch = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (touch ? target.tap() : target.click());
  const pegs = { name: 'pegs.stl', bytes: await bigWithPegs(752) };
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    await page.setViewportSize(size);
    await dropped(page, pegs);
    await openOldMount(page);
    const card = page.getByTestId('g-old-mount');
    const chips = page.getByTestId('g-old-mount-list').getByRole('radio');
    await expect(chips).toHaveCount(4);
    // The card opens on the surface skadify found, the hooked back, which is the list's second.
    await expect(chip(page, 1)).toHaveAttribute('aria-checked', 'true');
    await expect(status(page)).toHaveText('This removes 4 pieces that stick out up to 10 mm.');
    // The view looks at the checked surface, and a tap on it would only check its chip again: from the list's first,
    // as the card opened before skadify found anything, a fifth surface is tapped on the part.
    await tap(chip(page, 0));
    await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'true');
    await oldMountReady(page);
    const [x, y] = await markOnPart(page, touch);
    await expect(chips).toHaveCount(5);
    await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');

    const boxOf = async (target: Locator) => (await target.boundingBox())!;
    // The five chips' rows, counted as their distinct tops: two at 390 wide, three at 360 (the R1b1 plan's acceptance 19).
    const tops = new Set<number>();
    for (const target of await chips.all()) tops.add(Math.round((await boxOf(target)).y));
    expect(tops.size, `${size.width}: the chips' rows`).toBe(CHIP_ROWS[size.width]);
    const foot = async (): Promise<number> => {
      const bar = await boxOf(card.locator('.g-bar'));
      return bar.y + bar.height;
    };
    const gap = (await foot()) - (await boxOf(chips.first())).y;
    for (const id of [0, 1, 2, 3, 'picked'] as const) {
      await tap(chip(page, id));
      await expect(chip(page, id)).toHaveAttribute('aria-checked', 'true');
      await oldMountReady(page);
      const [bar, first, line] = [await boxOf(card.locator('.g-bar')), await boxOf(chips.first()), await boxOf(status(page))];
      // The bar is on screen and the page itself does not scroll.
      expect(bar.y + bar.height, `${size.width}: the bar's foot`).toBeLessThanOrEqual(size.height);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(size.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      // The status line is a line of its own above the chips, and the bar grows upward with it: the chips do not move.
      expect(line.y + line.height, `chip ${id}: the status line above the chips`).toBeLessThanOrEqual(first.y + 0.5);
      expect(Math.abs(bar.y + bar.height - first.y - gap), `chip ${id}: the chips stay where they are`).toBeLessThanOrEqual(0.5);
      for (const target of [...(await chips.all()), go(page)]) expect((await boxOf(target)).height).toBeGreaterThanOrEqual(44);
      // Between the heading and the bar the view stays free, and the part is framed above the bar.
      const head = await boxOf(card.locator('.g-head'));
      expect(bar.y - (head.y + head.height), `chip ${id}: the free band`).toBeGreaterThanOrEqual(180);
      const view = await boxOf(canvasOf(page));
      // An empty attribute (nothing reported as drawn) is not "above the bar": Number('') is 0.
      await expect
        .poll(async () => {
          const share = Number(await canvasOf(page).getAttribute('data-must-see-bottom'));
          return share > 0 ? view.y + share * view.height : Number.POSITIVE_INFINITY;
        }, `chip ${id}: the part above the bar`)
        .toBeLessThanOrEqual(bar.y);
    }
    // The tapped point lay in the free band.
    const [head, bar] = [await boxOf(card.locator('.g-head')), await boxOf(card.locator('.g-bar'))];
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(head.y + head.height);
    expect(y).toBeLessThan(bar.y);

    // After a removal the way back is a full tap high, and a tap on it puts the part back.
    await tap(chip(page, 1));
    await expect(status(page)).toHaveText('This removes 4 pieces that stick out up to 10 mm.');
    await tap(go(page));
    const back = page.getByTestId('g-put-back');
    await expect(back).toBeVisible({ timeout: 60_000 });
    await seated(page);
    await expect(canvasOf(page)).not.toHaveAttribute('data-model-triangles', '752');
    expect((await boxOf(back)).height).toBeGreaterThanOrEqual(44);
    await tap(back);
    await expect(canvasOf(page)).toHaveAttribute('data-model-triangles', '752', { timeout: 60_000 });
    await expect(page.getByTestId('g-removed')).toHaveCount(0);
    await seated(page);
  }
});

test('a double click on Remove them removes them and stops nothing', async ({ page }) => {
  await dropped(page, await hooked());
  await openOldMount(page);
  await expect(go(page)).toBeEnabled();
  // On this small part the removal is over at once, and the waiting card's Cancel, a narrower button, comes to stand at
  // the right end of where "Remove them" was (§8.2): the second press must not reach it, nor "Looks good!" after it.
  // The second press comes 150 ms after the first, as a person's does: by then the removal is over and the next card
  // is up, which two presses with no pause between them would not show.
  const box = (await go(page).boundingBox())!;
  const [x, y] = [box.x + box.width - 12, box.y + box.height / 2];
  await page.mouse.click(x, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  await seated(page);
  await expect(page.getByTestId('g-retry')).toHaveCount(0);
});

test('Back removes nothing', async ({ page }) => {
  await dropped(page, await hooked());
  const canvas = canvasOf(page);
  const view = page.getByTestId('viewer');
  const label = await view.getAttribute('aria-label');
  expect(label).toContain('76 triangles');
  const uploads = await canvas.getAttribute('data-model-uploads');
  await openOldMount(page);
  await expect(canvas).toHaveAttribute('data-board', '0');
  await page.getByTestId('g-back').click();
  // The detour it was opened from, with everything of it drawn again.
  await expect(page.getByTestId('g-seat').locator('#g-title')).toHaveText('Click the side that goes on the board');
  await expect(page.getByTestId('g-side-list')).toBeVisible();
  await expect(page.getByTestId('g-removed')).toHaveCount(0);
  await seated(page);
  await expect(view).toHaveAttribute('aria-label', label ?? '');
  await expect(canvas).toHaveAttribute('data-model-uploads', uploads ?? '');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  for (const hook of ['data-filled', 'data-arrow', 'data-board', 'data-example-triangles']) await expect(canvas, hook).not.toHaveAttribute(hook, '0', { timeout: 30_000 });
});

test('Put them back restores the part', async ({ page }) => {
  await dropped(page, await hooked());
  const canvas = canvasOf(page);
  await expect(canvas).toHaveAttribute('data-model-triangles', '76');
  await openOldMount(page);
  // From the press on: the line about the removal is never on screen without its way back.
  await page.evaluate(() => {
    const bare: number[] = [];
    Object.assign(window, { bareLines: bare });
    new MutationObserver(() => {
      const line = document.querySelector('[data-testid="g-removed"]');
      if (line && !line.querySelector('[data-testid="g-put-back"]')) bare.push(performance.now());
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await removed(page);
  const back = page.getByTestId('g-put-back');
  await expect(back).toHaveText('Put them back');
  expect(await page.evaluate(() => (window as unknown as { bareLines: number[] }).bareLines)).toEqual([]);
  await expect(canvas).not.toHaveAttribute('data-model-triangles', '76');

  // Minimised, the heading shows its title only; shown again, the link takes its click (the heading passes other
  // clicks through to the view).
  const seat = page.getByTestId('g-seat');
  await seat.getByTestId('g-min').click();
  await expect(back).toBeHidden();
  await seat.getByTestId('g-min').click();
  await expect(back).toBeVisible();
  await back.click();
  await expect(canvas).toHaveAttribute('data-model-triangles', '76', { timeout: 60_000 });
  await expect(page.getByTestId('g-removed')).toHaveCount(0);
  await seated(page);
  // The part has its connectors again, and the link opens the card on them.
  await openOldMount(page);
  await expect(status(page)).toHaveText('This removes 4 pieces that stick out up to 10.6 mm.');
});

test('nothing to remove says so', async ({ page }) => {
  await dropped(page, { name: 'slab.stl', bytes: binaryStl(await slab()) });
  await openOldMount(page);
  await expect(status(page)).toHaveText('skadify found no surface with something sticking out. Click the surface yourself.');
  await expect(page.getByTestId('g-old-mount-list')).toHaveCount(0);
  await expect(page.locator('[data-testid^="g-old-mount-row-"]')).toHaveCount(0);
  await expect(go(page)).toBeDisabled();
  await expect(canvasOf(page)).toHaveAttribute('data-removal-triangles', '0');
});

test('a part with a notice passes Model again', async ({ page }) => {
  const { mesh, bodies } = await withOldHooksAndOpen();
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropFile(page, 'two.obj', objFile(mesh, bodies));
  // The body with gaps holds Model's drawer until its Continue.
  await inDrawer(page, 'model');
  await expect(page.getByTestId('not-solid-banner')).toBeVisible();
  await page.getByTestId('model-primary').click();
  await seated(page);
  await openOldMount(page);
  await expect(status(page)).toHaveText('This removes 4 pieces that stick out up to 10.6 mm.');
  await go(page).click();
  // The model changed, so Model asks again, as after a unit change; its list of what skadify changed says the removal.
  await inDrawer(page, 'model', 60_000);
  await expect(page.getByTestId('not-solid-banner')).toBeVisible();
  await expect(page.getByTestId('model-changes')).toContainText('Removed the old connectors from the surface you marked.');
  await page.getByTestId('model-primary').click();
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  await seated(page);
});

test('removing after the hooks were chosen asks them again', async ({ page }) => {
  test.setTimeout(90_000);
  await dropped(page, await hooked());
  await looksGood(page);
  await answerUse(page, 'rarely');
  // The hooks skadify picked for that answer, taken: only what was answered is asked again.
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  // The step strip's "Your part" opens the seat card again, on a pose already confirmed.
  await page.getByTestId('g-step-part').click();
  await seated(page);
  await openOldMount(page);
  await removed(page);
  // Use and the hooks are asked again, as after every change of the model, the earlier answer kept and lit.
  await page.getByTestId('g-seat-good').click();
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('g-use-rarely')).toHaveClass(/g-answer-lit/);
  await page.getByTestId('g-use-rarely').click();
  await openHandPlacement(page);
  await expect(page.getByTestId('asked-hooks')).toHaveText(/^You changed the model, so check this again\./);
});

// --- The connectors skadify finds itself (DESIGN §8.1, §8.4): the seat card's line and its link ---

const staticHooks = (): File => ({ name: 'withSkadisHooks.stl', bytes: new Uint8Array(readFileSync(new URL('../test/fixtures/static/withSkadisHooks.stl', import.meta.url))) });
const lip = async (): Promise<File> => ({ name: 'lip.stl', bytes: binaryStl(await withOldHooksLip()) });
const plain = async (): Promise<File> => ({ name: 'slab.stl', bytes: binaryStl(await slab()) });
const checked = (page: Page): Locator => page.getByTestId('g-old-mount-list').locator('[aria-checked="true"]');

test('a part with old hooks: the seat card says so, the link shows what would come off, and after Remove them the line is gone', async ({ page }) => {
  await dropped(page, await hooked());
  await found(page, 'sure');
  const seat = page.getByTestId('g-seat');
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(note(page).locator('.g-beta')).toHaveText('Beta');
  await expect(show(page)).toHaveText(LINK);
  await expect(show(page)).toBeEnabled();
  // The line as a reader or a copy gets it: the sentence, the mark and the link, each a space apart.
  expect(await note(page).evaluate((line) => line.textContent)).toBe(`${SURE} Beta ${LINK}`);
  // The card's one help line is still its own, and the bar has no second link to the marking card.
  await expect(seat.locator('.g-help')).toHaveCount(1);
  await expect(page.getByTestId('g-old-mount-link')).toHaveCount(0);
  expect(await scans(page)).toBe(1);

  await showFound(page);
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText('This removes 4 pieces that stick out up to 10.6 mm.');
  const canvas = canvasOf(page);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(canvas).toHaveAttribute('data-model-triangles', '76');
  // Back from a card opened by the note's link is the seat card as it was, not the detour.
  await page.getByTestId('g-back').click();
  await expect(seat.locator('#g-title')).toHaveText('Here’s how it will hang');
  await expect(said(page)).toHaveText(withBeta(SURE));
  await showFound(page);

  await removed(page);
  await expect(page.getByTestId('g-removed')).toContainText('skadify removed the old connectors.');
  await found(page, 'none');
  await expect(said(page)).toHaveText('');
  await expect(note(page).locator('.g-beta')).toHaveCount(0);
  await expect(show(page)).toHaveCount(0);
  expect(await scans(page)).toBe(2);
});

test('while the scan is out the card says it is checking and Looks good! waits; the answer brings the line, then the button', async ({ page }) => {
  await droppedToHeldScan(page, await hooked());
  const good = page.getByTestId('g-seat-good');
  // The example is drawn already: the scan goes to the worker after it.
  await expect(canvasOf(page)).not.toHaveAttribute('data-example-triangles', '0');
  await expect(note(page)).not.toHaveAttribute('data-found');
  await expect(said(page)).toHaveRole('status');
  // Said once the scan has been out for 300 ms, in the live region, with no Beta mark and no link yet.
  await expect(said(page)).toHaveText(CHECKING);
  await expect(note(page).locator('.g-beta')).toHaveCount(0);
  await expect(show(page)).toHaveCount(0);
  await expect(good).toBeDisabled();
  const focus = await focusOf(page);

  await worker.release();
  await found(page, 'sure');
  // The sentence takes the checking line's place, in the same live region, and its Beta mark is in that region with
  // it: the find is announced as the unverified thing it is. Nothing took the focus.
  await expect(said(page)).toHaveRole('status');
  await expect(said(page).locator('.g-beta')).toHaveText('Beta');
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(show(page)).toBeVisible();
  await expect(good).toBeEnabled();
  expect(await focusOf(page)).toBe(focus);
  expect(await scans(page)).toBe(1);
});

test('a small part is not told it is being checked: the sentence is said only by a scan that has been out for 300 ms', async ({ page }) => {
  // The page counts the timers of the scan's own delay (CHECKING_AFTER_MS, which foundMount.test holds to 300) that
  // are set and that run, so the test does not rest on how fast this machine answers a scan: whether the sentence was
  // said is held to whether the scan's timer ran.
  await page.addInitScript(() => {
    const timers = { set: 0, ran: 0 };
    Object.assign(window, { checkingTimers: timers });
    const native = window.setTimeout;
    const counted = (handler: TimerHandler, delay?: number, ...rest: unknown[]): number => {
      if (delay !== 300 || typeof handler !== 'function') return native(handler, delay, ...rest);
      timers.set++;
      return native(() => {
        timers.ran++;
        (handler as (...a: unknown[]) => void)(...rest);
      }, delay);
    };
    window.setTimeout = counted as typeof window.setTimeout;
  });
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  // Every text the found line ever has, from the drop on.
  await page.evaluate(() => {
    const texts: string[] = [];
    Object.assign(window, { foundTexts: texts });
    new MutationObserver(() => {
      const text = document.querySelector('[data-testid="g-found"] > span')?.textContent ?? '';
      if (texts[texts.length - 1] !== text) texts.push(text);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await dropTo(page, await hooked());
  await found(page, 'sure');
  const { texts, timers } = await page.evaluate(() => {
    const w = window as unknown as { foundTexts: string[]; checkingTimers: { set: number; ran: number } };
    return { texts: w.foundTexts.filter((t) => t !== ''), timers: w.checkingTimers };
  });
  // One scan, one timer. A scan of a few milliseconds is answered long before it runs, and nothing but the find is
  // ever said; on a machine so loaded that it ran, the sentence came first and the find took its place.
  expect(timers.set).toBe(1);
  expect(timers.ran).toBeLessThanOrEqual(1);
  expect(texts).toEqual(timers.ran === 0 ? [withBeta(SURE)] : [CHECKING, withBeta(SURE)]);
  expect(await scans(page)).toBe(1);
});

for (const part of [
  // The registry's own hooks, written out (test/fixtures/static): the wall is the list's first.
  { name: 'skadify’s own hooks', file: async () => staticHooks(), tier: 'sure', sentence: SURE, chip: '● Surface A', removes: 'This removes 4 pieces that stick out up to 9.8 mm.' },
  // Another maker's pegs on the lattice: the wall is the list's third, and the card opens on it, not on the first.
  { name: 'another maker’s pegs', file: async () => ({ name: 'pegs.stl', bytes: binaryStl(await withThirdPartyPegs()) }), tier: 'sure', sentence: SURE, chip: '● Surface C', removes: 'This removes 2 pieces that stick out up to 10.6 mm.' },
  // Two tabs of the right width, one above the other: said hedged.
  { name: 'two stacked tabs', file: async () => ({ name: 'tabs.stl', bytes: binaryStl(await withStackedTabs()) }), tier: 'maybe', sentence: MAYBE, chip: null, removes: 'This removes 2 pieces that stick out up to 12 mm.' },
] as const) {
  test(`${part.name}: ${part.tier}, and the link opens the card on the wall they stand on`, async ({ page }) => {
    await dropped(page, await part.file());
    await found(page, part.tier);
    await expect(said(page)).toHaveText(withBeta(part.sentence));
    await expect(note(page).locator('.g-beta')).toHaveText('Beta');
    await showFound(page);
    if (part.chip) await expect(checked(page)).toHaveText(part.chip);
    else await expect(checked(page)).toHaveCount(1);
    await expect(status(page)).toHaveText(part.removes);
    await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
    await expect(go(page)).toBeEnabled();
  });
}

test('a plain part: no line, no link, and the heading as tall as it was @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  if (!phone) await page.setViewportSize({ width: 1280, height: 800 });
  await dropped(page, await plain());
  await found(page, 'none');
  await expect(said(page)).toHaveText('');
  await expect(note(page).locator('.g-beta')).toHaveCount(0);
  await expect(show(page)).toHaveCount(0);
  const head = (await page.getByTestId('g-seat').locator('.g-head').boundingBox())!;
  // The heights before this landing: the empty line adds none.
  expect(Math.abs(head.height - (phone ? 109 : 84)), `the heading is ${head.height} px`).toBeLessThanOrEqual(1);
});

test('declined: Looks good! goes on, the next card says nothing of it, and Back shows the line again without a second scan', async ({ page }) => {
  await dropped(page, await hooked());
  await found(page, 'sure');
  await page.getByTestId('g-seat-good').click();
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await expect(note(page)).toHaveCount(0);
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-seat')).toBeVisible();
  await found(page, 'sure');
  await expect(said(page)).toHaveText(withBeta(SURE));
  // Drawn with the answer in hand, the line is a plain paragraph, read with the card: no live region.
  await expect(said(page)).not.toHaveAttribute('role');
  await expect(show(page)).toBeVisible();
  await seated(page);
  expect(await scans(page)).toBe(1);
  // A turn asks no scan either: the part is the same.
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-flip').click();
  await seated(page);
  await found(page, 'sure');
  expect(await scans(page)).toBe(1);
});

test('Put them back brings the line back', async ({ page }) => {
  await dropped(page, await hooked());
  await found(page, 'sure');
  await showFound(page);
  await removed(page);
  await found(page, 'none');
  expect(await scans(page)).toBe(2);
  await page.getByTestId('g-put-back').click();
  await expect(canvasOf(page)).toHaveAttribute('data-model-triangles', '76', { timeout: 60_000 });
  await seated(page);
  await found(page, 'sure');
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(show(page)).toBeVisible();
  expect(await scans(page)).toBe(3);
});

test('the part scanned is the part as Model’s drawer leaves it: one scan, after the unit is set', async ({ page }) => {
  // A second body with gaps holds Model's drawer open before the seat card. (A unit change after a scan is the next
  // test's.)
  const { mesh, bodies } = await withOldHooksAndOpen();
  const toDrawer = async (): Promise<void> => {
    await openGuided(page);
    await viewerReady(page);
    await pickBoardCard(page);
    await dropFile(page, 'two.obj', objFile(mesh, bodies));
    await inDrawer(page, 'model');
    expect(await scans(page)).toBe(0);
  };
  await toDrawer();
  await page.getByTestId('model-primary').click();
  await seated(page);
  await found(page, 'sure');
  expect(await scans(page)).toBe(1);

  // In cm the same file is ten times the size, and its pegs are no longer SKÅDIS's.
  await toDrawer();
  await page.getByTestId('model-units-cm').click();
  await expect(page.getByTestId('model-units-cm')).toBeChecked();
  await page.getByTestId('model-primary').click();
  await seated(page);
  await found(page, 'none');
  await expect(said(page)).toHaveText('');
  await expect(show(page)).toHaveCount(0);
  expect(await scans(page)).toBe(1);
});

test('a unit change in Model’s drawer after a scan scans the part again', async ({ page }) => {
  // Model's drawer opens again after the seat card when a later answer reopens its question (a reopened Model is
  // otherwise the drop card at `/`): an 18 mm part is longer than a SKÅDIS hole and shorter than a Multiboard one, so
  // that board asks whether its size is right.
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropFile(page, 'small.stl', binaryStl(scaled(await slab(), 0.18)));
  await found(page, 'none');
  expect(await scans(page)).toBe(1);
  // Another board is the same part: no scan.
  await page.getByTestId('g-step-board').click();
  await page.getByTestId('g-board-multiboard').click();
  await inDrawer(page, 'model');
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  expect(await scans(page)).toBe(1);
  // In inches it is another model, 457 mm wide: with its size no longer in question the seat card is back, and the
  // part on it is scanned once more.
  await page.getByTestId('model-units-inch').click();
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => scans(page), { timeout: 30_000 }).toBe(2);
  await found(page, 'none');
  await expect(said(page)).toHaveText('');
  expect(await scans(page)).toBe(2);
});

test('removed, and still found: the line says the part may still have connectors, under the removed line, and its link opens the card on them @phone', async ({ page }, info) => {
  test.setTimeout(90_000);
  const phone = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (phone ? target.tap() : target.click());
  const barTop = async (): Promise<number> => (await page.getByTestId('g-seat').locator('.g-bar').boundingBox())!.y;
  // Where the seat card's bar stands with neither line: on a plain part.
  await dropped(page, await plain());
  await found(page, 'none');
  const bare = await barTop();

  await dropped(page, await lip());
  await found(page, 'maybe');
  await expect(said(page)).toHaveText(withBeta(MAYBE));
  await cardReady(page, 'g-found-show');
  await tap(show(page));
  await oldMountReady(page);
  // The found surface is the back wall, the list's second; the lip is its first.
  await expect(checked(page)).toHaveText('● Surface B');
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 10.6 mm.');
  await tap(chip(page, 0));
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 2.6 mm.');
  await tap(go(page));
  const gone = page.getByTestId('g-removed');
  await expect(gone).toBeVisible({ timeout: 60_000 });
  await seated(page);

  await found(page, 'maybe');
  await expect(gone).toContainText('skadify removed the old connectors.');
  const back = page.getByTestId('g-put-back');
  await expect(back).toHaveText('Put them back');
  await expect(said(page)).toHaveText(withBeta(STILL));
  await expect(note(page).locator('.g-beta')).toHaveText('Beta');
  await expect(show(page)).toHaveText('Show what would come off');
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const [removedLine, foundLine] = [await boxOf(gone), await boxOf(note(page))];
  expect(foundLine.y, 'the found line under the removed line').toBeGreaterThanOrEqual(removedLine.y + removedLine.height - 1);
  if (phone) {
    for (const link of [back, show(page)]) expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);
    expect(Math.abs((await barTop()) - bare), 'the bar’s top is where it is without the lines').toBeLessThanOrEqual(0.5);
    // As read at 390 × 844 and written into DESIGN §9.9 and TODO D1's line.
    const head = await boxOf(page.getByTestId('g-seat').locator('.g-head'));
    expect(Math.abs(head.height - 225), `the heading with both lines is ${head.height} px`).toBeLessThanOrEqual(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await tap(show(page));
  await oldMountReady(page);
  // The pegs now end level with the lip: the card opens on the back wall, where the two of them and the lip stand.
  // Nothing sticks out of the lip's face any more, so the back wall is the list's only row, and it is the one checked.
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 8 mm.');
  await expect(page.getByTestId('g-old-mount-list').getByRole('radio')).toHaveText(['● Surface A']);
  await expect(checked(page)).toHaveText('● Surface A');
});

test('on the detour the line has its link and the bar keeps its own: each opens the card on the found surface', async ({ page }) => {
  await dropped(page, await lip());
  await found(page, 'maybe');
  await expect(show(page)).toBeVisible();
  const title = page.getByTestId('g-seat').locator('#g-title');
  await page.getByTestId('g-seat-no').click();
  // Each link, pressed on the detour as it is first drawn: the card opens on the back wall, the list's second row.
  for (const link of ['g-found-show', 'g-old-mount-link']) {
    await expect(title).toHaveText('Click the side that goes on the board');
    await expect(said(page)).toHaveText(withBeta(MAYBE));
    await expect(note(page).locator('.g-beta')).toHaveText('Beta');
    await expect(show(page)).toHaveCount(1);
    await expect(show(page)).toHaveText(LINK);
    await expect(page.getByTestId('g-old-mount-link')).toHaveCount(1);
    await expect(page.getByTestId('g-old-mount-link')).toHaveText('Remove connectors the part already has');
    await cardReady(page, link);
    await page.getByTestId(link).click();
    await oldMountReady(page);
    await expect(checked(page), link).toHaveText('● Surface B');
    await expect(status(page), link).toHaveText('This removes 3 pieces that stick out up to 10.6 mm.');
    // Back is the detour the card was opened from, whichever link opened it.
    await page.getByTestId('g-back').click();
  }
  await expect(title).toHaveText('Click the side that goes on the board');
  expect(await scans(page)).toBe(1);
});

test('a line that arrives on the detour: said there with its link, and the focus stays where it was', async ({ page }) => {
  await droppedToHeldScan(page, await lip());
  await page.getByTestId('g-seat-no').click();
  await expect(page.getByTestId('g-seat').locator('#g-title')).toHaveText('Click the side that goes on the board');
  await expect(note(page)).not.toHaveAttribute('data-found');
  await page.getByTestId('g-side-list').focus();
  await worker.release();
  await found(page, 'maybe');
  await expect(said(page)).toHaveText(withBeta(MAYBE));
  // The link is there once the answer is; nothing of it takes the focus.
  await expect(show(page)).toHaveCount(1);
  await expect(show(page)).toHaveText(LINK);
  await expect(show(page)).toBeEnabled();
  await expect(page.getByTestId('g-side-list')).toBeFocused();
  expect(await scans(page)).toBe(1);
});

test('the line by keyboard alone: it takes no focus when it arrives, Tab reaches its link, Enter opens the card', async ({ page }) => {
  await droppedToHeldScan(page, await hooked());
  const before = await focusOf(page);
  await worker.release();
  await found(page, 'sure');
  await seated(page);
  expect(await focusOf(page)).toBe(before);
  await page.getByTestId('g-seat').locator('#g-title').focus();
  let reached = false;
  for (let i = 0; i < 12 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = (await focusOf(page)) === 'g-found-show';
  }
  expect(reached, 'Tab reaches “Show what would come off”').toBe(true);
  await page.keyboard.press('Enter');
  await oldMountReady(page);
  await expect(page.getByTestId('g-old-mount').locator('#g-title')).toBeFocused();
  await expect(checked(page)).toHaveText('● Surface A');
});

test('the line on a phone: its link a full tap high, the heading’s height, and the bar where it is without it @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const seat = page.getByTestId('g-seat');
  const heights: string[] = [];
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    await page.setViewportSize(size);
    await dropped(page, await plain());
    await found(page, 'none');
    const bare = (await boxOf(seat.locator('.g-bar'))).y;
    await dropped(page, await hooked());
    await found(page, 'sure');
    await expect(show(page)).toBeVisible();
    // The sentence is whole on its first line at both widths: the Beta mark is a space apart from it, so a line that
    // is too short for both breaks between them and not inside the sentence.
    const lines = await said(page).evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element.firstChild as Text);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    });
    expect(lines, `${size.width}: the sentence’s lines`).toBe(1);
    expect((await boxOf(show(page))).height, `${size.width}: the link`).toBeGreaterThanOrEqual(44);
    expect(Math.abs((await boxOf(seat.locator('.g-bar'))).y - bare), `${size.width}: the bar’s top`).toBeLessThanOrEqual(0.5);
    const head = await boxOf(seat.locator('.g-head'));
    heights.push(`${size.width}: ${head.height}`);
    // The heading's height as a touch screen lays it out (the desktop project has a mouse, and other heights).
    if (phone) expect(Math.abs(head.height - (size.width === 390 ? 174 : 194)), `${size.width}: the heading is ${head.height} px`).toBeLessThanOrEqual(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    // The link takes the tap: the heading passes other taps through to the view.
    await (phone ? show(page).tap() : show(page).click());
    await oldMountReady(page);
    await expect(status(page)).toHaveText('This removes 4 pieces that stick out up to 10.6 mm.');
  }
  info.annotations.push({ type: 'heading with the found line', description: heights.join(', ') });
});

const CUT_HELP = 'skadify picked this side: it is where the old connectors were.';
const CUT_REASON = 'Suggested: it is where the old connectors were.';
const NO_HOOKS = 'No hooks fit on this side this way up. Click another side, or rotate it.';
const ASKS_SIDE = 'Click the side that goes on the board';
/** The seat card's own help line (the line said after a removal is a note in the same style). */
const seatHelp = (page: Page): Locator => page.getByTestId('g-seat').locator('.g-help:not(.g-note)');
/** Side's own lines, read from its panel whether or not its drawer is open: the side on the board, and whose it is. */
const sideLine = (page: Page): Locator => page.getByTestId('mount-face');
const whose = (page: Page): Locator => page.getByTestId('mount-confidence');

/** Side's list opened from the seat card and read: its selected row, and the reason at its Suggested mark; then back. */
async function listed(page: Page): Promise<{ selected: string[]; reason: string }> {
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-side-list').click();
  await inDrawer(page, 'side');
  await expect(page.getByTestId('side-suggested')).toHaveCount(1);
  const selected = await page.locator('[data-testid^="side-option-"][aria-selected="true"]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid') ?? ''));
  const reason = (await page.getByTestId('side-suggested').textContent()) ?? '';
  await page.getByTestId('g-drawer-close').click();
  await expect(page.getByTestId('g-seat')).toBeVisible();
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-seat-no')).toBeVisible();
  return { selected, reason };
}

test('after Remove them the cut side is on the board and the card says why; when no hook fits it, the analysis’s own side', async ({ page }) => {
  test.setTimeout(120_000);
  const canvas = canvasOf(page);
  // A shelf whose hooked wall is not its largest side: before the removal it sits on a 100 × 80 face.
  await dropped(page, { name: 'shelf.stl', bytes: binaryStl(hooksOnSmallSide()) });
  await found(page, 'sure');
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(seatHelp(page)).toHaveText('skadify picked this side and this way up: it is the largest flat side.');
  await expect(sideLine(page)).toHaveText('Back: the bottom (−Z)', { useInnerText: false });
  await showFound(page);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 10 mm.');
  await removed(page);
  // The wall the hooks stood on is on the board, and the card says why: the side only, not the way up.
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toHaveText('Here’s how it will hang');
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  await expect(sideLine(page)).toHaveText('Back: the −Y side', { useInnerText: false });
  await expect(whose(page)).toHaveText('Found automatically', { useInnerText: false });
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  expect(await listed(page)).toEqual({ selected: ['side-option-0'], reason: CUT_REASON });
  await expect(seatHelp(page)).toHaveText(CUT_HELP);

  // A bar whose hooked wall is 100 × 12: no hook fits it once they are off, so the side is the analysis's own.
  await dropped(page, { name: 'bar.stl', bytes: binaryStl(hooksOnThinSide()) });
  await found(page, 'sure');
  const before = (await seatHelp(page).textContent()) ?? '';
  expect(before).toMatch(/^skadify picked this side and this way up: /);
  const side = (await sideLine(page).textContent()) ?? '';
  await showFound(page);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await removed(page);
  // The seat card comes once, with the side it keeps: the one it had, and its own reason.
  await expect(seatHelp(page)).toHaveText(before);
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  await expect(sideLine(page)).toHaveText(side, { useInnerText: false });
  expect(side).not.toBe('Back: the −Y side');
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  const own = await listed(page);
  expect(own.selected).toEqual(['side-option-0']);
  expect(own.reason).toMatch(/^Suggested: /);
  expect(own.reason).not.toBe(CUT_REASON);
});

test('a sure find on a part no hook fits: the card that asks for another side has the line, its link and the bar’s; a click picks a side @phone', async ({ page }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (phone ? target.tap() : target.click());
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const canvas = canvasOf(page);
  const seat = page.getByTestId('g-seat');
  const part: File = { name: 'plate.stl', bytes: binaryStl(hooksNoSeat()) };
  /** The part dropped: the card that asks for another side, with the scan's answer in. */
  const deadEnd = async (): Promise<void> => {
    await openGuided(page);
    await viewerReady(page);
    await pickBoardCard(page);
    await dropFile(page, part.name, part.bytes);
    await expect(seatHelp(page)).toHaveText(NO_HOOKS, { timeout: 60_000 });
    await found(page, 'sure');
    await expect(page.getByTestId('status-text')).toHaveText('READY');
  };
  await deadEnd();
  await expect(seat.locator('#g-title')).toHaveText(ASKS_SIDE);
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  await expect(page.getByTestId('g-seat-no')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-example-triangles', '0');
  // The line, its link, and the bar's link: two ways into the marking card.
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(show(page)).toHaveText(LINK);
  await expect(show(page)).toBeEnabled();
  const barLink = page.getByTestId('g-old-mount-link');
  await expect(barLink).toHaveText('Remove connectors the part already has');
  await expect(seat.locator('.g-bar').getByTestId('g-old-mount-link')).toHaveCount(1);
  await expect(sideLine(page)).toHaveText('Back: the top (+Z)', { useInnerText: false });
  await expect(whose(page)).toHaveText('Found automatically', { useInnerText: false });
  const head = await boxOf(seat.locator('.g-head'));
  const bar = await boxOf(seat.locator('.g-bar'));
  const view = page.viewportSize()!;
  info.annotations.push({ type: 'the card that asks for another side, with the found line', description: `${view.width} × ${view.height}: heading ${head.height} px, bar ${bar.height} px` });
  if (phone) {
    // As read at 390 × 844 and written into DESIGN §9.9: the heading is the plain card's with the line (174 px), the
    // bar the detour's; the line's link is a full tap high.
    expect(Math.abs(head.height - 174), `the heading is ${head.height} px`).toBeLessThanOrEqual(4);
    expect(Math.abs(bar.height - 191), `the bar is ${bar.height} px`).toBeLessThanOrEqual(4);
    expect((await boxOf(show(page))).height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }

  // Minimized, the notes fold away with the line's link; the bar keeps its own.
  await tap(seat.getByTestId('g-min'));
  await expect(show(page)).toBeHidden();
  await expect(barLink).toBeVisible();
  await tap(seat.getByTestId('g-min'));
  await expect(show(page)).toBeVisible();

  // The bar's link opens the marking card on the found wall. A click on the part there marks a surface and picks no
  // side: after Back the card is the same, and the side is still the one found for the user.
  await cardReady(page, 'g-old-mount-link');
  await tap(barLink);
  await oldMountReady(page);
  await expect(checked(page)).toHaveCount(1);
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 10 mm.');
  await markOnPart(page, phone);
  await tap(page.getByTestId('g-back'));
  await expect(seat.locator('#g-title')).toHaveText(ASKS_SIDE);
  await expect(seatHelp(page)).toHaveText(NO_HOOKS);
  await expect(sideLine(page)).toHaveText('Back: the top (+Z)', { useInnerText: false });
  await expect(whose(page)).toHaveText('Found automatically', { useInnerText: false });
  await expect(page.getByTestId('status-text')).toHaveText('READY');

  // A click on the plate's 10 × 60 end picks it, as the card's title asks. The view shows the part from the front of
  // the board, the end nearly edge on: a drag turns it until the camera looks along the plate's length (the file's X),
  // where the end is the lowest face in the view, under the plate's front seen from above.
  const frame = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
  const alongX = async (): Promise<number> => Math.abs(Number(((await canvas.getAttribute('data-camera-from')) ?? '').split(',')[0]));
  const [area, headNow, barNow] = [await boxOf(canvas), await boxOf(seat.locator('.g-head')), await boxOf(seat.locator('.g-bar'))];
  const [top, bottom] = [Math.ceil(headNow.y + headNow.height) + 6, Math.floor(barNow.y) - 6];
  const middle = Math.round((top + bottom) / 2);
  let x = Math.round(area.x) + 12;
  await page.mouse.move(x, middle);
  await page.mouse.down();
  // The orbit turns a full circle per canvas height of drag; 0.93 is square on at the view's height above the part.
  for (let step = 0; (await alongX()) < 0.93; step++) {
    if (step > 150) throw new Error(`the view never looked along the plate: ${await canvas.getAttribute('data-camera-from')}`);
    x += Math.max(2, Math.round(area.height / 180));
    await page.mouse.move(x, middle);
    await frame();
  }
  await page.mouse.up();
  await frame();
  // The drag was no click: nothing was picked.
  await expect(sideLine(page)).toHaveText('Back: the top (+Z)', { useInnerText: false });
  await expect(seatHelp(page)).toHaveText(NO_HOOKS);
  const column = Math.round(area.x + area.width / 2);
  let onEnd: number | null = null;
  for (let y = bottom; y > top && onEnd === null; y -= 8) {
    await page.mouse.move(column, y);
    try {
      await expect(canvas).not.toHaveAttribute('data-hover-tint', '0', { timeout: 400 });
      onEnd = y - 5;
    } catch {
      // not over the part yet: the next point up
    }
  }
  if (onEnd === null) throw new Error('no point of the canvas’s centre column is over the part');
  await (phone ? page.touchscreen.tap(column, onEnd) : page.mouse.click(column, onEnd));
  await expect(sideLine(page)).toHaveText(/^Back: the [+−]X side$/, { useInnerText: false, timeout: 30_000 });
  await expect(whose(page)).toHaveText('Chosen by you', { useInnerText: false });
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  // A pick keeps the way up (here the file's +Y, along the end's 10 mm): no hook fits the end lying down, so the card
  // still asks, and says to rotate. Standing up, 10 wide and 60 high, the end takes hooks.
  await expect(canvas).toHaveAttribute('data-camera-up', '0,1,0');
  await expect(seatHelp(page)).toHaveText(NO_HOOKS, { timeout: 30_000 });
  await expect(seat.locator('#g-title')).toHaveText(ASKS_SIDE);
  await expect(canvas).toHaveAttribute('data-example-triangles', '0');
  await tap(page.getByTestId('g-rotate-cw'));
  await expect(canvas).toHaveAttribute('data-camera-up', /^0,0,-?1$/, { timeout: 30_000 });
  // Their example is drawn, the card is the plain seat card of a side the user chose, and "Looks good!" goes on.
  await expect(canvas).toHaveAttribute('data-example-at', /\S/, { timeout: 30_000 });
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  await seated(page);
  await expect(seat.locator('#g-title')).toHaveText('Here’s how it will hang');
  await expect(seatHelp(page)).toHaveText('This is the side and the way up you chose.');
  await expect(whose(page)).toHaveText('Chosen by you', { useInnerText: false });
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(show(page)).toHaveCount(1);
  await expect(barLink).toHaveCount(0);
  // The card no longer asks for a side, and the view takes no further click: nothing is asked of the worker.
  const picked = await sideLine(page).textContent();
  const answers = (): Promise<number> => page.evaluate(() => (window as unknown as { seenAnswers: () => number }).seenAnswers());
  const before = await answers();
  const centre = await boxOf(canvas);
  await (phone ? page.touchscreen.tap(centre.x + centre.width / 2, middle) : page.mouse.click(centre.x + centre.width / 2, middle));
  await frame();
  await frame();
  expect(await answers()).toBe(before);
  await expect(sideLine(page)).toHaveText(picked ?? '', { useInnerText: false });

  // From a fresh drop: the line's link and "Remove them" give the seat card of the side the hooks stood on.
  await deadEnd();
  await cardReady(page, 'g-found-show');
  await tap(show(page));
  await oldMountReady(page);
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 10 mm.');
  await removed(page);
  await expect(seat.locator('#g-title')).toHaveText('Here’s how it will hang');
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(sideLine(page)).toHaveText('Back: the −Y side', { useInnerText: false });
  await expect(whose(page)).toHaveText('Found automatically', { useInnerText: false });
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
});

