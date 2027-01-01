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
import { binaryStl, garbage, glbOf, holed, inches, join, objFile, open, plyElements, plyFile, reversed, scaled, slab, sliver, soup, translated, TWO_BODIES, twoBodies, type PlyElement } from '../test/fixtures/gen.ts';
import { SETTINGS_KEY, today } from '../src/app/settings.ts';
import { answerUse, cardReady, dragView, dropFile, dropTo, holdableWorker, inDrawer, instancedGlb, looksGood, openGuided, openModelDrawer, pickBoardCard, reach, seated, shot, toDownload, topmost, viewerReady, viewSettled, workerReports, workspace } from './helpers.ts';

const TINY_3MF = readFileSync(new URL('../test/fixtures/static/tiny.3mf', import.meta.url));

/**
 * inches.stl's slab (3.9 × 0.8 × 2.4 mm read in mm) with one open triangle inside its box as a second body, as an OBJ:
 * its size is asked, and the open body's notice holds Model in its drawer once the size is answered.
 */
async function heldInches(): Promise<{ name: string; bytes: Uint8Array }> {
  const sheet = { positions: Float32Array.of(-1, 0, -0.5, 1, 0, -0.5, 0, 0, 0.5), indices: Uint32Array.of(0, 1, 2) };
  return { name: 'inches.obj', bytes: objFile(join(await inches(), sheet), [{ name: 'Slab', triStart: 0 }, { name: 'Sheet', triStart: 12 }]) };
}

/** The soup's list: the two repairs that change the shape, the worker's sentences, then the triangles turned. */
const SOUP_LINES = ['2 holes in the model’s surface were filled.', '10 triangles with no area, or repeated, were left out.', '2 triangles facing inward were turned to face out.'];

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
  // The repair filled holes and left triangles out: that changes the shape, so Model's panel opens and says so before
  // anything goes on (owner decision 83).
  await openModelDrawer(page, { name: 'soup.stl', bytes: binaryStl(await soup()) });
  await expect(page.getByTestId('model-triangles')).toHaveText('48');
  await expect(page.getByTestId('model-size')).toHaveText('120 × 64 × 120 mm');
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-model-triangles', '48');
  await expect(page.getByTestId('not-solid-banner')).toHaveCount(0);
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('model-changes').locator('li')).toHaveText(SOUP_LINES);
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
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
  // Triangles only turned change no shape: the file went on by itself to the seat card (owner decision 83).
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
  await expect(workspace(page)).not.toHaveAttribute('data-drawer', 'model');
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
  // What changes the shape first; the triangles turned are the last line.
  const notes = ['A hole in the model’s surface was filled.', '2 triangles with no area, or repeated, were left out.', N1, N2, N3, N4, '11 triangles facing inward were turned to face out.'];
  await notesShown(page, notes);
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  // The unit line is the eighth, and stands first: every line the list has for any file of this landing.
  await page.getByTestId('model-units-inch').click();
  const lines = page.getByTestId('model-changes').locator('li');
  await expect(lines).toHaveText(['The file does not say its unit: its numbers are read as inch, not mm.', ...notes]);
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
  await expect(lines).toHaveText(notes);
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
  const repairs = ['A hole in the model’s surface was filled.', 'A triangle with no area, or repeated, was left out.'];
  // The name of 40 has a place to break after every 12th character, which the text read here carries.
  const wide = `${'W'.repeat(12)}\u200b${'W'.repeat(12)}\u200b${'W'.repeat(12)}\u200b${'W'.repeat(4)}`;
  const N9 = `This file uses glTF features skadify does not read: “${'W'.repeat(24)}”, “${'M'.repeat(24)}”, “${wide}” and others. The part may differ from what other programs show.`;
  // What changes the shape first; the triangles turned are the last line.
  const notes = [...repairs, N1, N2, 'This file also has lines and points, which have no surface. They were left out.', N5, N6, N7, N8, N9, '11 triangles facing inward were turned to face out.'];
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

