// The Model step: the repaired mesh, the unit and the size question, the not-solid notice and the body
// list (DESIGN §9.2 C, §11.3), and B1's reading and size rule measured against the board. The inputs show what the app sets: they are clicked or keyed and read
// with polled assertions, never check() or uncheck(), which assert the state right after the click.
// At `/` (GF1) Model's panel is the drawer the guided flow opens while Model asks something: the size question or a
// notice about the file (app/guided.ts guidedDrawer). A file with nothing to ask is answered by skadify, and its panel,
// rendered hidden, is read for its text only. Where a test changes Model's units or bodies more than once, the file
// carries a notice too, so the drawer stays open through the changes as it does at `/` for such a file.
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { strFromU8, strToU8 } from 'fflate';
import { binaryStl, garbage, glbOf, inches, join, objFile, open, plyElements, plyFile, reversed, scaled, slab, soup, translated, TWO_BODIES, twoBodies, type PlyElement } from '../test/fixtures/gen.ts';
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

// What a reader left out or cut in a way that may be wrong (io/notes.ts; owner decision 20): the file stops at Model with
// the list in view. The sentences are written in the worker; these are the words as the page shows them.
const N1 = 'A triangle with a corner that has no valid position was left out.';
const N2 = 'A face or strip in the file has fewer than 3 corners. It has no surface and was left out.';
const N3 = 'skadify could not find a right way to cut a face with 4 or more corners into triangles. It was cut from its first corner, which may be wrong.';
const N4 = 'This file also has lines, which have no surface. They were left out.';

/** The slab as an ASCII PLY, with `more` face rows after its own and, when asked, an `edge` element of one row. */
async function notedPly(more: number[][], edge = false): Promise<Uint8Array> {
  const [vertices, faces] = plyElements(await slab());
  if (!vertices || !faces) throw new Error('plyElements gives two elements');
  const edges: PlyElement = { name: 'edge', properties: [{ name: 'vertex1', type: 'int' }, { name: 'vertex2', type: 'int' }], rows: [[0, 1]] };
  return plyFile('ascii', [vertices, { ...faces, rows: [...faces.rows, ...more.map((row) => [row])] }, ...(edge ? [edges] : [])]);
}

/** The slab with one more face row of two indices: N2 and nothing else. */
const shortFacePly = (): Promise<Uint8Array> => notedPly([[0, 1]]);

/** Records every request from now on; the returned check passes when each was a GET to the page's own origin. */
function ownOriginOnly(page: Page): () => void {
  const seen: { method: string; url: string }[] = [];
  page.context().on('request', (request) => seen.push({ method: request.method(), url: request.url() }));
  return () => {
    const origin = new URL(page.url()).origin;
    expect(seen.filter(({ method, url }) => method !== 'GET' || new URL(url).origin !== origin)).toEqual([]);
  };
}

/** Model's drawer, opened by what the reader had to say alone: its list holds exactly `lines` under its title. */
async function notesShown(page: Page, lines: string[]): Promise<void> {
  await inDrawer(page, 'model');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  const list = page.getByTestId('model-changes');
  await expect(list).toBeVisible();
  await expect(list.locator('.field-label')).toHaveText('What skadify changed');
  await expect(list.locator('li')).toHaveText(lines);
  await expect(page.getByTestId('not-solid-banner')).toHaveCount(0);
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('model-primary')).toBeEnabled();
}

test('a PLY face of two indices: the Model step opens and says it was left out, and Continue goes on @phone', async ({ page }) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropFile(page, 'short.ply', await shortFacePly());
  await notesShown(page, [N2]);
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  // Nothing answers Model for the user while the list is there to read.
  await page.waitForTimeout(2_000);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  check();
});

test('an STL triangle with no valid corner: the Model step opens and says a triangle was left out @phone', async ({ page }) => {
  const check = ownOriginOnly(page);
  const mesh = await slab();
  const bytes = binaryStl({ positions: mesh.positions, indices: Uint32Array.of(...mesh.indices, 0, 1, 2) });
  // The thirteenth triangle's three corners.
  for (let k = 0; k < 9; k++) new DataView(bytes.buffer).setFloat32(84 + 50 * 12 + 12 + 4 * k, Number.NaN, true);
  await pickBoardCard(page);
  await dropFile(page, 'nan.stl', bytes);
  await notesShown(page, [N1]);
  // The words the list had for it before, which counted corners where the readers count triangles.
  await expect(page.getByTestId('model-changes')).not.toContainText('A corner with no valid position was left out.');
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  check();
});

