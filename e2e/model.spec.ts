// The Model step: the repaired mesh, the unit and the size question, the not-solid notice and the body
// list (DESIGN §9.2 C, §11.3), and B1's reading and size rule measured against the board. The inputs show what the app sets: they are clicked or keyed and read
// with polled assertions, never check() or uncheck(), which assert the state right after the click.
// At `/` (GF1) Model's panel is the drawer the guided flow opens while Model asks something: the size question or a
// notice about the file (app/guided.ts guidedDrawer). A file with nothing to ask is answered by skadify, and its panel,
// rendered hidden, is read for its text only. Where a test changes Model's units or bodies more than once, the file
// carries a notice too, so the drawer stays open through the changes as it does at `/` for such a file.
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { binaryStl, garbage, inches, join, objFile, open, reversed, scaled, slab, soup, translated, TWO_BODIES, twoBodies } from '../test/fixtures/gen.ts';
import { SETTINGS_KEY, today } from '../src/app/settings.ts';
import { dropFile, dropTo, holdableWorker, inDrawer, openGuided, openModelDrawer, pickBoardCard, shot, viewerReady, workspace } from './helpers.ts';

const TINY_3MF = readFileSync(new URL('../test/fixtures/static/tiny.3mf', import.meta.url));

/**
 * inches.stl's slab (3.9 × 0.8 × 2.4 mm read in mm) with one open triangle inside its box as a second body, as an OBJ:
 * its size is asked, and the open body's notice holds Model in its drawer once the size is answered.
 */
async function heldInches(): Promise<{ name: string; bytes: Uint8Array }> {
  const sheet = { positions: Float32Array.of(-1, 0, -0.5, 1, 0, -0.5, 0, 0, 0.5), indices: Uint32Array.of(0, 1, 2) };
  return { name: 'inches.obj', bytes: objFile(join(await inches(), sheet), [{ name: 'Slab', triStart: 0 }, { name: 'Sheet', triStart: 12 }]) };
}

/** The guided flow answers Model and goes on: no drawer, and the focus on the next card's title (§9.8). */
async function modelAnswered(page: Page): Promise<void> {
  await expect(workspace(page)).not.toHaveAttribute('data-drawer', 'model', { timeout: 30_000 });
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await openGuided(page);
});

test('an undeclared unit is asked about, applied, and changed back from the keyboard', async ({ page }) => {
  await viewerReady(page);
  const size = page.getByTestId('model-size');
  const source = page.getByTestId('model-units-source');
  const canvas = page.getByTestId('viewer-canvas');
  await pickBoardCard(page);
  await openModelDrawer(page, await heldInches());
  await expect(size).toHaveText('3.9 × 0.8 × 2.4 mm');
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await expect(source).toHaveText('Assumed: the file does not say');
  await expect(page.getByTestId('model-units')).toHaveAccessibleDescription('Assumed: the file does not say');
  // The size cannot be right against this board (B1): the step asks it in place of its own question.
  await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');
  await expect(page.locator('.step-panel-model .step-help')).toHaveText('Your file does not say mm or inches. In mm, the part is smaller than one hole of the board.');
  await expect(page.getByTestId('model-size-line')).toHaveText('3.9 × 0.8 × 2.4 mm: less than 1 hole wide');
  await expect(page.getByTestId('unit-banner-use')).toContainText('It is in inches: make it 100 × 20 × 60 mm');
  await expect(page.getByTestId('size-suggested')).toHaveText('Suggested: it then covers 3 holes');
  await expect(page.getByTestId('unit-banner-keep')).toHaveText('No, it really is this small');
  // The question is announced politely (the load error keeps `alert`, test 2).
  await expect(page.getByTestId('unit-banner')).toHaveRole('status');
  await expect(canvas).toHaveAttribute('data-model-uploads', '1');
  for (const input of await page.locator('[data-testid=model-units] input').all()) {
    await expect(input).toHaveAttribute('autocomplete', 'off');
  }

  await page.getByTestId('unit-banner-use').click();
  await expect(size).toHaveText('100 × 20 × 60 mm');
  await expect(page.getByTestId('model-units-inch')).toBeChecked();
  await expect(page.getByTestId('model-units-inch')).toBeFocused();
  await expect(source).toHaveText('Set here: the file does not say');
  await expect(page.getByTestId('model-units')).toHaveAccessibleDescription('Set here: the file does not say');
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('question-model')).toHaveText('Which model do you want to hang?');
  await expect(page.getByTestId('model-size-line')).toHaveText('100 × 20 × 60 mm: about 3 holes wide');
  // The slab's 12 triangles and the open sheet's one.
  await expect(canvas).toHaveAttribute('data-model-triangles', '13');
  // A unit change is a new mesh: an upload and a refit.
  await expect(canvas).toHaveAttribute('data-model-uploads', '2');
  // The open body's notice holds Model in its drawer.
  await inDrawer(page, 'model');

  // The applied inch answered the question: back in mm, it is not asked again.
  await page.getByTestId('model-units-mm').click();
  await expect(size).toHaveText('3.9 × 0.8 × 2.4 mm');
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);

  // The control keeps focus through each update, so the second key moves on too.
  await page.getByTestId('model-units-mm').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('model-units-cm')).toBeChecked();
  await expect(size).toHaveText('39.4 × 7.9 × 23.6 mm');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('model-units-m')).toBeChecked();
  await expect(size).toHaveText('3937 × 787.4 × 2362.2 mm');
});