// A load error's banner with Model's drawer open: the banner is centred on the view (styles/app.css .stage-banners),
// which from 760 px ends where the drawer begins (styles/guided.css; owner decision 82), so its Dismiss is clear of the
// drawer and can be clicked. Under the other drawers it still cannot (TODO GF23).
test('Keep mm answers the unit question for this model only', async ({ page }) => {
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

// ── Owner decision 82: while Model's panel is open the 3D view keeps its own part of the screen (above the panel on an
// upright phone, left of it from 760 px), the part is framed in it and can be turned, and the card after Continue is
// framed as for a file that did not stop. The view's own hooks say it (`data-part-whole`, `data-fits`,
// `data-must-see-bottom`, `data-camera-from`): the board is drawn behind the part, so a picture's pixels cannot, and
// two sessions do not draw the same picture byte for byte. ──

/** The slab as a PLY, `k` times as wide; with a face of two indices (N2) it stops at Model. */
async function slabPly(k: number, noted: boolean): Promise<Uint8Array> {
  const [vertices, faces] = plyElements(await slab());
  if (!vertices || !faces) throw new Error('plyElements gives two elements');
  const wide = { ...vertices, rows: vertices.rows.map((row) => [(row[0] as number) * k, ...row.slice(1)]) };
  return plyFile('ascii', [wide, noted ? { ...faces, rows: [...faces.rows, [[0, 1]]] } : faces]);
}

const isPhone = (info: TestInfo): boolean => info.project.name === 'phone';
const press = (target: Locator, info: TestInfo): Promise<void> => (isPhone(info) ? target.tap() : target.click());
// The count of fits, from the canvas's test hook. A missing or empty hook throws: "fits nothing again" must not pass as 0 = 0.
const fitsOf = async (page: Page): Promise<number> => {
  const fits = await page.getByTestId('viewer-canvas').getAttribute('data-fits');
  if (!/^[1-9]\d*$/.test(fits ?? '')) throw new Error(`data-fits is ${String(fits)}, not a count of fits`);
  return Number(fits);
};
const boxOf = async (target: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await target.boundingBox();
  if (!box) throw new Error('not laid out');
  return box;
};

/** Model's drawer open for a noted slab `k` times as wide, nothing in flight, the view drawn. */
async function stoppedAtModel(page: Page, k = 1): Promise<void> {
  await dropFile(page, 'short.ply', await slabPly(k, true));
  await inDrawer(page, 'model');
  await viewSettled(page);
}

/** Continue is on the screen, a finger's height, and nothing lies over it; the page does not scroll sideways. */
async function continueInReach(page: Page): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const primary = page.getByTestId('model-primary');
  const box = await boxOf(primary);
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  expect(await topmost(primary)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
}

for (const [width, height] of [[390, 844], [390, 667], [320, 568]] as const) {
  test.describe(`Your part open on an upright phone, ${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test('the part is whole in the view above the panel, a drag turns it, and Continue goes on @phone', async ({ page }, info) => {
      test.skip(!isPhone(info), 'the sheet is the upright phone\'s');
      const check = ownOriginOnly(page);
      const canvas = page.getByTestId('viewer-canvas');
      await pickBoardCard(page);
      await stoppedAtModel(page);
      // The view is the part of the screen above the sheet: nearly all of it can be touched (the status strip lies
      // over its lower left), and the part's box is whole in it.
      const [view, sheet] = [await boxOf(canvas), await boxOf(page.locator('.step-panels'))];
      expect(view.width).toBe(width);
      expect(view.height).toBeGreaterThanOrEqual(200);
      expect(Math.abs(view.y + view.height - sheet.y)).toBeLessThanOrEqual(1);
      expect(sheet.width).toBe(width);
      expect(await reach(page)).toBeGreaterThanOrEqual(340);
      await expect(canvas).toHaveAttribute('data-part-whole', '1');
      await continueInReach(page);
      // A touch drag turns the part: nothing is answered, and nothing is fitted again.
      const [fits, from] = [await fitsOf(page), await canvas.getAttribute('data-camera-from')];
      await dragView(page, true);
      await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
      await inDrawer(page, 'model');
      await expect(page.getByTestId('model-primary')).toBeEnabled();
      await viewSettled(page);
      expect(await fitsOf(page)).toBe(fits);
      // Continue: the seat card's view is fitted afresh, in the whole view.
      await page.getByTestId('model-primary').tap();
      await modelAnswered(page);
      await seated(page);
      await viewSettled(page);
      expect(await fitsOf(page)).toBeGreaterThan(fits);
      await expect(canvas).toHaveAttribute('data-part-whole', '1');
      expect((await boxOf(canvas)).height).toBeGreaterThan(view.height);
      // A slab three times as wide, dropped at the seat card: whole in the view above the sheet too.
      await stoppedAtModel(page, 3);
      await expect(canvas).toHaveAttribute('data-part-whole', '1');
      expect(await reach(page)).toBeGreaterThanOrEqual(340);
      await continueInReach(page);
      check();
      // Nothing of the part is stored: the board and its day only.
      const stored = await page.evaluate((key) => ({ keys: Object.keys(localStorage), value: localStorage.getItem(key) }), SETTINGS_KEY);
      expect(stored).toEqual({ keys: [SETTINGS_KEY], value: JSON.stringify({ board: 'skadis', changed: today() }) });
    });
  });
}

for (const [width, height] of [[390, 844], [320, 568]] as const) {
  test.describe(`a model with gaps and the size question on an upright phone, ${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test('the view above the panel shows the part, and the size question its picture; both answers scroll clear of Continue @phone', async ({ page }, info) => {
      test.skip(!isPhone(info), 'the sheet is the upright phone\'s');
      const check = ownOriginOnly(page);
      const canvas = page.getByTestId('viewer-canvas');
      await pickBoardCard(page);
      await openModelDrawer(page, { name: 'open.stl', bytes: binaryStl(await open()) });
      await viewSettled(page);
      await expect(page.getByTestId('not-solid-banner')).toBeVisible();
      expect(await reach(page)).toBeGreaterThanOrEqual(340);
      await expect(canvas).toHaveAttribute('data-part-whole', '1');
      // The size question: the part ringed on its board with the inch outline, in the view, where the drawer hid it.
      await openModelDrawer(page);
      await viewSettled(page);
      await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');
      await expect(canvas).toHaveAttribute('data-size-mark', 'outline');
      await expect(canvas).toHaveAttribute('data-framed-on', 'board');
      expect(await reach(page)).toBeGreaterThanOrEqual(340);
      await expect(canvas).toHaveAttribute('data-part-whole', '1');
      const bar = page.locator('.step-panel:not([hidden]) .step-primary');
      for (const id of ['unit-banner-use', 'unit-banner-keep']) {
        await page.getByTestId(id).scrollIntoViewIfNeeded();
        const [answer, primary] = [await boxOf(page.getByTestId(id)), await boxOf(bar)];
        expect(answer.y + answer.height, id).toBeLessThanOrEqual(primary.y);
        expect(await topmost(page.getByTestId(id)), id).toBe(true);
      }
      check();
    });
  });
}

test('Your part open at 1280 × 720: the view ends where the panel begins, the part is whole in it, and a drag turns it', async ({ page }) => {
  const check = ownOriginOnly(page);
  const canvas = page.getByTestId('viewer-canvas');
  await pickBoardCard(page);
  await stoppedAtModel(page, 3);
  const [view, panel] = [await boxOf(canvas), await boxOf(page.locator('.step-panels'))];
  expect(panel.width).toBe(440);
  expect(Math.abs(view.x + view.width - panel.x)).toBeLessThanOrEqual(1);
  expect(await reach(page)).toBeGreaterThanOrEqual(340);
  await expect(canvas).toHaveAttribute('data-part-whole', '1');
  await continueInReach(page);
  const [fits, from] = [await fitsOf(page), await canvas.getAttribute('data-camera-from')];
  await dragView(page, false);
  await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
  await inDrawer(page, 'model');
  await viewSettled(page);
  expect(await fitsOf(page)).toBe(fits);
  check();
});

// The windows that stay as they were (DESIGN §9.1): a small phone on its side, and 700 to 759 px of width. The drawer
// lies over the right of a view as wide as the window.
async function drawerOverView(page: Page): Promise<void> {
  const { width } = page.viewportSize() ?? { width: 0 };
  await pickBoardCard(page);
  await stoppedAtModel(page);
  const [view, panel] = [await boxOf(page.getByTestId('viewer-canvas')), await boxOf(page.locator('.step-panels'))];
  expect(view.width).toBe(width);
  expect(panel.width).toBe(Math.min(440, width));
  expect(panel.x + panel.width).toBe(width);
  expect(panel.height).toBeGreaterThanOrEqual(180);
  expect(await topmost(page.getByTestId('model-primary'))).toBe(true);
}

for (const [width, height] of [[667, 375], [568, 320]] as const) {
  test.describe(`Your part open on a small phone on its side, ${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test('the drawer lies over the right of the view, as before @phone', async ({ page }, info) => {
      test.skip(!isPhone(info), 'a phone on its side');
      await drawerOverView(page);
    });
  });
}

test.describe('Your part open in a window 700 × 400', () => {
  test.use({ viewport: { width: 700, height: 400 } });

  test('the drawer lies over the right of the view, as before', async ({ page }) => {
    await drawerOverView(page);
  });
});

/** One triangle on 100,000 vertices, 30,000 copies (e2e/ask.spec.ts): 48 GB estimated, asked about where 32 is reported. */
const heavy = (): Uint8Array => instancedGlb(30_000, 0.001, { vertices: 100_000 });

/** Model's drawer open and the memory question over the view: the page opened again with its worker reporting 32. */
async function askedAtModel(page: Page): Promise<void> {
  await workerReports(page, 32);
  await openGuided(page);
  await pickBoardCard(page);
  await stoppedAtModel(page);
  await dropFile(page, 'copies.glb', heavy());
  await expect(page.getByTestId('load-anyway')).toBeVisible();
  await inDrawer(page, 'model');
}

test.describe('Your part open in a window 760 × 342', () => {
  test.use({ viewport: { width: 760, height: 342 } });

  test('the view ends where the panel begins, and both buttons of the memory question can be pressed', async ({ page }) => {
    const check = ownOriginOnly(page);
    await askedAtModel(page);
    const [view, panel] = [await boxOf(page.getByTestId('viewer-canvas')), await boxOf(page.locator('.step-panels'))];
    expect(Math.abs(view.x + view.width - panel.x)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-part-whole', '1');
    for (const id of ['load-anyway', 'load-not']) expect(await topmost(page.getByTestId(id)), id).toBe(true);
    check();
  });
});

test.describe('the memory question over Your part at 320 × 568', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('both buttons are on top where a finger presses, and Open anyway is taken @phone', async ({ page }, info) => {
    test.skip(!isPhone(info), 'the sheet is the upright phone\'s');
    const check = ownOriginOnly(page);
    await askedAtModel(page);
    for (const id of ['load-anyway', 'load-not']) expect(await topmost(page.getByTestId(id)), id).toBe(true);
    await page.getByTestId('load-anyway').tap();
    // The load is tried, and refused before anything is allocated (e2e/ask.spec.ts says why).
    await expect(page.getByTestId('load-anyway')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('load-error-message')).toHaveText('This model is too heavy for that step.', { timeout: 30_000 });
    check();
  });
});

/** The view turned at Model, then Continue: the seat card's view is the plain file's, by the view's own hooks. */
async function turnedThenContinue(page: Page, info: TestInfo): Promise<void> {
  const check = ownOriginOnly(page);
  const canvas = page.getByTestId('viewer-canvas');
  // The plain file does not stop: its seat card is the measure.
  await pickBoardCard(page);
  await dropFile(page, 'plain.ply', await slabPly(3, false));
  await seated(page);
  await viewSettled(page);
  const plain = { bottom: await canvas.getAttribute('data-must-see-bottom'), from: await canvas.getAttribute('data-camera-from') };
  expect(plain.bottom).toMatch(/^0\.\d+$/);
  // The same mesh with a note, on a page opened again: turned while looking, then Continue.
  await openGuided(page);
  await pickBoardCard(page);
  await stoppedAtModel(page, 3);
  const fits = await fitsOf(page);
  await dragView(page, isPhone(info));
  await expect(canvas).not.toHaveAttribute('data-camera-from', plain.from ?? '');
  await viewSettled(page);
  await press(page.getByTestId('model-primary'), info);
  await modelAnswered(page);
  await seated(page);
  await viewSettled(page);
  await expect(canvas).toHaveAttribute('data-camera-from', plain.from ?? '');
  await expect(canvas).toHaveAttribute('data-must-see-bottom', plain.bottom ?? '');
  await expect(canvas).toHaveAttribute('data-part-whole', '1');
  expect(await fitsOf(page)).toBeGreaterThan(fits);
  check();
}

test('the view turned at Your part, then Continue: the seat card is framed as for the same part without its note @phone', async ({ page }, info) => {
  await turnedThenContinue(page, info);
});

// Where Continue leaves the view's box as it was (the drawer lay over the view), the fit at the answer is the only one.
test.describe('the view turned at Your part in a window 700 × 400', () => {
  test.use({ viewport: { width: 700, height: 400 } });

  test('then Continue: the seat card is framed as for the same part without its note', async ({ page }, info) => {
    await turnedThenContinue(page, info);
  });
});

// GF17's walk, then the answer: Model was answered before its size was asked, so the drawer that closes is the size
// question's, not a fresh answer's. The seat card is fitted in the whole view all the same: once as the question goes,
// and once more in the box the closed drawer leaves, as for the same file asked on its first card.
test('the size asked after a board change, then Keep mm: the seat card is fitted in the whole view @phone', async ({ page }, info) => {
  const canvas = page.getByTestId('viewer-canvas');
  const box = translated(await slab(), [0, 0, 0]);
  const small = { name: 'small.stl', bytes: binaryStl({ positions: box.positions.map((v, i) => v * [0.17, 0.3, 0.1][i % 3]!), indices: box.indices }) };
  const keep = async (): Promise<void> => {
    await inDrawer(page, 'model');
    await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');
    await viewSettled(page);
    await press(page.getByTestId('unit-banner-keep'), info);
    await modelAnswered(page);
    await viewSettled(page);
  };
  // Asked at once: the board is Multiboard when the file is dropped.
  await pickBoardCard(page, 'multiboard');
  await dropFile(page, small.name, small.bytes);
  await keep();
  const first = { bottom: await canvas.getAttribute('data-must-see-bottom'), from: await canvas.getAttribute('data-camera-from'), view: await boxOf(canvas) };
  expect(first.bottom).toMatch(/^0\.\d+$/);
  // Asked later: not on Skadis, then the board changed from the step names.
  await openGuided(page);
  await pickBoardCard(page, 'skadis');
  await dropFile(page, small.name, small.bytes);
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  await press(page.getByTestId('g-step-board'), info);
  await press(page.getByTestId('g-board-multiboard'), info);
  await inDrawer(page, 'model');
  await viewSettled(page);
  const asked = { fits: await fitsOf(page), view: await boxOf(canvas) };
  expect(asked.view.width * asked.view.height).toBeLessThan(first.view.width * first.view.height);
  await keep();
  expect(await boxOf(canvas)).toEqual(first.view);
  // Fitted again as the question goes; how many times is the viewer's own business (the camera below is what is held).
  expect(await fitsOf(page)).toBeGreaterThan(asked.fits);
  await expect(canvas).toHaveAttribute('data-camera-from', first.from ?? '');
  await expect(canvas).toHaveAttribute('data-must-see-bottom', first.bottom ?? '');
});

test('the Use card keeps the seat card\'s camera, and Back from it fits nothing again', async ({ page }) => {
  const canvas = page.getByTestId('viewer-canvas');
  const walk = async (turned: boolean): Promise<string | null> => {
    await openGuided(page);
    await pickBoardCard(page);
    await dropTo(page, 'planter');
    await viewSettled(page);
    await looksGood(page);
    await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
    await viewSettled(page);
    const fits = await fitsOf(page);
    if (turned) {
      const from = await canvas.getAttribute('data-camera-from');
      await dragView(page, false);
      await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
    }
    await page.getByTestId('g-back').click();
    await seated(page);
    await viewSettled(page);
    expect(await fitsOf(page)).toBe(fits);
    return canvas.getAttribute('data-must-see-bottom');
  };
  const kept = await walk(false);
  expect(kept).toMatch(/^0\.\d+$/);
  // Turned on the Use card: the seat card shows the part as the user left it.
  expect(await walk(true)).not.toBe(kept);
});

test('a phone turned at Your part: a view nobody turned is fitted to its new box, a turned one is left alone @phone', async ({ page }, info) => {
  test.skip(!isPhone(info), 'a phone turned');
  const canvas = page.getByTestId('viewer-canvas');
  await pickBoardCard(page);
  await stoppedAtModel(page, 3);
  const fits = await fitsOf(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(() => fitsOf(page)).toBeGreaterThan(fits);
  await viewSettled(page);
  await expect(canvas).toHaveAttribute('data-part-whole', '1');
  const turnedFits = await fitsOf(page);
  const from = await canvas.getAttribute('data-camera-from');
  await dragView(page, true);
  await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
  const mine = await canvas.getAttribute('data-camera-from');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await boxOf(canvas)).width).toBe(390);
  await viewSettled(page);
  expect(await fitsOf(page)).toBe(turnedFits);
  await expect(canvas).toHaveAttribute('data-camera-from', mine ?? '');
});

// The resize rule is Model's alone (the lead's ruling on owner decision 82's plan, built narrow): on every other card a phone turned and turned
// back fits nothing, as before.
test('a phone turned and back on the seat card and on the Use card fits nothing again @phone', async ({ page }, info) => {
  test.skip(!isPhone(info), 'a phone turned');
  const canvas = page.getByTestId('viewer-canvas');
  const turnAndBack = async (): Promise<void> => {
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(async () => (await boxOf(canvas)).width).toBe(844);
    await viewSettled(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await boxOf(canvas)).width).toBe(390);
    await viewSettled(page);
  };
  await pickBoardCard(page);
  await dropTo(page, 'planter');
  await viewSettled(page);
  const seat = { fits: await fitsOf(page), bottom: await canvas.getAttribute('data-must-see-bottom') };
  await turnAndBack();
  expect(await fitsOf(page)).toBe(seat.fits);
  await expect(canvas).toHaveAttribute('data-must-see-bottom', seat.bottom ?? '');
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await viewSettled(page);
  const from = await canvas.getAttribute('data-camera-from');
  await turnAndBack();
  expect(await fitsOf(page)).toBe(seat.fits);
  await expect(canvas).toHaveAttribute('data-camera-from', from ?? '');
  await page.getByTestId('g-back').tap();
  await seated(page);
  await viewSettled(page);
  expect(await fitsOf(page)).toBe(seat.fits);
});

// Model's Continue fits the next card's view; nothing on a later card does. No press at `/` drops Model's answer and
// gives it again on the same mesh (app/flow.ts drops it with the mesh only), so the rule's own gate, the view step left,
// is held by test/unit/viewer.test.ts; here, the walk a user can make: the view turned on the hooks card, the board
// changed from the step names, and the view still as the user turned it.
test('the view turned on the hooks card stays as turned when the board is changed from there', async ({ page }) => {
  const canvas = page.getByTestId('viewer-canvas');
  await pickBoardCard(page);
  await stoppedAtModel(page);
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  await looksGood(page);
  await answerUse(page);
  await cardReady(page, 'g-hooks-good');
  await viewSettled(page);
  const from = await canvas.getAttribute('data-camera-from');
  await dragView(page, false);
  await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
  await viewSettled(page);
  const mine = { from: await canvas.getAttribute('data-camera-from'), fits: await fitsOf(page) };
  await page.getByTestId('g-step-board').click();
  await page.getByTestId('g-board-multiboard').click();
  await expect(page.getByTestId('g-board')).toBeHidden({ timeout: 30_000 });
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  await viewSettled(page);
  await expect(canvas).toHaveAttribute('data-camera-from', mine.from ?? '');
  expect(await fitsOf(page)).toBe(mine.fits);
});

// ── Owner decisions 83 and 84. A file stops at Model when its repair changed the shape (a hole filled, a triangle left
// out), as for a reader's note; triangles only turned stop nothing. Once the pose is confirmed, "Your part" in the step
// names opens Model's panel again for a file whose panel has a list, and its Continue leads to the seat card. ──

const TURNED_12 = '12 triangles facing inward were turned to face out.';
const UNIT_INCH = 'The file does not say its unit: its numbers are read as inch, not mm.';
const changes = (page: Page): Locator => page.getByTestId('model-changes').locator('li');
const soupFile = async (): Promise<{ name: string; bytes: Uint8Array }> => ({ name: 'soup.stl', bytes: binaryStl(await soup()) });
const insideOut = async (): Promise<{ name: string; bytes: Uint8Array }> => ({ name: 'reversed.stl', bytes: binaryStl(reversed(await slab())) });

/** The soup stopped at Model and read, then Continue: its seat card, ready. */
async function soupSeated(page: Page, info: TestInfo): Promise<void> {
  await pickBoardCard(page);
  await openModelDrawer(page, await soupFile());
  await expect(changes(page)).toHaveText(SOUP_LINES);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await press(page.getByTestId('model-primary'), info);
  await modelAnswered(page);
  await seated(page);
}

/** "Your part" in the step names, pressed once the pose is confirmed: Model's panel again, its question focused. */
async function yourPartAgain(page: Page, info: TestInfo): Promise<void> {
  await expect(page.getByTestId('g-step-part')).toBeEnabled({ timeout: 30_000 });
  await press(page.getByTestId('g-step-part'), info);
  await inDrawer(page, 'model');
  await expect(page.getByTestId('question-model')).toHaveText('Which model do you want to hang?');
  await expect(page.getByTestId('question-model')).toBeFocused();
  await viewSettled(page);
}

/** Continue in the panel opened again: the seat card, its title focused, the part whole in its view. */
async function continueToSeat(page: Page, info: TestInfo): Promise<void> {
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await press(page.getByTestId('model-primary'), info);
  await modelAnswered(page);
  await seated(page);
  await viewSettled(page);
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-part-whole', '1');
}

for (const sample of ['planter', 'headphone-hanger', 'tray'] as const) {
  test(`the ${sample} sample goes on by itself: the seat card, no Model panel and no list`, async ({ page }) => {
    const check = ownOriginOnly(page);
    await pickBoardCard(page);
    await dropTo(page, sample);
    await expect(page.getByTestId('g-seat')).toBeVisible();
    await expect(workspace(page)).not.toHaveAttribute('data-drawer');
    await expect(page.getByTestId('model-changes')).toHaveCount(0);
    check();
  });
}

test('a file with one hole filled, and a file with one triangle left out: each stops at Model with its one sentence @phone', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropFile(page, 'holed.stl', binaryStl(await holed()));
  await notesShown(page, ['A hole in the model’s surface was filled.']);
  await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
  // Nothing answers Model for the user while the list is there to read.
  await page.waitForTimeout(2_000);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await dropFile(page, 'sliver.stl', binaryStl(await sliver()));
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await notesShown(page, ['A triangle with no area, or repeated, was left out.']);
  await page.waitForTimeout(2_000);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await press(page.getByTestId('model-primary'), info);
  await modelAnswered(page);
  check();
});

/** The soup's walk: stopped, Continue, Looks good!, then "Your part" shows the list again and Continue leads to the seat card. */
async function listAgain(page: Page, info: TestInfo): Promise<void> {
  const check = ownOriginOnly(page);
  const canvas = page.getByTestId('viewer-canvas');
  await soupSeated(page, info);
  // On the seat card "Your part" is the current step, and no button.
  await expect(page.getByTestId('g-step-part')).toBeDisabled();
  await expect(page.getByTestId('g-step-part')).toHaveAttribute('aria-current', 'step');
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await viewSettled(page);
  const fits = await fitsOf(page);
  await yourPartAgain(page, info);
  await expect(changes(page)).toHaveText(SOUP_LINES);
  await expect(page.getByTestId('model-changes')).toBeVisible();
  // The part as the flow has it, fitted in the view beside or above the panel, under the viewer's two buttons.
  expect(await fitsOf(page)).toBeGreaterThan(fits);
  await expect(canvas).toHaveAttribute('data-part-whole', '1');
  await expect(canvas).toHaveAttribute('data-must-see-bottom', '');
  await expect(page.getByTestId('view-back')).toBeVisible();
  await expect(page.getByTestId('view-front')).toBeVisible();
  await continueInReach(page);
  // Nothing answers or closes the panel by itself.
  await page.waitForTimeout(1_500);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await continueToSeat(page, info);
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  // Looks good! leads on, as before.
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  check();
  // Nothing of the part is stored: the board and its day only.
  const stored = await page.evaluate((key) => ({ keys: Object.keys(localStorage), value: localStorage.getItem(key) }), SETTINGS_KEY);
  expect(stored).toEqual({ keys: [SETTINGS_KEY], value: JSON.stringify({ board: 'skadis', changed: today() }) });
}

test('"Your part" in the step names, the pose confirmed: Model’s panel again with the soup’s three lines, and Continue leads to the seat card @phone', async ({ page }, info) => {
  await listAgain(page, info);
});

for (const [width, height] of [[390, 667], [320, 568]] as const) {
  test.describe(`"Your part" again on an upright phone, ${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test('the list is shown again, the part whole in the view above the panel, and Continue leads to a whole seat card @phone', async ({ page }, info) => {
      test.skip(!isPhone(info), 'the sheet is the upright phone\'s');
      await listAgain(page, info);
    });
  });
}

test('"Your part" from the download card with the view turned first: the panel keeps the camera, and the seat card after Continue is whole @phone', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  const canvas = page.getByTestId('viewer-canvas');
  await soupSeated(page, info);
  await toDownload(page);
  await viewSettled(page);
  const from = await canvas.getAttribute('data-camera-from');
  await dragView(page, isPhone(info));
  await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
  await viewSettled(page);
  const mine = { from: await canvas.getAttribute('data-camera-from'), fits: await fitsOf(page) };
  await yourPartAgain(page, info);
  await expect(changes(page)).toHaveText(SOUP_LINES);
  // A view somebody turned is left alone (DESIGN §9.4, rule 2).
  await expect(canvas).toHaveAttribute('data-camera-from', mine.from ?? '');
  expect(await fitsOf(page)).toBe(mine.fits);
  await continueToSeat(page, info);
  expect(await fitsOf(page)).toBeGreaterThan(mine.fits);
  check();
});

test('a slab wound inside out never stops; once the pose is confirmed "Your part" shows its one line. A plain slab’s "Your part" is the seat card', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropTo(page, await insideOut());
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  // On its seat card the name is the current step, not a button: the line can be read once the pose is confirmed.
  await expect(page.getByTestId('g-step-part')).toBeDisabled();
  await looksGood(page);
  await yourPartAgain(page, info);
  await expect(changes(page)).toHaveText([TURNED_12]);
  await continueToSeat(page, info);
  // A plain slab has no list: "Your part" opens the seat card, as before.
  await dropTo(page, { name: 'slab.stl', bytes: binaryStl(await slab()) });
  await expect(page.getByTestId('model-changes')).toHaveCount(0);
  await looksGood(page);
  await expect(page.getByTestId('g-step-part')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('g-step-part').click();
  await expect(page.getByTestId('g-seat')).toBeVisible();
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  check();
});

test('a unit chosen at a stop, then "Your part": the list is headed by the unit line', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropFile(page, 'short.ply', await shortFacePly());
  await notesShown(page, [N2]);
  await page.getByTestId('model-units-inch').click();
  await expect(changes(page)).toHaveText([UNIT_INCH, N2]);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.getByTestId('model-primary').click();
  await modelAnswered(page);
  await looksGood(page);
  await yourPartAgain(page, info);
  await expect(changes(page)).toHaveText([UNIT_INCH, N2]);
  await continueToSeat(page, info);
  check();
});

