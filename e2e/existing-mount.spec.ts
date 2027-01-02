// Removing the connectors a part already has (DESIGN §8.1 to §8.4, §11.3): the wait for the scan that looks for them,
// with its sentence and its bar; the one card that follows it for a part on which something was found, with the old
// connectors already red, the question, "Keep them" and "Remove them"; the button in the seat card's bar for what the
// scan missed, the marking card with its red preview and its click on the part, with no list in sight (its surfaces are
// the keyboard's group, drawn only while focused), what is said after a removal and "Put them back"; the side the
// connectors were cut off as the seat afterwards (§6.6), and the card that asks for another side, with the button and
// its click (§8.4). At `/`, the one page visitors get.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { NO_PACE } from '../src/geom/pace.ts';
import { LIMITS } from '../src/io/limits.ts';
import { parse3mf } from '../src/io/threemf/read.ts';
import { bigWithPegs, binaryStl, boundsOf, hooksNoSeat, hooksOnSmallSide, hooksOnThinSide, hooksRisen, objFile, scaled, slab, slotWallThird, solidOf, stlTurned, withHooksOnPad, withOldHooks, withOldHooksAndOpen, withOldHooksLip, withOldHooksOpen, withPegsAt, withProfileSlot, withStackedTabs, withThirdPartyPegs, slotHalf } from '../test/fixtures/gen.ts';
import { answerUse, askedCard, built, cardReady, dropFile, dropTo, holdableWorker, inDrawer, keepThem, looksGood, markOnPart, oldMountReady, openGuided, openHandPlacement, openOldMount, pickBoardCard, redSpan, screens, seated, toDownload, viewerReady, workerIdle } from './helpers.ts';

type File = { name: string; bytes: Uint8Array };
const hooked = async (): Promise<File> => ({ name: 'hooked.stl', bytes: binaryStl(await withOldHooks()) });

const canvasOf = (page: Page): Locator => page.getByTestId('viewer-canvas');
const status = (page: Page): Locator => page.getByTestId('g-old-mount-status');
const chip = (page: Page, id: number | 'picked'): Locator => page.getByTestId(`g-old-mount-row-${id}`);
const go = (page: Page): Locator => page.getByTestId('g-old-mount-go');
/** What the view draws of the step under the card: each is 0 while the card is open. */
const UNDER = ['data-filled', 'data-arrow', 'data-board', 'data-side-outlines', 'data-hover-tint', 'data-example-triangles', 'data-connector-triangles'];

const CHECKING = 'Checking for connectors the part already has…';
/** The card's two faces (§8.2): opened by the scan it asks; opened by the seat card's button it only marks. */
const ASKS_TITLE = 'Remove the old connectors first?';
const MARK_TITLE = 'Which surface has the old connectors?';
const MARK_HELP = 'Click the flat surface they stand on.';
const ASKS_HELP = `The side that goes on the board is easier to find without them. ${MARK_HELP}`;
const SEAT_TITLE = 'Here’s how it will hang';
const OF_HOOKS = 'This removes 4 pieces that stick out up to 10.6 mm.';
/** The marking card, "Keep them" on it when it asks, the seat card's button that opens it, and the screen the page is on. */
const marking = (page: Page): Locator => page.getByTestId('g-old-mount');
const keep = (page: Page): Locator => page.getByTestId('g-found-keep');
const entry = (page: Page): Locator => page.getByTestId('g-old-mount-link');
const screen = (page: Page): Locator => page.getByTestId('guided');
/** The wait card's line that says what the scan checks, and its bar. */
const scanLine = (page: Page): Locator => page.getByTestId('g-scan');
const scanBar = (page: Page): Locator => page.getByTestId('g-scan-bar');
const focusOf = (page: Page): Promise<string> => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.id ?? document.activeElement?.tagName ?? 'none');
/** The group of surfaces: the keyboard's way in, clipped to one pixel until the focus is inside it. */
const list = (page: Page): Locator => page.getByTestId('g-old-mount-list');
/** The group is out of sight: its box is one pixel at most, and the page is no larger than the screen for it. */
async function listHidden(page: Page, what: string): Promise<void> {
  const box = (await list(page).boundingBox())!;
  expect([box.width <= 1, box.height <= 1], `${what}: the surfaces’ group is out of sight (${box.width} × ${box.height})`).toEqual([true, true]);
}
/** The group is drawn: each chip a full target high and inside the screen. */
async function listDrawn(page: Page, what: string): Promise<void> {
  const size = page.viewportSize()!;
  for (const radio of await list(page).getByRole('radio').all()) {
    const box = (await radio.boundingBox())!;
    expect(box.height, `${what}: a chip’s height`).toBeGreaterThanOrEqual(44);
    expect([box.x >= 0, box.y >= 0, box.x + box.width <= size.width, box.y + box.height <= size.height], `${what}: a chip inside the screen`).toEqual([true, true, true, true]);
  }
}
/** A surface chosen as a keyboard user does: the focus on its chip, and Enter. The card is ready again after it. */
async function choose(page: Page, id: number | 'picked'): Promise<void> {
  await chip(page, id).focus();
  await page.keyboard.press('Enter');
  await expect(chip(page, id)).toHaveAttribute('aria-checked', 'true');
  await oldMountReady(page);
}
/** What a click on the red must leave as it is: the status line, the red, the clicks counted and the camera. */
async function shown(page: Page) {
  const canvas = canvasOf(page);
  return { status: await status(page).textContent(), red: await canvas.getAttribute('data-removal-triangles'), marks: await marking(page).getAttribute('data-marks'), camera: await canvas.getAttribute('data-camera-from'), checked: await page.evaluate(() => document.querySelector('[data-testid="g-old-mount-list"] [aria-checked="true"]')?.getAttribute('data-testid') ?? null) };
}
/** A click, or a tap, on the red: both of its questions to the worker answered, and a frame drawn. */
async function pressRed(page: Page, tap = false): Promise<void> {
  const red = await redSpan(page);
  expect(red.count, 'red in sight').toBeGreaterThan(30);
  const before = await worker.seen();
  await (tap ? page.touchscreen.tap(...red.at) : page.mouse.click(...red.at));
  // The ray hit (the red is the part) and the surface under it was asked for: then nothing more is out.
  await expect.poll(worker.seen, { message: 'the ray of the press on the red has answered', intervals: [20, 50, 100], timeout: 30_000 }).toBeGreaterThan(before);
  await workerIdle(page);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
}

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

/** `/` with Skadis picked and `file` dropped: the card that follows the wait, ready (the card that asks, for a find). */
async function dropped(page: Page, file: File, card: 'seat' | 'asked' = 'seat'): Promise<void> {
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

test('the card shows it, one press removes it; the download says it', async ({ page }) => {
  test.setTimeout(90_000);
  await dropped(page, await hooked(), 'asked');
  await openOldMount(page);
  await expect(page.getByTestId('guided')).toHaveAttribute('data-screen', 'old-mount');
  const card = page.getByTestId('g-old-mount');
  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  await expect(card.locator('.g-help')).toHaveText(ASKS_HELP);
  await expect(card.locator('.g-beta')).toHaveText('Beta');
  await expect(card.getByTestId('g-key')).toHaveText('Comes off');
  await expect(page.getByTestId('g-old-mount-list')).toHaveAccessibleName('Surfaces with something sticking out');
  await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'true');
  await expect(chip(page, 0)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText(OF_HOOKS);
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

// J5 (owner, 2027-01-01, the third user): two pegs 8 mm wide off the 40 mm lattice. The scan says nothing of them.
test('connectors skadify misses: the button, a click on the surface, Remove them', async ({ page }) => {
  test.setTimeout(90_000);
  const seen = await screens(page);
  await dropped(page, { name: 'pegs.stl', bytes: binaryStl(await withPegsAt([[-33, 11], [27, 11]], { w: 8 })) });
  const canvas = canvasOf(page);
  // One scan, nothing found: the seat card, and no card asked on the way.
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect(await scans(page)).toBe(1);
  expect((await seen()).filter((r) => r.screen === 'old-mount')).toEqual([]);
  await expect(page.getByTestId('g-removed')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-model-triangles', '44');

  // The button opens the card without the question, on the list's first surface: the pegs' wall, with the pegs red.
  await entry(page).click();
  await oldMountReady(page);
  const card = marking(page);
  await expect(card.locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(card.locator('.g-help')).toHaveText(MARK_HELP);
  await expect(keep(page)).toHaveCount(0);
  await expect(chip(page, 0)).toHaveText('● Surface A');
  const ofPegs = 'This removes 2 pieces that stick out up to 10 mm.';
  await expect(status(page)).toHaveText(ofPegs);
  await expect(canvas).toHaveAttribute('data-removal-triangles', '24');
  await expect(go(page)).toBeEnabled();

  // No list is in sight: the red on the part is what says which surface is chosen.
  await listHidden(page, 'the button’s card');
  const faced = await canvas.getAttribute('data-camera-from');

  // A click on another surface of the part moves the red off; a click back on the pegs' wall brings it back. Down
  // the canvas's centre column the first of the part that is not red is the slab's top. Nothing comes off there, so
  // the view stays where it is, with the pegs' wall still in sight: the next clicks down the column reach it.
  const [x, y] = await markOnPart(page);
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await expect(status(page)).toHaveText('Nothing sticks out of this surface.');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  await expect(go(page)).toBeDisabled();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(canvas).toHaveAttribute('data-camera-from', faced ?? '');
  await listHidden(page, 'after a click on the part');
  const bar = (await card.locator('.g-bar').boundingBox())!;
  let back = false;
  for (let at = y; at < bar.y - 4 && !back; at += 12) {
    await page.mouse.click(x, at);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 150))));
    await oldMountReady(page);
    back = (await status(page).textContent()) === ofPegs;
  }
  expect(back, 'a click on the pegs’ wall').toBe(true);
  await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'true');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '24');
  await expect(canvas).toHaveAttribute('data-camera-from', faced ?? '');
  await expect(card.locator('#g-title')).toHaveText(MARK_TITLE);
  await listHidden(page, 'the red back on the pegs’ wall');

  // "Remove them": the seat card on the cleaned side, with the line that says so; the bare slab.
  await removed(page);
  await expect(page.getByTestId('g-removed')).toHaveText('skadify removed the old connectors. Put them back');
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(canvas).toHaveAttribute('data-model-triangles', '12');
  await expect(card).toHaveCount(0);
});

