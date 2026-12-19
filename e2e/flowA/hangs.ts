// Flow A, step 4 Hangs at `/`: the seat card's way up. The pose's example connectors drawn, the part turned on the board
// and back, and Looks good!, which confirms side and way up together and starts the layouts.
import { expect, type Page } from '@playwright/test';
import { seated, type FlowA } from './context.ts';

/** No hooks fit the pose shown (the example found none): the card says so and its Looks good! waits. */
const NO_HOOKS = 'No hooks fit on this side this way up. Click another side, or rotate it.';

/** The example search of the pose shown has answered: its connectors are drawn, or the card says there are none. */
async function exampleAnswered(page: Page): Promise<void> {
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  const canvas = page.getByTestId('viewer-canvas');
  const help = page.getByTestId('g-seat').locator('.g-help');
  await expect
    .poll(async () => (await canvas.getAttribute('data-example-triangles')) !== '0' || (await help.textContent()) === NO_HOOKS, { timeout: 30_000 })
    .toBe(true);
}

export async function pass(a: FlowA): Promise<void> {
  const { page } = a;
  const canvas = page.getByTestId('viewer-canvas');
  switch (a.visit) {
    case 'skadis': {
      // B2: the example connectors (place.suggest, build.preview), and turns of the part on the board and back
      // (session.setFrame, then the example again): worker round trips that produce no bytes (§13 rule 1).
      await seated(page);
      await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
      await expect(canvas).toHaveAttribute('data-example-at', /\S/);
      const at = await canvas.getAttribute('data-example-at');
      await page.getByTestId('g-seat-no').click();
      await page.getByTestId('g-flip').click();
      await expect(canvas).not.toHaveAttribute('data-example-at', at ?? '', { timeout: 30_000 });
      await exampleAnswered(page);
      await page.getByTestId('g-flip').click();
      await expect(canvas).toHaveAttribute('data-example-at', at ?? '', { timeout: 30_000 });
      await page.getByTestId('g-rotate-cw').click();
      await expect(canvas).not.toHaveAttribute('data-example-at', at ?? '', { timeout: 30_000 });
      await exampleAnswered(page);
      await page.getByTestId('g-rotate-ccw').click();
      await expect(canvas).toHaveAttribute('data-example-at', at ?? '', { timeout: 30_000 });
      await page.getByTestId('g-back').click();
      await seated(page);
      await page.getByTestId('g-seat-good').click();
      await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
      return;
    }
    case 'tiny': {
      // A turn of the part on the board is a worker round trip (session.setFrame) that produces no bytes (§13 rule 1).
      await seated(page);
      const up = await canvas.getAttribute('data-camera-up');
      await page.getByTestId('g-seat-no').click();
      await page.getByTestId('g-rotate-ccw').click();
      await expect(canvas).not.toHaveAttribute('data-camera-up', up ?? '', { timeout: 30_000 });
      await exampleAnswered(page);
      // Where no hook fits that way up, the turn back; then Looks good! for the pose shown. The new model's Use asks
      // again (owner decision 17), its answer from the first visit kept (use.ts).
      if (!(await page.getByTestId('g-seat-good').isEnabled())) {
        await page.getByTestId('g-rotate-cw').click();
        await expect(canvas).toHaveAttribute('data-camera-up', up ?? '', { timeout: 30_000 });
      }
      await seated(page);
      await page.getByTestId('g-seat-good').click();
      await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
      return;
    }
    default:
      throw new Error(`hangs: no pass on visit ${a.visit}`);
  }
}
