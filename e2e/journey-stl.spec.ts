// The STL journey (DESIGN §11.3): a dropped model is drawn and described, its back face named, its layouts drawn and
// its part exported. It runs the guided flow at `/`, the one page visitors get (GF1). A view that cannot start is
// guided.spec.ts's: at `/` the no-view page takes the cards' place (owner decision 59).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Download, type Page } from '@playwright/test';
import { binaryStl, binOnPlate, merged, objFile, open, slab, solidOf } from '../test/fixtures/gen.ts';
import { NO_PACE } from '../src/geom/pace.ts';
import { LIMITS } from '../src/io/limits.ts';
import { parseStl } from '../src/io/stl.ts';
import { parse3mf } from '../src/io/threemf/read.ts';
import { LAYOUT_NAME } from '../src/app/copy/hooks.ts';
import { answerUse, cardReady, dragFiles, dropFile, holdableWorker, looksGood, openGuided, openHandPlacement, openModelDrawer, pickBoardCard, seated, stagePixels, viewerReady, workspace } from './helpers.ts';

const TINY_3MF = fileURLToPath(new URL('../test/fixtures/static/tiny.3mf', import.meta.url));
const SLAB_SIZE = '100 × 20 × 60 mm';

// Playwright's default colour scheme is light.
test.use({ colorScheme: 'dark' });

/** Model's table of the file (at `/` in Model's panel, which shows as a drawer when Model asks something). */
async function expectInfo(page: Page, rows: Record<'file' | 'type' | 'size' | 'triangles' | 'bodies', string>): Promise<void> {
  for (const [row, text] of Object.entries(rows)) await expect(page.getByTestId(`model-${row}`)).toHaveText(text);
}

test('a dropped STL is drawn and described', async ({ page }) => {
  // The analysis's answer is held while the pixels are measured: its board and arrow (MVP2) would fill the stage.
  const answers = await holdableWorker(page);
  await openGuided(page);
  await viewerReady(page);
  // The board pictures come first (B1); the drop card is the next card.
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(page.getByTestId('g-drop')).toHaveCount(0);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'empty');

  await dragFiles(page, 'dragenter');
  await expect(page.getByTestId('drag-overlay')).toHaveText('Drop to open the model');
  // A veil, so the label never sits on the card under it.
  await expect(page.getByTestId('drag-overlay')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await dragFiles(page, 'dragleave');
  await expect(page.getByTestId('drag-overlay')).toHaveCount(0);

  await answers.hold();
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect.poll(answers.answers).toBe(1);
  await answers.pass();
  await expectInfo(page, { file: 'slab.stl', type: 'STL', size: SLAB_SIZE, triangles: '12', bodies: '1' });
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-model-triangles', '12');
  await expect(page.getByTestId('g-drop')).toHaveCount(0);
  await expect(page.getByTestId('drag-overlay')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'ready');
  await expect(page.getByTestId('viewer')).toHaveAttribute('role', 'img');
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-board', '0');
  await expect(page.getByTestId('viewer')).toHaveAttribute('aria-label', `3D view of slab.stl: ${SLAB_SIZE}, 12 triangles`);

  // The board card lies over the view: stagePixels measures the canvas alone.
  const before = await stagePixels(page);

  expect(before.coverage, 'the centre third is covered by the model').toBeGreaterThanOrEqual(0.5);
  expect(before.centreDiff, 'the centre pixel is the model').toBeGreaterThan(24);

  // The redraw follows the ResizeObserver. The model keeps its proportions: the ratio changes by under 5 %.
  await page.setViewportSize({ width: 1280, height: 400 });
  const ratioChange = async (): Promise<number> => (await stagePixels(page)).ratio / before.ratio;
  await expect.poll(ratioChange, { message: 'on-screen width/height after the resize', timeout: 5_000 }).toBeCloseTo(1, 1);
  await answers.release();
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  // The analysis has answered; the drop answered no question (owner decision 17): the board pictures still ask. Once a
  // picture is clicked skadify answers Model and Side itself, and the seat card fills the side it picked (at `/` the
  // candidate sides are not outlined: the list in Side's drawer names them).
  await expect(page.getByTestId('g-board')).toBeVisible();
  await page.getByTestId('g-board-skadis').click();
  await cardReady(page, 'g-seat-good');
  await expect.poll(async () => Number(await page.getByTestId('viewer-canvas').getAttribute('data-filled'))).toBeGreaterThan(0);
});