test('a triangle soup is repaired into a watertight mesh', async ({ page }) => {
  await viewerReady(page);
  await pickBoardCard(page);
  // Nothing to ask of a repaired solid: skadify answers Model, and the seat card asks. Model's table is read from its
  // panel, which `/` opens only as a drawer.
  await dropTo(page, { name: 'soup.stl', bytes: binaryStl(await soup()) });
  await expect(page.getByTestId('model-triangles')).toHaveText('48');
  await expect(page.getByTestId('model-size')).toHaveText('120 × 64 × 120 mm');
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-model-triangles', '48');
  await expect(page.getByTestId('not-solid-banner')).toHaveCount(0);
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
});

test('an open model loads with its open edges, not as an error', async ({ page }) => {
  await pickBoardCard(page);
  await openModelDrawer(page, { name: 'open.stl', bytes: binaryStl(await open()) });
  await expect(page.getByTestId('model-mesh')).toHaveText('Open edges: 4');
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'ready');
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByTestId('not-solid-banner-message')).toHaveText(
    'This model has gaps skadify can’t close, so connectors can’t be joined to it and there is no download.',
  );
  // The notice does not block: it holds Model until Continue, which answers the step, and the focus moves to the next
  // question.
  await inDrawer(page, 'model');
  await expect(page.getByTestId('model-primary')).toBeEnabled();
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
});

