// Removing the connectors a part already has (DESIGN §8.1 to §8.4, §11.3): the wait for the scan that looks for them,
// with its sentence and its bar; the card a sure find brings before the seat card, and its "Keep them"; the seat card's
// line about the ones skadify found and its link, the button in the seat card's bar, the marking card with its list,
// its click on the part and its red preview, "Remove them", what is said afterwards and "Put them back"; the side the
// connectors were cut off as the seat afterwards (§6.6), and the card that asks for another side, with the line, both
// links and its click (§8.4). At `/`, the one page visitors get.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { NO_PACE } from '../src/geom/pace.ts';
import { LIMITS } from '../src/io/limits.ts';
import { parse3mf } from '../src/io/threemf/read.ts';
import { bigWithPegs, binaryStl, boundsOf, hooksNoSeat, hooksOnSmallSide, hooksOnThinSide, hooksRisen, objFile, scaled, slab, solidOf, stlTurned, withOldHooks, withOldHooksAndOpen, withOldHooksLip, withProfileSlot, withStackedTabs, withThirdPartyPegs, slotHalf } from '../test/fixtures/gen.ts';
import { answerUse, built, cardReady, dropFile, dropTo, found, foundCard, holdableWorker, inDrawer, keepThem, looksGood, markOnPart, oldMountReady, openGuided, openHandPlacement, openOldMount, pickBoardCard, seated, showFound, toDownload, viewerReady } from './helpers.ts';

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
const FOUND_TITLE = 'Remove the old connectors first?';
const FOUND_HELP = `${SURE} The side that goes on the board is easier to find without them.`;
const SEAT_TITLE = 'Here’s how it will hang';
/** A find as its element says it: the sentence, a space, and the Beta mark, which is announced with it. */
const withBeta = (sentence: string): string => `${sentence} Beta`;
const note = (page: Page): Locator => page.getByTestId('g-found');
/** The sentence's own element, with its Beta mark. */
const said = (page: Page): Locator => note(page).locator('> span').first();
const show = (page: Page): Locator => page.getByTestId('g-found-show');
/** The card a sure find brings before the seat card, its two buttons, and the screen the page is on. */
const asks = (page: Page): Locator => page.getByTestId('g-found-card');
const showFirst = (page: Page): Locator => page.getByTestId('g-found-go');
const keep = (page: Page): Locator => page.getByTestId('g-found-keep');
const screen = (page: Page): Locator => page.getByTestId('guided');
/** The wait card's line that says what the scan checks, and its bar. */
const scanLine = (page: Page): Locator => page.getByTestId('g-scan');
const scanBar = (page: Page): Locator => page.getByTestId('g-scan-bar');
const focusOf = (page: Page): Promise<string> => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.id ?? document.activeElement?.tagName ?? 'none');
/** How many scans for a part's own connectors the page has sent its worker (`analyze.existing`; counted in the page). */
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
      if ((args[0] as { op?: string } | null)?.op === 'analyze.existing') (window as unknown as { scansAsked: number }).scansAsked++;
      (post as (...a: unknown[]) => void).apply(this, args);
    } as typeof post;
  });
});

/** `/` with Skadis picked and `file` dropped: the card that follows the wait, ready (the found card for a sure find). */
async function dropped(page: Page, file: File, card: 'seat' | 'found' = 'seat'): Promise<void> {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, file, card);
}

/**
 * `file` dropped with the worker's messages held, and its answers passed one by one until the example connectors are
 * drawn: the scan is then with the worker, its answer and its progress reports held until `worker.release()`, and the
 * wait card stays.
 */
async function droppedToHeldScan(page: Page, file: File): Promise<void> {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await worker.hold();
  await dropFile(page, file.name, file.bytes);
  const canvas = canvasOf(page);
  for (let passed = 0; ; passed++) {
    if (passed > 40) throw new Error('the example connectors were never drawn');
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
  await dropped(page, await hooked(), 'found');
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
  await dropped(page, await hooked(), 'found');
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

/** The found card's heading and bar at 390 × 844 on a touch screen, in px, as measured (DESIGN §9.9 states them). */
const [FOUND_HEAD, FOUND_BAR] = [105, 113];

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
    await dropped(page, pegs, 'found');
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
    // The part that comes back is kept as it is: the seat card, not the card that asks.
    await seated(page);
    await expect(asks(page)).toHaveCount(0);
  }
});

test('a double click on Remove them removes them and stops nothing', async ({ page }) => {
  // A sure find: the found card comes first (R1b4), and `openOldMount` presses its primary.
  await dropped(page, await hooked(), 'found');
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
  await dropped(page, await hooked(), 'found');
  const canvas = canvasOf(page);
  const view = page.getByTestId('viewer');
  const label = await view.getAttribute('aria-label');
  expect(label).toContain('76 triangles');
  const uploads = await canvas.getAttribute('data-model-uploads');
  await openOldMount(page);
  await expect(canvas).toHaveAttribute('data-board', '0');
  await page.getByTestId('g-back').click();
  // The card it was opened from, with everything under it drawn again.
  await expect(asks(page).locator('#g-title')).toHaveText(FOUND_TITLE);
  await expect(page.getByTestId('g-removed')).toHaveCount(0);
  await foundCard(page);
  await expect(view).toHaveAttribute('aria-label', label ?? '');
  await expect(canvas).toHaveAttribute('data-model-uploads', uploads ?? '');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  for (const hook of ['data-filled', 'data-arrow', 'data-board', 'data-example-triangles']) await expect(canvas, hook).not.toHaveAttribute(hook, '0', { timeout: 30_000 });
});

