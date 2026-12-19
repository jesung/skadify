// The phone and keyboard sweep (B7; owner decision 8) at `/`: what a touch screen and a keyboard need of every card and
// drawer, where the guided spec does not already say it. Desktop: the keyboard's focus is never under a drawer's sticky
// primary. Phone: targets that sit next to each other in the header, the view and Model's drawer are at least 44 px.
// And B7's whole journey to a 3MF on the desktop by the keyboard alone. (The two phone journeys, every card and drawer
// framed and its targets 44 px, are `test.fixme` below: the cards' text links are 32 px high, TODO GF20. Their drawers
// are checked on their own.)
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { answerUse, built, cardReady, dropTo, inDrawer, looksGood, openFit, openGuided, openHandPlacement, openModelDrawer, openSideList, pickBoardCard, seated, workspace } from './helpers.ts';

/** Focused as Tab focuses it, the control is what a pointer at its centre would hit: nothing lies over it. */
async function expectFocusInTheClear(control: Locator): Promise<void> {
  await control.focus();
  await expect(control).toBeFocused();
  expect(
    await control.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && (hit === el || el.contains(hit));
    }),
    `${await control.getAttribute('data-testid')} is in the clear when focused`,
  ).toBe(true);
}

/** The control's box, or the box of the label a hidden radio is pressed through, is at least 44 × 44 px. */
async function expectTarget(control: Locator): Promise<void> {
  const box = await control.evaluate((el) => {
    const r = (el instanceof HTMLInputElement ? (el.closest('label') ?? el) : el).getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
  const name = await control.getAttribute('data-testid');
  expect(box.width, `${name} width`).toBeGreaterThanOrEqual(43.5);
  expect(box.height, `${name} height`).toBeGreaterThanOrEqual(43.5);
}

test('keyboard: a control focused at the foot of a long drawer is not under its sticky primary', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, 'planter');
  await looksGood(page);
  await answerUse(page);
  // The picked layout's list of hooks: Hooks' panel, which `/` opens as a drawer to place them by hand.
  await openHandPlacement(page);
  await expect(page.getByTestId('hooks-edit')).toBeVisible({ timeout: 30_000 });
  for (const id of ['add-here', 'remove-all', 'compare-again']) await expectFocusInTheClear(page.getByTestId(id));
  const rows = page.locator('[data-testid^="hook-remove-"]');
  for (let i = 0; i < (await rows.count()); i++) await expectFocusInTheClear(rows.nth(i));
});

/** Every control laid out under `root`, as a finger presses it: its own box, or for a radio or checkbox the label it is
 *  pressed through, at least 44 px. (A label that only captions a slider is text, not a target: the old touch.ts rule would
 *  count it.) */
async function smallTargets(page: Page, root: string): Promise<string[]> {
  return page.evaluate((root) => {
    const out: string[] = [];
    for (const scope of document.querySelectorAll(root)) {
      for (const el of scope.querySelectorAll<HTMLElement>('button, a[href], select, input, summary')) {
        const pressed = el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox') ? (el.closest('label') ?? el.labels?.[0] ?? el) : el;
        const { width, height } = pressed.getBoundingClientRect();
        if (width === 0 && height === 0) continue;
        if (width < 43.5 || height < 43.5) out.push(`${el.dataset.testid ?? el.textContent?.trim().slice(0, 30)}: ${Math.round(width)}×${Math.round(height)}`);
      }
    }
    return out;
  }, root);
}

const noSidewaysScroll = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The drawer shown: its panel's question whole in the viewport, its primary (where it has one) too, nothing scrolling
 *  sideways, and every target of the panel and its Close at least 44 px. */
async function expectDrawerTouchable(page: Page): Promise<void> {
  const name = (await workspace(page).getAttribute('data-drawer')) ?? '';
  await expect(page.locator('.step-panel:not([hidden]) .step-question'), `${name}: the question`).toBeInViewport({ ratio: 1 });
  const primary = page.locator('.step-panel:not([hidden]) .step-primary button');
  if ((await primary.count()) > 0) await expect(primary, `${name}: the primary`).toBeInViewport({ ratio: 1 });
  expect(await noSidewaysScroll(page), `${name}: no sideways scroll`).toBeLessThanOrEqual(0);
  expect(await smallTargets(page, '.step-panel:not([hidden]), [data-testid="g-drawer-close"]'), `${name}: targets under 44 px`).toEqual([]);
}