test('an OBJ face whose corners cancel out: the Model step opens and says it was cut from its first corner @phone', async ({ page }) => {
  const check = ownOriginOnly(page);
  const mesh = await slab();
  // The corners of the slab's first triangle, the second named again: they cancel out though a fan triangle has area,
  // so the pass counts the face. Its two triangles repeat the slab's own and are left out by repair: the slab stays solid.
  const [a = 0, b = 0, c = 0] = [...mesh.indices.subarray(0, 3)].map((v) => v + 1);
  const bytes = strToU8(`${strFromU8(objFile(mesh))}f ${a} ${b} ${c} ${b}\n`);
  await pickBoardCard(page);
  await dropFile(page, 'fan.obj', bytes);
  await notesShown(page, ['2 triangles with no area, or repeated, were left out.', N3]);
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  check();
});

test('a second file: a clean one after a noted one goes on by itself, and the noted one opens the Model step again', async ({ page }) => {
  const check = ownOriginOnly(page);
  const noted = await shortFacePly();
  await pickBoardCard(page);
  await dropFile(page, 'short.ply', noted);
  await notesShown(page, [N2]);
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  // The clean slab, dropped at the next card: nothing to say, so skadify answers Model itself.
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-type')).toHaveText('STL');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await modelAnswered(page);
  await expect(page.getByTestId('model-changes')).toHaveCount(0);
  // The first file again: its list is the new model's, and the drawer opens for it.
  await dropFile(page, 'short.ply', noted);
  await expect(page.getByTestId('model-type')).toHaveText('PLY');
  await notesShown(page, [N2]);
  check();
});

test('the notes stay with the model through a unit change in the open drawer', async ({ page }) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropFile(page, 'short.ply', await shortFacePly());
  await notesShown(page, [N2]);
  const lines = page.getByTestId('model-changes').locator('li');
  // The answer is the worker's model, which replaces the one main holds: the unit line is added and the note is still there.
  await page.getByTestId('model-units-inch').click();
  await expect(page.getByTestId('model-size')).toHaveText('2540 × 508 × 1524 mm');
  await expect(lines).toHaveText(['The file does not say its unit: its numbers are read as inch, not mm.', N2]);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await page.getByTestId('model-units-mm').click();
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await expect(lines).toHaveText([N2]);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  check();
});

test('a second file that fails leaves the first file’s notes, in the drawer still open', async ({ page }) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropFile(page, 'short.ply', await shortFacePly());
  await notesShown(page, [N2]);
  const lines = page.getByTestId('model-changes').locator('li');
  // Not read at all, then read and found to hold no triangle: a PLY of lines only, whose own note goes with the failed load.
  const [vertices] = plyElements(await slab());
  if (!vertices) throw new Error('plyElements gives two elements');
  const cloud = plyFile('ascii', [vertices, { name: 'edge', properties: [{ name: 'vertex1', type: 'int' }, { name: 'vertex2', type: 'int' }], rows: [[0, 1]] }]);
  for (const [name, bytes, message] of [
    ['garbage.bin', garbage(), 'skadify can’t read this file.'],
    ['lines.ply', cloud, 'This file has only lines, which have no surface.'],
  ] as const) {
    await dropFile(page, name, bytes);
    await expect(page.getByTestId('load-error-message')).toHaveText(message);
    await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
    await expect(page.getByTestId('model-type')).toHaveText('PLY');
    await expect(lines).toHaveText([N2]);
  }
  check();
});