test('Units in the panel opened again (a slab wound inside out): the panel stays open under the control, and Continue ends on the seat card @phone', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  await dropTo(page, await insideOut());
  await looksGood(page);
  await yourPartAgain(page, info);
  // No notice holds this file at Model: the new mesh makes Model the step to answer, and nothing answers it while its
  // panel is open.
  await press(page.getByTestId('model-units-inch'), info);
  await expect(page.getByTestId('model-size')).toHaveText('2540 × 508 × 1524 mm');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('g-seat')).toHaveCount(0);
  await expect(page.getByTestId('model-units-inch')).toBeFocused();
  await expect(changes(page)).toHaveText([UNIT_INCH, TURNED_12]);
  // By the keyboard too: an arrow key changes the unit, and the focus stays in the group.
  // (From inch, the last of the four, the right arrow wraps to mm.)
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await expect(changes(page)).toHaveText([TURNED_12]);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('model-units-mm')).toBeFocused();
  await continueToSeat(page, info);
  check();
});

test('Units in the soup’s panel opened again, then mm again: every later step asks again, and Continue ends on the seat card with Looks good! to press', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  await soupSeated(page, info);
  await looksGood(page);
  await yourPartAgain(page, info);
  await page.getByTestId('model-units-inch').click();
  await expect(changes(page)).toHaveText([UNIT_INCH, ...SOUP_LINES]);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('model-units-inch')).toBeFocused();
  // The first value chosen again does not bring the later answers back (owner question 11).
  await page.getByTestId('model-units-mm').click();
  await expect(page.getByTestId('model-size')).toHaveText('120 × 64 × 120 mm');
  await expect(changes(page)).toHaveText(SOUP_LINES);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await continueToSeat(page, info);
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  await expect(page.getByTestId('g-step-part')).toBeDisabled();
  check();
});

