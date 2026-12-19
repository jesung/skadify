// Flow A, step 5 Use (B3a) at `/`: the use card. An answer is a store change, and the one value this step keeps on this
// device.
import { expect } from '@playwright/test';
import { SETTINGS_KEY } from '../../src/app/settings.ts';
import { type FlowA } from './context.ts';

export async function pass(a: FlowA): Promise<void> {
  const { page } = a;
  const card = page.getByTestId('g-use');
  const use = (): Promise<unknown> => page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { use?: string }).use ?? null, SETTINGS_KEY);
  switch (a.visit) {
    case 'skadis': {
      // A first visit: nothing is lit, and nothing is stored before an answer.
      await expect(card).toBeVisible();
      // The paragraph about this device (owner decision 28) sits beside Use's answers too, and names the board stored.
      await expect(card.getByTestId('device-note')).toHaveAttribute('data-state', 'on');
      await expect(card.getByTestId('device-note')).toContainText('Your choices are remembered here too (board).');
      await expect(card.locator('.g-answer-lit')).toHaveCount(0);
      expect(await use()).toBeNull();
      // A clicked answer is the answer (owner, 2026-12-17): kept in this browser's storage (decision 2), through
      // app/settings.ts, no request, and the flow moves on to the hooks skadify picks for it.
      await page.getByTestId('g-use-light').click();
      await expect(page.getByTestId('g-hooks')).toBeVisible({ timeout: 30_000 });
      expect(await use()).toBe('light-moved');
      // Opened again from the step names, the answer stands lit; another click answers again.
      await page.getByTestId('g-step-use').click();
      await expect(page.getByTestId('g-use-light')).toHaveClass(/g-answer-lit/);
      await page.getByTestId('g-use-often').click();
      await expect(page.getByTestId('g-hooks')).toBeVisible({ timeout: 30_000 });
      expect(await use()).toBe('pulled-often');
      return;
    }
    case 'tiny':
      // Use asks again after the new model (owner decision 17), its answer from the first visit kept and lit; the click
      // answers it with the same value, a store change.
      await expect(card).toBeVisible();
      await expect(page.getByTestId('g-use-often')).toHaveClass(/g-answer-lit/);
      await page.getByTestId('g-use-often').click();
      await expect(page.getByTestId('g-hooks')).toBeVisible({ timeout: 30_000 });
      expect(await use()).toBe('pulled-often');
      return;
    default:
      throw new Error(`use: no pass on visit ${a.visit}`);
  }
}