test('the longest list a file can make here, eight lines from a PLY, is in order, and every line can be read above Continue @phone', async ({ page }) => {
  const check = ownOriginOnly(page);
  // The slab inside out and without its last triangle: repair fills the hole and turns the rest (two repair lines).
  const mesh = reversed(await slab());
  // A ninth vertex with no valid position and a triangle at it (N1); a face of two indices (N2); the corners of the
  // slab's first triangle with the second named again (N3), whose two triangles repair leaves out as repeats (the third
  // repair line); an edge element (N4).
  const [vertices, faces] = plyElements(mesh);
  if (!vertices || !faces) throw new Error('plyElements gives two elements');
  const [a = 0, b = 0, c = 0] = [...mesh.indices.subarray(0, 3)];
  const edges: PlyElement = { name: 'edge', properties: [{ name: 'vertex1', type: 'int' }, { name: 'vertex2', type: 'int' }], rows: [[0, 1]] };
  const bytes = plyFile('ascii', [
    { ...vertices, rows: [...vertices.rows, [Number.NaN, 0, 0]] },
    { ...faces, rows: [...faces.rows.slice(0, -1), [[a, b, 8]], [[0, 1]], [[a, b, c, b]]] },
    edges,
  ]);
  await pickBoardCard(page);
  await dropFile(page, 'all.ply', bytes);
  const repairs = ['A hole in the model’s surface was filled.', '11 triangles facing inward were turned to face out.', '2 triangles with no area, or repeated, were left out.'];
  await notesShown(page, [...repairs, N1, N2, N3, N4]);
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  // The unit line is the eighth, and stands first: every line the list has for any file of this landing.
  await page.getByTestId('model-units-inch').click();
  const lines = page.getByTestId('model-changes').locator('li');
  await expect(lines).toHaveText(['The file does not say its unit: its numbers are read as inch, not mm.', ...repairs, N1, N2, N3, N4]);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  const list = page.getByTestId('model-changes').locator('ul');
  expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Each line, scrolled to, lies above the primary button's bar and is the element at its own middle.
  const primary = page.locator('.step-panel-model .step-primary');
  for (const line of await list.locator('li').all()) {
    await line.scrollIntoViewIfNeeded();
    const box = await line.boundingBox();
    const bar = await primary.boundingBox();
    if (box === null || bar === null) throw new Error('the list or the primary button is not rendered');
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    expect(await line.evaluate((el, at) => document.elementFromPoint(at.x, at.y) === el, { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe(true);
  }
  await page.getByTestId('model-units-mm').click();
  await expect(lines).toHaveText([...repairs, N1, N2, N3, N4]);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  check();
});

// What a GLB holds that skadify leaves out or does not apply (io/glb.ts): the sentences of io/notes.ts as the page shows them.
const N5 = 'This file has more than one scene. skadify read the one the file opens with; another scene has objects that were not read.';
const N6 = 'This file has a rig (a skeleton that poses the model). skadify does not apply it: the part is read as it was modelled, and its size or pose may differ from what other programs show.';
const N7 = 'This file has shape keys (morph targets) that are switched on. skadify does not apply them: the part is read in its base shape.';
const N8 = 'This file has animation for the part. The part is read as it stands before any animation plays.';
/** One animation with one channel, on node 0: the slab's node in `glbOf`'s document. */
const ANIMATED = { animations: [{ samplers: [], channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] }] };

test('a GLB with animation on the part: the Model step opens and says it is read as it stands, and Continue goes on @phone', async ({ page }) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropFile(page, 'animated.glb', glbOf(await slab(), ANIMATED));
  await notesShown(page, [N8]);
  await expect(page.getByTestId('model-type')).toHaveText('GLB');
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  check();
});

test('a GLB with an animation that has no channel, or with a material extension only, goes on by itself', async ({ page }) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  // Two sizes, so that what is read below is of the file just dropped.
  for (const [name, root, k, size] of [
    ['empty-animation.glb', { animations: [{}] }, 1, '100 × 20 × 60 mm'],
    ['unlit.glb', { extensionsUsed: ['KHR_materials_unlit'] }, 0.5, '50 × 10 × 30 mm'],
  ] as const) {
    await dropFile(page, name, glbOf(scaled(await slab(), k), root));
    await expect(page.getByTestId('model-size')).toHaveText(size, { timeout: 30_000 });
    await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
    await modelAnswered(page);
    await expect(workspace(page)).not.toHaveAttribute('data-drawer', 'model');
    await expect(page.getByTestId('model-type')).toHaveText('GLB');
    await expect(page.getByTestId('model-changes')).toHaveCount(0);
  }
  check();
});