test('Put them back restores the part', async ({ page }) => {
  await dropped(page, await hooked(), 'found');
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
  // The part has its connectors again, kept until the user says otherwise: the seat card, whose link opens the card
  // on them.
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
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
  await foundCard(page);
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
  await dropped(page, await hooked(), 'found');
  await keepThem(page);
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

// --- The connectors skadify finds itself (DESIGN §8.1, §8.4): the wait for the scan, the card a sure find brings, and
// the seat card's line and its link ---

const staticHooks = (): File => ({ name: 'withSkadisHooks.stl', bytes: new Uint8Array(readFileSync(new URL('../test/fixtures/static/withSkadisHooks.stl', import.meta.url))) });
const lip = async (): Promise<File> => ({ name: 'lip.stl', bytes: binaryStl(await withOldHooksLip()) });
const plain = async (): Promise<File> => ({ name: 'slab.stl', bytes: binaryStl(await slab()) });
const checked = (page: Page): Locator => page.getByTestId('g-old-mount-list').locator('[aria-checked="true"]');

test('a part with old hooks: the found card comes with the focus on its title, its button shows what would come off, Back returns to it, and after Remove them the line is gone', async ({ page }) => {
  await dropped(page, await hooked(), 'found');
  await found(page, 'sure');
  const card = asks(page);
  const canvas = canvasOf(page);
  await expect(card).toHaveAttribute('data-found', 'sure');
  await expect(card.locator('#g-title')).toHaveText(FOUND_TITLE);
  await expect(card.locator('#g-title')).toBeFocused();
  await expect(card.locator('.g-help')).toHaveText(FOUND_HELP);
  await expect(card.locator('.g-beta')).toHaveText('Beta');
  // Its primary shows and removes nothing yet, so it has the link's words alone; the second button keeps them.
  await expect(showFirst(page)).toHaveText(LINK);
  await expect(keep(page)).toHaveText('Keep them');
  await expect(keep(page)).toBeEnabled();
  await expect(page.getByTestId('g-back')).toBeVisible();
  // The seat card has not been shown: nothing of it is on the page.
  for (const id of ['g-seat', 'g-seat-good', 'g-seat-no', 'g-found', 'g-old-mount-link']) await expect(page.getByTestId(id), id).toHaveCount(0);
  expect(await scans(page)).toBe(1);

  await showFirst(page).click();
  await oldMountReady(page);
  await expect(page.getByTestId('g-old-mount').locator('#g-title')).toBeFocused();
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText('This removes 4 pieces that stick out up to 10.6 mm.');
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(canvas).toHaveAttribute('data-model-triangles', '76');
  // Back from the marking card is the card that asked, with nothing removed and no second scan.
  await page.getByTestId('g-back').click();
  await foundCard(page);
  await expect(card.locator('#g-title')).toHaveText(FOUND_TITLE);
  await expect(card.locator('#g-title')).toBeFocused();
  await expect(page.getByTestId('g-removed')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  await expect(canvas).toHaveAttribute('data-model-triangles', '76');
  expect(await scans(page)).toBe(1);
  await showFirst(page).click();
  await oldMountReady(page);

  // The cleaned part is scanned in its turn, and its card is the seat card.
  await removed(page);
  await expect(page.getByTestId('g-removed')).toContainText('skadify removed the old connectors.');
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(card).toHaveCount(0);
  await found(page, 'none');
  await expect(said(page)).toHaveText('');
  await expect(note(page).locator('.g-beta')).toHaveCount(0);
  await expect(show(page)).toHaveCount(0);
  expect(await scans(page)).toBe(2);
});

test('while the scan is out the wait card stays and says what it checks, with a bar; the answer brings one card with the focus on its title', async ({ page }) => {
  test.setTimeout(60_000);
  for (const part of [
    { file: await hooked(), card: 'found' },
    { file: await plain(), card: 'seat' },
  ] as const) {
    await droppedToHeldScan(page, part.file);
    const wait = page.getByTestId('g-wait');
    // The example is drawn already: the scan goes to the worker after it. The card is still the wait card.
    await expect(canvasOf(page)).not.toHaveAttribute('data-example-triangles', '0');
    await expect(screen(page)).toHaveAttribute('data-screen', 'wait');
    await expect(wait.locator('#g-title')).toHaveText('Working…');
    await expect(wait.locator('#g-title')).toBeFocused();
    for (const id of ['g-seat', 'g-seat-good', 'g-seat-no', 'g-found', 'g-found-card']) await expect(page.getByTestId(id), id).toHaveCount(0);
    // The scan sets nothing under way: the strip reads READY with no bar of its own, and nothing offers to cancel.
    await expect(page.getByTestId('status-text')).toHaveText('READY');
    for (const id of ['status-progress', 'cancel', 'g-cancel', 'g-back']) await expect(page.getByTestId(id), id).toHaveCount(0);
    // Said once the scan has been out for 300 ms, in a live line of the card, with a bar the sentence names. The
    // worker's reports are held with its answer, so the bar has no value: it says only that something is under way.
    await expect(scanLine(page)).toHaveRole('status');
    await expect(scanLine(page)).toHaveText(CHECKING);
    await expect(wait.getByTestId('g-scan')).toHaveCount(1);
    await expect(wait.getByTestId('g-scan-bar')).toBeVisible();
    await expect(scanBar(page)).toHaveAccessibleName(CHECKING);
    await expect(scanBar(page)).not.toHaveAttribute('value');
    expect(await scanBar(page).evaluate((bar) => (bar as HTMLProgressElement).position)).toBe(-1);
    await expect(wait.locator('#g-title')).toHaveText('Working…');
    await expect(wait.locator('#g-title')).toBeFocused();
    await expect(screen(page)).toHaveAttribute('data-screen', 'wait');

    // The answer brings one card, with the focus on its title.
    await worker.release();
    if (part.card === 'found') {
      await foundCard(page);
      await expect(asks(page).locator('#g-title')).toHaveText(FOUND_TITLE);
      await expect(asks(page).locator('#g-title')).toBeFocused();
      await expect(page.getByTestId('g-seat')).toHaveCount(0);
    } else {
      await seated(page);
      await expect(page.getByTestId('g-seat').locator('#g-title')).toHaveText(SEAT_TITLE);
      await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
      await expect(page.getByTestId('g-seat-good')).toBeEnabled();
      await found(page, 'none');
      await expect(asks(page)).toHaveCount(0);
    }
    await expect(scanLine(page)).toHaveCount(0);
    await expect(scanBar(page)).toHaveCount(0);
    expect(await scans(page)).toBe(1);
  }
});

test('Cancel goes from the wait card under the focus: the focus is on the card’s title, not on the page', async ({ page }) => {
  test.setTimeout(60_000);
  const file = await hooked();
  // `left`: the user took the focus off Cancel again while it was there, to nothing, as a click on the page does.
  for (const left of [false, true]) {
    await openGuided(page);
    await viewerReady(page);
    await pickBoardCard(page);
    await worker.hold();
    await dropFile(page, file.name, file.bytes);
    const wait = page.getByTestId('g-wait');
    const cancel = wait.getByTestId('g-cancel');
    const onPage = (): Promise<boolean> => page.evaluate(() => document.activeElement === document.body);
    // The worker's answers are passed one at a time. With the file read and the analysis under way the card is
    // "Working…" with Cancel, which takes the focus as a keyboard user would give it; then on, until Cancel has gone.
    let focused = false;
    for (let passed = 0; ; passed++) {
      if (passed > 40) throw new Error('the wait card’s Cancel never went');
      await expect.poll(worker.answers, { intervals: [20, 50, 100], timeout: 30_000 }).toBeGreaterThan(0);
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
      const there = (await cancel.count()) === 1;
      if (!focused && there && (await screen(page).getAttribute('data-screen')) === 'wait') {
        await cancel.focus();
        await expect(cancel).toBeFocused();
        expect(await focusOf(page)).toBe('g-cancel');
        if (left) {
          await cancel.blur();
          expect(await onPage()).toBe(true);
        }
        focused = true;
      } else if (focused && !there) break;
      await worker.pass();
    }
    // The analysis has ended and the scan's answer is held: the card is the same wait card, without Cancel. The focus
    // that was on Cancel is on the card's title; the one the user had taken off it is where they left it.
    await expect(screen(page)).toHaveAttribute('data-screen', 'wait');
    await expect(page.getByTestId('status-text')).toHaveText('READY');
    await expect(page.getByTestId('g-cancel')).toHaveCount(0);
    await expect(wait.locator('#g-title')).toHaveText('Working…');
    for (const id of ['g-seat', 'g-found-card']) await expect(page.getByTestId(id), id).toHaveCount(0);
    if (left) expect(await onPage()).toBe(true);
    else {
      await expect(wait.locator('#g-title')).toBeFocused();
      expect(await focusOf(page)).toBe('g-title');
    }

    // The answer brings the found card, with the focus on its title, as from any wait.
    await worker.release();
    await foundCard(page);
    await expect(asks(page).locator('#g-title')).toBeFocused();
    expect(await scans(page)).toBe(1);
  }
});

test('a small part is not told it is being checked: the sentence and the bar come only with a scan that has been out for 300 ms', async ({ page }) => {
  // The page counts the timers of the scan's own delay (CHECKING_AFTER_MS, which foundMount.test holds to 300) that
  // are set and that run, so the test does not rest on how fast this machine answers a scan: whether the sentence was
  // said and the bar drawn is held to whether the scan's timer ran.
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
  // Every text the wait card's line ever has, from the drop on; whether its bar was ever on the page; and whether
  // either was ever anywhere but on the wait card.
  await page.evaluate(() => {
    const seen = { texts: [] as string[], bar: false, elsewhere: false };
    Object.assign(window, { scanSeen: seen });
    new MutationObserver(() => {
      const line = document.querySelector('[data-testid="g-scan"]');
      const bar = document.querySelector('[data-testid="g-scan-bar"]');
      const text = line?.textContent ?? '';
      if (seen.texts[seen.texts.length - 1] !== text) seen.texts.push(text);
      if (bar) seen.bar = true;
      for (const el of [line, bar]) if (el && !el.closest('[data-testid="g-wait"]')) seen.elsewhere = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await dropTo(page, await hooked(), 'found');
  await found(page, 'sure');
  const { seen, timers } = await page.evaluate(() => {
    const w = window as unknown as { scanSeen: { texts: string[]; bar: boolean; elsewhere: boolean }; checkingTimers: { set: number; ran: number } };
    return { seen: { ...w.scanSeen, texts: w.scanSeen.texts.filter((t) => t !== '') }, timers: w.checkingTimers };
  });
  // One scan, one timer. A scan of a few milliseconds is answered long before it runs, and the wait shows its spinner
  // to the end; on a machine so loaded that it ran, the sentence and the bar came, and then the card.
  expect(timers.set).toBe(1);
  expect(timers.ran).toBeLessThanOrEqual(1);
  expect(seen.texts).toEqual(timers.ran === 0 ? [] : [CHECKING]);
  expect(seen.bar).toBe(timers.ran === 1);
  expect(seen.elsewhere).toBe(false);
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
    if (part.tier === 'sure') {
      // A sure find asks on a card of its own, whose primary is the link.
      await dropped(page, await part.file(), 'found');
      await found(page, 'sure');
      await expect(asks(page).locator('.g-help')).toHaveText(FOUND_HELP);
      await expect(asks(page).locator('.g-beta')).toHaveText('Beta');
      await expect(showFirst(page)).toHaveText(LINK);
      await showFirst(page).click();
      await oldMountReady(page);
    } else {
      await dropped(page, await part.file());
      await found(page, part.tier);
      await expect(asks(page)).toHaveCount(0);
      await expect(said(page)).toHaveText(withBeta(part.sentence));
      await expect(note(page).locator('.g-beta')).toHaveText('Beta');
      await showFound(page);
    }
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

test('a plain part: the seat card has the button, in view without scrolling at 390 and at 360 wide, and Looks good! is the one primary @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (phone ? target.tap() : target.click());
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const seat = page.getByTestId('g-seat');
  const button = page.getByTestId('g-old-mount-link');
  const [no, good] = [page.getByTestId('g-seat-no'), page.getByTestId('g-seat-good')];
  await page.setViewportSize({ width: 390, height: 844 });
  await dropped(page, await plain());
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(seat.locator('#g-title')).toHaveText(SEAT_TITLE);
  // The button is on the plain seat card, in its bar, with nothing pressed first: a bordered button with the Beta mark
  // inside it, which is what tells it from "No, this isn't right" beside it.
  await expect(seat.locator('.g-bar').getByTestId('g-old-mount-link')).toHaveCount(1);
  await expect(button).toHaveClass('button');
  await expect(button).toBeEnabled();
  await expect(button.locator('.g-beta')).toHaveText('Beta');
  // Its name, as a screen reader says it and as its text reads: the label and the mark a space apart.
  await expect(button).toHaveAccessibleName('Remove connectors the part already has Beta');
  expect(await button.evaluate((el) => el.textContent)).toBe('Remove connectors the part already has Beta');
  expect(await button.evaluate((el) => (el.lastChild as Element).className)).toBe('g-beta');
  await expect(no.locator('.g-beta')).toHaveCount(0);
  await expect(good.locator('.g-beta')).toHaveCount(0);
  await expect(seat.locator('.g-bar .g-beta')).toHaveCount(1);
  // "Looks good!" is the one coloured button of the bar.
  expect(await seat.locator('.g-bar .g-go').evaluateAll((all) => all.map((el) => el.getAttribute('data-testid')))).toEqual(['g-seat-good']);
  // In the bar's order it stands between "No, this isn't right" and "Looks good!".
  expect(await seat.locator('.g-bar button').evaluateAll((all) => all.map((el) => el.getAttribute('data-testid')))).toEqual(['g-back', 'g-seat-no', 'g-old-mount-link', 'g-seat-good']);

  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 780 },
    { width: 360, height: 648 },
  ]) {
    const at = `${size.width} × ${size.height}`;
    await page.setViewportSize(size);
    await seated(page);
    await expect(button, at).toBeInViewport({ ratio: 1 });
    await expect(good, at).toBeInViewport({ ratio: 1 });
    const [b, g, n, bar] = [await boxOf(button), await boxOf(good), await boxOf(no), await boxOf(seat.locator('.g-bar'))];
    info.annotations.push({ type: 'the seat card with the button', description: `${at}: the button ${b.width} × ${b.height} at x ${b.x}, y ${b.y}; the bar ${bar.height} px` });
    // A full tap high, and on one line: its label's own box is one line of text high.
    expect(b.height, at).toBeGreaterThanOrEqual(44);
    expect(b.height, at).toBeLessThan(50);
    expect(await button.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top / 8))).size;
    }), `${at}: the lines of the button`).toBe(1);
    expect(b.x, at).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, at).toBeLessThanOrEqual(size.width);
    // On a row of its own under "No, this isn't right" and above "Looks good!".
    expect(b.y, at).toBeGreaterThanOrEqual(n.y + n.height);
    expect(b.y + b.height, at).toBeLessThanOrEqual(g.y);
    // The bar ends at the screen's foot, and the page does not scroll.
    expect(Math.abs(bar.y + bar.height - size.height), at).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), at).toEqual([size.width, size.height]);
  }

  // One press opens the marking card straight from the plain seat card, and Back returns to it.
  await page.setViewportSize({ width: 390, height: 844 });
  await seated(page);
  await tap(button);
  await oldMountReady(page);
  await expect(page.getByTestId('g-old-mount').locator('#g-title')).toHaveText('Which surface has the old connectors?');
  await tap(page.getByTestId('g-back'));
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(seat.locator('#g-title')).toHaveText(SEAT_TITLE);
  await expect(no).toBeVisible();
  await seated(page);
  await expect(button).toBeEnabled();

  if (!phone) {
    // On a desktop the bar is one line: Back, "No, this isn't right", the button, "Looks good!".
    await page.setViewportSize({ width: 1280, height: 800 });
    await seated(page);
    const [b, g, n] = [await boxOf(button), await boxOf(good), await boxOf(no)];
    expect(Math.abs(b.y - n.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.y + b.height / 2 - (g.y + g.height / 2))).toBeLessThanOrEqual(2);
    expect(b.x).toBeGreaterThanOrEqual(n.x + n.width);
    expect(b.x + b.width).toBeLessThanOrEqual(g.x);
    // A narrower window or a tablet held upright (768 wide): the bar's middle wraps, and the button has the row under
    // "No, this isn't right". Whole, on one line, over nothing, and the page does not scroll.
    await page.setViewportSize({ width: 768, height: 1024 });
    await seated(page);
    await expect(button).toBeInViewport({ ratio: 1 });
    await expect(good).toBeInViewport({ ratio: 1 });
    const [wb, wg, wn, wbar] = [await boxOf(button), await boxOf(good), await boxOf(no), await boxOf(seat.locator('.g-bar'))];
    info.annotations.push({ type: 'the seat card with the button', description: `768 × 1024: the button ${wb.width} × ${wb.height} at x ${wb.x}, y ${wb.y}; the bar ${wbar.height} px` });
    expect(wb.height).toBeLessThan(50);
    expect(await button.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top / 8))).size;
    }), '768 × 1024: the lines of the button').toBe(1);
    const apart = (a: typeof wb, c: typeof wb): boolean => a.x + a.width <= c.x || c.x + c.width <= a.x || a.y + a.height <= c.y || c.y + c.height <= a.y;
    expect(apart(wb, wn), 'the button and "No, this isn’t right"').toBe(true);
    expect(apart(wb, wg), 'the button and "Looks good!"').toBe(true);
    expect(apart(wn, wg), '"No, this isn’t right" and "Looks good!"').toBe(true);
    expect(wbar.height, 'the bar at 768 wide').toBeLessThanOrEqual(116);
    expect(Math.abs(wbar.y + wbar.height - 1024)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([768, 1024]);
  }
});

