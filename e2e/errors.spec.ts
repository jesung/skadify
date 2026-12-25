// A file that cannot be loaded shows why and what to do; the last good model stays (DESIGN
// §9.3, §11.3). The texts are spelled out, so a change to app/errors.ts shows up here. At `/` (GF1) the drop card is where
// the next file goes, as the nine-step panels' drop target was.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { binaryStl, garbage, glbOf, plyElements, plyFile, slab } from '../test/fixtures/gen.ts';
import { cancelLargeLoad, dropFile, instancedGlb, openGuided, pickBoardCard, requestsOf, workerMemory, workerReports } from './helpers.ts';

const FAKE_F3D = readFileSync(new URL('../test/fixtures/static/fake.f3d', import.meta.url));
const TINY_3MF = readFileSync(new URL('../test/fixtures/static/tiny.3mf', import.meta.url));
const FUSION_MESSAGE = 'This is a Fusion archive. skadify cannot read Fusion’s internal format.';
const FUSION_ACTION = 'In Fusion: File > Export, choose 3MF, then drop that file here.';
const F3D_FIGURE_ALT =
  'Three steps: in Fusion, open the File menu and choose Export; in the Export dialog, set the type to 3MF ' +
  'and click Export; then drop the saved .3mf file here.';
const SLAB_SIZE = '100 × 20 × 60 mm';
/** Marks the test whose worker is made to read 16 as its device memory. */
const REPORTS_16 = '@reports16';

async function expectError(page: Page, message: string, action: string): Promise<void> {
  await expect(page.getByTestId('load-error-message')).toHaveText(message);
  await expect(page.getByTestId('load-error-action')).toHaveText(action);
}

test.beforeEach(async ({ page }, info) => {
  // The memory case goes by what the browser reports about the device: 16 there, whatever this machine has. Every
  // other test runs the worker as built.
  if (info.tags.includes(REPORTS_16)) await workerReports(page, 16);
  await openGuided(page);
  // Board is answered first (B1): the drop card these tests watch comes after it.
  await pickBoardCard(page);
});

test('a Fusion archive shows the Fusion message', async ({ page }) => {
  await dropFile(page, 'fake.f3d', FAKE_F3D);
  await expectError(page, FUSION_MESSAGE, FUSION_ACTION);
  await expect(page.getByTestId('model-size')).toHaveCount(0);

  await expect(page.getByTestId('f3d-panel')).toBeVisible();
  // The message and the action are announced, as the banner's are; the figure and Dismiss are not.
  const alert = page.getByTestId('f3d-panel').getByRole('alert');
  await expect(alert).toContainText(FUSION_MESSAGE);
  await expect(alert).toContainText(FUSION_ACTION);
  await expect(alert.getByRole('img')).toHaveCount(0);
  await expect(alert.getByRole('button')).toHaveCount(0);
  const figure = page.getByTestId('f3d-figure');
  await expect(figure).toHaveAttribute('alt', F3D_FIGURE_ALT);
  await expect.poll(() => figure.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  // The Fusion panel takes the cards' place.
  await expect(page.getByTestId('g-drop')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'error');
  await expect(page.getByTestId('status-text')).toHaveText(`ERROR: ${FUSION_MESSAGE}`);

  await page.getByTestId('f3d-dismiss').click();
  await expect(page.getByTestId('f3d-panel')).toHaveCount(0);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await expect(page.getByTestId('g-drop')).toBeVisible();
});

test('a file of no known format cannot be read, and the drop card stays', async ({ page }) => {
  await dropFile(page, 'garbage.bin', garbage());
  await expectError(page, 'skadify can’t read this file.', 'It reads STL, 3MF, OBJ, PLY and GLB.');
  await expect(page.getByTestId('load-error')).toBeVisible();
  await expect(page.getByTestId('g-drop')).toBeVisible();

  await page.getByTestId('load-error-dismiss').click();
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'empty');
});

test('a compressed GLB says so, and how to export it again', async ({ page, baseURL }) => {
  const requests = requestsOf(page);
  await dropFile(page, 'compressed.glb', glbOf(await slab(), { extensionsRequired: ['KHR_draco_mesh_compression'], extensionsUsed: ['KHR_draco_mesh_compression'] }));
  await expectError(page, 'This GLB file is compressed with Draco, which skadify cannot read.', 'Export it again with compression switched off.');
  await expect(page.getByTestId('model-size')).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toBeVisible();
  // Its words come from the worker in the error (io/refusals.ts): every request from the drop on is a GET to the page's own origin.
  expect(requests.filter((r) => r !== `GET ${new URL(baseURL ?? '').origin}`)).toEqual([]);
});

