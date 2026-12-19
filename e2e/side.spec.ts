// Side (B2; combined spec §4), on the desktop and the phone project, at `/`: Side's list, which the guided flow opens as
// a drawer from the seat card ("No, this isn't right", then "Pick the side from a list"), the suggested side selected
// (the top-ranked side, also in a tie: owner decision 40), a pick that never changes the top, the list by keyboard alone,
// and a part with no flat side. While the list is open the view shows the selected side as it hangs, filled (the seat
// card's view), not the nine-step page's outlines.
import { expect, test, type Page } from '@playwright/test';
import { sampleBinFile } from '../test/fixtures/sampleBin.ts';
import { binaryStl, box } from '../test/fixtures/gen.ts';
import { pointOnPart } from './flowA/context.ts';
import { dropFile, dropTo, inDrawer, openGuided, openSideList, pickBoardCard, seated, viewerReady } from './helpers.ts';

const sampleBytes = async (): Promise<Uint8Array> => new Uint8Array(await (await sampleBinFile()).arrayBuffer());

/** The sample bin dropped at `/` on Skadis, its seat card ready, and Side's list opened in the drawer. */
async function toList(page: Page): Promise<void> {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'sample-bin', bytes: await sampleBytes() });
  await openSideList(page);
}

/** A row of the list clicked: the answer (owner, 2026-12-17), which closes the drawer on the seat card for that side. */
async function answered(page: Page): Promise<void> {
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
  await seated(page);
}

/** Side's answer is in: nothing in flight, the panel not dimmed. */
async function settled(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="mount-step"]:not(.step-stale)')).toHaveCount(1);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
}

/** Every one of `testIds` is a target at least 44 × 44 px (COMMON: phones). */
async function expectTapSized(page: Page, testIds: readonly string[]): Promise<void> {
  for (const id of testIds) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box, id).not.toBeNull();
    expect(Math.round(box?.height ?? 0), `${id} height`).toBeGreaterThanOrEqual(44);
    expect(Math.round(box?.width ?? 0), `${id} width`).toBeGreaterThanOrEqual(44);
  }
}

test('the sample bin: the side that keeps its opening up is suggested and selected in the list; the view shows it as it hangs @phone', async ({ page }, info) => {
  await toList(page);
  await settled(page);
  await expect(page.getByTestId('question-side')).toHaveText('Which side goes against the board?');
  const options = page.locator('[data-testid^="side-option-"]');
  await expect(options).toHaveCount(4);
  // The suggested side goes by its name; the others keep their letters. The rows are the walls of the bin's opening,
  // the back first, then its bottom (§6.6).
  await expect(page.locator('[data-testid^="side-option-"] .side-name')).toHaveText(['Suggested side', 'Side B', 'Side C', 'Side D']);
  await expect(page.getByTestId('side-option-0')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-testid^="side-option-"][aria-selected="true"]')).toHaveCount(1);
  await expect(page.getByTestId('side-suggested')).toHaveText('Suggested: it keeps the opening facing up.');
  await expect(page.getByTestId('side-suggested')).toHaveCount(1);
  await expect(page.getByTestId('side-confirm')).toBeEnabled();
  // The view: at `/` the selected side is shown as it hangs, filled, with the board and the arrow (the seat card's
  // view), and no outline is drawn.
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).toHaveAttribute('data-side-outlines', '0');
  await expect.poll(async () => Number(await canvas.getAttribute('data-filled'))).toBeGreaterThan(0);
  // The panel's primary level says no axis and no contact area (COMMON); they are one disclosure away.
  await expect(page.getByTestId('mount-face')).toBeHidden();
  await expect(page.getByTestId('mount-contact')).toBeHidden();
  if (info.project.name === 'phone') await expectTapSized(page, ['side-option-0', 'side-option-3', 'side-confirm']);
  // Use this side confirms the suggestion: the seat card shows it, for its Looks good!.
  await page.getByTestId('side-confirm').click();
  await answered(page);
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
});

test('picking a side, from the list or in the view, never changes the top @phone', async ({ page }) => {
  await toList(page);
  await settled(page);
  const canvas = page.getByTestId('viewer-canvas');
  // Side's own line, read from its panel (in the drawer); the top is the camera's up, Z_W.
  const face = page.getByTestId('mount-face');
  await expect(face).toHaveText('Back: the −Y side');
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  // From the list: the front (+Y) and a side wall (−X), the opening's other walls.
  for (const [row, name] of [[1, 'Back: the +Y side'], [2, 'Back: the −X side']] as const) {
    // A clicked row is the answer (owner, 2026-12-17): the seat card shows it. The list is opened again to look.
    await page.getByTestId(`side-option-${row}`).click();
    await answered(page);
    await expect(face).toHaveText(name);
    await openSideList(page);
    await settled(page);
    await expect(page.getByTestId(`side-option-${row}`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-testid^="side-option-"][aria-selected="true"]')).toHaveCount(1);
    await expect(page.getByTestId('side-chosen')).toHaveText('You chose');
    await expect(page.getByTestId('mount-confidence')).toHaveText('Chosen by you');
    await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  }
  // Turned upside down on the seat card, the top stays the bottom of the file through a pick of another side.
  await page.getByTestId('side-confirm').click();
  await answered(page);
  await page.getByTestId('g-flip').click();
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,-1');
  await seated(page);
  await openSideList(page);
  await page.getByTestId('side-option-0').click();
  await answered(page);
  await expect(face).toHaveText('Back: the −Y side');
  await openSideList(page);
  await settled(page);
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,-1');
  // The suggested side picked again reads as the suggestion, not as the user's own.
  await expect(page.getByTestId('side-chosen')).toHaveCount(0);
  await expect(page.getByTestId('mount-confidence')).toHaveText('Found automatically');
  // In the view: at `/` the side is picked on the seat card once "No, this isn't right" is pressed (on a phone the drawer
  // covers the view). Its view is the part as it hangs, seen from the front of the board, so the front (+Y) faces the
  // camera: a pick on it selects it, as its row of the list; a drag turns the part and selects nothing.
  await page.getByTestId('g-drawer-close').click();
  await seated(page);
  const [px, py] = await pointOnPart(page);
  await page.mouse.click(px, py);
  await expect(face).toHaveText('Back: the +Y side');
  await settled(page);
  await expect(page.getByTestId('side-option-1')).toHaveAttribute('aria-selected', 'true');
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,-1');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas box');
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx - box.width / 4, cy);
  await page.mouse.down();
  await page.mouse.move(cx + box.width / 4, cy, { steps: 8 });
  await page.mouse.up();
  await settled(page);
  await expect(face).toHaveText('Back: the +Y side');
  await expect(page.getByTestId('side-option-1')).toHaveAttribute('aria-selected', 'true');
  // A side clicked on the part is shown and not confirmed: the seat card waits for its Looks good!.
  await seated(page);
  await expect(page.getByTestId('guided')).toHaveAttribute('data-screen', 'seat');
});

