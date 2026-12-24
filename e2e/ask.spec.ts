// The memory question (DESIGN §4.5, §9.3): where the browser reports the most it can about the device (32), or nothing,
// a PLY or GLB estimated over what skadify can count on is not refused but asked about, in the load error's banner with
// two buttons. Where it reports 2 to 16 the file is refused (e2e/errors.spec.ts has the 16 case). The worker is made to
// read each figure (workerReports): this machine reports 16. The words are spelled out, so a change to io/memory.ts
// shows up here.
import { expect, test, type Page } from '@playwright/test';
import { binaryStl, slab } from '../test/fixtures/gen.ts';
import { dropFile, instancedGlb, openGuided, pickBoardCard, requestsOf, sparseGlb, workerMemory, workerReports } from './helpers.ts';

const SLAB_SIZE = '100 × 20 × 60 mm';
const question = (need: string): string => `This model may need about ${need} GB of memory to open, and skadify cannot tell whether this device has that much to spare.`;
const SECOND_LINE = 'If it has not, the browser may close this tab without a message, and skadify will not be able to tell you why. Open it anyway?';
/** One triangle on 100,000 vertices, 30,000 copies: 3 × 10⁹ vertices written out, 48.22 GB estimated, in under 1 MB. */
const copies = (): Uint8Array => instancedGlb(30_000, 0.001, { vertices: 100_000 });
/** 250,000,000 vertices declared in under 2 KB: 4.2 GB estimated. */
const declared = (): Uint8Array => sparseGlb(250_000_000);

/** Opens the page with its worker reading `figure`, to the drop card. */
async function start(page: Page, figure: number | undefined): Promise<void> {
  await workerReports(page, figure);
  await openGuided(page);
  expect(await workerMemory(page)).toBe(figure);
  await pickBoardCard(page);
  await expect(page.getByTestId('g-drop')).toBeVisible();
}

async function expectQuestion(page: Page, need: string): Promise<void> {
  await expect(page.getByTestId('load-error-message')).toHaveText(question(need));
  await expect(page.getByTestId('load-error-action')).toHaveText(SECOND_LINE);
  await expect(page.getByTestId('load-anyway')).toHaveText('Open anyway');
  await expect(page.getByTestId('load-not')).toHaveText('Don’t open');
  await expect(page.getByTestId('load-error-dismiss')).toHaveCount(0);
}

const ownOnly = (requests: string[], baseURL: string | undefined): string[] => requests.filter((r) => r !== `GET ${new URL(baseURL ?? '').origin}`);

test('reports 32: asked, not opened, asked again, opened anyway', async ({ page, baseURL }) => {
  await start(page, 32);
  const file = copies();
  expect(file.length).toBeLessThan(1_000_000);
  const requests = requestsOf(page);
  await dropFile(page, 'copies.glb', file);
  await expectQuestion(page, '48.3');
  await expect(page.getByTestId('load-error')).toHaveAttribute('role', 'alert');
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'error');
  await expect(page.getByTestId('status-text')).toHaveText(`ERROR: ${question('48.3')}`);
  await expect(page.getByTestId('g-drop')).toBeVisible();
  // Focus is never put on a button: a key press meant for something else cannot start the load.
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '')).not.toMatch(/^load-(anyway|not)$/);

  // Not a dialog: Escape leaves it.
  await page.keyboard.press('Escape');
  await expectQuestion(page, '48.3');

  await page.getByTestId('load-not').click();
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'empty');
  await expect(page.getByTestId('g-drop')).toBeVisible();

  // Nothing of the answer is kept: the same file is asked about again.
  await dropFile(page, 'copies.glb', file);
  await expectQuestion(page, '48.3');

  // Opened anyway, the positions are one array of 9 × 10⁹ floats, more than a typed array can have: the pinned engine
  // refuses it before anything is allocated (RangeError: Invalid typed array length), which is the out-of-memory
  // message. If a browser bump makes this load start allocating instead, that is what changed, not the question.
  await page.getByTestId('load-anyway').click();
  await expect(page.getByTestId('load-error-message')).toHaveText('This model is too heavy for that step.', { timeout: 30_000 });
  await expect(page.getByTestId('load-error-action')).toHaveText('Close other tabs, or export the model with less detail.');
  await expect(page.getByTestId('load-error-dismiss')).toBeVisible();
  await expect(page.getByTestId('load-anyway')).toHaveCount(0);
  await expect(page.getByTestId('load-not')).toHaveCount(0);

  // The worker is as it was: the next file loads.
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  expect(ownOnly(requests, baseURL)).toEqual([]);
});

