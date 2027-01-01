// Flow A, step 2 Model at `/`: the drop card (the sample, B1; the drops: the sentinel, a part made in inches and its
// size question, binOnPlate, a part with connectors of its own, tiny.3mf, a Fusion archive), and Model's panel where
// the guided flow opens it as a drawer: the size question and the notices about the file.
import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { binaryStl, binOnPlate, inches, withOldHooksLip } from '../../test/fixtures/gen.ts';
import { askedCard, dropFile } from '../helpers.ts';
import { inDrawer, seated, workspace, type FlowA } from './context.ts';

const TINY_3MF = readFileSync(new URL('../../test/fixtures/static/tiny.3mf', import.meta.url));
const FAKE_F3D = readFileSync(new URL('../../test/fixtures/static/fake.f3d', import.meta.url));

/** One triangle whose coordinates carry a sentinel value: a request that held any of it would show in a URL. */
export function sentinelStl(): Buffer {
  const stl = Buffer.alloc(80 + 4 + 50);
  stl.writeUInt32LE(1, 80);
  const normalAndVertices = [0, 0, 1, 0, 0, 0, 123.456, 0, 0, 0, 10, 0];
  normalAndVertices.forEach((value, i) => stl.writeFloatLE(value, 84 + 4 * i));
  return stl;
}

export async function pass(a: FlowA): Promise<void> {
  const { page } = a;
  // What the view says of the model it shows: the file's name, its size and its triangles.
  const view = page.getByTestId('viewer');
  switch (a.visit) {
    case 'skadis':
      await expect(page.getByTestId('g-drop')).toBeVisible();
      a.marks.beforeDrop = a.requests();
      // Try a sample (B1; owner, 2026-12-18): the planter is generated in the page, from the shapes chunk the page asked
      // for when idle, and read by the worker, as a dropped file is. skadify answers Model and Side itself (autoStep).
      await page.getByTestId('g-sample-planter').click();
      await expect(view).toHaveAttribute('aria-label', '3D view of sample-planter: 104 × 52.6 × 124 mm, 176 triangles');
      await seated(page);
      // A part made in inches (B1): the size question opens Model in the drawer and blocks; its inches answer is a
      // worker round trip, after which skadify goes on by itself to the seat card.
      await dropFile(page, 'inches.stl', binaryStl(await inches()));
      await inDrawer(page, 'model');
      await expect(page.getByTestId('question-model')).toHaveText('Is this the real size?');
      await expect(page.getByTestId('model-primary')).toBeDisabled();
      await page.getByTestId('unit-banner-use').click();
      await expect(view).toHaveAttribute('aria-label', '3D view of inches.stl: 100 × 20 × 60 mm, 12 triangles');
      await expect(page.getByTestId('unit-banner')).toHaveCount(0);
      await seated(page);
      // Repaired under the lock; the open body skips manifold-3d. Its notice holds Model in the drawer, where the file's
      // table says what was read, until its Continue.
      await dropFile(page, 'SENTINEL_cafe.stl', sentinelStl());
      await inDrawer(page, 'model');
      await expect(page.getByTestId('model-size')).toHaveText('123.5 × 10 × 0 mm');
      await expect(page.getByTestId('model-mesh')).toHaveText('Open edges: 3');
      await expect(page.getByTestId('not-solid-banner')).toBeVisible();
      await page.getByTestId('model-primary').click();
      // One triangle spans no volume: no back face, which is not an error. Side's panel says so, in the drawer.
      await inDrawer(page, 'side');
      await expect(page.getByTestId('mount-none')).toHaveText('This part has no flat side, and skadify needs one to attach to.');
      await expect(page.getByTestId('status-text')).toHaveText('READY');
      // A drop is taken wherever the page is: the next part replaces it, and the seat card asks.
      await dropFile(page, 'binOnPlate.stl', binaryStl(await binOnPlate()));
      await expect(view).toHaveAttribute('aria-label', '3D view of binOnPlate.stl: 120 × 64 × 120 mm, 44 triangles');
      await seated(page);
      return;
    case 'old-connectors':
      // A part that already has connectors, and a lip a cut at its wall would take with them (§8.3): a drop as any other.
      await dropFile(page, 'lip.stl', binaryStl(await withOldHooksLip()));
      await expect(view).toHaveAttribute('aria-label', '3D view of lip.stl: 100 × 30.6 × 60 mm, 84 triangles');
      // skadify finds them, and the card that shows them in red asks first (§8.4); Side's pass answers it.
      await askedCard(page);
      return;
    case 'tiny':
      await dropFile(page, 'tiny.3mf', TINY_3MF);
      await expect(view).toHaveAttribute('aria-label', '3D view of tiny.3mf: 30 × 60 × 5 mm, 24 triangles');
      // Both bodies passed manifold-3d's solid check inside the locked worker: no notice holds Model, so no drawer, and
      // the seat card asks.
      await expect(page.getByTestId('model-mesh')).toHaveText('Watertight ✓');
      await seated(page);
      await expect(workspace(page)).not.toHaveAttribute('data-drawer');
      return;
    case 'f3d': {
      // The Fusion panel's figure comes from a data: URL, with no request.
      await dropFile(page, 'fake.f3d', FAKE_F3D);
      await expect(page.getByTestId('f3d-panel')).toBeVisible();
      const figure = page.getByTestId('f3d-figure');
      await expect.poll(() => figure.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      return;
    }
    default:
      throw new Error(`model: no pass on visit ${a.visit}`);
  }
}