test('click to browse, and Replace model from the keyboard', async ({ page }) => {
  // Playwright intercepts file choosers only while something listens, and each waitForEvent turns
  // that on afresh. A key press is quick enough to open the chooser first, unseen; a listener for
  // the whole test keeps the interception on.
  page.on('filechooser', () => {});
  await openGuided(page);
  await viewerReady(page);

  // The drop card comes after the board pictures (B1): Board is answered first.
  await page.getByTestId('g-board-skadis').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('g-choose').click()]);
  await chooser.setFiles(TINY_3MF);
  await expect(page.getByTestId('model-type')).toHaveText('3MF');
  await expect(page.getByTestId('model-triangles')).toHaveText('24');
  await expect(page.getByTestId('model-bodies')).toHaveText('2');
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-model-triangles', '24');
  // A model read with nothing to ask is answered by skadify (autoStep): the seat card asks.
  await cardReady(page, 'g-seat-good');

  // Another file, by keyboard: the seat card's Back leads to the drop card, whose title takes the focus, and Tab reaches
  // Choose a file.
  await page.getByTestId('g-back').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await expect(page.getByTestId('g-drop').locator('#g-title')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('g-choose')).toBeFocused();
  const [replacement] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
  await replacement.setFiles({ name: 'binOnPlate.obj', mimeType: 'text/plain', buffer: Buffer.from(objFile(await binOnPlate())) });
  await expectInfo(page, { file: 'binOnPlate.obj', type: 'OBJ', size: '120 × 64 × 120 mm', triangles: '44', bodies: '1' });
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-model-triangles', '44');
  // The replaced geometry was disposed.
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-model-geometries', '1');
  // The new model is read and answered by skadify: the focus moves to the seat card's title, not to the page (§9.8).
  await cardReady(page, 'g-seat-good');
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  // Side names the plate's back, found after the load without a click: in the list, Side's panel in the drawer.
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-side-list').click();
  await page.getByTestId('side-details').locator('summary').click();
  await expect(page.getByTestId('mount-face')).toBeVisible();
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
  await expect(page.getByTestId('mount-contact')).toHaveText('Contact 14,400 mm²');
});

