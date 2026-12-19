// Kept answers when going back (B6; fable-review change 9; owner decisions 17 and 20), on the desktop and the phone
// project, at `/`: a change of an earlier answer, from the step strip, keeps the later ones that still hold and asks each
// card again, and names what could not be kept where it is asked (Hooks' panel, the hand-placement drawer); with
// nothing changed, a step opened again comes back exactly as before. skadify answers Fit and Print itself at `/`: a kept
// fit shows in Fit's drawer; the print position has no screen there.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { binaryStl, binOnPlate } from '../test/fixtures/gen.ts';
import { answerUse, built, cardReady, dropTo, inDrawer, looksGood, openFit, openGuided, openHandPlacement, pickBoardCard, relaid, seated, shot, viewerReady, workspace } from './helpers.ts';

const LANDING = 'B6';
const asked = (page: Page, step: string): Locator => page.getByTestId(`asked-${step}`);
const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** No step says it asks again (the line a panel shows under its question). */
async function nothingSaid(page: Page): Promise<void> {
  await expect(page.locator('[data-testid^="asked-"]')).toHaveCount(0);
}

/** The other arrangement named `name`, from the hooks card's "No, this isn't right": drawn on the part and picked. */
async function pickAlt(page: Page, name: string): Promise<void> {
  await page.getByTestId('g-hooks-no').click();
  const alt = page.getByTestId('g-alts').locator('.g-alt').filter({ has: page.locator('.g-alt-name').getByText(name, { exact: true }) });
  await alt.click();
  await expect(alt).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
}

/** binOnPlate on Skadis, Use answered Not sure, and the layout of `kind` (named `name`) picked on the hooks card. */
async function toHooks(page: Page, kind: string, name: string): Promise<void> {
  if (process.env.SHOTS && (page.viewportSize()?.width ?? 0) > 600) await page.setViewportSize({ width: 1280, height: 800 });
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await looksGood(page);
  await answerUse(page, 'unsure');
  await cardReady(page, 'g-hooks-good');
  await pickAlt(page, name);
  // The picked layout's kind, as Hooks' panel (the hand-placement drawer, not open) holds it.
  await expect(page.getByTestId('hooks-picked')).toHaveAttribute('data-kind', kind);
  await expect(page.getByTestId('g-hooks-good')).toBeEnabled({ timeout: 30_000 });
}

/** Hooks answered, and Fit set to Loose in the download card's drawer, then back on the download card, built. */
async function toDownloadLoose(page: Page): Promise<void> {
  if ((await workspace(page).getAttribute('data-drawer')) === 'hooks') await page.getByTestId('g-drawer-close').click();
  await page.getByTestId('g-hooks-good').click();
  await openFit(page);
  await page.getByTestId('fit-words').getByText('Loose', { exact: true }).click();
  await expect(page.getByTestId('fit-word-loose')).toBeChecked();
  await expect(page.getByTestId('fit-value')).toHaveAttribute('data-word', 'loose');
  await relaid(page);
  await page.getByTestId('fit-primary').click();
  await built(page);
}

/** The step strip's button `key`, which opens that step again. */
const strip = (page: Page, key: 'board' | 'part' | 'use' | 'hooks'): Promise<void> => page.getByTestId(`g-step-${key}`).click();

/** Fit's word as its drawer shows it, then back to the download card with nothing changed (its close button). */
async function fitWord(page: Page): Promise<string | null> {
  await openFit(page);
  const word = await page.getByTestId('fit-value').getAttribute('data-word');
  await page.getByTestId('g-drawer-close').click();
  await built(page);
  return word;
}