test('by keyboard alone', async ({ page }) => {
  test.setTimeout(90_000);
  await dropped(page, { name: 'lip.stl', bytes: binaryStl(await withOldHooksLip()) }, 'asked');
  const canvas = canvasOf(page);
  // The card that asks is up, with the pointer left resting over the part; the card tints nothing under it.
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(canvas).toHaveAttribute('data-hover-tint', '0');
  // From here on no pointer event reaches the canvas.
  await canvas.evaluate((el) => {
    const count = (): void => void (el.dataset.testPointer = String(Number(el.dataset.testPointer ?? 0) + 1));
    for (const type of ['pointerdown', 'pointerup', 'pointermove', 'click']) el.addEventListener(type, count);
  });

  const [a, b] = [chip(page, 0), chip(page, 1)];
  // The card opens on the surface skadify found, the back wall, not on the first of its surfaces: the lip.
  const radios = list(page).getByRole('radio');
  await expect(radios).toHaveText(['○ Surface A', '● Surface B']);
  await expect(b).toHaveAttribute('aria-checked', 'true');
  const ofA = 'This removes 2 pieces that stick out up to 2.6 mm.';
  const ofB = 'This removes 3 pieces that stick out up to 10.6 mm.';
  await expect(status(page)).toHaveText(ofB);
  // Before any key the surfaces are out of sight, and the card's focus is on its title.
  await listHidden(page, 'before any key');
  await expect(marking(page).locator('#g-title')).toBeFocused();
  const rowOf = async (): Promise<number[]> => Promise.all([page.getByTestId('g-back'), keep(page), go(page)].map(async (it) => (await it.boundingBox())!.y));
  const hiddenRow = await rowOf();
  // A screen reader's own press on a chip, with no key and the focus left where it is: the surface is chosen, the
  // status line says it, and nothing is drawn for it.
  for (const [id, said] of [[0, ofA], [1, ofB]] as const) {
    await page.evaluate((testId) => (document.querySelector(`[data-testid="${testId}"]`) as HTMLElement).click(), `g-old-mount-row-${id}`);
    await expect(chip(page, id)).toHaveAttribute('aria-checked', 'true');
    await expect(status(page)).toHaveText(said);
    await listHidden(page, 'after a press with no key');
    await expect(marking(page).locator('#g-title')).toBeFocused();
  }
  // The group is one tab stop, on the checked chip: Back, the group, then the two answers, "Keep them" first. With
  // the focus inside it the chips are drawn, each a full target high, and Back and the answers stay where they were.
  await page.getByTestId('g-back').focus();
  await listHidden(page, 'the focus on Back');
  await page.keyboard.press('Tab');
  await expect(b).toBeFocused();
  await listDrawn(page, 'Tab from Back');
  for (const [k, y] of (await rowOf()).entries()) expect(Math.abs(y - (hiddenRow[k] ?? NaN)), 'Back and the answers where they were, the surfaces drawn').toBeLessThanOrEqual(0.5);
  // Home selects Surface A: the selection follows the focus.
  await page.keyboard.press('Home');
  await expect(a).toBeFocused();
  await expect(radios).toHaveText(['● Surface A', '○ Surface B']);
  await expect(a).toHaveAttribute('aria-checked', 'true');
  await expect(status(page)).toHaveText(ofA);
  await page.keyboard.press('Tab');
  await expect(keep(page)).toBeFocused();
  // The focus has left the group: out of sight again.
  await listHidden(page, 'the focus on Keep them');
  await page.keyboard.press('Tab');
  await expect(go(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(keep(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(a).toBeFocused();
  await listDrawn(page, 'Shift+Tab from Keep them');
  // The arrow keys, Home and End select: the focused chip is the checked one, and the status line says its surface.
  for (const [key, to, said] of [['ArrowRight', b, ofB], ['ArrowLeft', a, ofA], ['End', b, ofB], ['Home', a, ofA], ['ArrowDown', b, ofB], ['ArrowUp', a, ofA], ['ArrowLeft', b, ofB]] as const) {
    await page.keyboard.press(key);
    await expect(to, key).toBeFocused();
    await expect(to, key).toHaveAttribute('aria-checked', 'true');
    await expect(list(page).locator('[aria-checked="true"]'), key).toHaveCount(1);
    await expect(status(page), key).toHaveText(said);
    await listDrawn(page, key);
  }
  // Space and Enter select again: the surface is worked out once more, and says the same.
  for (const key of ['Space', 'Enter']) {
    const before = await worker.seen();
    await page.keyboard.press(key);
    await expect.poll(worker.seen, { message: `${key} asks for the preview again` }).toBeGreaterThan(before);
    await expect(b).toHaveAttribute('aria-checked', 'true');
    await expect(b).toHaveText('● Surface B');
    await expect(status(page)).toHaveText(ofB);
  }
  await page.keyboard.press('Home');
  await expect(a).toHaveAttribute('aria-checked', 'true');
  await expect(status(page)).toHaveText(ofA);
  await page.keyboard.press('End');
  await expect(status(page)).toHaveText(ofB);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(go(page)).toBeFocused();
  await listHidden(page, 'the focus on Remove them');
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

test('the red is on the wrong surface: a click moves it, on the card that asks; no list of surfaces is in sight, whatever is clicked', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await dropped(page, await hooked(), 'asked');
  const canvas = canvasOf(page);
  const card = marking(page);
  const title = card.locator('#g-title');
  const ofA = OF_HOOKS;
  const none = 'Nothing sticks out of this surface.';
  await expect(status(page)).toHaveText(ofA);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  const frames = (): Promise<unknown> => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const onBody = (): Promise<boolean> => page.evaluate(() => document.activeElement === document.body);
  /** A click at a point of the canvas, everything it asks of the worker answered, and the card ready. */
  const clickAt = async ([x, y]: readonly [number, number]): Promise<void> => {
    await page.mouse.click(x, y);
    await workerIdle(page);
    await frames();
    await oldMountReady(page);
  };
  // The red says which surface is chosen: the surfaces' group is out of sight, and the bar is one row high.
  await listHidden(page, 'the card as it comes');
  expect((await card.locator('.g-bar').boundingBox())!.height, 'the bar at 1280 × 800').toBe(65);
  const faced = await canvas.getAttribute('data-camera-from');
  const red = await redSpan(page);

  // A click on the red itself changes nothing: what is red is already chosen.
  await go(page).focus();
  const before = await shown(page);
  expect(before).toMatchObject({ status: ofA, marks: '0', checked: 'g-old-mount-row-0' });
  await pressRed(page);
  await frames();
  expect(await shown(page)).toEqual(before);
  await expect(go(page)).toBeEnabled();
  // Nothing was written, so the card put the focus nowhere: it is on the page, as after a click beside the part.
  expect(await onBody(), 'after a click on the red the focus is on the page').toBe(true);
  await listHidden(page, 'after a click on the red');

  // A click on another surface: the first of the part under the heading that is not red, at the canvas's centre, is
  // the slab's top. Nothing sticks out of it: the red goes and the sentence says why.
  await go(page).focus();
  const onTop = await markOnPart(page);
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await expect(chip(page, 'picked')).toHaveText('● The surface you picked');
  await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'false');
  await expect(status(page)).toHaveText(none);
  await expect(go(page)).toBeDisabled();
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  // The card is the same card: it still asks, and "Keep them" goes on beside a "Remove them" that waits.
  await expect(title).toHaveText(ASKS_TITLE);
  await expect(keep(page)).toBeEnabled();
  // The view has not turned away: the hooks' wall is where it was.
  await frames();
  await expect(canvas).toHaveAttribute('data-camera-from', faced ?? '');
  // The primary was disabled with the focus on nothing: it went to the card's title, not to a chip, which would draw
  // the surfaces' group.
  await expect(title).toBeFocused();
  await listHidden(page, 'after a click on the part');

  // One click on the hooks' wall brings the red back: the wall between the hooks, down the column through the middle
  // of where the red was.
  const column = Math.round((red.left + red.right) / 2);
  let wall: [number, number] | null = null;
  for (let y = Math.ceil(red.top) + 4; y < red.bottom && !wall; y += 10) {
    await clickAt([column, y]);
    if ((await status(page).textContent()) === ofA) wall = [column, y];
  }
  expect(wall, 'a click on the hooks’ wall').not.toBeNull();
  const onWall = wall as [number, number];
  await expect(chip(page, 0)).toHaveText('● Surface A');
  await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'true');
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  expect((await redSpan(page)).count).toBeGreaterThan(30);
  await frames();
  await expect(canvas).toHaveAttribute('data-camera-from', faced ?? '');
  await listHidden(page, 'the red back on the hooks’ wall');

  // A click beside the part, a miss: nothing is written, and the focus the click took is on the page. The next click
  // that hits puts it on the title again, with nothing drawn.
  const view = (await canvas.boundingBox())!;
  const head = (await card.locator('.g-head').boundingBox())!;
  const marks = await card.getAttribute('data-marks');
  const seen = await worker.seen();
  await page.mouse.click(view.x + view.width - 12, head.y + head.height + 24);
  await expect.poll(worker.seen, { message: 'the ray of the click beside the part has answered' }).toBe(seen + 1);
  await workerIdle(page);
  await frames();
  await expect(card).toHaveAttribute('data-marks', marks ?? '');
  await expect(status(page)).toHaveText(ofA);
  expect(await onBody(), 'after a miss the focus is on the page').toBe(true);
  await listHidden(page, 'after a miss');
  await markOnPart(page);
  await expect(status(page)).toHaveText(none);
  await expect(title).toBeFocused();
  await listHidden(page, 'after the next hit');

  // A key pressed between a click on the part and its answer draws nothing: a modifier, and a key that moves the focus
  // pressed on the page, outside the card. The worker's answers are held for it.
  for (const [key, said] of [['Shift', ofA], ['ArrowDown', none]] as const) {
    await worker.hold();
    // The hooks' wall, then (the red back) the first of the part that is not red.
    if (said === ofA) await page.mouse.click(...onWall);
    else await page.mouse.click(...onTop);
    await expect.poll(worker.answers, { message: `${key}: the ray's answer is held` }).toBe(1);
    await page.keyboard.press(key);
    // The key was pressed with the focus on the page, not in the card.
    expect(await onBody(), `${key}: pressed on the page`).toBe(true);
    await worker.release();
    await workerIdle(page);
    await frames();
    await oldMountReady(page);
    await expect(title, key).toBeFocused();
    await listHidden(page, `${key} between a click and its answer`);
    await expect(status(page), key).toHaveText(said);
  }

  // A modifier pressed on a button of the card is no step by keyboard either. "Remove them" has the focus and Shift is
  // pressed; then a press that comes with no key and no pointer (a screen reader's own) chooses the surface nothing
  // sticks out of, which disables the button under the focus: the focus goes to the title, and nothing is drawn.
  await clickAt(onWall);
  await expect(status(page)).toHaveText(ofA);
  await clickAt(onTop);
  await expect(status(page)).toHaveText(none);
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await clickAt(onWall);
  await expect(status(page)).toHaveText(ofA);
  await expect(go(page)).toBeEnabled();
  await go(page).focus();
  await page.keyboard.press('Shift');
  await page.keyboard.press('Control+c');
  await page.evaluate(() => (document.querySelector('[data-testid="g-old-mount-row-picked"]') as HTMLElement).click());
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await oldMountReady(page);
  await expect(go(page)).toBeDisabled();
  await expect(title).toBeFocused();
  await listHidden(page, 'Shift and a shortcut on Remove them');

  // Keys, then a pointer: the picked surface chosen by Enter on its chip, which is drawn for the keyboard; a click on
  // the part then leaves the focus on the title and nothing drawn.
  await choose(page, 'picked');
  await expect(chip(page, 'picked')).toBeFocused();
  await listDrawn(page, 'Enter on a chip');
  await clickAt(onWall);
  await expect(status(page)).toHaveText(ofA);
  await expect(title).toBeFocused();
  await listHidden(page, 'a click on the part after keys');

  // By keyboard the surfaces are all there. Surface A again previews again: the red is back, and so is the sentence.
  // The picked chip stays, and can be chosen again.
  await choose(page, 'picked');
  await expect(status(page)).toHaveText(none);
  await choose(page, 0);
  await expect(status(page)).toHaveText(ofA);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(go(page)).toBeEnabled();
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'false');
  await choose(page, 'picked');
  await expect(status(page)).toHaveText(none);
  await expect(title).toHaveText(ASKS_TITLE);
  await expect(keep(page)).toBeVisible();

  // An orbit is the user's own view: the checked chip pressed again changes only the status line, not the camera.
  const from = await canvas.getAttribute('data-camera-from');
  await page.mouse.move(view.x + view.width * 0.3, view.y + view.height * 0.55);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width * 0.45, view.y + view.height * 0.65, { steps: 6 });
  await page.mouse.up();
  await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
  const orbited = await canvas.getAttribute('data-camera-from');
  await choose(page, 'picked');
  await expect(status(page)).toHaveText(none);
  // Two frames on, the camera is where the drag left it.
  await frames();
  await expect(canvas).toHaveAttribute('data-camera-from', orbited ?? '');
  // And Surface A again, whose preview takes something off: the view faced that surface already, so it is not framed
  // again, and the orbit stays.
  await choose(page, 0);
  await expect(status(page)).toHaveText(ofA);
  await frames();
  await expect(canvas).toHaveAttribute('data-camera-from', orbited ?? '');

  // The way back to the card as it came, whatever was clicked: Back is the file, and "Keep this part" there brings the
  // card again with the find red.
  await choose(page, 'picked');
  await page.getByTestId('g-back').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'drop');
  await page.getByTestId('g-keep').click();
  await askedCard(page);
  await expect(title).toHaveText(ASKS_TITLE);
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText(ofA);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await listHidden(page, 'the card again');
});