test('the wall system first, then layouts on Looks good!: each arrangement draws its hooks in drawn slots', async ({ page }) => {
  await openGuided(page);
  await viewerReady(page);
  // The board pictures first, before any model (B1); a picture's click is the answer.
  await expect(page.getByTestId('g-board')).toBeVisible();
  await pickBoardCard(page);
  await expect(page.getByTestId('g-drop')).toBeVisible();

  await dropFile(page, 'binOnPlate.stl', binaryStl(await binOnPlate()));
  // Side's panel, which `/` opens only as a drawer, names the back the analysis found: read, not shown.
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await seated(page);
  const canvas = page.getByTestId('viewer-canvas');
  // The layouts start on Looks good! (the seat card confirms side and way up together), not before: only the pose's
  // example is drawn, dashed.
  await expect(canvas).toHaveAttribute('data-connector-triangles', '0');
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  await expect(page.getByTestId('g-hooks')).toHaveCount(0);
  await looksGood(page);

  // Use "Not sure": skadify picks the engine's first layout and draws it at once (autoLayout). The hooks card asks.
  await answerUse(page, 'unsure');
  await cardReady(page, 'g-hooks-good');
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  // The picked layout's id, as Hooks' panel (the hand-placement drawer, not open here) carries it.
  const pickedId = async (): Promise<string> => (await page.getByTestId('hooks-picked').getAttribute('data-id')) ?? '';
  const first = await pickedId();
  await expect(canvas).toHaveAttribute('data-connector-placement', first);
  expect(Number(await canvas.getAttribute('data-connector-triangles'))).toBeGreaterThan(0);
  expect(Number(await canvas.getAttribute('data-board-slots'))).toBeGreaterThan(0);
  expect(Number(await canvas.getAttribute('data-board-used'))).toBeGreaterThan(0);
  await expect(canvas).toHaveAttribute('data-board-used-in-holes', '1');
  // Placement is seen from behind the board (§9.2 F), and the connectors pass through it only in the used slots, one
  // or more through each.
  await expect(canvas).toHaveAttribute('data-camera-side', 'behind');
  await expect(canvas).toHaveAttribute('data-connectors-in-used', '1');
  await expect(page.getByTestId('view-back')).toHaveAttribute('aria-pressed', 'true');
  const from = await canvas.getAttribute('data-camera-from');

  // The other arrangements, as pictures: the second by pointer draws its connectors, each in a drawn slot.
  await page.getByTestId('g-hooks-no').click();
  await page.getByTestId('g-alt-1').click();
  await expect(page.getByTestId('g-alt-1')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  const second = await pickedId();
  expect(second).not.toBe(first);
  await expect(canvas).toHaveAttribute('data-connector-placement', second);
  await expect(canvas).toHaveAttribute('data-board-used-in-holes', '1');
  await expect(canvas).toHaveAttribute('data-connectors-in-used', '1');
  expect(Number(await canvas.getAttribute('data-connector-triangles'))).toBeGreaterThan(0);
  // The third by keyboard, without the canvas (§9.8): Tab moves to its picture, and Enter draws it.
  await page.getByTestId('g-alt-1').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('g-alt-2')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('g-alt-2')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  const third = await pickedId();
  expect([first, second]).not.toContain(third);
  await expect(canvas).toHaveAttribute('data-connector-placement', third);
  await expect(canvas).toHaveAttribute('data-board-used-in-holes', '1');
  await expect(canvas).toHaveAttribute('data-connectors-in-used', '1');
  // Another arrangement keeps the camera where it was.
  await expect(canvas).toHaveAttribute('data-camera-from', from ?? '');
  // A picture's click is no answer: the pictures stay, with Looks good! for the one drawn.
  await expect(page.getByTestId('g-alts')).toBeVisible();
  await expect(page.getByTestId('g-hooks-good')).toBeEnabled();
  // Front view: the part as it hangs; Back view turns back.
  await page.getByTestId('view-front').click();
  await expect(canvas).toHaveAttribute('data-camera-side', 'front');
  await page.getByTestId('view-back').click();
  await expect(canvas).toHaveAttribute('data-camera-side', 'behind');
  await expect(canvas).toHaveAttribute('data-camera-from', from ?? '');

  // A turn of the part opened again (the step names' Your part) un-confirms: the layouts and their connectors go;
  // Looks good! brings the hooks card back.
  await page.getByTestId('view-front').click();
  await page.getByTestId('g-step-part').click();
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-flip').click();
  await expect(canvas).toHaveAttribute('data-connector-triangles', '0');
  await page.getByTestId('g-flip').click();
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  // The seat card asks from the front of the board (B2), and the toggle goes. The layouts' connectors are gone; the
  // pose's example is drawn dashed in their place.
  await expect(canvas).toHaveAttribute('data-camera-side', 'front');
  await expect(page.getByTestId('view-side')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-connector-triangles', '0');
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  await page.getByTestId('g-back').click();
  await looksGood(page);
  // Looks good! is an answer: Use asks again (owner decision 17); then the hooks card is shown again, drawn.
  await answerUse(page, 'unsure');
  await cardReady(page, 'g-hooks-good');
  await expect(page.getByTestId('g-hooks')).toBeVisible();
  await expect(canvas).toHaveAttribute('data-connector-placement', await pickedId());
  await expect(page.getByTestId('view-back')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-text')).toHaveText('READY');

  // The comparison itself, where `/` offers it: in the hand-placement drawer, "Compare the options again". One column
  // per layout style the engine returned, whichever and in its order (owner decisions 12 to 18), each under its plain
  // name (B3a); no primary until a pick.
  await openHandPlacement(page);
  await page.getByTestId('compare-again').click();
  await expect(page.getByTestId('compare-table')).toBeVisible();
  const columns = page.locator('[data-testid^="compare-col-"]');
  expect(await columns.count()).toBeGreaterThanOrEqual(3);
  const ids = await columns.evaluateAll((els) => els.map((e) => e.getAttribute('data-id')));
  expect(new Set(ids).size).toBe(ids.length);
  const kinds = await columns.evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
  expect(new Set(kinds).size).toBe(kinds.length);
  await expect(page.locator('.compare-name')).toHaveText(kinds.map((kind) => LAYOUT_NAME[kind ?? ''] ?? ''));
  // No Lock-plug ready column (GF14): each layout whose top hooks leave room for a lock plug says how much is free
  // above them. On binOnPlate every layout has room (test/unit/searchZoo.test.ts), so every built column says so.
  expect(kinds).not.toContain('lock');
  const rooms = page.locator('[data-testid^="compare-lock-"]');
  await expect(rooms).toHaveCount(await page.locator('[data-testid^="compare-col-"][data-fits="1"]').count());
  for (const notes of await rooms.all()) await expect(notes.locator('[data-lock="height"]')).toHaveText(/^Room for a lock plug: about \d+\.\d mm is free above each top hook\.$/);
  await expect(page.getByTestId('hooks-primary')).toHaveCount(0);
});

test('the unit question holds Model’s drawer until answered, and skadify moves on to the seat card with the focus on its title', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await openModelDrawer(page);
  await expect(page.getByTestId('unit-banner')).toBeVisible();
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  // The question blocks: Model stays in the drawer, its Continue waits for the answer, and no later step can be opened.
  await expect(page.getByTestId('model-primary')).toBeDisabled();
  for (const id of ['use', 'hooks', 'download']) await expect(page.getByTestId(`g-step-${id}`)).toBeDisabled();
  await page.getByTestId('unit-banner-use').click();
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
  // Answered, nothing is left to ask of the file: skadify answers Model (autoStep), the drawer goes, and the focus moves
  // to the seat card's title (§9.8), not to the page.
  await expect(workspace(page)).not.toHaveAttribute('data-drawer');
  await seated(page);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible();
  // The unit applied stands (Model's panel, not open here, carries it).
  await expect(page.getByTestId('model-units-inch')).toBeChecked();
});

/** The bytes of a download that succeeded, under the name expected. */
async function bytesOf(download: Download, name: string): Promise<Uint8Array> {
  expect(await download.failure()).toBeNull();
  expect(download.suggestedFilename()).toBe(name);
  return new Uint8Array(readFileSync(await download.path()));
}

test('Export: card 2 is built and ready before Download; the 3MF and STL re-read as one solid, of one volume', async ({ page }) => {
  await openGuided(page);
  await viewerReady(page);
  const plate = await binOnPlate();
  const own = (await solidOf(plate)).volume;
  await page.getByTestId('g-board-skadis').click();
  await dropFile(page, 'binOnPlate.stl', binaryStl(plate));
  await cardReady(page, 'g-seat-good');
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(page.getByTestId('g-step-download')).toBeDisabled();
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-unsure').click();
  // For Not sure skadify picks the engine's card 1; the second picture (the engine's card 2) is picked instead.
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-no').click();
  await expect(page.getByTestId('g-alt-0')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('g-alt-1').click();
  await expect(page.getByTestId('g-alt-1')).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await page.getByTestId('g-hooks-good').click();

  // Built when chosen: the card says the part is ready, and the weight sentence, before any download. skadify answers
  // Fit and Print: the part is downloaded as it lies in the file (owner decision 37), and the card says so.
  const card = page.getByTestId('g-download');
  const go = page.getByTestId('g-download-go');
  await expect(card.locator('#g-title')).toHaveText('Ready to print', { timeout: 60_000 });
  await expect(go).toBeEnabled();
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(card.locator('.g-help')).toHaveText('The part lies as it does in your file. skadify has not tested how much weight this holds. Test it with something that can fall.');
  await expect(go).toHaveText('Download 3MF');

  /** Download, then back from the After card it shows (B5) to the download card. */
  const save = async (): Promise<Download> => {
    const [download] = await Promise.all([page.waitForEvent('download'), go.click()]);
    await expect(page.getByTestId('g-after')).toBeVisible();
    await page.getByTestId('g-after-back').click();
    await expect(go).toBeEnabled();
    return download;
  };
  /** The card's link turns the format to the other. */
  const format = async (name: '3MF' | 'STL'): Promise<void> => {
    if ((await go.textContent()) !== `Download ${name}`) await page.getByTestId('g-format').click();
    await expect(go).toHaveText(`Download ${name}`);
  };
  const threemf = await bytesOf(await save(), 'binOnPlate-skadis-hook.3mf');
  const read = await parse3mf(threemf, LIMITS, NO_PACE);
  expect(read.bodies).toHaveLength(1);
  const solid = await solidOf(read.mesh);
  expect(solid).toMatchObject({ status: 'NoError', components: 1 });
  // The build's own volume is said nowhere at `/` (it was the nine-step review's verdict): the hooks add to the part's.
  const volume = solid.volume;
  expect(volume).toBeGreaterThan(own);

  await format('STL');
  const stl = await bytesOf(await save(), 'binOnPlate-skadis-hook.stl');
  expect(stl.length).toBe(84 + 50 * new DataView(stl.buffer, stl.byteOffset).getUint32(80, true));
  const fromStl = await solidOf(merged((await parseStl(stl, LIMITS.maxTriangles, NO_PACE)).mesh));
  expect(fromStl).toMatchObject({ status: 'NoError', components: 1 });
  expect(Math.abs(fromStl.volume / volume - 1)).toBeLessThan(1e-4);

  // Equal requests give equal bytes.
  await format('3MF');
  expect(Buffer.from(await bytesOf(await save(), 'binOnPlate-skadis-hook.3mf')).equals(Buffer.from(threemf))).toBe(true);

  // The coupons are offered at Fit too: its panel, in the drawer the card's link opens.
  await page.getByTestId('g-fit').click();
  // The panel's button opens the pop-up by the same press.
  await page.getByTestId('fit-test-open').click();
  const [coupons] = await Promise.all([page.waitForEvent('download'), page.getByTestId('fit-details').getByTestId('fit-test-download').click()]);
  await bytesOf(coupons, 'skadify-fit-test-skadis.3mf');
});

test('Export: a part with gaps says why and offers no download', async ({ page }) => {
  await openGuided(page);
  await viewerReady(page);
  // The slab without its top face: open, and its only body, so the hooks cannot be joined and there is no download.
  await dropFile(page, 'open.stl', binaryStl(await open()));
  await page.getByTestId('g-board-skadis').click();
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  // Its notice holds Model, in the drawer, until Continue, and says why in the words of change 10, which promise no
  // download that is not built.
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');
  await expect(page.getByTestId('not-solid-banner')).toBeVisible();
  await expect(page.getByTestId('not-solid-banner')).toContainText(
    'This model has gaps skadify can’t close, so connectors can’t be joined to it and there is no download.',
  );
  await page.getByTestId('model-primary').click();
  await cardReady(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-unsure').click();
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  // The build's failure (B5) in the download card's place: why, and no Download. No arrangement helps a part with
  // gaps: the way on is another file.
  const failed = page.getByTestId('g-build-failed');
  await expect(failed).toBeVisible({ timeout: 60_000 });
  await expect(failed.locator('#g-title')).toHaveText(
    'This part has gaps in its surface, so the connectors cannot be joined to it. Close the gaps in the program that made it, then load it again.',
  );
  await expect(page.getByTestId('g-download-go')).toHaveCount(0);
  await expect(page.getByTestId('g-try-another')).toHaveCount(0);
  await expect(page.getByTestId('g-other-file')).toHaveText('Choose another file');
  await page.getByTestId('g-other-file').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'ready');
});