test('each body of a two-body OBJ is checked, and one can be left out', async ({ page }) => {
  await viewerReady(page);
  const canvas = page.getByTestId('viewer-canvas');
  await pickBoardCard(page);
  // Made in inches (privacy.spec's TWO_inches.obj): its size question opens Model in the drawer, with the body list.
  await openModelDrawer(page, { name: 'twoBodies.obj', bytes: objFile(scaled(await twoBodies(), 1 / 25.4), TWO_BODIES) });
  await expect(page.getByTestId('model-bodies')).toHaveText('2');
  await expect(page.getByTestId('model-size')).toHaveText('5.9 × 0.8 × 2.4 mm');
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  await expect(page.getByTestId('body-0-name')).toHaveText('Slab');
  await expect(page.getByTestId('body-1-name')).toHaveText('Box');
  await expect(page.getByTestId('body-0')).toBeChecked();
  await expect(page.getByTestId('body-1')).toBeChecked();
  for (const input of await page.locator('[data-testid=model-body-list] input').all()) {
    await expect(input).toHaveAttribute('autocomplete', 'off');
  }
  await expect(page.getByTestId('model-body-note')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-model-uploads', '1');

  await page.getByTestId('body-1').click();
  await expect(page.getByTestId('body-1')).not.toBeChecked();
  // Box is drawn faint, each of the 24 triangles once.
  await expect(canvas).toHaveAttribute('data-model-excluded', '12');
  await expect(canvas).toHaveAttribute('data-model-triangles', '24');
  await expect(page.getByTestId('body-0')).toBeDisabled();
  await expect(page.getByTestId('model-body-note')).toHaveText('At least one body must stay in.');
  await expect(page.getByTestId('body-0')).toHaveAccessibleDescription('At least one body must stay in.');
  await expect(page.getByTestId('model-size')).toHaveText('5.9 × 0.8 × 2.4 mm');

  await page.getByTestId('body-1').click();
  await expect(page.getByTestId('body-1')).toBeChecked();
  await expect(canvas).toHaveAttribute('data-model-excluded', '0');
  await expect(page.getByTestId('body-0')).toBeEnabled();
  await expect(page.getByTestId('model-body-note')).toHaveCount(0);
  // A toggle redraws the same mesh: no upload, no refit.
  await expect(canvas).toHaveAttribute('data-model-uploads', '1');
});

test('a declared unit is shown as declared and not asked about', async ({ page }) => {
  await pickBoardCard(page);
  await dropTo(page, { name: 'tiny.3mf', bytes: TINY_3MF });
  // Not asked: no drawer, and Model's panel (read as it stands hidden) says where the unit came from.
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  await expect(page.getByTestId('model-size')).toHaveText('30 × 60 × 5 mm');
  await expect(page.getByTestId('model-units-source')).toHaveText('Declared in the file');
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
});

/** Where a pointer clicks a control: the centre of its box, scrolled into view. */
async function centre(control: Locator): Promise<{ x: number; y: number }> {
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  if (box === null) throw new Error('the control is not rendered');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// A notice can close on the user's own click: a unit, or leaving out the only open body. The notices sit
// below the step's controls, and the size question's answers above the model's table, so a second click
// where the first landed (a double-click, or a click to undo) meets the control the user saw there or
// no control at all, never one that moved up under the pointer. At `/` Model's drawer closes once nothing is left to
// ask, so each file here asks two things: the one closed, and another that keeps the drawer open.
test('a banner that closes moves no control under the pointer', async ({ page }) => {
  await pickBoardCard(page);
  await openModelDrawer(page, await heldInches());
  await expect(page.getByTestId('model-size')).toHaveText('3.9 × 0.8 × 2.4 mm');
  const use = await centre(page.getByTestId('unit-banner-use'));
  await page.mouse.click(use.x, use.y);
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  // The open body's notice keeps Model shown until Continue; the same point then meets what was there.
  await inDrawer(page, 'model');
  await page.mouse.click(use.x, use.y);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(page.getByTestId('model-units-inch')).toBeChecked();
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');

  const lid = await open();
  const parts = [
    { name: 'Lid', triStart: 0 },
    { name: 'Slab', triStart: lid.indices.length / 3 },
  ];
  // Made in inches: its size question keeps Model shown once the notice has closed.
  await openModelDrawer(page, { name: 'lid.obj', bytes: objFile(scaled(join(lid, translated(await slab(), [150, 0, 0])), 1 / 25.4), parts) });
  // A closed body beside the open one: the download is made, with the connectors on the closed body.
  await expect(page.getByTestId('not-solid-banner-message')).toHaveText(
    'A body with gaps gets no connectors and goes into the download as it is. Connectors go on the closed bodies.',
  );
  const body = await centre(page.getByTestId('body-0'));
  await page.mouse.click(body.x, body.y);
  await expect(page.getByTestId('not-solid-banner')).toHaveCount(0);
  await inDrawer(page, 'model');
  await page.mouse.click(body.x, body.y);
  await expect(page.getByTestId('body-0')).toBeChecked();
  await expect(page.getByTestId('body-1')).toBeChecked();
  await expect(page.getByTestId('not-solid-banner')).toBeVisible();
});

// A hold may outlast HARD_CANCEL_MS after a unit change is aborted. A release before it takes the
// soft path: the worker answers the aborted change, and the later one follows. A release after it
// finds the worker respawned with the store's model replayed, and the later change runs there. Both
// end in the state asserted; the test must not be "fixed" to force one of them.
test('every click counts while the worker has not answered', async ({ page }) => {
  const worker = await holdableWorker(page);
  await openGuided(page);
  const size = page.getByTestId('model-size');
  const ready = page.getByTestId('status-text');
  await pickBoardCard(page);
  // The open body's notice keeps Model's drawer open once the size is answered.
  await openModelDrawer(page, await heldInches());
  await expect(size).toHaveText('3.9 × 0.8 × 2.4 mm');

  // Use inches, then Keep mm before the answer: mm supersedes the pending inch.
  await worker.hold();
  await page.getByTestId('unit-banner-use').click();
  await expect(page.getByTestId('model-units-inch')).toBeChecked();
  await page.getByTestId('unit-banner-keep').click();
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await worker.release();
  await expect(ready).toHaveText('READY');
  await expect(size).toHaveText('3.9 × 0.8 × 2.4 mm');
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);

  // A click back to the unit applied, by mouse and by keyboard, in Model's drawer.
  await inDrawer(page, 'model');
  await worker.hold();
  await page.getByTestId('model-units-cm').click();
  await expect(page.getByTestId('model-units-cm')).toBeChecked();
  await page.getByTestId('model-units-mm').click();
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await worker.release();
  await expect(ready).toHaveText('READY');
  await expect(size).toHaveText('3.9 × 0.8 × 2.4 mm');

  await worker.hold();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('model-units-cm')).toBeChecked();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await worker.release();
  await expect(ready).toHaveText('READY');
  await expect(size).toHaveText('3.9 × 0.8 × 2.4 mm');
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
});