test('connectors on a raised pad: a click on a connector changes nothing, a click on the pad under them moves the red to the pad', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await dropped(page, { name: 'pad.stl', bytes: binaryStl(await withHooksOnPad()) }, 'seat');
  await openOldMount(page);
  const canvas = canvasOf(page);
  const ofPad = 'This removes 2 pieces that stick out up to 10 mm.';
  const ofWall = 'This removes 1 piece that sticks out 13 mm.';
  const frames = (): Promise<unknown> => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // Two surfaces: the pad's top, with the two connectors on it, and the wall under the pad.
  await expect(list(page).getByRole('radio')).toHaveCount(2);
  // The pad's top chosen: the red is the two connectors. Where they are drawn is read here, for the clicks below.
  await choose(page, 0);
  await expect(status(page)).toHaveText(ofPad);
  await frames();
  const hooks = await redSpan(page);
  const onPad = await canvas.getAttribute('data-camera-from');
  const hooksRed = await canvas.getAttribute('data-removal-triangles');
  // The wall under the pad chosen: the pad and the connectors are red, one piece. Both surfaces face the same way, so
  // the view stands as it did.
  await choose(page, 1);
  await expect(status(page)).toHaveText(ofWall);
  await frames();
  await expect(canvas).toHaveAttribute('data-camera-from', onPad ?? '');
  const all = await redSpan(page);
  expect(all.count).toBeGreaterThan(hooks.count);
  const before = await shown(page);
  expect(before).toMatchObject({ status: ofWall, checked: 'g-old-mount-row-1' });

  // A click on a connector, which is red: nothing changes.
  const seen = await worker.seen();
  await page.mouse.click(...hooks.at);
  await expect.poll(worker.seen, { message: 'the ray of the click on a connector has answered' }).toBeGreaterThan(seen);
  await workerIdle(page);
  await frames();
  expect(await shown(page)).toEqual(before);

  // A click on the pad's top, between the two connectors: red too, and another surface with something standing on it.
  // It is chosen: the red is the connectors alone, and the view faces the pad.
  await page.mouse.click(Math.round((hooks.left + hooks.right) / 2), Math.round((hooks.top + hooks.bottom) / 2));
  await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'true');
  await oldMountReady(page);
  await expect(status(page)).toHaveText(ofPad);
  await expect(canvas).toHaveAttribute('data-removal-triangles', hooksRed ?? '');
  await expect(marking(page)).toHaveAttribute('data-marks', String(Number(before.marks) + 1));
  await frames();
  await expect(canvas).toHaveAttribute('data-camera-from', onPad ?? '');
  const after = await redSpan(page);
  expect(Math.abs(after.count - hooks.count)).toBeLessThanOrEqual(hooks.count * 0.05);
  await listHidden(page, 'after the click on the pad');
});

test('the surfaces drawn for the keyboard, and a mouse press on Keep them: the button is where the press lands', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await dropped(page, { name: 'pegs.stl', bytes: binaryStl(await withThirdPartyPegs()) }, 'asked');
  await expect(list(page).getByRole('radio')).toHaveCount(4);
  await listHidden(page, 'the card as it comes');
  const hidden = (await keep(page).boundingBox())!;
  // The focus on a chip, as Tab leaves it: the four chips are drawn, and the bar is taller for them.
  await chip(page, 2).focus();
  await listDrawn(page, 'the focus on a chip');
  const drawn = (await keep(page).boundingBox())!;
  expect(Math.abs(drawn.y - hidden.y), 'Keep them where it was').toBeLessThanOrEqual(0.5);
  // A press 3 px under the button's top edge. The press takes the focus from the chip, so the chips go out of sight
  // under it and the bar shrinks; the button has not moved, and the press is its press: the seat card.
  await page.mouse.click(drawn.x + drawn.width / 2, drawn.y + 3);
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(marking(page)).toHaveCount(0);
});

/** The card's bar on a phone with the surfaces out of sight, as measured (DESIGN §9.9 states it): the status line's row and the buttons' row. */
const PHONE_BAR = 88.5;
/** The same bar when the status line's sentence takes two lines. */
const PHONE_BAR_TWO = 108;

