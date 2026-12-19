// A dropped model is read in the geometry worker and its size shown (DESIGN §11.3). At `/` (GF1) a drop is taken on the
// board card too; Model's table, in its panel, is read as it stands hidden (the guided flow opens it only as a drawer).
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { binaryStl, binOnPlate, objFile, slab } from '../test/fixtures/gen.ts';
import { dropFile, openGuided } from './helpers.ts';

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