test('the size question cannot open in the panel opened again: a file answered "inches", read in mm again there, is not asked twice, and the flow ends on the seat card @phone', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  await pickBoardCard(page);
  // inches.stl wound inside out: its size is asked at the first stop, and its panel has a list afterwards.
  await openModelDrawer(page, { name: 'inches.stl', bytes: binaryStl(reversed(await inches())) });
  await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');
  await press(page.getByTestId('unit-banner-use'), info);
  // Answered, and no notice: Model is skadify's to answer now, and the seat card follows.
  await modelAnswered(page);
  await looksGood(page);
  await yourPartAgain(page, info);
  await expect(changes(page)).toHaveText([UNIT_INCH, TURNED_12]);
  // mm again is the one way back to the size that was asked about: the question was answered for this model, and is
  // not asked again; Continue is there to press.
  await press(page.getByTestId('model-units-mm'), info);
  await expect(page.getByTestId('model-size')).toHaveText('3.9 × 0.8 × 2.4 mm');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  await expect(page.getByTestId('question-model')).toHaveText('Which model do you want to hang?');
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('model-primary')).toBeEnabled();
  await press(page.getByTestId('model-units-inch'), info);
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await continueToSeat(page, info);
  // The step the panel was to lead to is forgotten with that Continue: on the seat card the name is no button, and
  // after Looks good! it opens the panel afresh, whose Continue leads to the seat card once more.
  await expect(page.getByTestId('g-step-part')).toBeDisabled();
  await looksGood(page);
  await yourPartAgain(page, info);
  await expect(changes(page)).toHaveText([UNIT_INCH, TURNED_12]);
  await continueToSeat(page, info);
  check();
});