/**
 * The longest list one file can make: 12 lines, from a GLB. The slab inside out, without its last triangle and with
 * its first written again (the three repair lines), a ninth vertex with no valid position and a triangle at it (N1), a
 * strip on two indices (N2), a line and a point primitive (N4), a second scene with a second node on the mesh (N5), a
 * skin (N6), a position target with its weight switched on (N7), a channel on the part's node (N8) and four
 * extensions that are not read, two of 24 wide capitals and one of 40 (N9, with "and others").
 */
async function everyNoteGlb(): Promise<Uint8Array> {
  const mesh = reversed(await slab());
  const [a = 0, b = 0, c = 0] = [...mesh.indices.subarray(0, 3)];
  const positions = Float32Array.of(...mesh.positions, Number.NaN, 0, 0);
  const indices = Uint32Array.of(...mesh.indices.subarray(0, mesh.indices.length - 3), a, b, c, a, b, 8);
  const attributes = { POSITION: 0 };
  return glbOf({ positions, indices }, {
    scenes: [{ nodes: [0] }, { nodes: [1] }],
    nodes: [{ mesh: 0, skin: 0 }, { mesh: 0 }],
    meshes: [{ weights: [1], primitives: [{ attributes, indices: 1, targets: [{ POSITION: 0 }] }, { attributes, indices: 2, mode: 5 }, { attributes, mode: 1 }, { attributes, mode: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 9, type: 'VEC3' },
      { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' },
      { bufferView: 1, componentType: 5125, count: 2, type: 'SCALAR' },
    ],
    ...ANIMATED,
    extensionsUsed: ['W'.repeat(24), 'M'.repeat(24), 'KHR_materials_unlit'],
    extensionsRequired: ['W'.repeat(40), 'EXT_one_more'],
  });
}

/** The 12 lines are in order, none pushes the list or the page sideways, and each can be read above Continue. */
async function everyNoteRead(page: Page): Promise<void> {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropFile(page, 'all.glb', await everyNoteGlb());
  const repairs = ['A hole in the model’s surface was filled.', '11 triangles facing inward were turned to face out.', 'A triangle with no area, or repeated, was left out.'];
  // The name of 40 has a place to break after every 12th character, which the text read here carries.
  const wide = `${'W'.repeat(12)}\u200b${'W'.repeat(12)}\u200b${'W'.repeat(12)}\u200b${'W'.repeat(4)}`;
  const N9 = `This file uses glTF features skadify does not read: “${'W'.repeat(24)}”, “${'M'.repeat(24)}”, “${wide}” and others. The part may differ from what other programs show.`;
  const notes = [...repairs, N1, N2, 'This file also has lines and points, which have no surface. They were left out.', N5, N6, N7, N8, N9];
  await notesShown(page, notes);
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  // The unit line is the twelfth, and stands first.
  await page.getByTestId('model-units-inch').click();
  const list = page.getByTestId('model-changes').locator('ul');
  await expect(list.locator('li')).toHaveText(['The file says m: its numbers are read as inch instead.', ...notes]);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  expect(await list.evaluate((el) => [el.scrollWidth <= el.clientWidth, el.clientWidth > 0])).toEqual([true, true]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Each line, scrolled to the middle of the view (a line under the fixed bar is in the window, and is not moved by a
  // scroll "if needed"), lies above the primary button's bar and is the element at its own middle.
  const primary = page.locator('.step-panel-model .step-primary');
  const lines = await list.locator('li').all();
  expect(lines.length).toBe(12);
  for (const line of lines) {
    await line.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = await line.boundingBox();
    const bar = await primary.boundingBox();
    if (box === null || bar === null) throw new Error('the list or the primary button is not rendered');
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    expect(await line.evaluate((el, at) => document.elementFromPoint(at.x, at.y) === el, { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe(true);
  }
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  check();
}

test('the longest list a file can make, 12 lines from a GLB, is in order, and every line can be read above Continue @phone', async ({ page }) => {
  await everyNoteRead(page);
});

test.describe('in a window 600 px high', () => {
  test.use({ viewport: { width: 390, height: 600 } });

  test('the 12 lines of a GLB are in order, and every line can be scrolled clear of Continue @phone', async ({ page }) => {
    await everyNoteRead(page);
  });
});

// The longest refusal a file can make (io/refusals.ts): a GLB that cannot be read and requires extensions that are
// not, three names of 40 characters shown and a fourth behind "and others". The names are the file's text.
async function longestRefusal(page: Page, info: TestInfo, short: boolean): Promise<void> {
  const check = ownOriginOnly(page);
  const required = ['W'.repeat(40), 'M'.repeat(40), `<img src=x onerror=1>${'m'.repeat(19)}`, 'VENDOR_one_more'];
  // The slab, with its one node reached twice.
  const bytes = glbOf(await slab(), { extensionsRequired: required, scenes: [{ nodes: [0, 0] }] });
  await pickBoardCard(page);
  await dropFile(page, 'needs.glb', bytes);
  // Each name has a place to break after every 12th character, which the text read here carries.
  const broken = (name: string): string => (name.match(/.{1,12}/g) ?? []).join('\u200b');
  const names = ['W'.repeat(40), 'M'.repeat(40), `?img?src?x?onerror?1?${'m'.repeat(19)}`].map((name) => `“${broken(name)}”`).join(', ');
  const message = `This GLB file could not be read. It says it needs glTF features skadify does not read: ${names} and others.`;
  await expect(page.getByTestId('load-error-message')).toHaveText(message);
  await expect(page.getByTestId('load-error-action')).toHaveText('Export it again without those features, or as STL or 3MF.');
  await expect(page.getByTestId('status-text')).toHaveText(`ERROR: ${message}`);
  // A name is text, whatever it holds: no element is made from it.
  const banner = page.getByTestId('load-error');
  await expect(banner.locator('img')).toHaveCount(0);
  expect(await page.getByTestId('load-error-message').evaluate((el) => el.children.length)).toBe(0);

  // The banner is read in full without scrolling sideways, and neither it nor the status strip widens the page.
  expect(await banner.evaluate((el) => [el.scrollWidth <= el.clientWidth, el.clientWidth > 0])).toEqual([true, true]);
  const width = page.viewportSize()?.width ?? 0;
  const box = await banner.boundingBox();
  const dismiss = await page.getByTestId('load-error-dismiss').boundingBox();
  if (!box || !dismiss) throw new Error('the banner is not laid out');
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(dismiss.x).toBeGreaterThanOrEqual(box.x);
  expect(dismiss.x + dismiss.width).toBeLessThanOrEqual(box.x + box.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  // The whole banner is inside the window, top to bottom, and Dismiss is what a press at its centre meets.
  const height = page.viewportSize()?.height ?? 0;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  const topAt = (id: string): Promise<boolean> =>
    page.getByTestId(id).evaluate((el) => {
      const { left, top, width: w, height: h } = el.getBoundingClientRect();
      const met = document.elementFromPoint(left + w / 2, top + h / 2);
      return met !== null && el.contains(met);
    });
  expect(await topAt('load-error-dismiss')).toBe(true);
  const choose = await page.getByTestId('g-choose').boundingBox();
  if (!choose) throw new Error('the drop card is not laid out');
  // In a window 844 px high the banner, at its longest, lies over the drop card's title, and Choose a file and the
  // samples stay clear of it. In one 600 px high it lies over Choose a file too, until it is dismissed (TODO.md).
  if (!short) expect(box.y + box.height).toBeLessThanOrEqual(choose.y);
  await expect(page.getByTestId('g-samples')).toBeVisible();
  info.annotations.push({ type: 'sizes', description: `banner ${box.width} × ${box.height} at ${box.y} in ${width} × ${height}, Choose a file at ${choose.y}` });

  // Dismiss is reached, Choose a file is then what a press at its centre meets, and the drop card takes the next file.
  const button = page.getByTestId('load-error-dismiss');
  await (info.project.name === 'phone' ? button.tap() : button.click());
  await expect(banner).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toBeVisible();
  expect(await topAt('g-choose')).toBe(true);
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  check();
}

test('a GLB that cannot be read names the features it requires: the whole banner is inside the screen, and Dismiss works @phone', async ({ page }, info) => {
  await longestRefusal(page, info, false);
});

test.describe('the longest refusal in a window 600 px high', () => {
  test.use({ viewport: { width: 390, height: 600 } });

  test('the banner is inside the screen over Choose a file, and Dismiss clears it @phone', async ({ page }, info) => {
    await longestRefusal(page, info, true);
  });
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