test('the board changed after Fit: the side and pose are kept; Slots asks again and Fit is the new board’s own @phone', async ({ page }, info) => {
  await toHooks(page, 'balanced', 'Top and bottom hooks');
  await toDownloadLoose(page);
  await nothingSaid(page);

  // The strip's Board: the clicked picture is the answer (owner, 2026-12-17). The change asks Slots again, so the
  // click leads on to the slots' card; the side and the pose are kept, so the seat card does not ask.
  await strip(page, 'board');
  await page.getByTestId('g-board-multiboard').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Here’s where the slots go', { timeout: 30_000 });
  await expect(page.getByTestId('g-seat')).toHaveCount(0);

  // The layout of the old board does not exist on this one: said once, where it is asked again (Hooks' panel, opened
  // as the hand-placement drawer; on a slot board the card's decline opens it at once).
  await openHandPlacement(page);
  await expect(asked(page, 'hooks')).toHaveText('You changed the board, so check this again. Your pick could not be kept.');
  await shot(page, info, LANDING, 'board-changed-slots-asked-again');
  await page.getByTestId('g-drawer-close').click();
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  await nothingSaid(page);

  // The fit is this board's own, not the Loose set for Skadis.
  expect(await fitWord(page)).toBe('normal');
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('the side changed after a layout pick and a hook edit: the layout kind, use and fit are kept; the edit’s removal is named @phone', async ({ page }, info) => {
  await toHooks(page, 'balanced', 'Top and bottom hooks');
  // A hand edit, in the hand-placement drawer: one hook added from the list.
  await page.getByTestId('g-manual').click();
  await inDrawer(page, 'hooks');
  await expect(page.getByTestId('hooks-edit')).toBeVisible();
  await page.locator('[data-testid="hole-mark"][data-kind="free"]:not([hidden])').first().waitFor();
  const add = page.getByTestId('add-here');
  await add.scrollIntoViewIfNeeded();
  await add.click();
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-edited', '1');
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-checked', '1', { timeout: 30_000 });
  if ((await page.getByTestId('hooks-edit').getAttribute('data-blocked')) === '1') {
    // The first free hole in the list is not a good one: the nearest-hole fix moves the hook.
    await page.locator('[data-testid^="hook-fix-"]').first().click();
    await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-blocked', '0', { timeout: 30_000 });
  }
  await expect(page.locator('[data-testid^="hook-row-"][data-user="1"]')).toHaveCount(1);
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
  await toDownloadLoose(page);

  // The strip's Your part, then the list's Side B: the clicked row is the answer, and the seat card asks for the new
  // side. Side itself is the change: it says nothing of itself.
  await strip(page, 'part');
  await seated(page);
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-side-list').click();
  await inDrawer(page, 'side');
  await page.getByTestId('side-option-1').click();
  await expect(page.getByTestId('side-option-1')).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 });
  await seated(page);
  await expect(asked(page, 'side')).toHaveCount(0);
  await shot(page, info, LANDING, 'side-changed-hangs-kept');
  await looksGood(page);

  // Use asks again, its answer kept: Not sure, which lights no answer.
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('g-use').locator('.g-answer-lit')).toHaveCount(0);
  await answerUse(page, 'unsure');

  // The layout kind is kept: the new side's layout of that kind stands picked, and the hooks card waits. The hand edit
  // could not be kept: hook editing's own line says so, in the hand-placement drawer, once.
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 30_000 });
  await expect(page.getByTestId('hooks-picked')).toHaveAttribute('data-kind', 'balanced');
  await openHandPlacement(page);
  await expect(asked(page, 'hooks')).toHaveText('You changed the side, so check this again. Your answer is kept: Top and bottom hooks.');
  await expect(page.getByTestId('edit-notice')).toHaveText('skadify placed the hooks again, so your own changes were removed.');
  await expect(page.locator('[data-testid^="hook-row-"][data-user="1"]')).toHaveCount(0);
  await expect(page.getByTestId('hooks-primary')).toHaveText('These hooks are right');
  await shot(page, info, LANDING, 'side-changed-hooks-kept-edit-removed');
  await page.getByTestId('g-drawer-close').click();
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);

  // The fit is kept: Loose, in Fit's drawer.
  expect(await fitWord(page)).toBe('loose');
  await nothingSaid(page);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('a step opened again from the strip and left as it was says nothing; a turn asks the later cards one at a time @phone', async ({ page }) => {
  await toHooks(page, 'balanced', 'Top and bottom hooks');
  await toDownloadLoose(page);
  // Every step the strip opens again, and straight back with nothing changed: the download card, exactly as before.
  await strip(page, 'board');
  await page.getByTestId('g-board-skadis').click();
  await built(page);
  await nothingSaid(page);
  await strip(page, 'part');
  await looksGood(page);
  await built(page);
  await nothingSaid(page);
  await strip(page, 'use');
  await page.getByTestId('g-use-unsure').click();
  await built(page);
  await nothingSaid(page);
  await strip(page, 'hooks');
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  await nothingSaid(page);
  expect(await fitWord(page)).toBe('loose');
  await nothingSaid(page);

  // A turn from the strip's Your part: the seat card asks by its own Looks good!, then each later card once, with its
  // value kept.
  await strip(page, 'part');
  await seated(page);
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-rotate-ccw').click();
  await seated(page);
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await answerUse(page, 'unsure');
  await cardReady(page, 'g-hooks-good');
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await openHandPlacement(page);
  await expect(asked(page, 'hooks')).toContainText('You changed how it hangs, so check this again.');
  await page.getByTestId('g-drawer-close').click();
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  expect(await fitWord(page)).toBe('loose');
  await nothingSaid(page);
});