test('every body click counts while the worker has not answered', async ({ page }) => {
  const worker = await holdableWorker(page);
  await openGuided(page);
  await pickBoardCard(page);
  // Made in inches: its size question opens Model in the drawer, with the body list.
  await openModelDrawer(page, { name: 'twoBodies.obj', bytes: objFile(scaled(await twoBodies(), 1 / 25.4), TWO_BODIES) });
  await expect(page.getByTestId('body-1-name')).toHaveText('Box');
  await worker.hold();
  await page.getByTestId('body-1').click();
  await expect(page.getByTestId('body-1')).not.toBeChecked();
  await page.getByTestId('body-1').click();
  await expect(page.getByTestId('body-1')).toBeChecked();
  await worker.release();
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(page.getByTestId('body-1')).toBeChecked();
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-model-excluded', '0');
});

test('the checked unit stays marked in forced colours', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await pickBoardCard(page);
  await openModelDrawer(page);
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  const fill = (unit: string): Promise<string> =>
    page.locator(`[data-testid=model-units-${unit}] + span`).evaluate((span) => getComputedStyle(span).backgroundColor);
  const background = await page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor);
  expect(await fill('mm')).not.toBe(background);
  expect(await fill('mm')).not.toBe(await fill('cm'));
});

// ── B1: the size rule against the board, the reading's notices. Both projects (@phone). The empty Model panel, its
// sample button and its stages, and Model waiting for Continue are the nine-step panels' (GF1): at `/` the drop card
// and the reading card take their place (e2e/guided.spec.ts). ──

test('a 25.4× small file blocks until answered: inches, then Continue @phone', async ({ page }, info) => {
  await pickBoardCard(page);
  await openModelDrawer(page);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');
  await expect(page.getByTestId('question-model')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('unit-banner-use')).toContainText('It is in inches: make it 100 × 20 × 60 mm');
  await expect(page.getByTestId('size-suggested')).toHaveText('Suggested: it then covers 3 holes');
  await expect(page.getByTestId('unit-banner-keep')).toHaveText('No, it really is this small');
  for (const id of ['unit-banner-use', 'unit-banner-keep']) {
    expect((await page.getByTestId(id).boundingBox())?.height, id).toBeGreaterThanOrEqual(44);
  }
  // The view shows the part against the board: ringed, with the inch outline, seen from in front, and no up arrow or
  // back tint.
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).toHaveAttribute('data-size-mark', 'outline');
  await expect(canvas).toHaveAttribute('data-arrow', '0');
  await expect(canvas).toHaveAttribute('data-back-tint', '0');
  await expect(canvas).toHaveAttribute('data-board', '1');
  await expect(canvas).toHaveAttribute('data-camera-side', 'front');
  await expect(canvas).toHaveAttribute('data-framed-on', 'board');
  await shot(page, info, 'B1', 'size-question');
  // Blocked: no Continue, and the drawer stays (the step list's red dot and its closed later steps are the nine-step
  // frame's).
  await expect(page.getByTestId('model-primary')).toBeDisabled();
  await inDrawer(page, 'model');

  await page.getByTestId('unit-banner-use').click();
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('model-size-line')).toHaveText('100 × 20 × 60 mm: about 3 holes wide');
  // Answered: the mark goes and the part is framed as on any other load. The unit change is named in the panel (owner
  // decision 20). At `/` skadify then answers Model and Side at once, so there is no view of the part before Side.
  await expect(canvas).toHaveAttribute('data-size-mark', '');
  await expect(canvas).toHaveAttribute('data-framed-on', 'part');
  await expect(page.getByTestId('model-changes')).toContainText('The file does not say its unit: its numbers are read as inch, not mm.');
  await shot(page, info, 'B1', 'size-answered-inches');
  await expect(page.getByTestId('question-model')).toHaveText('Which model do you want to hang?');
  // Answered, with nothing else to ask: skadify answers Model (Model waits for Continue only in the nine-step frame).
  await modelAnswered(page);
  // The stored settings hold the board and the day it was picked only: no file name, no dimension.
  const stored = await page.evaluate((key) => ({ keys: Object.keys(localStorage), value: localStorage.getItem(key) }), SETTINGS_KEY);
  expect(stored).toEqual({ keys: [SETTINGS_KEY], value: JSON.stringify({ board: 'skadis', changed: today() }) });
});

