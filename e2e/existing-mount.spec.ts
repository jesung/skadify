// Removing the connectors a part already has (DESIGN §8.2 to §8.4, §11.3): the link on the seat card's detour, the
// marking card with its list, its click on the part and its red preview, "Remove them", what is said afterwards and
// "Put them back". At `/`, the one page visitors get. Nothing here finds connectors unasked.
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { NO_PACE } from '../src/geom/pace.ts';
import { LIMITS } from '../src/io/limits.ts';
import { parse3mf } from '../src/io/threemf/read.ts';
import { bigWithPegs, binaryStl, boundsOf, objFile, slab, solidOf, withOldHooks, withOldHooksAndOpen, withOldHooksLip } from '../test/fixtures/gen.ts';
import { answerUse, built, cardReady, dropFile, dropTo, holdableWorker, inDrawer, looksGood, markOnPart, oldMountReady, openGuided, openHandPlacement, openOldMount, pickBoardCard, seated, toDownload, viewerReady } from './helpers.ts';

type File = { name: string; bytes: Uint8Array };
const hooked = async (): Promise<File> => ({ name: 'hooked.stl', bytes: binaryStl(await withOldHooks()) });

const canvasOf = (page: Page): Locator => page.getByTestId('viewer-canvas');
const status = (page: Page): Locator => page.getByTestId('g-old-mount-status');
const chip = (page: Page, id: number | 'picked'): Locator => page.getByTestId(`g-old-mount-row-${id}`);
const go = (page: Page): Locator => page.getByTestId('g-old-mount-go');
/** What the view draws of the step under the card: each is 0 while the card is open. */
const UNDER = ['data-filled', 'data-arrow', 'data-board', 'data-side-outlines', 'data-hover-tint', 'data-example-triangles', 'data-connector-triangles'];

// The page counts the worker's answers: `markOnPart` reads a click only once its ray has answered.
test.beforeEach(async ({ page }) => void (await holdableWorker(page)));

/** `/` with Skadis picked and `file` dropped: the seat card, ready. */
async function dropped(page: Page, file: File): Promise<void> {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, file);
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
  await expect(page.getByTestId('g-old-mount-list').getByRole('radio')).toHaveText(['● Surface A', '○ Surface B']);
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
    // A fifth surface, tapped on the part.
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
      await expect.poll(async () => view.y + Number(await canvasOf(page).getAttribute('data-must-see-bottom')) * view.height, `chip ${id}: the part above the bar`).toBeLessThanOrEqual(bar.y);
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