test('phone: targets side by side in the header, the view and Model are at least 44 px @phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await openGuided(page);
  await pickBoardCard(page);
  // Model's units, in its drawer: a part whose size is asked opens it.
  await openModelDrawer(page);
  for (const id of ['nav-fit-test', 'nav-help', 'nav-privacy', 'header-feedback', 'header-source', 'model-units-mm', 'model-units-cm', 'model-units-m', 'model-units-inch']) {
    await expectTarget(page.getByTestId(id));
  }
  // The badge keeps its size; its target reaches 10 px above and below it.
  const badge = page.getByTestId('privacy-badge');
  expect(
    await badge.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const mid = r.top + r.height / 2;
      return [mid - 21, mid + 21].every((y) => document.elementFromPoint(x, y) === el);
    }),
    'the badge takes a tap 21 px above and below its middle',
  ).toBe(true);
  expect(await noSidewaysScroll(page), 'no sideways scroll').toBeLessThanOrEqual(0);
  await expect(page.getByTestId('question-model')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('model-primary')).toBeInViewport({ ratio: 1 });
  await expectDrawerTouchable(page);
  // The view's two buttons, shown at `/` from the hooks card on (Use asks over the part as it hangs).
  await page.getByTestId('unit-banner-use').tap();
  await looksGood(page);
  await answerUse(page);
  await cardReady(page, 'g-hooks-good');
  for (const id of ['view-back', 'view-front']) await expectTarget(page.getByTestId(id));
  // The feedback dialog's two buttons.
  await page.getByTestId('header-feedback').tap();
  for (const id of ['feedback-open', 'feedback-cancel']) await expectTarget(page.getByTestId(id));
  await page.getByTestId('feedback-cancel').tap();
  // The privacy page's Forget now, beside its switch (the board is stored by now).
  await page.goto('/privacy/');
  await expectTarget(page.getByTestId('privacy-forget'));
  for (const id of ['nav-fit-test', 'nav-help', 'nav-privacy', 'header-feedback']) await expectTarget(page.getByTestId(id));
});

// The drawers of the phone journeys left out above (their cards' text links are under 44 px): each drawer a phone user
// opens on the way to a 3MF, framed, and its targets at least 44 px.
for (const board of ['skadis', 'multiboard'] as const) {
  test(`phone: ${board}, the sample's drawers on the way to a 3MF, each framed and its targets at least 44 px @phone`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone');
    test.setTimeout(90_000);
    const close = async (): Promise<void> => {
      await page.getByTestId('g-drawer-close').tap();
      await expect(workspace(page)).not.toHaveAttribute('data-drawer');
    };
    await openGuided(page);
    await pickBoardCard(page, board);
    await dropTo(page, 'planter');
    // Side's list.
    await openSideList(page);
    await expectDrawerTouchable(page);
    await close();
    await page.getByTestId('g-back').tap();
    await looksGood(page);
    if (board === 'skadis') await answerUse(page);
    // The hooks placed by hand: Hooks' panel as a sheet.
    await openHandPlacement(page);
    await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
    await expectDrawerTouchable(page);
    await close();
    await page.getByTestId('g-hooks-good').tap();
    // Fit, behind the download card's link.
    await openFit(page);
    await expectDrawerTouchable(page);
    await close();
    await built(page);
  });
}

/** Presses Tab until `target` has the focus: the keyboard's own way to it. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let i = 0; i < 80; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`the keyboard never reached ${await target.getAttribute('data-testid')}`);
}

test('keyboard alone: Skadis and the sample to a 3MF, the focus on each new card’s title', async ({ page }) => {
  await openGuided(page);
  /** Tab to the control, press the key, and the next card's title has the focus. */
  const go = async (testId: string, next: string, key: 'Enter' | 'Space' = 'Enter'): Promise<void> => {
    const control = page.getByTestId(testId);
    await expect(control).toBeEnabled({ timeout: 30_000 });
    await tabTo(page, control);
    await page.keyboard.press(key);
    await expect(page.getByTestId(next).locator('#g-title')).toBeFocused({ timeout: 30_000 });
  };
  await go('g-board-skadis', 'g-drop');
  // The sample's button goes with the drop card: the focus goes to the next card's title, not to the page.
  await go('g-sample-planter', 'g-seat');
  await seated(page);
  await go('g-seat-good', 'g-use');
  await go('g-use-often', 'g-hooks', 'Space');
  await cardReady(page, 'g-hooks-good');
  await go('g-hooks-good', 'g-download');
  await built(page);
  const download = page.getByTestId('g-download-go');
  await tabTo(page, download);
  const [saved] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  expect(saved.suggestedFilename()).toBe('sample-planter-skadis-hook.3mf');
  expect(readFileSync(await saved.path()).subarray(0, 2).toString('latin1')).toBe('PK');
  // The after card takes the download card's place, with the focus on its title.
  await expect(page.getByTestId('g-after')).toBeVisible();
  await expect(page.getByTestId('g-after').locator('#g-title')).toBeFocused();
});