test('Keep them: the seat card with its line and link, Looks good! goes on, and Back shows the seat card again, not the found card @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (phone ? target.tap() : target.click());
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const size = { width: 390, height: 844 };
  // The desktop project runs it at the phone's size with a mouse.
  await page.setViewportSize(size);
  await dropped(page, await hooked(), 'found');
  // From here on the page counts each time the found card comes.
  await page.evaluate(() => {
    const came = { count: 0, on: true };
    Object.assign(window, { foundCards: came });
    new MutationObserver(() => {
      const on = document.querySelector('[data-testid="g-found-card"]') !== null;
      if (on && !came.on) came.count++;
      came.on = on;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const again = (): Promise<number> => page.evaluate(() => (window as unknown as { foundCards: { count: number } }).foundCards.count);
  const card = asks(page);
  const [head, bar, first, second] = [await boxOf(card.locator('.g-head')), await boxOf(card.locator('.g-bar')), await boxOf(showFirst(page)), await boxOf(keep(page))];
  info.annotations.push({ type: 'the found card', description: `${size.width} × ${size.height}: heading ${head.height} px, bar ${bar.height} px` });
  // Both buttons are in view, and the page does not scroll.
  for (const [name, box] of [['Show what would come off', first], ['Keep them', second]] as const) {
    expect(box.x, name).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, name).toBeLessThanOrEqual(size.width);
    expect(box.y, name).toBeGreaterThanOrEqual(head.y + head.height);
    expect(box.y + box.height, name).toBeLessThanOrEqual(size.height);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(size.height);
  if (phone) {
    // As read at 390 × 844 and written into DESIGN §9.9; each button a full tap high.
    expect(Math.abs(head.height - FOUND_HEAD), `the heading is ${head.height} px`).toBeLessThanOrEqual(4);
    expect(Math.abs(bar.height - FOUND_BAR), `the bar is ${bar.height} px`).toBeLessThanOrEqual(4);
    for (const box of [first, second]) expect(box.height).toBeGreaterThanOrEqual(44);
  }

  await tap(keep(page));
  await seated(page);
  const seat = page.getByTestId('g-seat');
  await expect(seat.locator('#g-title')).toHaveText(SEAT_TITLE);
  await expect(seat.locator('#g-title')).toBeFocused();
  await expect(card).toHaveCount(0);
  // The primary stood where the seat card's now stands: the same row, ending at the bar's right as "Looks good!" does.
  // The seat card's bar has a row more than the found card's at this width: its button to the marking card has the
  // row "Keep them" had, and "No, this isn't right" stands on the row above it, centred as "Keep them" was.
  const [good, no, entry] = [await boxOf(page.getByTestId('g-seat-good')), await boxOf(page.getByTestId('g-seat-no')), await boxOf(page.getByTestId('g-old-mount-link'))];
  for (const [name, was, now] of [['Show what would come off', first, good], ['Keep them', second, entry]] as const) {
    expect(Math.abs(now.y - was.y), `${name}: its row`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(now.height - was.height), `${name}: its height`).toBeLessThanOrEqual(0.5);
  }
  expect(Math.abs(good.x + good.width - (first.x + first.width)), 'Show what would come off: its right edge').toBeLessThanOrEqual(0.5);
  expect(no.y + no.height, 'No, this isn’t right: the row above the button').toBeLessThanOrEqual(entry.y);
  expect(Math.abs(no.x + no.width / 2 - (second.x + second.width / 2)), 'Keep them: its centre').toBeLessThanOrEqual(0.5);
  // The found line, drawn with the answer in hand: a plain line read with the card, no live region. As a reader or a
  // copy gets it: the sentence, the mark and the link, each a space apart.
  await found(page, 'sure');
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(said(page)).not.toHaveAttribute('role');
  await expect(note(page).locator('.g-beta')).toHaveText('Beta');
  await expect(show(page)).toHaveText(LINK);
  await expect(show(page)).toBeEnabled();
  expect(await note(page).evaluate((line) => line.textContent)).toBe(`${SURE} Beta ${LINK}`);
  // The card's one help line is still its own, and the bar has its button to the marking card, as on every seat card.
  await expect(seat.locator('.g-help')).toHaveCount(1);
  await expect(seat.locator('.g-bar').getByTestId('g-old-mount-link')).toHaveCount(1);
  await expect(page.getByTestId('g-old-mount-link')).toHaveCount(1);

  // "Looks good!" goes on; the next card says nothing of it; Back shows the seat card and its line again.
  await tap(page.getByTestId('g-seat-good'));
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await expect(note(page)).toHaveCount(0);
  await tap(page.getByTestId('g-back'));
  await expect(seat).toBeVisible();
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await found(page, 'sure');
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(show(page)).toBeVisible();
  expect(await scans(page)).toBe(1);
  // A turn asks no scan either, and brings no card that asks: the part is the same, and it is kept.
  await tap(page.getByTestId('g-seat-no'));
  await tap(page.getByTestId('g-flip'));
  await seated(page);
  await found(page, 'sure');
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect(await scans(page)).toBe(1);
  expect(await again()).toBe(0);
});

test('Put them back brings the seat card with its line, not the found card', async ({ page }) => {
  await dropped(page, await hooked(), 'found');
  await found(page, 'sure');
  await openOldMount(page);
  await removed(page);
  await found(page, 'none');
  expect(await scans(page)).toBe(2);
  await page.getByTestId('g-put-back').click();
  await expect(canvasOf(page)).toHaveAttribute('data-model-triangles', '76', { timeout: 60_000 });
  // The part that comes back is scanned again, and counts as kept: its card is the seat card.
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(asks(page)).toHaveCount(0);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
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
  await foundCard(page);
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

test('on the detour the button opens the card on the found surface, and so does the line’s link', async ({ page }) => {
  await dropped(page, await lip());
  await found(page, 'maybe');
  await expect(show(page)).toBeVisible();
  const title = page.getByTestId('g-seat').locator('#g-title');
  const button = page.getByTestId('g-old-mount-link');
  await page.getByTestId('g-seat-no').click();
  // Each of them, pressed on the detour as it is first drawn: the card opens on the back wall, the list's second row.
  for (const link of ['g-old-mount-link', 'g-found-show']) {
    await expect(title).toHaveText('Click the side that goes on the board');
    await expect(said(page)).toHaveText(withBeta(MAYBE));
    await expect(note(page).locator('.g-beta')).toHaveText('Beta');
    await expect(show(page)).toHaveCount(1);
    await expect(show(page)).toHaveText(LINK);
    // The button, in the place the link had: the bar's last in the middle, bordered, with its own Beta mark.
    await expect(button).toHaveCount(1);
    await expect(button).toHaveClass('button');
    await expect(button.locator('.g-beta')).toHaveText('Beta');
    await expect(button).toHaveAccessibleName('Remove connectors the part already has Beta');
    expect(await button.evaluate((el) => el.textContent)).toBe('Remove connectors the part already has Beta');
    expect(await page.getByTestId('g-seat').locator('.g-bar-mid > *').last().getAttribute('data-testid')).toBe('g-old-mount-link');
    await cardReady(page, link);
    await page.getByTestId(link).click();
    await oldMountReady(page);
    await expect(checked(page), link).toHaveText('● Surface B');
    await expect(status(page), link).toHaveText('This removes 3 pieces that stick out up to 10.6 mm.');
    // Back is the detour the card was opened from, whichever of the two opened it.
    await page.getByTestId('g-back').click();
  }
  await expect(title).toHaveText('Click the side that goes on the board');
  expect(await scans(page)).toBe(1);
});

test('the found card by keyboard alone', async ({ page }) => {
  await dropped(page, await hooked(), 'found');
  /** Tab, until the focus is on `id`. */
  const tabTo = async (id: string): Promise<void> => {
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      if ((await focusOf(page)) === id) return;
    }
    throw new Error(`Tab never reached ${id}: the focus is on ${await focusOf(page)}`);
  };
  // The card took the focus when it came, on its title.
  await expect(asks(page).locator('#g-title')).toBeFocused();
  await tabTo('g-found-go');
  await page.keyboard.press('Enter');
  await oldMountReady(page);
  await expect(page.getByTestId('g-old-mount').locator('#g-title')).toBeFocused();
  await expect(checked(page)).toHaveText('● Surface A');
  // Back, by the keyboard: the card that asked, with the focus on its title again.
  await page.keyboard.press('Shift+Tab');
  for (let i = 0; i < 12 && (await focusOf(page)) !== 'g-back'; i++) await page.keyboard.press('Tab');
  expect(await focusOf(page)).toBe('g-back');
  await page.keyboard.press('Enter');
  await foundCard(page);
  await expect(asks(page).locator('#g-title')).toBeFocused();
  await tabTo('g-found-keep');
  await page.keyboard.press('Enter');
  // The seat card, with the focus on its title; Tab reaches the line's link, and Enter opens the card from there too.
  await seated(page);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toHaveText(SEAT_TITLE);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  await tabTo('g-found-show');
  await page.keyboard.press('Enter');
  await oldMountReady(page);
  await expect(page.getByTestId('g-old-mount').locator('#g-title')).toBeFocused();
  await expect(checked(page)).toHaveText('● Surface A');
  expect(await scans(page)).toBe(1);
});

/**
 * The triangles of the part whose scan the bar is read on: large enough for the scan's pace to yield more than once
 * (a report goes out only when it does, every 25 ms at most), small enough to load in a few seconds. At 200 000 the
 * scan sent 14 to 19 reports on the machine this was written on.
 */
const BAR_PART = 200_000;

test('the bar moves: the scan reports fractions, and the bar’s value only rises', async ({ page }, info) => {
  test.setTimeout(120_000);
  // Through the drop card's Choose a file, from a file on disk: a part this size is not sent through the page's
  // script. Nothing leaves the machine. The file is in the run's output directory, whose path is plain ASCII (the
  // chooser reads nothing from a path through this test's own, whose name carries the title's "’"), and it is there
  // until the test ends: the page reads it when it loads it.
  const path = join(info.project.outputDir, `pegs-${BAR_PART}-${info.parallelIndex}.stl`);
  try {
    writeFileSync(path, await bigWithPegs(BAR_PART));
    await openGuided(page);
    await viewerReady(page);
    await pickBoardCard(page);
    await worker.hold();
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('g-choose').click();
    await (await chooser).setFiles(path);
    await barRises(page, info);
  } finally {
    rmSync(path, { force: true });
  }
});

/** The rest of that test, from the file chosen with the worker's messages held. */
async function barRises(page: Page, info: TestInfo): Promise<void> {
  // The worker's answers, passed one by one until the scan is asked for: from there every message is the scan's.
  for (let passed = 0; ; passed++) {
    if (passed > 40) throw new Error('the scan was never asked for');
    await expect.poll(worker.answers, { intervals: [20, 50, 100], timeout: 60_000 }).toBeGreaterThan(0);
    // What the last answer led to is posted a frame later.
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
    if ((await scans(page)) > 0) break;
    await worker.pass();
  }
  // The 300 ms pass, and the scan ends in the worker: its reports and its answer are held, in the order they came.
  await expect(scanLine(page)).toHaveText(CHECKING);
  await expect(scanBar(page)).not.toHaveAttribute('value');
  await expect.poll(worker.answers, { intervals: [50, 100, 250], timeout: 60_000 }).toBe(1);
  // Given to the page one at a time, the bar read after each. A report's fraction is the bar's value; the answer takes
  // the wait card away.
  const values: number[] = [];
  for (let left = 1; left > 0; ) {
    left = await worker.one();
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
    const value = await page.evaluate(() => document.querySelector('[data-testid="g-scan-bar"]')?.getAttribute('value') ?? null);
    if (value !== null) values.push(Number(value));
    if (left > 0) await expect(screen(page), 'the wait card stays until the answer').toHaveAttribute('data-screen', 'wait');
  }
  info.annotations.push({ type: 'the bar’s values', description: values.join(', ') });
  const distinct = [...new Set(values)];
  expect(distinct.length, `the bar’s values: ${values.join(', ')}`).toBeGreaterThanOrEqual(2);
  for (const [i, value] of values.entries()) {
    expect(value, `value ${i}`).toBeGreaterThan(0);
    expect(value, `value ${i}: never full before the answer`).toBeLessThan(1);
    if (i > 0) expect(value, `value ${i}: never lower than the one before`).toBeGreaterThanOrEqual(values[i - 1] ?? NaN);
  }
  await worker.release();
  await foundCard(page);
  await expect(asks(page).locator('#g-title')).toBeFocused();
  await expect(scanBar(page)).toHaveCount(0);
  expect(await scans(page)).toBe(1);
}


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
    await dropped(page, await hooked(), 'found');
    await keepThem(page);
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
  await dropped(page, { name: 'shelf.stl', bytes: binaryStl(hooksOnSmallSide()) }, 'found');
  await found(page, 'sure');
  // Kept, the seat card shows the side the analysis picks with the hooks on.
  await keepThem(page);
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
  await dropped(page, { name: 'bar.stl', bytes: binaryStl(hooksOnThinSide()) }, 'found');
  await found(page, 'sure');
  await keepThem(page);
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

/** The height (model Z, mm) of the example's centre. */
const exampleZ = async (page: Page): Promise<number> => Number(((await canvasOf(page).getAttribute('data-example-at')) ?? '').split(',')[2]);

test('after Remove them a part hooked upside down in its file is shown the way its old hooks held it', async ({ page }) => {
  test.setTimeout(120_000);
  const canvas = canvasOf(page);
  // The shelf of the journey above with its lips standing above their stems: on its board it hung the file's −Z up.
  await dropped(page, { name: 'risen.stl', bytes: binaryStl(hooksRisen()) }, 'found');
  await found(page, 'sure');
  await showFirst(page).click();
  await oldMountReady(page);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 10 mm.');
  await removed(page);
  // The seat card is the one any removal brings: the side the hooks stood on, in the same words.
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  await expect(sideLine(page)).toHaveText('Back: the −Y side', { useInnerText: false });
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  // The example hooks go at the top of the part as it hangs. That top is the file's −Z, where the old lips' top was:
  // their centre is below the part's middle in the file, and above it the file's way up.
  expect(await exampleZ(page)).toBeLessThan(0);
});

test('a sure find on a part no hook fits: the card that asks for another side has the line, its link and the bar’s; a click picks a side @phone', async ({ page }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (phone ? target.tap() : target.click());
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const canvas = canvasOf(page);
  const seat = page.getByTestId('g-seat');
  const part: File = { name: 'plate.stl', bytes: binaryStl(hooksNoSeat()) };
  /** The part dropped: the found card, which a sure find brings whether or not a hook fits the side shown. */
  const asked = async (): Promise<void> => {
    await openGuided(page);
    await viewerReady(page);
    await pickBoardCard(page);
    await dropTo(page, part, 'found');
    await found(page, 'sure');
  };
  // "Keep them": the card that asks for another side, with the scan's answer on it.
  await asked();
  await tap(keep(page));
  await expect(seatHelp(page)).toHaveText(NO_HOOKS, { timeout: 60_000 });
  await found(page, 'sure');
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(seat.locator('#g-title')).toHaveText(ASKS_SIDE);
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  await expect(page.getByTestId('g-seat-no')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-example-triangles', '0');
  // The line, its link, and the bar's button: two ways into the marking card.
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(show(page)).toHaveText(LINK);
  await expect(show(page)).toBeEnabled();
  const barLink = page.getByTestId('g-old-mount-link');
  await expect(barLink).toHaveClass('button');
  await expect(barLink).toHaveAccessibleName('Remove connectors the part already has Beta');
  expect(await barLink.evaluate((el) => el.textContent)).toBe('Remove connectors the part already has Beta');
  await expect(seat.locator('.g-bar').getByTestId('g-old-mount-link')).toHaveCount(1);
  await expect(sideLine(page)).toHaveText('Back: the top (+Z)', { useInnerText: false });
  await expect(whose(page)).toHaveText('Found automatically', { useInnerText: false });
  const head = await boxOf(seat.locator('.g-head'));
  const bar = await boxOf(seat.locator('.g-bar'));
  const view = page.viewportSize()!;
  info.annotations.push({ type: 'the card that asks for another side, with the found line', description: `${view.width} × ${view.height}: heading ${head.height} px, bar ${bar.height} px` });
  if (phone) {
    // As read at 390 × 844 and written into DESIGN §9.9: the heading is the plain card's with the line (174 px), the
    // bar the detour's (202 px with the button a full tap high, where the link made it 191); the line's link is a full
    // tap high.
    expect(Math.abs(head.height - 174), `the heading is ${head.height} px`).toBeLessThanOrEqual(4);
    expect(Math.abs(bar.height - 202), `the bar is ${bar.height} px`).toBeLessThanOrEqual(4);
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
  // The bar's button is on the plain seat card as on every other.
  await expect(barLink).toHaveCount(1);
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

  // From a fresh drop: the found card's primary and "Remove them" give the seat card of the side the hooks stood on.
  await asked();
  await tap(showFirst(page));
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


// A slotted plate on a part's back (§8.1, §8.4): skadify's own, built by the registry, which Playwright cannot load,
// so the two parts are committed files (fixtures.test pins each to its function). On the slab the plate's back is a
// surface of the card's list; on the narrow slab it is not.
const staticPart = (name: string): File => ({ name, bytes: new Uint8Array(readFileSync(new URL(`../test/fixtures/static/${name}`, import.meta.url))) });
const plate = (): File => staticPart('withMulticonnectBacker.stl');
const OF_PLATE = 'This removes 1 piece that sticks out 6.5 mm.';

test('skadify’s own slotted plate: the found card asks, its button shows the plate in red, and Remove them takes it off', async ({ page }) => {
  test.setTimeout(90_000);
  await dropped(page, plate(), 'found');
  await found(page, 'sure');
  const card = asks(page);
  const canvas = canvasOf(page);
  await expect(card).toHaveAttribute('data-found', 'sure');
  await expect(card.locator('#g-title')).toHaveText(FOUND_TITLE);
  await expect(card.locator('.g-help')).toHaveText(FOUND_HELP);
  await expect(card.locator('.g-beta')).toHaveText('Beta');
  await expect(showFirst(page)).toHaveText(LINK);
  await expect(keep(page)).toHaveText('Keep them');
  await expect(canvas).toHaveAttribute('data-model-triangles', '844');
  expect(await scans(page)).toBe(1);

  // The card opens on the surface the plate stands on, which the list has.
  await showFirst(page).click();
  await oldMountReady(page);
  await expect(page.getByTestId('g-old-mount').locator('.g-beta')).toHaveText('Beta');
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(chip(page, 'picked')).toHaveCount(0);
  await expect(status(page)).toHaveText(OF_PLATE);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');

  // The cut part is a new model, scanned in its turn: the bare slab, with nothing found.
  await removed(page);
  await expect(page.getByTestId('g-removed')).toContainText('skadify removed the old connectors.');
  await expect(page.getByTestId('g-put-back')).toHaveText('Put them back');
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(card).toHaveCount(0);
  await found(page, 'none');
  await expect(said(page)).toHaveText('');
  await expect(show(page)).toHaveCount(0);
  expect(await scans(page)).toBe(2);
  await expect(canvas).toHaveAttribute('data-model-triangles', '12');
  // The side the plate stood on is on the board.
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(sideLine(page)).toHaveText('Back: the −Y side', { useInnerText: false });
  // The example connectors go at the top of the part as it hangs: the file stands as the plate's slots held it, and
  // their centre is above the part's middle.
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  expect(await exampleZ(page)).toBeGreaterThan(0);
});

test('after Remove them a slotted plate upside down in its file is shown the way its slots held it', async ({ page }) => {
  test.setTimeout(120_000);
  const canvas = canvasOf(page);
  // The plate of the journey above, its file turned half a turn about Y: on its board the part hung the file's −Z up.
  await dropped(page, { name: 'plate-turned.stl', bytes: stlTurned(plate().bytes, [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]) }, 'found');
  await found(page, 'sure');
  await expect(canvas).toHaveAttribute('data-model-triangles', '844');
  await expect(showFirst(page)).toHaveText(LINK);
  await showFirst(page).click();
  await oldMountReady(page);
  await expect(status(page)).toHaveText(OF_PLATE);
  await removed(page);
  // The seat card is the one any removal brings: the side the plate stood on, in the same words.
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  await expect(sideLine(page)).toHaveText('Back: the −Y side', { useInnerText: false });
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  // The example connectors go at the top of the part as it hangs. That top is the file's −Z, where the slots' round
  // tops are: their centre is below the part's middle in the file, and above it the file's way up.
  expect(await exampleZ(page)).toBeLessThan(0);
});

test('Keep them on a slotted plate: the seat card says what was found, and its link opens the card on the plate’s back', async ({ page }) => {
  await dropped(page, plate(), 'found');
  await keepThem(page);
  await found(page, 'sure');
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(note(page).locator('.g-beta')).toHaveText('Beta');
  await expect(show(page)).toHaveText(LINK);
  await showFound(page);
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText(OF_PLATE);
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
  // Back is the seat card, with its line; the card that asks does not come again.
  await page.getByTestId('g-back').click();
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(asks(page)).toHaveCount(0);
  await expect(said(page)).toHaveText(withBeta(SURE));
  await expect(canvasOf(page)).toHaveAttribute('data-model-triangles', '844');
  expect(await scans(page)).toBe(1);
});

test('a slotted plate whose back is not in the list: the card opens on the chip that names the surface skadify found', async ({ page }) => {
  await dropped(page, staticPart('plateOnNarrowSlab.stl'), 'found');
  await found(page, 'sure');
  await showFirst(page).click();
  await oldMountReady(page);
  // No surface is listed, so the one chip is the found surface's own, checked, with its preview.
  await expect(page.getByTestId('g-old-mount-list').getByRole('radio')).toHaveCount(1);
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await expect(chip(page, 'picked')).toHaveText('● The surface skadify found');
  await expect(status(page)).toHaveText(OF_PLATE);
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(go(page)).toBeEnabled();
});

test('slots in a part’s own wall: nothing is said (fork 3)', async ({ page }) => {
  await dropped(page, { name: 'slot.stl', bytes: binaryStl(await withProfileSlot(slotHalf())) });
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await found(page, 'none');
  await expect(said(page)).toHaveText('');
  await expect(note(page).locator('.g-beta')).toHaveCount(0);
  await expect(show(page)).toHaveCount(0);
  await expect(asks(page)).toHaveCount(0);
  expect(await scans(page)).toBe(1);
});

// One hook of skadify's own by itself (§8.1 step 7b): built by the registry, so a committed file (fixtures.test pins it
// to `withSkadisHook()`). It is said hedged on the seat card, and the link and "Remove them" do the rest.
test('one hook of skadify’s own: the seat card says it may have connectors, the link shows the hook in red, and Remove them takes it off', async ({ page }) => {
  test.setTimeout(90_000);
  const canvas = canvasOf(page);
  await dropped(page, staticPart('withSkadisHook.stl'));
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await found(page, 'maybe');
  await expect(asks(page)).toHaveCount(0);
  await expect(said(page)).toHaveText(withBeta(MAYBE));
  await expect(note(page).locator('.g-beta')).toHaveText('Beta');
  await expect(show(page)).toHaveText(LINK);
  await expect(canvas).toHaveAttribute('data-model-triangles', '416');
  expect(await scans(page)).toBe(1);

  // The link opens the marking card on the wall the hook stands on, the list's one row, with the hook in red.
  await showFound(page);
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(chip(page, 1)).toHaveCount(0);
  await expect(chip(page, 'picked')).toHaveCount(0);
  await expect(status(page)).toHaveText('This removes 1 piece that sticks out 9.8 mm.');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '400');
  await expect(go(page)).toBeEnabled();

  // The cut part is the bare box, scanned in its turn with nothing found; the side the hook stood on is on the board.
  await go(page).click();
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('g-removed')).toHaveText('skadify removed the old connectors. Put them back');
  await expect(canvas).toHaveAttribute('data-model-triangles', '12');
  await found(page, 'none');
  expect(await scans(page)).toBe(2);
  await expect(said(page)).toHaveText('');
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
});

// A hook and its tab of skadify's own, built on its side at the loosest fit (§8.1 step 5b): the tab is under the plain
// band and counts as its hook's mate, so the find is sure. Built by the registry, so a committed file (fixtures.test
// pins it to `withSkadisHookAndTab(0.1, 0.4)`).
test('a hook and its tab of skadify’s own, built on its side at the loosest fit: the card asks first, the button shows both in red, and Remove them takes them off', async ({ page }) => {
  test.setTimeout(90_000);
  const canvas = canvasOf(page);
  const part = staticPart('withSkadisHookAndTab.stl');
  // `dropped`'s steps without its wait for one card: a hedged find fails on the find, not on a timeout.
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropFile(page, part.name, part.bytes);
  await found(page, 'sure');
  await foundCard(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'found');
  await expect(asks(page).locator('#g-title')).toHaveText(FOUND_TITLE);
  await expect(asks(page).locator('.g-help')).toHaveText(FOUND_HELP);
  await expect(asks(page).locator('.g-beta')).toHaveText('Beta');
  await expect(showFirst(page)).toHaveText(LINK);
  await expect(keep(page)).toHaveText('Keep them');
  await expect(page.getByTestId('g-seat')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-model-triangles', '440');
  expect(await scans(page)).toBe(1);

  // The button opens the marking card on the hook's wall, the list's one row, with the hook and the tab in red.
  await showFirst(page).click();
  await oldMountReady(page);
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(chip(page, 1)).toHaveCount(0);
  await expect(chip(page, 'picked')).toHaveCount(0);
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 9.8 mm.');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '420');
  await expect(go(page)).toBeEnabled();

  // The cut part is the bare box, scanned in its turn with nothing found; the side they stood on is on the board.
  await go(page).click();
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('g-removed')).toHaveText('skadify removed the old connectors. Put them back');
  await seated(page);
  await expect(canvas).toHaveAttribute('data-model-triangles', '12');
  expect(await scans(page)).toBe(2);
  await found(page, 'none');
  await expect(said(page)).toHaveText('');
  await expect(asks(page)).toHaveCount(0);
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
});