test('a 25.4× small file: "No, it really is this small" answers it for this model @phone', async ({ page }, info) => {
  await pickBoardCard(page, 'multiboard');
  await openModelDrawer(page);
  await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');
  // Measured against this board: 25 mm between holes.
  await expect(page.getByTestId('size-suggested')).toHaveText('Suggested: it then covers 4 holes');
  await expect(page.getByTestId('model-primary')).toBeDisabled();
  await page.getByTestId('unit-banner-keep').click();
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('model-size-line')).toHaveText('3.9 × 0.8 × 2.4 mm: less than 1 hole wide');
  // The view stays framed on the board, not on a speck; nothing was changed, so nothing is listed as changed.
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).toHaveAttribute('data-size-mark', '');
  await expect(canvas).toHaveAttribute('data-framed-on', 'board');
  await expect(page.getByTestId('model-changes')).toHaveCount(0);
  await shot(page, info, 'B1', 'size-kept-small');
  // Nothing else to ask: skadify answers Model and Side, and the seat card shows the part as it hangs.
  await expect(workspace(page)).not.toHaveAttribute('data-drawer', 'model', { timeout: 30_000 });
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
  // Hangs draws the board again: still framed on it, with the up arrow (no longer than the part: mountLayer's test).
  await expect(canvas).toHaveAttribute('data-board', '1');
  await expect(canvas).toHaveAttribute('data-framed-on', 'board');
  await expect(canvas).toHaveAttribute('data-arrow', '1');
  await shot(page, info, 'B1', 'small-part-hangs');
});

test('a file skadify cannot read says so, and the drop card stays @phone', async ({ page }) => {
  await pickBoardCard(page);
  await dropFile(page, 'garbage.bin', garbage());
  await expect(page.getByTestId('load-error-message')).toHaveText('skadify can’t read this file.');
  await expect(page.getByTestId('load-error-action')).toHaveText('It reads STL, 3MF, OBJ, PLY and GLB.');
  // The drop card, with its samples, is where the next file goes (the nine-step panel's drop target and sample button).
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await expect(page.getByTestId('g-samples')).toBeVisible();
});

test('a model with gaps: the notice says so and does not block @phone', async ({ page }, info) => {
  await pickBoardCard(page);
  await openModelDrawer(page, { name: 'open.stl', bytes: binaryStl(await open()) });
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await expect(page.getByTestId('not-solid-banner')).toContainText('This model has gaps skadify can’t close, so connectors can’t be joined to it and there is no download.');
  await expect(page.getByTestId('question-model')).toHaveText('Which model do you want to hang?');
  // The notices sit below every control: on the phone, scrolled to for the picture.
  await page.getByTestId('not-solid-banner').scrollIntoViewIfNeeded();
  await shot(page, info, 'B1', 'not-solid-notice');
  await expect(page.getByTestId('model-primary')).toBeEnabled();
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
});

test('what skadify repaired in the part is named in the Model panel (owner decision 20) @phone', async ({ page }) => {
  await pickBoardCard(page);
  // A slab wound inside out: every triangle is turned to face out as it is read. Nothing to ask: Model's panel is read
  // as it stands hidden.
  await dropFile(page, 'reversed.stl', binaryStl(reversed(await slab())));
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await expect(page.getByTestId('model-changes')).toContainText('What skadify changed');
  await expect(page.getByTestId('model-changes')).toContainText('12 triangles facing inward were turned to face out.');
  // A file read as it is lists nothing.
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await expect(page.getByTestId('model-changes')).toHaveCount(0);
});

