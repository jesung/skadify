// Flow A, step 3 Side at `/`: the seat card's side. "No, this isn't right", then a side clicked in the list (Side's
// panel, in the drawer), which is the answer; the suggested one again by keyboard; a side picked in the view. And, from
// the card that shows the connectors skadify found on the part and asks (DESIGN §8.4; §8.2): "Keep them" once, then the
// seat card's button, the card's list, its click on the part, "Remove them" and "Put them back".
import { expect } from '@playwright/test';
import { askedCard, markOnPart, oldMountReady, openOldMount } from '../helpers.ts';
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
    case 'old-connectors': {
      // The scan and every action of the card is a worker round trip or a store change (analyze.existing,
      // analyze.surfaces, build.removal, pick.ray, analyze.surfaceAt, session.removeMount, session.load of the model
      // main kept): no bytes on the wire (§13 rule 1).
      const before = a.requests();
      const canvas = page.getByTestId('viewer-canvas');
      const status = page.getByTestId('g-old-mount-status');
      const [surfaceA, surfaceB] = [page.getByTestId('g-old-mount-row-0'), page.getByTestId('g-old-mount-row-1')];
      const ofB = 'This removes 3 pieces that stick out up to 10.6 mm.';
      // skadify looked for connectors itself (analyze.existing, a worker round trip), worked out what would come off
      // (analyze.surfaces, build.removal) and shows it in red on the card that asks. "Keep them" once: a store change.
      // Then the seat card's button opens the card on the surface found, the back wall.
      await askedCard(page);
      await expect(page.getByTestId('g-old-mount').locator('#g-title')).toHaveText('Remove the old connectors first?');
      await page.getByTestId('g-found-keep').click();
      await seated(page);
      await openOldMount(page);
      await expect(page.getByTestId('g-found-keep')).toHaveCount(0);
      await expect(surfaceB).toHaveAttribute('aria-checked', 'true');
      await expect(status).toHaveText(ofB);
      // Surface A and back to B by the arrow keys, which select the surface they land on; Space selects it again.
      await surfaceB.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(surfaceA).toBeFocused();
      await expect(surfaceA).toHaveAttribute('aria-checked', 'true');
      await expect(status).toHaveText('This removes 2 pieces that stick out up to 2.6 mm.');
      await page.keyboard.press('ArrowRight');
      await expect(surfaceB).toBeFocused();
      await expect(surfaceB).toHaveAttribute('aria-checked', 'true');
      await expect(status).toHaveText(ofB);
      await page.keyboard.press('Space');
      await expect(surfaceB).toHaveAttribute('aria-checked', 'true');
      await expect(status).toHaveText(ofB);
      // A click on the part marks the surface under it; then Surface B again, by its chip and Enter.
      await markOnPart(page);
      await expect(surfaceB).toHaveAttribute('aria-checked', 'false');
      await surfaceB.focus();
      await page.keyboard.press('Enter');
      await expect(surfaceB).toHaveAttribute('aria-checked', 'true');
      await expect(status).toHaveText(ofB);
      await expect(canvas).not.toHaveAttribute('data-removal-triangles', '0');
      // Remove them: the part is replaced and analysed again, and the seat card says what skadify did.
      await page.getByTestId('g-old-mount-go').click();
      await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 30_000 });
      await seated(page);
      await expect(canvas).not.toHaveAttribute('data-model-triangles', '84');
      // Put them back: the part as the file had it.
      await page.getByTestId('g-put-back').click();
      await expect(canvas).toHaveAttribute('data-model-triangles', '84', { timeout: 30_000 });
      await expect(page.getByTestId('g-removed')).toHaveCount(0);
      await seated(page);
      // The card and "Remove them" again, then the seat card's Looks good!: Use asks again for the new part.
      await openOldMount(page);
      await surfaceB.focus();
      await page.keyboard.press('Enter');
      await oldMountReady(page);
      await expect(status).toHaveText(ofB);
      await page.getByTestId('g-old-mount-go').click();
      await expect(page.getByTestId('g-removed')).toBeVisible({ timeout: 30_000 });
      await seated(page);
      await page.getByTestId('g-seat-good').click();
      await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
      expect(a.requests(), 'removing a part’s own connectors makes no request').toBe(before);
      return;
    }
    default:
      throw new Error(`side: no pass on visit ${a.visit}`);
  }
}