test('a cube: its first side is suggested and Use this side goes on; another is one click away @phone', async ({ page }) => {
  // Owner decision 40: a tie is a suggestion too ("if we're wrong, that's an extra click").
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'cube.stl', bytes: binaryStl(await box(40, 40, 40)) });
  await openSideList(page);
  await settled(page);
  await expect(page.getByText('skadify can’t tell which side is the back.', { exact: false })).toHaveCount(0);
  await expect(page.locator('[data-testid^="side-option-"]')).toHaveCount(4);
  await expect(page.getByTestId('side-option-0')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-testid^="side-option-"][aria-selected="true"]')).toHaveCount(1);
  await expect(page.getByTestId('side-suggested')).toHaveCount(1);
  await expect(page.getByTestId('side-confirm')).toBeEnabled();
  // Another side is one click: its row is the answer, and the seat card shows it.
  await page.getByTestId('side-option-1').click();
  await answered(page);
  await expect(page.getByTestId('side-option-1')).toHaveAttribute('aria-selected', 'true');
  await openSideList(page);
  await settled(page);
  await expect(page.getByTestId('side-chosen')).toHaveText('You chose');
  await page.getByTestId('side-confirm').click();
  await answered(page);
});

test('the side list works by keyboard alone @phone', async ({ page }) => {
  await toList(page);
  await settled(page);
  // The drawer put the focus on the question; Tab reaches the list at its selected row.
  await expect(page.getByTestId('question-side')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('side-option-0')).toBeFocused();
  // The arrows move through the rows and select nothing.
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('side-option-1')).toBeFocused();
  await expect(page.getByTestId('side-option-0')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(page.getByTestId('side-option-3')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('side-option-3')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByTestId('side-option-0')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('side-option-2')).toBeFocused();
  // The arrows answered nothing: the list still asks, and the suggested side is still the one selected.
  await inDrawer(page, 'side');
  await expect(page.getByTestId('side-option-0')).toHaveAttribute('aria-selected', 'true');
  // Enter on the row in focus is the answer (owner, 2026-12-17): the side is selected and the seat card shows it, with
  // the focus on its title.
  await page.keyboard.press('Enter');
  await answered(page);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
  await expect(page.getByTestId('side-option-2')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −X side');
  // Space answers too.
  await openSideList(page);
  await settled(page);
  await page.getByTestId('side-option-2').focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await inDrawer(page, 'side');
  await page.keyboard.press(' ');
  await answered(page);
  await expect(page.getByTestId('side-option-0')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
  await openSideList(page);
  await settled(page);
  await page.getByTestId('side-option-0').focus();
  // Tab leaves the list in one step (one row is in the tab order) and reaches the primary; Enter answers the step.
  for (let k = 0; k < 4 && !(await page.getByTestId('side-confirm').evaluate((el) => el === document.activeElement)); k++) await page.keyboard.press('Tab');
  await expect(page.getByTestId('side-confirm')).toBeFocused();
  await page.keyboard.press('Enter');
  await answered(page);
  await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
});

test('a part with no flat side: the sentence, Choose another file, and no way on @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  // One triangle spans no volume: no side to attach to. Its size is asked and it has gaps: Model's drawer holds it.
  const sheet = { positions: Float32Array.of(0, 0, 0, 10, 0, 0, 0, 0, 10), indices: Uint32Array.of(0, 1, 2) };
  await dropFile(page, 'sheet.stl', binaryStl(sheet));
  await inDrawer(page, 'model');
  await page.getByTestId('unit-banner-keep').click();
  await page.getByTestId('model-primary').click();
  // Side's panel says so, in the drawer.
  await inDrawer(page, 'side');
  await expect(page.getByTestId('mount-none')).toHaveText('This part has no flat side, and skadify needs one to attach to.');
  await expect(page.getByTestId('side-list')).toHaveCount(0);
  await expect(page.getByTestId('side-confirm')).toBeDisabled();
  await expect(page.getByTestId('side-replace')).toHaveText('Choose another file');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('side-replace').click()]);
  await chooser.setFiles({ name: 'cube.stl', mimeType: 'model/stl', buffer: Buffer.from(binaryStl(await box(40, 40, 40))) });
  // The new file: skadify answers Model and Side, the seat card asks, and the list has the cube's sides.
  await seated(page);
  await openSideList(page);
  await expect(page.getByTestId('side-list')).toBeVisible({ timeout: 15_000 });
});