test('on a phone the red is in sight when the card comes and no list takes its room: one surface, four, five, the part between the heading and the bar @phone', async ({ page }, info) => {
  test.setTimeout(180_000);
  // The desktop project runs it at the phone's sizes with a mouse: it has no touch to tap with.
  const touch = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (touch ? target.tap() : target.click());
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const pegs = { name: 'pegs.stl', bytes: binaryStl(await withThirdPartyPegs()) };
  const ofC = 'This removes 2 pieces that stick out up to 10.6 mm.';
  const card = marking(page);
  const chips = page.getByTestId('g-old-mount-list').getByRole('radio');
  const canvas = canvasOf(page);
  for (const [n, size] of [{ width: 390, height: 844 }, { width: 360, height: 780 }, { width: 360, height: 648 }].entries()) {
    const at = `${size.width} × ${size.height}`;
    await page.setViewportSize(size);
    /** The card as it stands: the part between the heading's foot and the bar's top, the red drawn, everything on screen. */
    const inSight = async (what: string): Promise<void> => {
      await expect(canvas, `${at}, ${what}: the red`).not.toHaveAttribute('data-removal-triangles', '0');
      const [head, bar, view] = [await boxOf(card.locator('.g-head')), await boxOf(card.locator('.g-bar')), await boxOf(canvas)];
      const [foot, top] = [head.y + head.height, bar.y];
      info.annotations.push({ type: 'the card that asks', description: `${at}, ${what}: heading ${head.height} px, bar ${bar.height} px, free band ${top - foot} px` });
      // The bar is on screen and the page itself does not scroll.
      expect(bar.y + bar.height, `${at}, ${what}: the bar's foot`).toBeLessThanOrEqual(size.height);
      expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), `${at}, ${what}`).toEqual([size.width, size.height]);
      // What the frame must show lies under the heading and above the bar, 2 px of tolerance. An empty attribute
      // (nothing reported as framed) is neither: it reads as outside.
      const edge = async (name: string): Promise<number> => {
        const share = await canvas.getAttribute(name);
        return share ? view.y + Number(share) * view.height : Number.NaN;
      };
      await expect.poll(async () => (await edge('data-must-see-top')) >= foot - 2, { message: `${at}, ${what}: the part under the heading's foot (${foot}); its top is at ${await edge('data-must-see-top')}`, timeout: 10_000 }).toBe(true);
      await expect.poll(async () => (await edge('data-must-see-bottom')) <= top + 2, { message: `${at}, ${what}: the part above the bar's top (${top}); its bottom is at ${await edge('data-must-see-bottom')}`, timeout: 10_000 }).toBe(true);
      info.annotations.push({ type: 'the frame', description: `${at}, ${what}: the part framed from ${(await edge('data-must-see-top')).toFixed(1)} to ${(await edge('data-must-see-bottom')).toFixed(1)} between ${foot} and ${top}` });
      // The two hooks are two things: the part's top is above its foot by more than a sliver.
      expect((await edge('data-must-see-bottom')) - (await edge('data-must-see-top')), `${at}, ${what}: the framed part's height`).toBeGreaterThanOrEqual(20);
      // And the red itself, as drawn: its pixels lie between the heading's foot and the bar's top.
      const red = await redSpan(page);
      info.annotations.push({ type: 'the red', description: `${at}, ${what}: ${red.count} px, from ${red.top} to ${red.bottom} between ${foot} and ${top}` });
      expect(red.count, `${at}, ${what}: red pixels`).toBeGreaterThan(30);
      expect(red.top, `${at}, ${what}: the red under the heading's foot (${foot})`).toBeGreaterThanOrEqual(foot - 2);
      expect(red.bottom, `${at}, ${what}: the red above the bar's top (${top})`).toBeLessThanOrEqual(top + 2);
      // The heading: its Beta mark and the key ("Comes off") share one line.
      const [beta, key] = [await boxOf(card.locator('.g-head .g-beta')), await boxOf(card.locator('.g-head .g-key'))];
      expect(Math.abs(beta.y + beta.height / 2 - (key.y + key.height / 2)), `${at}, ${what}: the Beta mark and the key on one line`).toBeLessThanOrEqual(6);
      // The surfaces are out of sight, however many there are: the bar is the status line's row and the buttons' row.
      await listHidden(page, `${at}, ${what}`);
      expect(Math.abs(bar.height - PHONE_BAR), `${at}, ${what}: the bar's height (${bar.height})`).toBeLessThanOrEqual(0.5);
      // Back and both answers a full tap high, on the bar's last row, "Keep them" to the left.
      const [b, k, g] = [await boxOf(card.locator('.g-back')), await boxOf(keep(page)), await boxOf(go(page))];
      expect(Math.abs(k.y - g.y), `${at}, ${what}: the two answers on one row`).toBeLessThanOrEqual(1);
      expect(k.x + k.width, `${at}, ${what}: Keep them to the left`).toBeLessThanOrEqual(g.x);
      expect(Math.abs(b.y - k.y), `${at}, ${what}: Back on the answers' row`).toBeLessThanOrEqual(1);
      // Each of the three is one line high.
      for (const [name, it] of [['Back', b], ['Keep them', k], ['Remove them', g]] as const) {
        expect(it.height, `${at}, ${what}: ${name} a full tap high`).toBeGreaterThanOrEqual(44);
        expect(it.height, `${at}, ${what}: ${name} on one line`).toBeLessThan(50);
      }
    };
    /** The bar with the surfaces out of sight is as high as its sentence's lines make it; answers the lines (one or two). */
    const barBySentence = async (what: string): Promise<number> => {
      const lines = await status(page).evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      const height = (await boxOf(card.locator('.g-bar'))).height;
      info.annotations.push({ type: 'the bar by its sentence', description: `${what}: ${lines} line(s), bar ${height} px` });
      expect([1, 2], `${what}: the sentence's lines`).toContain(lines);
      expect(Math.abs(height - (lines === 2 ? PHONE_BAR_TWO : PHONE_BAR)), `${what}: the bar's height (${height}) with its sentence on ${lines} line(s)`).toBeLessThanOrEqual(0.5);
      return lines;
    };
    /** A tap on the red itself changes nothing. */
    const redStays = async (what: string): Promise<void> => {
      const before = await shown(page);
      await pressRed(page, touch);
      expect(await shown(page), `${at}, ${what}: after a tap on the red`).toEqual(before);
      await expect(go(page)).toBeEnabled();
      await listHidden(page, `${at}, ${what}: after a tap on the red`);
    };

    // One surface: a part with old hooks on one wall.
    await dropped(page, await hooked(), 'asked');
    await expect(chips).toHaveCount(1);
    await inSight('one surface');
    await redStays('one surface');

    // The card comes by itself, after the wait, on the surface skadify found: the pegs' wall, the third of its four.
    await dropped(page, pegs, 'asked');
    await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
    await expect(chips).toHaveCount(4);
    await expect(chip(page, 2)).toHaveAttribute('aria-checked', 'true');
    await expect(status(page)).toHaveText(ofC);
    await inSight('four surfaces');
    await redStays('four surfaces');

    // A fifth: a surface tapped on the part, the first down the screen's middle that is not red. No chip shows for
    // it; the red goes, and the view stays.
    const faced = await canvas.getAttribute('data-camera-from');
    const [x, y] = await markOnPart(page, touch);
    await expect(chips).toHaveCount(5);
    await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
    await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
    await expect(canvas).toHaveAttribute('data-camera-from', faced ?? '');
    await listHidden(page, `${at}: after a tap on the part`);
    // The tapped point lay in the free band.
    const [head, bar] = [await boxOf(card.locator('.g-head')), await boxOf(card.locator('.g-bar'))];
    // The bar is still the two rows, by the lines its sentence takes: one here.
    expect(await barBySentence(`${at}: after a tap on the part`), `${at}: the lines of the sentence after a tap on the part`).toBe(1);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(head.y + head.height);
    expect(y).toBeLessThan(bar.y);

    // A surface whose cut is refused, chosen with no key and no pointer (a screen reader's own press on its chip): the
    // refusal takes two lines at these widths, the bar is a line higher for it, and still no chip shows.
    await page.evaluate(() => (document.querySelector('[data-testid="g-old-mount-row-0"]') as HTMLElement).click());
    await expect(chip(page, 0)).toHaveAttribute('aria-checked', 'true');
    await oldMountReady(page);
    await expect(status(page)).toHaveText('Cutting here would go through the part itself. Pick the flat surface the connectors stand on.');
    await expect(canvas).toHaveAttribute('data-camera-from', faced ?? '');
    await listHidden(page, `${at}: a refused surface`);
    expect(await barBySentence(`${at}: a refused surface`), `${at}: the lines of the refusal`).toBe(2);

    // The pegs' wall again, as a keyboard chooses it: the focus on its chip, and Enter. With the focus in the group the
    // five chips are drawn: each a full tap high and on screen, the status line a line of its own above them, Back and
    // the answers under them, the bar's foot on screen, and the page does not scroll.
    await choose(page, 2);
    await expect(status(page)).toHaveText(ofC);
    await listDrawn(page, `${at}: five chips, the focus in the group`);
    const drawn = await boxOf(card.locator('.g-bar'));
    expect(drawn.height, `${at}: the bar with five chips drawn`).toBeGreaterThan(PHONE_BAR + 44);
    expect(drawn.y + drawn.height, `${at}: the bar's foot, five chips drawn`).toBeLessThanOrEqual(size.height);
    expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), `${at}: five chips drawn`).toEqual([size.width, size.height]);
    const [line, first] = [await boxOf(status(page)), await boxOf(chips.first())];
    expect(line.y + line.height, `${at}: the status line above the chips`).toBeLessThanOrEqual(first.y + 0.5);
    let foot = 0;
    for (const target of await chips.all()) foot = Math.max(foot, (await boxOf(target)).y + (await boxOf(target)).height);
    for (const [name, target] of [['Back', card.locator('.g-back')], ['Keep them', keep(page)], ['Remove them', go(page)]] as const) {
      const box = await boxOf(target);
      expect(box.y, `${at}: ${name} under the chips`).toBeGreaterThanOrEqual(foot);
      expect(box.height, `${at}: ${name} a full tap high, the chips drawn`).toBeGreaterThanOrEqual(44);
    }
    // Tab on, to "Keep them": the chips are out of sight again, and the card is as it came.
    await page.keyboard.press('Tab');
    await expect(keep(page)).toBeFocused();
    await inSight('five surfaces');
    // It still asks: the same card all along.
    await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);

    if (n > 0) continue;
    // After a removal the way back is a full tap high, and a tap on it puts the part back.
    const whole = (await canvas.getAttribute('data-model-triangles')) ?? '';
    await tap(go(page));
    const back = page.getByTestId('g-put-back');
    await expect(back).toBeVisible({ timeout: 60_000 });
    await seated(page);
    await expect(canvas).not.toHaveAttribute('data-model-triangles', whole);
    expect((await boxOf(back)).height).toBeGreaterThanOrEqual(44);
    await tap(back);
    await expect(canvas).toHaveAttribute('data-model-triangles', whole, { timeout: 60_000 });
    await expect(page.getByTestId('g-removed')).toHaveCount(0);
    // The part that comes back is kept as it is: the seat card, not the card that asks.
    await seated(page);
    await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
    await expect(card).toHaveCount(0);
  }

  // Narrower than the sizes held (320 × 568, §9.9): the two answers do not fit beside Back, so "Remove them" goes under
  // "Keep them" rather than out of the bar. The page does not scroll and Back stays on one line.
  await page.setViewportSize({ width: 320, height: 568 });
  await dropped(page, pegs, 'asked');
  expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), '320 × 568').toEqual([320, 568]);
  const [b, k, g] = [await boxOf(card.locator('.g-back')), await boxOf(keep(page)), await boxOf(go(page))];
  expect(b.height, '320 × 568: Back on one line').toBeLessThan(50);
  expect(g.x + g.width, '320 × 568: Remove them inside the bar').toBeLessThanOrEqual(320);
  expect(k.y + k.height, '320 × 568: Keep them above Remove them').toBeLessThanOrEqual(g.y);
  for (const it of [k, g]) expect(it.height, '320 × 568').toBeGreaterThanOrEqual(44);
});

