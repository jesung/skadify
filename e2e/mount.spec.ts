// The analysis behind Side and Hangs (DESIGN §9.2 D): after every load and model update the worker finds the back
// face and the up; Side and Hangs keep their names, the contact and what it has room for one disclosure away, with the
// up's 90° turns. What the two steps show and ask is in side.spec.ts and, at `/`, the seat card's tests in
// guided.spec.ts (B2). At `/` (GF1) Side and Hangs are the seat card: Side's panel, rendered hidden, is read for its
// text, the up is the camera's (`data-camera-up`), Side's list is a drawer, and Model's units are offered only while
// Model asks (its drawer), so a file whose units change more than once carries an open body whose notice keeps that
// drawer open.
import { expect, test, type Page } from '@playwright/test';
import { binaryStl, inches, join, objFile, slab } from '../test/fixtures/gen.ts';
import { answerUse, cancelLargeLoad, cardReady, dropFile, dropTo, holdableWorker, inDrawer, looksGood, openGuided, openModelDrawer, openSideList, pickBoardCard, viewerReady } from './helpers.ts';

/**
 * `mesh` with one open triangle inside its box (in the plane x = 0, edge on to the −Y back, `r` high) as a second body,
 * as an OBJ: the open body's notice holds Model in its drawer, through unit changes.
 */
function held(name: string, mesh: { positions: Float32Array; indices: Uint32Array }, r: number): { name: string; bytes: Uint8Array } {
  const sheet = { positions: Float32Array.of(0, -r / 4, -r / 2, 0, r / 4, -r / 2, 0, 0, r / 2), indices: Uint32Array.of(0, 1, 2) };
  return { name, bytes: objFile(join(mesh, sheet), [{ name: 'Part', triStart: 0 }, { name: 'Sheet', triStart: mesh.indices.length / 3 }]) };
}

/** Records each change of the contact line's text from now on, null while it is not shown. */
const watchContact = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const seen: Array<string | null> = [];
    Reflect.set(window, '__contact', seen);
    const read = (): void => {
      const text = document.querySelector('[data-testid="mount-contact"]')?.textContent ?? null;
      if (seen.at(-1) !== text) seen.push(text);
    };
    read();
    new MutationObserver(read).observe(document.body, { childList: true, characterData: true, subtree: true });
  });

test('slab.stl: the −Y side, with room for two supports and a row, found automatically', async ({ page }) => {
  await openGuided(page);
  // Every step after Board waits: the strip's names open only steps done (the step list's, in the nine-step frame).
  for (const id of ['part', 'use', 'hooks', 'download']) await expect(page.getByTestId(`g-step-${id}`)).toBeDisabled();
  // A drop is read on the board card too; Side's panel, rendered hidden, names what the analysis found.
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
  await expect(page.getByTestId('mount-contact')).toHaveText('Contact 6,000 mm²');
  await expect(page.getByTestId('mount-fit')).toHaveText('Room for two supports and a stabiliser row');
  await expect(page.getByTestId('mount-confidence')).toHaveText('Found automatically');
  await expect(page.getByTestId('mount-step')).not.toHaveClass(/step-stale/);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  // Hooks waits for Looks good!.
  await expect(page.getByTestId('g-step-hooks')).toBeDisabled();
});