// Kept as test.fixme (GF1 L2): at `/` a load error's banner lies under an open drawer. The banner is centred on the whole view
// (styles/app.css .stage-banners) and the drawer, above it (styles/guided.css: z-index 6 over 5), covers the view's
// right 440 px, so below a 1440 px window its Dismiss cannot be clicked. Passes with the Dismiss pressed by keyboard.
// Fails on TODO GF23 at `/`: restore with its fix (test.fixme until then; GF1 L2).
test.fixme('Keep mm answers the unit question for this model only', async ({ page }) => {
  const { name, bytes } = await heldInches();
  await pickBoardCard(page);
  await openModelDrawer(page, { name, bytes });
  await page.getByTestId('unit-banner-keep').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('model-units-mm')).toBeFocused();
  await expect(page.getByTestId('model-size')).toHaveText('3.9 × 0.8 × 2.4 mm');
  await openModelDrawer(page, { name, bytes });
  await expect(page.getByTestId('unit-banner')).toBeVisible();
  await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');

  // Outside `ready` the controller takes no update, so the controls that would send one are disabled.
  await dropFile(page, 'garbage.bin', garbage());
  await inDrawer(page, 'model');
  await expect(page.getByTestId('load-error')).toBeVisible();
  await expect(page.getByTestId('load-error')).toHaveRole('alert');
  await expect(page.getByTestId('model-units-inch')).toBeDisabled();
  await expect(page.getByTestId('unit-banner-use')).toBeDisabled();
  // Nothing runs in `error`: neither a busy cursor nor a clickable one.
  const inchSegment = page.locator('[data-testid=model-units-inch] + span');
  await expect(page.getByTestId('unit-banner-use')).toHaveCSS('cursor', 'default');
  await expect(inchSegment).toHaveCSS('cursor', 'default');
  await page.getByTestId('load-error-dismiss').click();
  await expect(page.getByTestId('model-units-inch')).toBeEnabled();
  await expect(page.getByTestId('unit-banner-use')).toBeEnabled();
  await expect(page.getByTestId('unit-banner-use')).toHaveCSS('cursor', 'pointer');
  await expect(inchSegment).toHaveCSS('cursor', 'pointer');

  // Keep mm still answers there, and hands focus to Replace model: the radios cannot take it.
  await dropFile(page, 'garbage.bin', garbage());
  await inDrawer(page, 'model');
  await expect(page.getByTestId('load-error')).toBeVisible();
  await page.getByTestId('unit-banner-keep').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('replace-model')).toBeFocused();
});

// At `/` skadify answers Model itself (ui/Guided.tsx's autoStep, `autoAnswerModel`), which is not the user's word on the
// size, so a board picked afterwards from the step names asks about a part smaller than its hole (GF17).
test('the size is measured against the chosen board: 17 mm is asked about on Multiboard, not on Skadis', async ({ page }) => {
  // A 17 × 6 × 6 mm box: longer than a Skadis hole (15 mm), shorter than a Multiboard hole (20 mm).
  const box = translated(await slab(), [0, 0, 0]);
  const small = { positions: box.positions.map((v, i) => v * [0.17, 0.3, 0.1][i % 3]!), indices: box.indices };
  await pickBoardCard(page, 'skadis');
  await dropFile(page, 'small.stl', binaryStl(small));
  await expect(page.getByTestId('model-size')).toHaveText('17 × 6 × 6 mm');
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  await page.getByTestId('g-step-board').click();
  await page.getByTestId('g-board-multiboard').click();
  // The question blocks the flow over the whole range of the rule: 17 mm is past the engine's own unit question
  // (under 12 mm), and Model is still the step that asks, in its drawer, the strip at Your part.
  await inDrawer(page, 'model');
  await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');
  await expect(page.getByTestId('model-primary')).toBeDisabled();
  await expect(page.getByTestId('g-step-part')).toHaveAttribute('aria-current', 'step');
  await page.getByTestId('unit-banner-keep').click();
  await modelAnswered(page);
});