test('a body unticked in the panel opened again (a two-body OBJ wound inside out): the panel stays, and Continue leads to a whole seat card @phone', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  const canvas = page.getByTestId('viewer-canvas');
  await pickBoardCard(page);
  await dropTo(page, { name: 'twoBodies.obj', bytes: objFile(reversed(await twoBodies()), TWO_BODIES) });
  await looksGood(page);
  await yourPartAgain(page, info);
  await expect(changes(page)).toHaveText(['24 triangles facing inward were turned to face out.']);
  await page.getByTestId('body-1').scrollIntoViewIfNeeded();
  await press(page.getByTestId('body-1'), info);
  await expect(page.getByTestId('body-1')).not.toBeChecked();
  await expect(canvas).toHaveAttribute('data-model-excluded', '12');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('body-1')).toBeFocused();
  await viewSettled(page);
  await expect(canvas).toHaveAttribute('data-part-whole', '1');
  await continueToSeat(page, info);
  check();
});

test('a file dropped on the panel opened again: a plain slab is treated as any new file; an unreadable one leaves the panel, its list and the part @phone', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  await soupSeated(page, info);
  await looksGood(page);
  await yourPartAgain(page, info);
  // A file that cannot be read: the panel stays with the old part and its three lines, under the error banner.
  await dropFile(page, 'garbage.bin', garbage());
  await expect(page.getByTestId('load-error')).toBeVisible({ timeout: 30_000 });
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(changes(page)).toHaveText(SOUP_LINES);
  await expect(page.getByTestId('model-size')).toHaveText('120 × 64 × 120 mm');
  await press(page.getByTestId('model-primary'), info);
  await modelAnswered(page);
  // The banner stays until it is dismissed, and nothing is confirmed under it, as on every card.
  await expect(page.getByTestId('load-error')).toBeVisible();
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  await press(page.getByTestId('load-error-dismiss'), info);
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await seated(page);
  await looksGood(page);
  await yourPartAgain(page, info);
  // A plain slab: its own seat card, no panel and no list.
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await modelAnswered(page);
  await seated(page);
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  await expect(page.getByTestId('model-changes')).toHaveCount(0);
  await viewSettled(page);
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-part-whole', '1');
  check();
});

