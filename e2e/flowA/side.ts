// Flow A, step 3 Side at `/`: the seat card's side. "No, this isn't right", then a side clicked in the list (Side's
// panel, in the drawer), which is the answer; the suggested one again by keyboard; a side picked in the view.
import { expect } from '@playwright/test';
import { inDrawer, pointOnPart, seated, type FlowA } from './context.ts';

export async function pass(a: FlowA): Promise<void> {
  const { page } = a;
  const help = page.getByTestId('g-seat').locator('.g-help');
  const selected = page.locator('[data-testid^="side-option-"][aria-selected="true"]');
  switch (a.visit) {
    case 'skadis': {
      await seated(page);
      await expect(help).toHaveText('skadify picked this side and this way up: it keeps the opening facing up.');
      // B2: a side clicked in the list (analyze.up, session.setFrame) is the answer (owner, 2026-12-17) and the seat card
      // shows it; then, the list opened again, the suggested one by keyboard, where the arrow keys move and only Enter
      // answers: worker round trips and store changes that produce no bytes (§13 rule 1).
      await page.getByTestId('g-seat-no').click();
      await page.getByTestId('g-side-list').click();
      await inDrawer(page, 'side');
      await expect(page.getByTestId('mount-confidence')).toHaveText('Found automatically', { useInnerText: false });
      await page.getByTestId('side-option-1').click();
      await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
      await seated(page);
      // Back leaves the detour: the card says the side is the user's.
      await page.getByTestId('g-back').click();
      await expect(help).toHaveText('This is the side and the way up you chose.');
      await page.getByTestId('g-seat-no').click();
      await page.getByTestId('g-side-list').click();
      await inDrawer(page, 'side');
      await expect(page.getByTestId('side-option-1')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByTestId('mount-confidence')).toHaveText('Chosen by you', { useInnerText: false });
      await page.getByTestId('side-option-1').focus();
      await page.keyboard.press('ArrowUp');
      await inDrawer(page, 'side');
      await expect(page.getByTestId('side-option-0')).toBeFocused();
      await expect(page.getByTestId('side-option-1')).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('side-option-0')).toHaveAttribute('aria-selected', 'true');
      await seated(page);
      // A click on the part picks the face under it (pick.ray, analyze.planeAt; analyze.up and session.setFrame when it
      // is another side; MVP2): worker round trips and store changes that produce no bytes (§13 rule 1). The fixing card
      // asks for it ("Click the side that goes on the board").
      const canvas = page.getByTestId('viewer-canvas');
      // The example is drawn after the card is ready (on a phone, noticeably after): its place is read once it is.
      await expect(canvas).toHaveAttribute('data-example-at', /\S/, { timeout: 30_000 });
      const at = await canvas.getAttribute('data-example-at');
      await page.mouse.click(...(await pointOnPart(page)));
      await expect(canvas).not.toHaveAttribute('data-example-at', at ?? '', { timeout: 30_000 });
      await seated(page);
      // The list names it as the user's, and gives the suggested side back.
      await page.getByTestId('g-side-list').click();
      await inDrawer(page, 'side');
      await expect(selected).toHaveCount(1);
      await expect(page.getByTestId('mount-confidence')).toHaveText('Chosen by you', { useInnerText: false });
      await page.getByTestId('side-option-0').click();
      await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
      await expect(canvas).toHaveAttribute('data-example-at', at ?? '', { timeout: 30_000 });
      await page.getByTestId('g-back').click();
      await expect(help).toHaveText('skadify picked this side and this way up: it keeps the opening facing up.');
      await seated(page);
      return;
    }
    default:
      throw new Error(`side: no pass on visit ${a.visit}`);
  }
}