test('slab.stl: up +Z found, turned left, flipped and turned right about the back normal (MVP1)', async ({ page }) => {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'slab.stl', bytes: binaryStl(await slab()) });
  const step = page.getByTestId('mount-step');
  // The camera's up is Z_W, the part's top: here +Z_M. At `/` the side skadify picked is shown as it hangs at once,
  // from the front of the board (B2).
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await expect(step).not.toHaveClass(/step-stale/);
  await expect(canvas).toHaveAttribute('data-camera-side', 'front');
  // Back −Y and up +Z: x_W = n × u = −X_M. Seen from the front, Rotate 90° counterclockwise is §5's +90°: x_W = −X_M
  // becomes up. The seat card's turns are behind "No, this isn't right".
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-rotate-ccw').click();
  await expect(canvas).toHaveAttribute('data-camera-up', '-1,0,0');
  await expect(step).not.toHaveClass(/step-stale/);
  await page.getByTestId('g-flip').click();
  await expect(canvas).toHaveAttribute('data-camera-up', '1,0,0');
  // At up +X, x_W = +Z_M: Rotate 90° clockwise (−90°) makes −x_W up.
  await page.getByTestId('g-rotate-cw').focus();
  await page.keyboard.press('Enter');
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,-1');
  await expect(step).not.toHaveClass(/step-stale/);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(canvas).toHaveAttribute('data-camera-side', 'front');
  // After Looks good! the hooks are placed from behind the board (§9.2 F): at `/` on the hooks card, after Use. Front
  // view turns to §5's iso view in W, the part as it hangs, and Back view back.
  await looksGood(page);
  await answerUse(page);
  await cardReady(page, 'g-hooks-good');
  await expect(page.getByTestId('view-back')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveAttribute('data-camera-side', 'behind');
  await expect(canvas).toHaveAttribute('data-camera-from', '0.62,-0.62,-0.49');
  await page.getByTestId('view-front').click();
  await expect(page.getByTestId('view-front')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveAttribute('data-camera-from', '-0.62,0.62,-0.49');
  await expect(canvas).toHaveAttribute('data-camera-side', 'front');
  // A load started and cancelled returns to the hooks card on the same mount (owner decision 61): the view is back
  // behind the board, and the pressed button says so.
  await cancelLargeLoad(page);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await cardReady(page, 'g-hooks-good');
  await expect(page.getByTestId('view-back')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveAttribute('data-camera-side', 'behind');
  await expect(canvas).toHaveAttribute('data-camera-from', '0.62,-0.62,-0.49');
  // (A unit change re-running the analysis: at `/` the units are offered only while Model asks; the last two tests.)
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,-1');
  // A model with no back face has no frame: the camera is +Z_M up again, not the last model's Z_W.
  const sheet = { positions: Float32Array.of(0, 0, 0, 10, 0, 0, 0, 0, 10), indices: Uint32Array.of(0, 1, 2) };
  await dropFile(page, 'sheet.stl', binaryStl(sheet));
  // Its unit question and its notice (not a solid) hold Model in its drawer: Keep mm, then Continue.
  await inDrawer(page, 'model');
  await page.getByTestId('unit-banner-keep').click();
  await page.getByTestId('model-primary').click();
  // No flat side: Side says so, in its drawer.
  await inDrawer(page, 'side');
  await expect(page.getByTestId('mount-none')).toBeVisible();
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await expect(canvas).toHaveAttribute('data-camera-from', '-0.62,-0.62,0.49');
});

test('slab.stl: the back outlined, hover and click pick another side, Looks good! (MVP2, B2)', async ({ page }) => {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'slab.stl', bytes: binaryStl(await slab()) });
  const canvas = page.getByTestId('viewer-canvas');
  const face = page.getByTestId('mount-face');
  await expect(face).toHaveText('Back: the −Y side');
  // A slab has no opening: the reason is its area (§6.6), in Side's list, a drawer at `/`.
  await openSideList(page);
  await expect(page.getByTestId('side-suggested')).toHaveText('Suggested: it is the largest flat side.');
  await expect(page.getByTestId('question-side')).toHaveText('Which side goes against the board?');
  // The −Y face's two triangles are the selected side, filled (at `/` the seat card fills the side it shows).
  await expect(canvas).toHaveAttribute('data-filled', '2');
  // Close leads back to the seat card, still fixing: a side is picked in the view.
  await page.getByTestId('g-drawer-close').click();
  await expect(page.getByTestId('g-seat')).toBeVisible();
  await expect(page.getByTestId('g-rotate')).toBeVisible();

  // The seat card looks from the front of the board: the centre of the view is on the part's front, +Y. Hover
  // previews it.
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas box');
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx, cy);
  await expect(canvas).toHaveAttribute('data-hover-tint', '2');
  const from = await canvas.getAttribute('data-camera-from');

  // A click on the +Y face facing the camera makes it the back: the view turns to show it against the board.
  await page.mouse.click(cx, cy);
  await expect(face).toHaveText('Back: the +Y side');
  await expect(page.getByTestId('mount-confidence')).toHaveText('Chosen by you');
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await expect(canvas).toHaveAttribute('data-filled', '2');
  await expect(canvas).not.toHaveAttribute('data-camera-from', from ?? '');
  await expect(page.getByTestId('status-text')).toHaveText('READY');

  // A drag orbits and picks nothing: half the canvas's height turns the view 180° about Z_W.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + box.height / 2, cy, { steps: 8 });
  await page.mouse.up();
  await expect(canvas).toHaveAttribute('data-hover-tint', '0');
  await expect(face).toHaveText('Back: the +Y side');
  await expect(page.getByTestId('status-text')).toHaveText('READY');

  // The seat card draws the board behind the part with its slots, and Looks good! confirms side and way up together.
  await expect(canvas).toHaveAttribute('data-board', '1');
  expect(Number(await canvas.getAttribute('data-board-slots'))).toBeGreaterThan(0);
  // No opening to go by: the top is the file's own.
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible();
  // The answer moved the focus to the next question (§9.8); the step names reopen the part by keyboard, and its Looks
  // good! returns to the active step.
  await expect(page.getByTestId('g-use').locator('#g-title')).toBeFocused();
  await page.getByTestId('g-step-part').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('g-seat')).toBeVisible();
  await expect(face).toHaveText('Back: the +Y side');
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible();
});