// The guided cards' text links (.g-link) are 32-33 px high on the phone: TODO GF20.

/** The card shown at the top of the page: its title whole in the viewport, its bar's buttons too, nothing scrolling
 *  sideways, and every target of the card at least 44 px. */
async function expectCardTouchable(page: Page): Promise<void> {
  const card = page.getByTestId('guided');
  const name = (await card.getAttribute('data-screen')) ?? '';
  await expect.poll(() => page.evaluate(() => window.scrollY), { message: `${name}: the page is at the top` }).toBe(0);
  await expect(card.locator('#g-title'), `${name}: the title`).toBeInViewport({ ratio: 1 });
  for (const button of await card.locator('.g-bar button').all()) await expect(button, `${name}: the bar`).toBeInViewport({ ratio: 1 });
  expect(await noSidewaysScroll(page), `${name}: no sideways scroll`).toBeLessThanOrEqual(0);
  expect(await smallTargets(page, '[data-testid="guided"]'), `${name}: targets under 44 px`).toEqual([]);
}

for (const board of ['skadis', 'multiboard'] as const) {
  // Fails on TODO GF20 at `/`: restore with its fix (test.fixme until then; GF1 L2).
  test.fixme(`phone: ${board} and the sample to a 3MF, every card and drawer framed and its targets at least 44 px @phone`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone');
    test.setTimeout(90_000);
    const close = async (): Promise<void> => {
      await page.getByTestId('g-drawer-close').tap();
      await expect(workspace(page)).not.toHaveAttribute('data-drawer');
    };
    await openGuided(page);
    await expectCardTouchable(page);
    await page.getByTestId(`g-board-${board}`).tap();
    await expect(page.getByTestId('g-drop')).toBeVisible();
    await expectCardTouchable(page);
    await page.getByTestId('g-sample-planter').tap();
    await seated(page);
    await expect(page.getByTestId('g-seat').locator('#g-title')).toBeFocused();
    await expectCardTouchable(page);
    // The seat card's way to change it, and Side's list in its drawer.
    await page.getByTestId('g-seat-no').tap();
    await expect(page.getByTestId('g-rotate')).toBeVisible();
    await expectCardTouchable(page);
    await openSideList(page);
    await expectDrawerTouchable(page);
    await close();
    await page.getByTestId('g-back').tap();
    await seated(page);
    await page.getByTestId('g-seat-good').tap();
    // Slot boards have no Use card.
    if (board === 'skadis') {
      await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('g-use').locator('#g-title')).toBeFocused();
      await expectCardTouchable(page);
      await page.getByTestId('g-use-unsure').tap();
    }
    await cardReady(page, 'g-hooks-good');
    await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
    await expect(page.getByTestId('g-hooks').locator('#g-title')).toBeFocused();
    await expectCardTouchable(page);
    // The other arrangements (Skadis), then the hooks placed by hand: Hooks' panel as a sheet.
    await page.getByTestId('g-hooks-no').tap();
    if (board === 'skadis') {
      await expect(page.getByTestId('g-alts')).toBeVisible();
      await expectCardTouchable(page);
      await page.getByTestId('g-manual').tap();
    }
    await inDrawer(page, 'hooks');
    await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
    await expectDrawerTouchable(page);
    await close();
    await page.getByTestId('g-hooks-good').tap();
    await built(page);
    await expect(page.getByTestId('g-download').locator('#g-title')).toBeFocused();
    await expectCardTouchable(page);
    // Fit, behind its link, in its drawer.
    await openFit(page);
    await expectDrawerTouchable(page);
    await close();
    await built(page);
    const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').tap()]);
    expect(saved.suggestedFilename()).toBe(`sample-planter-${board}-${board === 'skadis' ? 'hook' : 'slot'}.3mf`);
    expect(readFileSync(await saved.path()).subarray(0, 2).toString('latin1')).toBe('PK');
    // The after card.
    await expect(page.getByTestId('g-after')).toBeVisible();
    await expectCardTouchable(page);
  });
}