test('a double click on Remove them removes them once and stops nothing', async ({ page }) => {
  test.setTimeout(90_000);
  // The card that asks is up after the wait.
  await dropped(page, await hooked(), 'asked');
  await expect(go(page)).toBeEnabled();
  // On this small part the removal is over at once, and "Looks good!" comes to stand where "Remove them" was (§8.2):
  // the second press must not reach it. The second press comes 150 ms after the first, as a person's does: by then
  // the removal is over and the next card is up, which two presses with no pause between them would not show.
  const box = (await go(page).boundingBox())!;
  const [x, y] = [box.x + box.width - 12, box.y + box.height / 2];
  await page.mouse.click(x, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  await seated(page);
  await expect(page.getByTestId('g-retry')).toHaveCount(0);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');

  // A removal that leaves connectors: the lip cut off, the hooks left. No card asks about them after it, so a slow
  // second press, 400 ms after the first, finds no "Remove them" under it and cuts nothing: one cut, the seat card,
  // and the button's card still offers the three pieces that are left.
  await dropped(page, await lip(), 'asked');
  await choose(page, 0);
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 2.6 mm.');
  await expect(go(page)).toBeEnabled();
  const second = (await go(page).boundingBox())!;
  const [sx, sy] = [second.x + second.width / 2, second.y + second.height / 2];
  await page.mouse.click(sx, sy);
  await page.waitForTimeout(400);
  await page.mouse.click(sx, sy);
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  // Long enough for a second cut to have been made and shown, had the press started one.
  await page.waitForTimeout(1500);
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(page.getByTestId('g-removed')).toHaveText('skadify removed the old connectors. Put them back');
  await entry(page).click();
  await oldMountReady(page);
  await expect(marking(page).locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 8 mm.');
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
});

test('Back from the card that asks is the file; Keep this part returns to the same card', async ({ page }) => {
  await dropped(page, await hooked(), 'asked');
  const canvas = canvasOf(page);
  const view = page.getByTestId('viewer');
  const card = marking(page);
  const label = await view.getAttribute('aria-label');
  expect(label).toContain('76 triangles');
  const uploads = await canvas.getAttribute('data-model-uploads');
  await expect(canvas).toHaveAttribute('data-board', '0');
  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  // Back is the file, as from the seat card: the drop card, with the part kept and nothing removed.
  await page.getByTestId('g-back').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'drop');
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('g-removed')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  // "Keep this part": the wait again, and the same card, red and all. The scan's answer stands: no second scan.
  await page.getByTestId('g-keep').click();
  await askedCard(page);
  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  await expect(card.locator('#g-title')).toBeFocused();
  await expect(keep(page)).toBeEnabled();
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText(OF_HOOKS);
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(page.getByTestId('g-seat')).toHaveCount(0);
  expect(await scans(page)).toBe(1);
  await expect(view).toHaveAttribute('aria-label', label ?? '');
  await expect(canvas).toHaveAttribute('data-model-uploads', uploads ?? '');
  await expect(canvas).toHaveAttribute('data-model-triangles', '76');
  // "Keep them" from there: everything under the card is drawn again.
  await keepThem(page);
  for (const hook of ['data-filled', 'data-arrow', 'data-board', 'data-example-triangles']) await expect(canvas, hook).not.toHaveAttribute(hook, '0', { timeout: 30_000 });
});

test('Put them back restores the part', async ({ page }) => {
  await dropped(page, await hooked(), 'asked');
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
  // The part has its connectors again, kept until the user says otherwise: the seat card, whose button opens the card
  // on them, without the question.
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await openOldMount(page);
  await expect(marking(page).locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(keep(page)).toHaveCount(0);
  await expect(status(page)).toHaveText(OF_HOOKS);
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
  await askedCard(page);
  await expect(status(page)).toHaveText(OF_HOOKS);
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
  await dropped(page, await hooked(), 'asked');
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

// --- The connectors skadify finds itself (DESIGN §8.1, §8.4): the wait for the scan, and the one card that shows them
// in red and asks ---

const staticHooks = (): File => ({ name: 'withSkadisHooks.stl', bytes: new Uint8Array(readFileSync(new URL('../test/fixtures/static/withSkadisHooks.stl', import.meta.url))) });
const lip = async (): Promise<File> => ({ name: 'lip.stl', bytes: binaryStl(await withOldHooksLip()) });
const plain = async (): Promise<File> => ({ name: 'slab.stl', bytes: binaryStl(await slab()) });
const checked = (page: Page): Locator => page.getByTestId('g-old-mount-list').locator('[aria-checked="true"]');

test('a part with old hooks: one card after the wait, the old connectors already red, and it asks; Remove them, and the seat card is on the cleaned side', async ({ page }) => {
  const seen = await screens(page);
  await dropped(page, await hooked(), 'asked');
  const card = marking(page);
  const canvas = canvasOf(page);
  // No screen between the wait and the card, and the card's first commit already has its sentence: no "Looking for
  // surfaces…" and no "Working out what comes off…" is ever drawn on it.
  const records = await seen();
  const first = records.findIndex((r) => r.screen === 'old-mount');
  expect(first, `the screens: ${JSON.stringify(records)}`).toBeGreaterThan(0);
  expect(records[first - 1]?.screen).toBe('wait');
  expect(records[first]).toEqual({ screen: 'old-mount', status: OF_HOOKS });
  expect(records.filter((r) => r.screen === 'seat' || r.screen === 'pick-side')).toEqual([]);
  expect(records.filter((r) => r.status?.endsWith('…'))).toEqual([]);

  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  await expect(card.locator('#g-title')).toBeFocused();
  await expect(card.locator('.g-help')).toHaveText(ASKS_HELP);
  await expect(card.locator('.g-beta')).toHaveCount(1);
  await expect(card.locator('.g-beta')).toHaveText('Beta');
  await expect(card.getByTestId('g-key')).toHaveText('Comes off');
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText(OF_HOOKS);
  // The red is on the part (the view draws it a frame after the card comes: waited for), and nothing of the step
  // underneath.
  await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
  for (const hook of UNDER) await expect(canvas, hook).toHaveAttribute(hook, '0');
  await expect(canvas).toHaveAttribute('data-model-triangles', '76');
  // The seat card has not been shown: nothing of it is on the page.
  for (const id of ['g-seat', 'g-seat-good', 'g-seat-no', 'g-old-mount-link']) await expect(page.getByTestId(id), id).toHaveCount(0);
  expect(await scans(page)).toBe(1);

  // The two answers, side by side in the bar's right-hand slot: "Keep them" to the left of "Remove them", on one row,
  // and not among the surfaces, which are out of sight.
  await expect(keep(page)).toHaveText('Keep them');
  await expect(keep(page)).toBeEnabled();
  await expect(go(page)).toHaveText('Remove them');
  await expect(go(page)).toBeEnabled();
  expect(await card.locator('.g-bar-right > .g-pair > *').evaluateAll((all) => all.map((el) => el.getAttribute('data-testid')))).toEqual(['g-found-keep', 'g-old-mount-go']);
  await expect(page.getByTestId('g-old-mount-list').getByTestId('g-found-keep')).toHaveCount(0);
  await expect(card.locator('.g-bar-mid').getByTestId('g-found-keep')).toHaveCount(0);
  const [k, g] = [(await keep(page).boundingBox())!, (await go(page).boundingBox())!];
  expect(Math.abs(k.y - g.y), 'the two answers on one row').toBeLessThanOrEqual(1);
  expect(k.x + k.width, 'Keep them to the left of Remove them').toBeLessThanOrEqual(g.x);
  await listHidden(page, 'the card that asks');
  await expect(page.getByTestId('g-back')).toBeVisible();

  // "Remove them": the cleaned part is scanned in its turn, and its card is the seat card, on the side the connectors
  // stood on. No card asks again.
  await removed(page);
  await expect(page.getByTestId('g-removed')).toContainText('skadify removed the old connectors.');
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(card).toHaveCount(0);
  expect(await scans(page)).toBe(2);
  const after = (await seen()).map((r) => r.screen);
  expect(after.slice(after.lastIndexOf('seat'))).toEqual(['seat']);
  expect(after.filter((name) => name === 'old-mount').length).toBeGreaterThan(0);
  expect(after.slice(after.indexOf('seat')).filter((name) => name === 'old-mount'), 'no card after the seat card').toEqual([]);
});

test('while the scan is out the wait card stays and says what it checks, with a bar; the answer brings one card with the focus on its title', async ({ page }) => {
  test.setTimeout(60_000);
  for (const part of [
    { file: await hooked(), card: 'asked' },
    { file: await plain(), card: 'seat' },
  ] as const) {
    await droppedToHeldScan(page, part.file);
    const wait = page.getByTestId('g-wait');
    // The example is drawn already: the scan goes to the worker after it. The card is still the wait card.
    await expect(canvasOf(page)).not.toHaveAttribute('data-example-triangles', '0');
    await expect(screen(page)).toHaveAttribute('data-screen', 'wait');
    await expect(wait.locator('#g-title')).toHaveText('Working…');
    await expect(wait.locator('#g-title')).toBeFocused();
    for (const id of ['g-seat', 'g-seat-good', 'g-seat-no', 'g-old-mount', 'g-found-keep']) await expect(page.getByTestId(id), id).toHaveCount(0);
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

    // From here on, every text the wait's line has.
    await page.evaluate(() => {
      const texts: string[] = [];
      Object.assign(window, { scanTexts: texts });
      let last = document.querySelector('[data-testid="g-scan"]')?.textContent ?? null;
      new MutationObserver(() => {
        const line = document.querySelector('[data-testid="g-scan"]');
        if (!line || line.textContent === last) return;
        last = line.textContent;
        texts.push(last ?? '');
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    if (part.card === 'asked') {
      // The scan's answer alone, with something found: the red is worked out behind the same wait card (the list of
      // surfaces is asked for, and its answer held). The sentence stays, and the bar has no value: nothing reports a
      // fraction now, and a bar standing at the scan's last value would look stuck.
      await worker.pass();
      await expect.poll(worker.answers, { intervals: [20, 50, 100], timeout: 30_000 }).toBeGreaterThan(0);
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
      await expect(screen(page)).toHaveAttribute('data-screen', 'wait');
      await expect(wait.locator('#g-title')).toHaveText('Working…');
      await expect(wait.locator('#g-title')).toBeFocused();
      await expect(scanLine(page)).toHaveText(CHECKING);
      await expect(scanBar(page)).toBeVisible();
      await expect(scanBar(page)).not.toHaveAttribute('value');
      await expect(page.getByTestId('status-text')).toHaveText('READY');
      for (const id of ['g-seat', 'g-old-mount', 'g-found-keep', 'g-cancel', 'g-back']) await expect(page.getByTestId(id), id).toHaveCount(0);
    }
    // The answer brings one card, with the focus on its title.
    await worker.release();
    if (part.card === 'asked') {
      await askedCard(page);
      await expect(marking(page).locator('#g-title')).toHaveText(ASKS_TITLE);
      await expect(marking(page).locator('#g-title')).toBeFocused();
      await expect(page.getByTestId('g-seat')).toHaveCount(0);
      // Said once, and it stayed to the card: the line never went empty and came back.
      expect(await page.evaluate(() => (window as unknown as { scanTexts: string[] }).scanTexts)).toEqual([]);
    } else {
      await seated(page);
      await expect(page.getByTestId('g-seat').locator('#g-title')).toHaveText(SEAT_TITLE);
      await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
      await expect(page.getByTestId('g-seat-good')).toBeEnabled();
      await expect(marking(page)).toHaveCount(0);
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
    for (const id of ['g-seat', 'g-old-mount']) await expect(page.getByTestId(id), id).toHaveCount(0);
    if (left) expect(await onPage()).toBe(true);
    else {
      await expect(wait.locator('#g-title')).toBeFocused();
      expect(await focusOf(page)).toBe('g-title');
    }

    // The answer brings the card that asks, with the focus on its title, as from any wait.
    await worker.release();
    await askedCard(page);
    await expect(marking(page).locator('#g-title')).toBeFocused();
    expect(await scans(page)).toBe(1);
  }
});

test('a small part is not told it is being checked: the sentence and the bar come only with a wait that has lasted 300 ms', async ({ page }) => {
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
  await dropTo(page, await hooked(), 'asked');
  const { seen, timers } = await page.evaluate(() => {
    const w = window as unknown as { scanSeen: { texts: string[]; bar: boolean; elsewhere: boolean }; checkingTimers: { set: number; ran: number } };
    return { seen: { ...w.scanSeen, texts: w.scanSeen.texts.filter((t) => t !== '') }, timers: w.checkingTimers };
  });
  // One scan. Its timer, and, when the scan answered with something found before that ran, one more from the answer
  // on: the 300 ms start again for the red. A scan and a red of a few milliseconds each are over long before either
  // runs, and the wait shows its spinner to the end; on a machine so loaded that one ran, the sentence and the bar
  // came, once, and then the card.
  expect(timers.set).toBeGreaterThanOrEqual(1);
  expect(timers.set).toBeLessThanOrEqual(2);
  expect(timers.ran).toBeLessThanOrEqual(1);
  expect(seen.texts).toEqual(timers.ran === 0 ? [] : [CHECKING]);
  expect(seen.bar).toBe(timers.ran === 1);
  expect(seen.elsewhere).toBe(false);
  expect(await scans(page)).toBe(1);
});

for (const part of [
  // The registry's own hooks, written out (test/fixtures/static): the wall is the list's first.
  { name: 'skadify’s own hooks', file: async () => staticHooks(), chip: '● Surface A', removes: 'This removes 4 pieces that stick out up to 9.8 mm.' },
  // Another maker's pegs on the lattice: the wall is the list's third, and the card opens on it, not on the first.
  { name: 'another maker’s pegs', file: async () => ({ name: 'pegs.stl', bytes: binaryStl(await withThirdPartyPegs()) }), chip: '● Surface C', removes: 'This removes 2 pieces that stick out up to 10.6 mm.' },
  // Two tabs of the right width, one above the other: a find the scan is not sure of, asked the same way.
  { name: 'two stacked tabs', file: async () => ({ name: 'tabs.stl', bytes: binaryStl(await withStackedTabs()) }), chip: null, removes: 'This removes 2 pieces that stick out up to 12 mm.' },
] as const) {
  test(`${part.name}: the card asks, and opens on the wall they stand on`, async ({ page }) => {
    await dropped(page, await part.file(), 'asked');
    const card = marking(page);
    await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
    await expect(card.locator('.g-help')).toHaveText(ASKS_HELP);
    await expect(card.locator('.g-beta')).toHaveText('Beta');
    await expect(keep(page)).toBeEnabled();
    if (part.chip) await expect(checked(page)).toHaveText(part.chip);
    else await expect(checked(page)).toHaveCount(1);
    await expect(status(page)).toHaveText(part.removes);
    await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
    await expect(go(page)).toBeEnabled();
    expect(await scans(page)).toBe(1);
  });
}

test('a plain part: nothing is asked, and the heading is as tall as it was @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  if (!phone) await page.setViewportSize({ width: 1280, height: 800 });
  const seen = await screens(page);
  await dropped(page, await plain());
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect((await seen()).filter((r) => r.screen === 'old-mount')).toEqual([]);
  // No line about connectors in the heading: its one help line, and no note.
  const seat = page.getByTestId('g-seat');
  await expect(seat.locator('.g-head .g-note')).toHaveCount(0);
  await expect(seat.locator('.g-head .g-beta')).toHaveCount(0);
  await expect(seat.locator('.g-head .g-link')).toHaveCount(0);
  const head = (await seat.locator('.g-head').boundingBox())!;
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

test('Keep them: the seat card at once; its button opens the card without the question, and Back returns to the seat card; a flip asks nothing @phone', async ({ page }, info) => {
  test.setTimeout(90_000);
  const phone = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (phone ? target.tap() : target.click());
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  // The phone project at its own 390 × 844 with touch; the desktop project at 1280 × 800 with a mouse.
  const size = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  await page.setViewportSize(size);
  await dropped(page, await hooked(), 'asked');
  const card = marking(page);
  const seat = page.getByTestId('g-seat');
  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  const [head, bar, k, g, b] = [await boxOf(card.locator('.g-head')), await boxOf(card.locator('.g-bar')), await boxOf(keep(page)), await boxOf(go(page)), await boxOf(page.getByTestId('g-back'))];
  info.annotations.push({ type: 'the card that asks', description: `${size.width} × ${size.height}: heading ${head.height} px, bar ${bar.height} px; Keep them ${k.width} × ${k.height} at x ${k.x}; Remove them ${g.width} × ${g.height} at x ${g.x}` });
  // Both answers are in view, side by side, and the page does not scroll.
  for (const [name, box] of [['Keep them', k], ['Remove them', g]] as const) {
    expect(box.x, name).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, name).toBeLessThanOrEqual(size.width);
    expect(box.y, name).toBeGreaterThanOrEqual(head.y + head.height);
    expect(box.y + box.height, name).toBeLessThanOrEqual(size.height);
  }
  expect(Math.abs(k.y - g.y), 'the two answers on one row').toBeLessThanOrEqual(1);
  expect(k.x + k.width, 'Keep them to the left').toBeLessThanOrEqual(g.x);
  expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([size.width, size.height]);
  if (phone) {
    // Back, "Keep them" and "Remove them" on one row, the bar's last: each a full tap high, on one line, with nothing
    // of the bar below them but its foot, which is the screen's. The surfaces are out of sight.
    await listHidden(page, 'the card that asks, on a phone');
    for (const [name, box] of [['Back', b], ['Keep them', k], ['Remove them', g]] as const) {
      expect(box.height, name).toBeGreaterThanOrEqual(44);
      expect(box.height, `${name}: on one line`).toBeLessThan(50);
      expect(Math.abs(box.y - k.y), `${name}: the row`).toBeLessThanOrEqual(3);
    }
    expect(b.x + b.width, 'Back to the left of Keep them').toBeLessThanOrEqual(k.x);
    expect(Math.abs(bar.y + bar.height - size.height), 'the bar’s foot is the screen’s').toBeLessThanOrEqual(1);
    const lowest = Math.max(...(await card.locator('.g-bar button').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().bottom))));
    expect(Math.abs(lowest - (k.y + k.height)), 'nothing under the answers’ row').toBeLessThanOrEqual(3);
  }

  // A double press on "Keep them", 120 ms apart: the second lands where the seat card's own buttons now stand, and
  // presses none of them. The seat card is on screen, and still there after it.
  const [x, y] = [k.x + k.width / 2, k.y + k.height / 2];
  const press = (): Promise<void> => (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await press();
  await page.waitForTimeout(120);
  await press();
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await page.waitForTimeout(900);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(seat.locator('#g-title')).toHaveText(SEAT_TITLE);
  await expect(card).toHaveCount(0);
  await seated(page);
  // Its three buttons can be pressed again once the 500 ms a double press takes are over.
  for (const id of ['g-seat-no', 'g-old-mount-link', 'g-seat-good']) await expect(page.getByTestId(id), id).toBeEnabled();
  // No line about connectors on it: the button is what is left of the question.
  await expect(seat.locator('.g-head .g-note')).toHaveCount(0);
  await expect(seat.locator('.g-help')).toHaveCount(1);
  expect(await scans(page)).toBe(1);
  // From here on the page counts each time a card that asks comes.
  await page.evaluate(() => {
    const came = { count: 0, on: false };
    Object.assign(window, { askedCards: came });
    new MutationObserver(() => {
      const on = document.querySelector('[data-testid="g-found-keep"]') !== null;
      if (on && !came.on) came.count++;
      came.on = on;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const again = (): Promise<number> => page.evaluate(() => (window as unknown as { askedCards: { count: number } }).askedCards.count);

  // The button opens the card on the found surface, red, without the question: its own title, Back, no "Keep them".
  await tap(entry(page));
  await oldMountReady(page);
  await expect(card.locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(card.locator('.g-help')).toHaveText(phone ? MARK_HELP.replace('Click', 'Tap') : MARK_HELP);
  await expect(keep(page)).toHaveCount(0);
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText(OF_HOOKS);
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(go(page)).toBeEnabled();
  await tap(page.getByTestId('g-back'));
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(seat.locator('#g-title')).toHaveText(SEAT_TITLE);
  await seated(page);

  // "Looks good!" goes on; Back shows the seat card again, and nothing asks.
  await tap(page.getByTestId('g-seat-good'));
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await tap(page.getByTestId('g-back'));
  await expect(seat).toBeVisible();
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect(await scans(page)).toBe(1);
  // A turn asks no scan either, and brings no card that asks: the part is the same, and it is kept.
  await tap(page.getByTestId('g-seat-no'));
  await tap(page.getByTestId('g-flip'));
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect(await scans(page)).toBe(1);
  expect(await again()).toBe(0);
});

test('Put them back brings the seat card, not the card that asks', async ({ page }) => {
  await dropped(page, await hooked(), 'asked');
  await removed(page);
  expect(await scans(page)).toBe(2);
  await page.getByTestId('g-put-back').click();
  await expect(canvasOf(page)).toHaveAttribute('data-model-triangles', '76', { timeout: 60_000 });
  // The part that comes back is scanned again, and counts as kept: its card is the seat card.
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(marking(page)).toHaveCount(0);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  await expect(page.getByTestId('g-removed')).toHaveCount(0);
  await expect.poll(() => scans(page)).toBe(3);
  // Still the seat card once that scan has answered.
  await page.waitForTimeout(500);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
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
  await askedCard(page);
  expect(await scans(page)).toBe(1);

  // In cm the same file is ten times the size, and its pegs are no longer SKÅDIS's.
  await toDrawer();
  await page.getByTestId('model-units-cm').click();
  await expect(page.getByTestId('model-units-cm')).toBeChecked();
  await page.getByTestId('model-primary').click();
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(marking(page)).toHaveCount(0);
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
  // The seat card follows the wait for the scan (no hook fits a part this small: its primary stays disabled).
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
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
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(marking(page)).toHaveCount(0);
  expect(await scans(page)).toBe(2);
});

test('removed, and connectors are left: the seat card follows with the removed line, nothing asks, and the button opens the card on them @phone', async ({ page }, info) => {
  test.setTimeout(90_000);
  const phone = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (phone ? target.tap() : target.click());
  const seen = await screens(page);
  await dropped(page, await lip(), 'asked');
  const card = marking(page);
  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  // The found surface is the back wall, the list's second; the lip is its first.
  await expect(checked(page)).toHaveText('● Surface B');
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 10.6 mm.');
  // The lip chosen, as a keyboard chooses it: the state this journey starts from, not its subject.
  await choose(page, 0);
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 2.6 mm.');
  await expect(go(page)).toBeEnabled();
  const before = (await seen()).length;
  await tap(go(page));
  const gone = page.getByTestId('g-removed');
  await expect(gone).toBeVisible({ timeout: 60_000 });
  await seated(page);

  // The lip is off and the hooks are left. The seat card follows, as after any removal, with the line that says what
  // was done and the way back; no card asks about what is left, then or a moment later.
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(gone).toHaveText('skadify removed the old connectors. Put them back');
  const back = page.getByTestId('g-put-back');
  await expect(back).toHaveText('Put them back');
  await expect.poll(() => scans(page)).toBe(2);
  await page.waitForTimeout(800);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(card).toHaveCount(0);
  const since = (await seen()).slice(before).map((r) => r.screen);
  expect(since.slice(since.indexOf('seat')).filter((name) => name === 'old-mount'), `after the removal: ${since.join(', ')}`).toEqual([]);
  expect(since).toContain('seat');
  await expect(page.getByTestId('g-seat').locator('.g-head .g-note')).toHaveCount(1);
  if (phone) {
    expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }

  // What is left is one press away: the button opens the card on what the scan of the cleaned part found, red,
  // without the question. The pegs now end level with the lip's cut: nothing sticks out of the lip's face any more, so
  // the back wall is the list's only row.
  await cardReady(page, 'g-old-mount-link');
  await tap(entry(page));
  await oldMountReady(page);
  await expect(card.locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(keep(page)).toHaveCount(0);
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 8 mm.');
  await expect(page.getByTestId('g-old-mount-list').getByRole('radio')).toHaveText(['● Surface A']);
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(go(page)).toBeEnabled();
});

// J8: a part nothing can be cut from anywhere (gaps in its surface) is not asked: the question would have one answer.
test('a part with gaps and old hooks: nothing asks; the seat card; the button’s card says why nothing can be cut', async ({ page }) => {
  const seen = await screens(page);
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropFile(page, 'open.stl', binaryStl(await withOldHooksOpen()));
  // The gaps hold Model's drawer until its Continue; nothing is scanned before it.
  await inDrawer(page, 'model');
  await expect(page.getByTestId('not-solid-banner')).toBeVisible();
  expect(await scans(page)).toBe(0);
  await page.getByTestId('model-primary').click();
  // The wait, then the seat card: the scan finds the hooks, the cut says the part cannot be cut, and no card asks.
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(page.getByTestId('g-seat').locator('#g-title')).toHaveText(SEAT_TITLE);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  expect(await scans(page)).toBe(1);
  const records = await seen();
  expect(records.filter((r) => r.screen === 'old-mount'), `the screens: ${records.map((r) => r.screen).join(', ')}`).toEqual([]);
  const names = records.map((r) => r.screen);
  expect(names.slice(names.lastIndexOf('wait'))).toEqual(['wait', 'seat']);
  await expect(canvasOf(page)).toHaveAttribute('data-model-triangles', '74');

  // The button is there, as on every seat card; its card says why nothing can be cut, and has no question.
  await entry(page).click();
  await oldMountReady(page);
  const card = marking(page);
  await expect(card.locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(status(page)).toHaveText('This part has gaps in its surface, so nothing can be cut from it.');
  await expect(go(page)).toBeDisabled();
  await expect(keep(page)).toHaveCount(0);
  await expect(canvasOf(page)).toHaveAttribute('data-removal-triangles', '0');
  await page.getByTestId('g-back').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await seated(page);

  // A flip asks nothing: the part is kept as it stands.
  const before = (await seen()).length;
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-flip').click();
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect((await seen()).slice(before).filter((r) => r.screen === 'old-mount')).toEqual([]);
  expect(await scans(page)).toBe(1);
});

test('on the detour the button opens the card on the found surface', async ({ page }) => {
  await dropped(page, await lip(), 'asked');
  await keepThem(page);
  const seat = page.getByTestId('g-seat');
  const title = seat.locator('#g-title');
  const button = entry(page);
  await page.getByTestId('g-seat-no').click();
  await expect(title).toHaveText('Click the side that goes on the board');
  // No line about connectors in the detour's heading.
  await expect(seat.locator('.g-head .g-note')).toHaveCount(0);
  // The button, in the place the link had: the bar's last in the middle, bordered, with its own Beta mark.
  await expect(button).toHaveCount(1);
  await expect(button).toHaveClass('button');
  await expect(button.locator('.g-beta')).toHaveText('Beta');
  await expect(button).toHaveAccessibleName('Remove connectors the part already has Beta');
  expect(await button.evaluate((el) => el.textContent)).toBe('Remove connectors the part already has Beta');
  expect(await seat.locator('.g-bar-mid > *').last().getAttribute('data-testid')).toBe('g-old-mount-link');
  // Pressed on the detour: the card opens on the back wall, the list's second row, without the question.
  await cardReady(page, 'g-old-mount-link');
  await button.click();
  await oldMountReady(page);
  await expect(marking(page).locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(keep(page)).toHaveCount(0);
  await expect(checked(page)).toHaveText('● Surface B');
  await expect(status(page)).toHaveText('This removes 3 pieces that stick out up to 10.6 mm.');
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
  // Back is the detour the card was opened from.
  await page.getByTestId('g-back').click();
  await expect(title).toHaveText('Click the side that goes on the board');
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect(await scans(page)).toBe(1);
});

test('the card that asks by keyboard alone', async ({ page }) => {
  test.setTimeout(90_000);
  /** Tab, until the focus is on `id`. */
  const tabTo = async (id: string): Promise<void> => {
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      if ((await focusOf(page)) === id) return;
    }
    throw new Error(`Tab never reached ${id}: the focus is on ${await focusOf(page)}`);
  };
  await dropped(page, await lip(), 'asked');
  const card = marking(page);
  // The card took the focus when it came, on its title; the red is on the back wall, the second of its surfaces,
  // which are out of sight.
  await expect(card.locator('#g-title')).toBeFocused();
  await expect(checked(page)).toHaveText('● Surface B');
  await listHidden(page, 'the card as it comes');
  // Tab reaches the surfaces at the checked one, and they are drawn; an arrow moves among them and moves the red.
  await tabTo('g-old-mount-row-1');
  await listDrawn(page, 'Tab to the checked surface');
  await page.keyboard.press('ArrowLeft');
  await expect(chip(page, 0)).toBeFocused();
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText('This removes 2 pieces that stick out up to 2.6 mm.');
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
  // Then the two answers, in their order: "Keep them", "Remove them". The surfaces go out of sight behind the focus.
  await page.keyboard.press('Tab');
  expect(await focusOf(page)).toBe('g-found-keep');
  await listHidden(page, 'the focus on Keep them');
  await page.keyboard.press('Tab');
  expect(await focusOf(page)).toBe('g-old-mount-go');
  await page.keyboard.press('Shift+Tab');
  expect(await focusOf(page)).toBe('g-found-keep');
  // "Keep them" by Enter: the seat card, with the focus on its title.
  await page.keyboard.press('Enter');
  await seated(page);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toHaveText(SEAT_TITLE);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  await expect(card).toHaveCount(0);
  // Tab reaches the seat card's button, and Enter opens the card from there, without the question.
  await tabTo('g-old-mount-link');
  await page.keyboard.press('Enter');
  await oldMountReady(page);
  await expect(card.locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(card.locator('#g-title')).toBeFocused();
  await expect(checked(page)).toHaveText('● Surface B');
  expect(await scans(page)).toBe(1);

  // On a fresh drop: "Remove them" by Tab and Enter, and the seat card with the line that says so.
  await dropped(page, await hooked(), 'asked');
  await expect(card.locator('#g-title')).toBeFocused();
  await tabTo('g-old-mount-go');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
  await seated(page);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
});

/**
 * The triangles of the part whose scan the bar is read on: large enough for the scan's pace to yield more than once
 * (a report goes out only when it does, every 25 ms at most), small enough to load in a few seconds. At 200 000 the
 * scan sent 14 to 19 reports on the machine this was written on.
 */
const BAR_PART = 200_000;

test('the bar moves: the scan reports fractions, and the bar’s value only rises; from the scan’s answer to the card it has none', async ({ page }, info) => {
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
  // Given to the page one at a time, the bar read after each. A report's fraction is the bar's value. The answer, with
  // something found, leaves the wait card where it is: the red is worked out behind it.
  const values: number[] = [];
  for (let left = 1; left > 0; ) {
    left = await worker.one();
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
    const value = await page.evaluate(() => document.querySelector('[data-testid="g-scan-bar"]')?.getAttribute('value') ?? null);
    if (left > 0 && value !== null) values.push(Number(value));
    await expect(screen(page), 'the wait card stays past the answer').toHaveAttribute('data-screen', 'wait');
  }
  // From the scan's answer to the card the bar is there and has no value (the browser's moving bar): the list and
  // the cut report no fraction. The sentence stays.
  await expect(scanLine(page)).toHaveText(CHECKING);
  await expect(scanBar(page)).toBeVisible();
  await expect(scanBar(page)).not.toHaveAttribute('value');
  expect(await scanBar(page).evaluate((bar) => (bar as HTMLProgressElement).position)).toBe(-1);
  info.annotations.push({ type: 'the bar’s values', description: values.join(', ') });
  const distinct = [...new Set(values)];
  expect(distinct.length, `the bar’s values: ${values.join(', ')}`).toBeGreaterThanOrEqual(2);
  for (const [i, value] of values.entries()) {
    expect(value, `value ${i}`).toBeGreaterThan(0);
    expect(value, `value ${i}: never full before the answer`).toBeLessThan(1);
    if (i > 0) expect(value, `value ${i}: never lower than the one before`).toBeGreaterThanOrEqual(values[i - 1] ?? NaN);
  }
  await worker.release();
  await askedCard(page);
  await expect(marking(page).locator('#g-title')).toHaveText(ASKS_TITLE);
  await expect(marking(page).locator('#g-title')).toBeFocused();
  await expect(scanBar(page)).toHaveCount(0);
  expect(await scans(page)).toBe(1);
}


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
  await dropped(page, { name: 'shelf.stl', bytes: binaryStl(hooksOnSmallSide()) }, 'asked');
  // Kept, the seat card shows the side the analysis picks with the hooks on.
  await keepThem(page);
  await expect(seatHelp(page)).toHaveText('skadify picked this side and this way up: it is the largest flat side.');
  await expect(sideLine(page)).toHaveText('Back: the bottom (−Z)', { useInnerText: false });
  await openOldMount(page);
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
  await dropped(page, { name: 'bar.stl', bytes: binaryStl(hooksOnThinSide()) }, 'asked');
  await keepThem(page);
  const before = (await seatHelp(page).textContent()) ?? '';
  expect(before).toMatch(/^skadify picked this side and this way up: /);
  const side = (await sideLine(page).textContent()) ?? '';
  await openOldMount(page);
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
  await dropped(page, { name: 'risen.stl', bytes: binaryStl(hooksRisen()) }, 'asked');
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

test('a find on a part no hook fits: after Keep them the card that asks for another side has the button; a click picks a side @phone', async ({ page }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name === 'phone';
  const tap = (target: Locator): Promise<void> => (phone ? target.tap() : target.click());
  const boxOf = async (target: Locator) => (await target.boundingBox())!;
  const canvas = canvasOf(page);
  const seat = page.getByTestId('g-seat');
  const part: File = { name: 'plate.stl', bytes: binaryStl(hooksNoSeat()) };
  /** The part dropped: the card that asks, which a find brings whether or not a hook fits the side shown. */
  const asked = async (): Promise<void> => {
    await openGuided(page);
    await viewerReady(page);
    await pickBoardCard(page);
    await dropTo(page, part, 'asked');
    await expect(marking(page).locator('#g-title')).toHaveText(ASKS_TITLE);
  };
  // "Keep them": the card that asks for another side.
  await asked();
  await tap(keep(page));
  await expect(seatHelp(page)).toHaveText(NO_HOOKS, { timeout: 60_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(seat.locator('#g-title')).toHaveText(ASKS_SIDE);
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  await expect(page.getByTestId('g-seat-no')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-example-triangles', '0');
  // No line about connectors in its heading; the bar's button is the way into the marking card.
  await expect(seat.locator('.g-head .g-note')).toHaveCount(0);
  const barLink = entry(page);
  await expect(barLink).toHaveClass('button');
  await expect(barLink).toHaveAccessibleName('Remove connectors the part already has Beta');
  expect(await barLink.evaluate((el) => el.textContent)).toBe('Remove connectors the part already has Beta');
  await expect(seat.locator('.g-bar').getByTestId('g-old-mount-link')).toHaveCount(1);
  await expect(sideLine(page)).toHaveText('Back: the top (+Z)', { useInnerText: false });
  await expect(whose(page)).toHaveText('Found automatically', { useInnerText: false });
  const head = await boxOf(seat.locator('.g-head'));
  const bar = await boxOf(seat.locator('.g-bar'));
  const view = page.viewportSize()!;
  info.annotations.push({ type: 'the card that asks for another side', description: `${view.width} × ${view.height}: heading ${head.height} px, bar ${bar.height} px` });
  if (phone) {
    // As read at 390 × 844 and written into DESIGN §9.9: the bar is the detour's, 202 px with the button a full tap
    // high.
    expect(Math.abs(bar.height - 202), `the bar is ${bar.height} px`).toBeLessThanOrEqual(4);
    expect((await boxOf(barLink)).height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }

  // Minimized, the bar keeps its button.
  await tap(seat.getByTestId('g-min'));
  await expect(barLink).toBeVisible();
  await tap(seat.getByTestId('g-min'));

  // The bar's link opens the marking card on the found wall. A click on the part there marks a surface and picks no
  // side: after Back the card is the same, and the side is still the one found for the user.
  await cardReady(page, 'g-old-mount-link');
  await tap(barLink);
  await oldMountReady(page);
  await expect(marking(page).locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(keep(page)).toHaveCount(0);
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

  // From a fresh drop: "Remove them" on the card that asks gives the seat card of the side the hooks stood on.
  await asked();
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

test('skadify’s own slotted plate: the card asks with the plate in red, and Remove them takes it off', async ({ page }) => {
  test.setTimeout(90_000);
  await dropped(page, plate(), 'asked');
  const card = marking(page);
  const canvas = canvasOf(page);
  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  await expect(card.locator('.g-help')).toHaveText(ASKS_HELP);
  await expect(card.locator('.g-beta')).toHaveText('Beta');
  await expect(go(page)).toHaveText('Remove them');
  await expect(keep(page)).toHaveText('Keep them');
  await expect(canvas).toHaveAttribute('data-model-triangles', '844');
  expect(await scans(page)).toBe(1);

  // The card is open on the surface the plate stands on, which the list has.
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
  await dropped(page, { name: 'plate-turned.stl', bytes: stlTurned(plate().bytes, [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]) }, 'asked');
  await expect(canvas).toHaveAttribute('data-model-triangles', '844');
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

test('Keep them on a slotted plate: the seat card, and its button opens the card on the plate’s back', async ({ page }) => {
  await dropped(page, plate(), 'asked');
  await keepThem(page);
  await openOldMount(page);
  await expect(marking(page).locator('#g-title')).toHaveText(MARK_TITLE);
  await expect(keep(page)).toHaveCount(0);
  await expect(checked(page)).toHaveText('● Surface A');
  await expect(status(page)).toHaveText(OF_PLATE);
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
  // Back is the seat card; the card that asks does not come again.
  await page.getByTestId('g-back').click();
  await seated(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(marking(page)).toHaveCount(0);
  await expect(canvasOf(page)).toHaveAttribute('data-model-triangles', '844');
  expect(await scans(page)).toBe(1);
});

test('a slotted plate whose back is not in the list: the card asks on the chip that names the surface skadify found', async ({ page }) => {
  await dropped(page, staticPart('plateOnNarrowSlab.stl'), 'asked');
  await expect(marking(page).locator('#g-title')).toHaveText(ASKS_TITLE);
  // No surface is listed, so the one chip is the found surface's own, checked, with its preview.
  await expect(page.getByTestId('g-old-mount-list').getByRole('radio')).toHaveCount(1);
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await expect(chip(page, 'picked')).toHaveText('● The surface skadify found');
  await expect(status(page)).toHaveText(OF_PLATE);
  await expect(canvasOf(page)).not.toHaveAttribute('data-removal-triangles', '0');
  await expect(go(page)).toBeEnabled();
  await expect(keep(page)).toBeEnabled();
});

test('slots in a part’s own wall: nothing is asked (fork 3)', async ({ page }) => {
  const seen = await screens(page);
  await dropped(page, { name: 'slot.stl', bytes: binaryStl(await withProfileSlot(slotHalf())) });
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect((await seen()).filter((r) => r.screen === 'old-mount')).toEqual([]);
  await expect(page.getByTestId('g-seat').locator('.g-head .g-note')).toHaveCount(0);
  expect(await scans(page)).toBe(1);
});

// J6. One hook of skadify's own by itself (§8.1 step 7b): built by the registry, so a committed file (fixtures.test
// pins it to `withSkadisHook()`). The scan is not sure of it, as it is not of two stacked tabs; either is shown and
// asked as any find is (owner, 2027-01-01: the tier no longer changes what is shown).
for (const part of [
  { name: 'one hook of skadify’s own', file: async (): Promise<File> => staticPart('withSkadisHook.stl'), triangles: '416', red: '400', removes: 'This removes 1 piece that sticks out 9.8 mm.' },
  { name: 'two stacked tabs', file: async (): Promise<File> => ({ name: 'tabs.stl', bytes: binaryStl(await withStackedTabs()) }), triangles: null, red: null, removes: 'This removes 2 pieces that stick out up to 12 mm.' },
]) {
  test(`a find that is not sure is asked the same way: ${part.name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const canvas = canvasOf(page);
    const seen = await screens(page);
    await dropped(page, await part.file(), 'asked');
    const card = marking(page);
    // The same card, after the wait, with no seat card before it.
    const names = (await seen()).map((r) => r.screen);
    expect(names.slice(names.indexOf('wait'))).toEqual(['wait', 'old-mount']);
    await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
    await expect(card.locator('#g-title')).toBeFocused();
    await expect(card.locator('.g-help')).toHaveText(ASKS_HELP);
    await expect(card.locator('.g-beta')).toHaveText('Beta');
    await expect(keep(page)).toHaveText('Keep them');
    await expect(keep(page)).toBeEnabled();
    expect(await card.locator('.g-pair > *').evaluateAll((all) => all.map((el) => el.getAttribute('data-testid')))).toEqual(['g-found-keep', 'g-old-mount-go']);
    if (part.triangles) await expect(canvas).toHaveAttribute('data-model-triangles', part.triangles);
    expect(await scans(page)).toBe(1);
    // Open on the wall the pieces stand on, with them in red.
    await expect(checked(page)).toHaveCount(1);
    await expect(chip(page, 'picked')).toHaveCount(0);
    await expect(status(page)).toHaveText(part.removes);
    if (part.red) await expect(canvas).toHaveAttribute('data-removal-triangles', part.red);
    else await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
    await expect(go(page)).toBeEnabled();

    // "Remove them": the cut part is scanned in its turn; the side the pieces stood on is on the board.
    await go(page).click();
    await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('g-removed')).toHaveText('skadify removed the old connectors. Put them back');
    await seated(page);
    await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
    if (part.triangles) await expect(canvas).toHaveAttribute('data-model-triangles', '12');
    expect(await scans(page)).toBe(2);
    await expect(seatHelp(page)).toHaveText(CUT_HELP);
    await expect(page.getByTestId('g-seat-good')).toBeEnabled();
    await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  });
}

// A hook and its tab of skadify's own, built on its side at the loosest fit (§8.1 step 5b): the tab is under the plain
// band and counts as its hook's mate, so the find is sure. Built by the registry, so a committed file (fixtures.test
// pins it to `withSkadisHookAndTab(0.1, 0.4)`).
test('a hook and its tab of skadify’s own, built on its side at the loosest fit: the card asks with both in red, and Remove them takes them off', async ({ page }) => {
  test.setTimeout(90_000);
  const canvas = canvasOf(page);
  await dropped(page, staticPart('withSkadisHookAndTab.stl'), 'asked');
  const card = marking(page);
  await expect(screen(page)).toHaveAttribute('data-screen', 'old-mount');
  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  await expect(card.locator('.g-help')).toHaveText(ASKS_HELP);
  await expect(card.locator('.g-beta')).toHaveText('Beta');
  await expect(keep(page)).toHaveText('Keep them');
  await expect(page.getByTestId('g-seat')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-model-triangles', '440');
  expect(await scans(page)).toBe(1);

  // The card is open on the hook's wall, the list's one row, with the hook and the tab in red.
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
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  await expect(card).toHaveCount(0);
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
});

// R1i (§8.3 rule 5, owner 2027-01-01: "Let the cut through for a found plate"). `plateOnSmallSlab.stl` is skadify's own
// one-slot plate on a slab 30 × 42: the plate's footprint is larger than what is left of the back beside it, so the
// cut's cap rule refused there and the scan said nothing. The back is not in the card's list.
test('a slotted plate on a back smaller than the plate: the card asks, a click finds the back again, and Remove them takes it off', async ({ page }) => {
  test.setTimeout(120_000);
  await dropped(page, staticPart('plateOnSmallSlab.stl'), 'asked');
  const card = marking(page);
  const canvas = canvasOf(page);
  await expect(card.locator('#g-title')).toHaveText(ASKS_TITLE);
  await expect(card.locator('.g-beta')).toHaveCount(1);
  await expect(card.locator('.g-beta')).toHaveText('Beta');
  await expect(canvas).toHaveAttribute('data-model-triangles', '436');
  await expect(page.getByTestId('g-old-mount-list').getByRole('radio')).toHaveCount(1);
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await expect(chip(page, 'picked')).toHaveText('● The surface skadify found');
  await expect(status(page)).toHaveText(OF_PLATE);
  await expect(canvas).toHaveAttribute('data-removal-triangles', '420');
  await expect(go(page)).toBeEnabled();
  await expect(keep(page)).toBeEnabled();
  expect(await scans(page)).toBe(1);

  // A stray click: down the canvas's centre column the first of the part is the slab's top. It is a surface marked by
  // hand, judged by every rule; the chip of the found surface is gone.
  const [x, y] = await markOnPart(page);
  await expect(chip(page, 'picked')).toHaveAttribute('aria-checked', 'true');
  await expect(chip(page, 'picked')).toHaveText('● The surface you picked');
  await expect(status(page)).toHaveText('Nothing sticks out of this surface.');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '0');
  await expect(go(page)).toBeDisabled();
  // The way back is a click on the bare back beside the plate: the view turned to the surface picked, the user turns
  // it back by hand (a drag), and the next clicks down the column reach the back. It is the found back to the worker,
  // whoever marked it, so the plate is red again and can be removed.
  const bar = (await card.locator('.g-bar').boundingBox())!;
  const box = (await canvas.boundingBox())!;
  const turned = await canvas.getAttribute('data-camera-from');
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5 - 160, { steps: 8 });
  await page.mouse.up();
  await expect(canvas).not.toHaveAttribute('data-camera-from', turned ?? '');
  let back = false;
  for (let at = y; at < bar.y - 4 && !back; at += 12) {
    await page.mouse.click(x, at);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 150))));
    await oldMountReady(page);
    back = (await status(page).textContent()) === OF_PLATE;
  }
  expect(back, 'a click on the bare back beside the plate').toBe(true);
  await expect(chip(page, 'picked')).toHaveText('● The surface you picked');
  await expect(canvas).toHaveAttribute('data-removal-triangles', '420');
  await expect(go(page)).toBeEnabled();

  await removed(page);
  await expect(page.getByTestId('g-removed')).toContainText('skadify removed the old connectors.');
  await expect(page.getByTestId('g-put-back')).toHaveText('Put them back');
  await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
  expect(await scans(page)).toBe(2);
  await expect(canvas).toHaveAttribute('data-model-triangles', '12');
  await expect(seatHelp(page)).toHaveText(CUT_HELP);
});

// The fence of R1i: "a found plate" stands wholly on the level behind its slots. Slots in a wall of the part itself
// with a ledge behind them are not one (the part's walls pass through that level), and nothing is asked, as before:
// `slottedBinWall.stl` (a bin with a slot in its own 8 mm wall; fixtures.test pins it to its function) and
// `slotWallThird`. Should they be asked about too, this is the one journey that turns.
for (const part of [
  { name: 'a bin with a slot in its own wall', file: async (): Promise<File> => staticPart('slottedBinWall.stl') },
  { name: 'a stepped wall', file: async (): Promise<File> => ({ name: 'stepped.stl', bytes: binaryStl(await slotWallThird()) }) },
]) {
  test(`slots in a part’s own wall with a ledge behind them: nothing is asked (${part.name})`, async ({ page }) => {
    const seen = await screens(page);
    await dropped(page, await part.file());
    await expect(screen(page)).toHaveAttribute('data-screen', 'seat');
    expect((await seen()).filter((r) => r.screen === 'old-mount')).toEqual([]);
    expect(await scans(page)).toBe(1);
  });
}

// A hard cancel inside the cut (§4.4): the worker is replaced, and the new one was sent the model and no scan, while
// the page still holds its find and the card. The new worker makes the find itself when the cut asks for it.
test('Remove them cancelled inside the cut: the new worker cuts at the found back', async ({ page }) => {
  test.setTimeout(120_000);
  await dropped(page, staticPart('plateOnSmallSlab.stl'), 'asked');
  const canvas = canvasOf(page);
  await expect(status(page)).toHaveText(OF_PLATE);
  expect(await scans(page)).toBe(1);
  // With the worker's answers held, the cancelled cut is still unanswered when HARD_CANCEL_MS passes: the client
  // terminates the worker and replays the model into a new one (the recipe of privacy.spec's hard cancel).
  await worker.hold();
  const respawned = page.waitForEvent('worker', { timeout: 5_000 });
  await go(page).click();
  await page.getByTestId('g-cancel').press('Enter');
  await respawned;
  await worker.release();
  await oldMountReady(page);
  await expect(marking(page).locator('#g-title')).toHaveText(ASKS_TITLE);
  await expect(chip(page, 'picked')).toHaveText('● The surface skadify found');
  // Cancel was pressed by a key: the focus it leaves goes to the checked surface, which is drawn for it.
  await expect(chip(page, 'picked')).toBeFocused();
  await listDrawn(page, 'after Cancel by Enter');
  await expect(status(page)).toHaveText(OF_PLATE);
  await expect(canvas).toHaveAttribute('data-removal-triangles', '420');
  await expect(go(page)).toBeEnabled();
  // The page does not scan again for the model it already asked about.
  expect(await scans(page)).toBe(1);

  await removed(page);
  await expect(canvas).toHaveAttribute('data-model-triangles', '12');
  expect(await scans(page)).toBe(2);
});