test('a unit change during the analysis aborts it, applies, and analyses the new unit (TODO L3 sub-note 9)', async ({ page }) => {
  const answers = await holdableWorker(page);
  await openGuided(page);
  await pickBoardCard(page);
  // inches.stl's slab with an open body: its size is asked, and the open body's notice keeps Model's drawer open
  // through the unit changes.
  await openModelDrawer(page, held('inches.obj', await inches(), 1));
  await expect(page.getByTestId('mount-contact')).toHaveText('Contact 9.3 mm²');
  await expect(page.getByTestId('mount-fit')).toHaveText('No room for one support on this side');
  await watchContact(page);

  // inch is applied; the analysis of the inch model is sent and its answer held.
  await answers.hold();
  await page.getByTestId('model-units-inch').click();
  await expect(page.getByTestId('mount-step')).toHaveClass(/step-stale/);
  await expect(page.getByTestId('mount-step')).toHaveAttribute('aria-busy', 'true');
  await expect.poll(answers.answers).toBe(1);
  await answers.pass();
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await expect(page.getByTestId('status-text')).toHaveText('WORKING: finding mount faces');

  // mm while that analysis runs: it is aborted, mm is applied, and only the mm model is analysed.
  await inDrawer(page, 'model');
  await page.getByTestId('model-units-mm').click();
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await answers.release();
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(page.getByTestId('model-size')).toHaveText('3.9 × 0.8 × 2.4 mm');
  await expect(page.getByTestId('mount-contact')).toHaveText('Contact 9.3 mm²');
  expect(await page.evaluate(() => Reflect.get(window, '__contact')), 'the contact line, in order').toEqual([
    'Contact 9.3 mm²',
    null,
    'Contact 9.3 mm²',
  ]);

  // The analysis reads the positions at the applied unit.
  await inDrawer(page, 'model');
  await page.getByTestId('model-units-inch').click();
  await expect(page.getByTestId('mount-contact')).toHaveText('Contact 6,000 mm²');
  await expect(page.getByTestId('mount-fit')).toHaveText('Room for two supports and a stabiliser row');
  await expect(page.getByTestId('mount-step')).toHaveAttribute('aria-busy', 'false');
});

test('at 390 px, Cancel stops the analysis, which Find it runs again from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const answers = await holdableWorker(page);
  await openGuided(page);
  await pickBoardCard(page);
  // The slab with an open body, whose notice keeps Model's drawer open for the unit change.
  await openModelDrawer(page, held('slab.obj', await slab(), 20));
  await expect(page.getByTestId('mount-contact')).toHaveText('Contact 6,000 mm²');

  await answers.hold();
  await page.getByTestId('model-units-cm').click();
  await expect.poll(answers.answers).toBe(1);
  await answers.pass();
  const status = page.getByTestId('status-text');
  await expect(status).toHaveText('WORKING: finding mount faces');
  // The label is whole at 390 px.
  expect(await status.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  // By keyboard: at this width a drawer lies over the whole view and its status strip, so a pointer cannot reach the
  // strip's Cancel (privacy.spec's Flow A does the same; reported with GF1 step 1).
  await page.getByTestId('cancel').press('Enter');
  await expect(status).toHaveText('READY');
  // The held answer, released, does not count: Side still has no analysis.
  await answers.release();
  await expect(page.getByTestId('model-size')).toHaveText('1000 × 200 × 600 mm');
  await expect(page.getByTestId('mount-face')).toHaveCount(0);
  await expect(status).toHaveText('READY');

  // The unit change took Model's answer: its Continue first (owner decision 17). Side then has no analysis and none
  // under way: the stopped card, whose Retry is Side's Find it. The button goes as the analysis starts: focus moves to
  // the next card's title, not to the page.
  await page.getByTestId('model-primary').click();
  await expect(page.getByTestId('g-stopped')).toBeVisible();
  await page.getByTestId('g-retry').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('mount-contact')).toHaveText('Contact 600,000 mm²');
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
  await expect(page.getByTestId('g-retry')).toHaveCount(0);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
});