test('"Hooks" in the step names from the panel opened again: the hooks card, the part whole in the whole view @phone', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  const canvas = page.getByTestId('viewer-canvas');
  await soupSeated(page, info);
  await toDownload(page);
  await yourPartAgain(page, info);
  const panelView = await boxOf(canvas);
  await press(page.getByTestId('g-step-hooks'), info);
  await expect(page.getByTestId('g-hooks')).toBeVisible({ timeout: 30_000 });
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  await viewSettled(page);
  await expect(canvas).toHaveAttribute('data-part-whole', '1');
  const whole = await boxOf(canvas);
  expect(whole.width * whole.height).toBeGreaterThan(panelView.width * panelView.height);
  check();
});

test('Back on the seat card reached from the panel opened again: the drop card with "Keep the part I have", which returns to the step the flow is at', async ({ page }, info) => {
  const check = ownOriginOnly(page);
  await soupSeated(page, info);
  await looksGood(page);
  await yourPartAgain(page, info);
  await continueToSeat(page, info);
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  // "Keep the part I have" returns to the step the flow is at, as before.
  await page.getByTestId('g-keep').click();
  await expect(page.getByTestId('g-use')).toBeVisible();
  await expect(page.getByTestId('g-drop')).toHaveCount(0);
  check();
});