// The refusals that say their cause (io/refusals.ts). Their words come from the worker in the error; saying them asks
// for nothing: every request from the drop on is a GET to the page's own origin.
test('a PLY of points alone is called a point cloud, and the drop card stays', async ({ page, baseURL }) => {
  const [vertices] = plyElements(await slab());
  if (!vertices) throw new Error('plyElements gives two elements');
  const requests = requestsOf(page);
  await dropFile(page, 'cloud.ply', plyFile('binary_little_endian', [vertices]));
  await expectError(
    page,
    'This file is a point cloud: it has points but no surface.',
    'skadify needs a surface. Turn the points into a mesh in the program that made the file (often called “point cloud to mesh” or surface reconstruction), then export it again.',
  );
  await expect(page.getByTestId('status-text')).toHaveText('ERROR: This file is a point cloud: it has points but no surface.');
  await expect(page.getByTestId('model-size')).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await page.getByTestId('load-error-dismiss').click();
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'empty');
  expect(requests.filter((r) => r !== `GET ${new URL(baseURL ?? '').origin}`)).toEqual([]);
});

test('a GLB whose geometry is in another file says so, and fetches nothing', async ({ page, baseURL }) => {
  const requests = requestsOf(page);
  await dropFile(page, 'outside.glb', glbOf(await slab(), { buffers: [{ uri: 'https://example.invalid/box.bin', byteLength: 240 }] }));
  await expectError(
    page,
    'This GLB file keeps its geometry in a separate file, which skadify cannot see: it reads only the file you drop and fetches nothing.',
    'Export it again as a single .glb file with everything inside.',
  );
  await expect(page.getByTestId('load-error')).not.toContainText('example.invalid');
  await expect(page.getByTestId('model-size')).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toBeVisible();
  // The next file is read as any other.
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
  expect(requests.filter((r) => r !== `GET ${new URL(baseURL ?? '').origin}`)).toEqual([]);
});

test('a .gltf file is told to come back as a .glb', async ({ page, baseURL }) => {
  const document = { asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], buffers: [{ uri: 'box.bin', byteLength: 240 }] };
  const requests = requestsOf(page);
  await dropFile(page, 'scene.gltf', new TextEncoder().encode(JSON.stringify(document)));
  await expectError(
    page,
    'This is a glTF file in its text form (.gltf). skadify reads only the binary form (.glb), which holds everything in one file.',
    'Export it as binary glTF (.glb) and drop that.',
  );
  await expect(page.getByTestId('model-size')).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toBeVisible();
  expect(requests.filter((r) => r !== `GET ${new URL(baseURL ?? '').origin}`)).toEqual([]);
});

test('a PLY cut short could not be read', async ({ page }) => {
  const whole = plyFile('binary_little_endian', plyElements(await slab()));
  await dropFile(page, 'cut.ply', whole.subarray(0, whole.length - 20));
  await expectError(page, 'This file could not be read. It may be damaged or incomplete.', 'Export it again from the program that made it.');
  await expect(page.getByTestId('g-drop')).toBeVisible();
});

test('a GLB estimated over what skadify can count on is refused, with both numbers', { tag: REPORTS_16 }, async ({ page, baseURL }) => {
  expect(await workerMemory(page)).toBe(16);
  // One triangle on 100,000 vertices, 20,000 copies: 2 × 10⁹ vertices written out, 32.2 GB estimated, in under 1 MB.
  const file = instancedGlb(20_000, 0.001, { vertices: 100_000 });
  expect(file.length).toBeLessThan(1_000_000);
  const requests = requestsOf(page);
  await dropFile(page, 'copies.glb', file);
  await expectError(page, 'This model needs about 32.3 GB of memory to open, and skadify can only count on about 9.0 GB here.', 'Export it with less detail.');
  await expect(page.getByTestId('load-error-dismiss')).toBeVisible();
  await expect(page.getByTestId('load-anyway')).toHaveCount(0);
  await expect(page.getByTestId('load-not')).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toBeVisible();

  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  expect(requests.filter((r) => r !== `GET ${new URL(baseURL ?? '').origin}`)).toEqual([]);
});

test('a failed load keeps the model loaded before on screen', async ({ page }) => {
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
  await dropFile(page, 'fake.f3d', FAKE_F3D);
  await expectError(page, FUSION_MESSAGE, FUSION_ACTION);
  await expect(page.getByTestId('f3d-panel')).toBeVisible();
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
});

// The zero-area triangles draw nothing, so a lost race would not stall on overdraw: it would
// fail plainly, with the `empty-model` error (every triangle is degenerate).
test('cancel during a large load returns to the empty state', async ({ page }) => {
  test.setTimeout(60_000);
  await cancelLargeLoad(page);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'empty', { timeout: 10_000 });
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toBeVisible();

  // The next load works after the cancel, soft or hard.
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
});

test('cancel during a large load returns to the model loaded before', async ({ page }) => {
  test.setTimeout(60_000);
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);

  await cancelLargeLoad(page);
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'ready', { timeout: 10_000 });
  await expect(page.getByTestId('model-size')).toHaveText(SLAB_SIZE);
  await expect(page.getByTestId('model-triangles')).toHaveText('12');
  await expect(page.getByTestId('load-error')).toHaveCount(0);

  await dropFile(page, 'tiny.3mf', TINY_3MF);
  await expect(page.getByTestId('model-size')).toHaveText('30 × 60 × 5 mm');
});