test('reports 32, a model open: the question leaves it on screen, and so does Don’t open', async ({ page, baseURL }) => {
  await start(page, 32);
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
  const requests = requestsOf(page);
  await dropFile(page, 'copies.glb', copies());
  await expectQuestion(page, '48.3');
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
  await expect(page.getByTestId('model-triangles')).toHaveText('12');

  await page.getByTestId('load-not').click();
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'ready');
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
  expect(ownOnly(requests, baseURL)).toEqual([]);
});

test('reports nothing: asked over the floor figure', async ({ page, baseURL }) => {
  await start(page, undefined);
  const file = declared();
  expect(file.length).toBeLessThan(2000);
  const requests = requestsOf(page);
  await dropFile(page, 'declared.glb', file);
  await expectQuestion(page, '4.3');
  // Not opened: that load would be 3 GB of positions alone.
  await page.getByTestId('load-not').click();
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'empty');
  expect(ownOnly(requests, baseURL)).toEqual([]);
});

test('reports 8: refused over its figure, not asked', async ({ page, baseURL }) => {
  await start(page, 8);
  const requests = requestsOf(page);
  await dropFile(page, 'declared.glb', declared());
  await expect(page.getByTestId('load-error-message')).toHaveText('This model needs about 4.3 GB of memory to open, and skadify can only count on about 3.6 GB here.');
  await expect(page.getByTestId('load-error-action')).toHaveText('Export it with less detail.');
  await expect(page.getByTestId('load-error-dismiss')).toBeVisible();
  await expect(page.getByTestId('load-anyway')).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toBeVisible();
  expect(ownOnly(requests, baseURL)).toEqual([]);
});

test('the question on a phone, reports 32: inside the screen, two buttons a finger can press @phone', async ({ page, baseURL }, info) => {
  await start(page, 32);
  const requests = requestsOf(page);
  await dropFile(page, 'copies.glb', copies());
  await expectQuestion(page, '48.3');
  const width = page.viewportSize()?.width ?? 0;
  const banner = await page.getByTestId('load-error').boundingBox();
  const yes = await page.getByTestId('load-anyway').boundingBox();
  const no = await page.getByTestId('load-not').boundingBox();
  if (!banner || !yes || !no) throw new Error('the question is not laid out');
  expect(banner.x).toBeGreaterThanOrEqual(0);
  expect(banner.x + banner.width).toBeLessThanOrEqual(width);
  for (const button of [yes, no]) {
    // 44 px where a finger presses (the phone project); the desktop project runs this test too, with a mouse.
    expect(button.height).toBeGreaterThanOrEqual(info.project.name === 'phone' ? 44 : 24);
    expect(button.x).toBeGreaterThanOrEqual(banner.x);
    expect(button.x + button.width).toBeLessThanOrEqual(banner.x + banner.width);
  }
  // Side by side or one under the other, never over each other.
  expect(yes.x + yes.width <= no.x || no.x + no.width <= yes.x || yes.y + yes.height <= no.y || no.y + no.height <= yes.y).toBe(true);
  info.annotations.push({ type: 'sizes', description: `banner ${banner.width} × ${banner.height}, buttons ${yes.width} × ${yes.height} and ${no.width} × ${no.height}` });

  const not = page.getByTestId('load-not');
  await (info.project.name === 'phone' ? not.tap() : not.click());
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'empty');
  expect(ownOnly(requests, baseURL)).toEqual([]);
});
