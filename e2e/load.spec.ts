// A dropped model is read in the geometry worker and its size shown (DESIGN §11.3). At `/` (GF1) a drop is taken on the
// board card too; Model's table, in its panel, is read as it stands hidden (the guided flow opens it only as a drawer).
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { binaryStl, binOnPlate, glbOf, objFile, plyElements, plyFile, slab } from '../test/fixtures/gen.ts';
import { dropFile, instancedGlb, openGuided } from './helpers.ts';

const TINY_3MF = readFileSync(new URL('../test/fixtures/static/tiny.3mf', import.meta.url));

test.beforeEach(async ({ page }) => {
  await openGuided(page);
});

test('a binary STL shows its size and triangle count', async ({ page }) => {
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await expect(page.getByTestId('model-triangles')).toHaveText('12');
});

test('an OBJ shows its size and triangle count', async ({ page }) => {
  const mesh = await binOnPlate();
  await dropFile(page, 'binOnPlate.obj', objFile(mesh));
  await expect(page.getByTestId('model-size')).toHaveText('120 × 64 × 120 mm');
  await expect(page.getByTestId('model-triangles')).toHaveText(`${mesh.indices.length / 3}`);
});

test('a 3MF shows its size and triangle count', async ({ page }) => {
  await dropFile(page, 'tiny.3mf', TINY_3MF);
  await expect(page.getByTestId('model-size')).toHaveText('30 × 60 × 5 mm');
  await expect(page.getByTestId('model-triangles')).toHaveText('24');
});

test('a binary PLY shows its type, size and triangle count', async ({ page }) => {
  const mesh = await binOnPlate();
  await dropFile(page, 'binOnPlate.ply', plyFile('binary_little_endian', plyElements(mesh)));
  await expect(page.getByTestId('model-type')).toHaveText('PLY');
  await expect(page.getByTestId('model-size')).toHaveText('120 × 64 × 120 mm');
  await expect(page.getByTestId('model-triangles')).toHaveText(`${mesh.indices.length / 3}`);
  await expect(page.getByTestId('model-units-mm')).toBeChecked();
  await expect(page.getByTestId('model-units-source')).toHaveText('Assumed: the file does not say');
});

test('an ASCII PLY shows its type and size', async ({ page }) => {
  await dropFile(page, 'slab.ply', plyFile('ascii', plyElements(await slab()), '\r\n'));
  await expect(page.getByTestId('model-type')).toHaveText('PLY');
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await expect(page.getByTestId('model-triangles')).toHaveText('12');
});

test('a GLB written in metres shows its size in mm, and its unit as declared', async ({ page }) => {
  // glbOf writes the slab Y up in metres (0.1 × 0.06 × 0.02): the model is Z up again, in mm.
  await dropFile(page, 'slab.glb', glbOf(await slab()));
  await expect(page.getByTestId('model-type')).toHaveText('GLB');
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await expect(page.getByTestId('model-triangles')).toHaveText('12');
  await expect(page.getByTestId('model-units-m')).toBeChecked();
  await expect(page.getByTestId('model-units-source')).toHaveText('Declared in the file');
  await expect(page.getByTestId('unit-banner')).toHaveCount(0);
});

test('a GLB whose node is instanced three times shows the size of the three copies', async ({ page }) => {
  // The slab in glTF's frame (metres, Y up), copied 0.2 m apart along x: 100 mm and two steps of 200.
  const { positions, indices } = await slab();
  const metres = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) metres.set([(positions[i] ?? 0) / 1000, (positions[i + 2] ?? 0) / 1000, -(positions[i + 1] ?? 0) / 1000], i);
  await dropFile(page, 'copies.glb', instancedGlb(3, 0.2, { positions: metres, indices }));
  await expect(page.getByTestId('model-type')).toHaveText('GLB');
  await expect(page.getByTestId('model-size')).toHaveText('500 × 20 × 60 mm');
  await expect(page.getByTestId('model-triangles')).toHaveText('36');
});

test('a PLY of triangle strips only shows its size', async ({ page }) => {
  // Each of the slab's triangles a run of its own, the runs of one row parted by −1: HEAD read no triangle here.
  const [vertex] = plyElements(await slab());
  const { indices } = await slab();
  const row: number[] = [];
  for (let i = 0; i < indices.length; i += 3) row.push(...(i ? [-1] : []), ...indices.subarray(i, i + 3));
  if (!vertex) throw new Error('no vertex element');
  await dropFile(page, 'strips.ply', plyFile('binary_little_endian', [vertex, { name: 'tristrips', properties: [{ name: 'vertex_indices', count: 'int', item: 'int' }], rows: [[row]] }]));
  await expect(page.getByTestId('model-type')).toHaveText('PLY');
  await expect(page.getByTestId('model-size')).toHaveText('100 × 20 × 60 mm');
  await expect(page.getByTestId('model-triangles')).toHaveText('12');
});
