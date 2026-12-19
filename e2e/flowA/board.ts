// Flow A, step 1 Board (B1) at `/`: the board card, whose picture clicked is the answer and is stored on this device,
// opened again from the step names for the slot boards and back.
import { expect } from '@playwright/test';
import { type FlowA } from './context.ts';

export async function pass(a: FlowA): Promise<void> {
  const { page } = a;
  const card = page.getByTestId('g-board');
  switch (a.visit) {
    case 'skadis':
      // Board first, before any model (owner, 2026-12-16). A first visit has nothing picked: no picture is lit. Picking
      // one is a store change and one write to this device's storage (app/settings.ts), no bytes on the wire.
      await expect(card).toBeVisible();
      await expect(card.locator('.g-board-lit')).toHaveCount(0);
      // One paragraph about this device, beside the pictures (owner decision 28): nothing is stored yet.
      await expect(card.getByTestId('device-note')).toHaveText('Your file stays on this device and nothing is uploaded. Your choices will be remembered here. Change');
      // The picture's click is the answer (owner, 2026-12-17) and moves on to the drop card.
      await page.getByTestId('g-board-skadis').click();
      await expect(page.getByTestId('g-drop')).toBeVisible();
      return;
    case 'slots':
      // Multiboard and openGrid (§7.3, Beta), from the step names: a store change that drops the Hooks answer; the
      // layouts run again (place.suggest, build.preview, build.apply), worker round trips. The board of the last visit
      // is the lit picture.
      await page.getByTestId('g-step-board').click();
      await expect(card.locator('.g-board-lit')).toHaveCount(1);
      await expect(page.getByTestId(`g-board-${a.system}`)).toContainText('Beta');
      // The picture's click is the answer: the flow goes on to the first card that asks, the slots laid out.
      await page.getByTestId(`g-board-${a.system}`).click();
      await expect(page.getByTestId('g-hooks')).toContainText('Here’s where the slots go', { timeout: 30_000 });
      return;
    case 'skadis-again':
      await page.getByTestId('g-step-board').click();
      await expect(page.getByTestId('g-board-opengrid')).toHaveClass(/g-board-lit/);
      await page.getByTestId('g-board-skadis').click();
      await expect(page.getByTestId('g-hooks')).toContainText('Here’s where the hooks go', { timeout: 30_000 });
      await expect(page.getByTestId('slot-fit')).toHaveCount(0);
      await expect(page.getByTestId('status-text')).toHaveText('READY');
      return;
    default:
      throw new Error(`board: no pass on visit ${a.visit}`);
  }
}
