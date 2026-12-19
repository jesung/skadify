// Flow A, step 6 Hooks at `/`: the hooks card (the layout skadify picks for the Use answer, built at once), the other
// arrangements as pictures, and the hooks placed by hand in Hooks' panel, opened as a drawer.
import { expect, type Locator, type Page } from '@playwright/test';
import { built, inDrawer, relaid, type FlowA } from './context.ts';

/** The other arrangements' picture named `name` (its layout's plain name, B3a). */
const alt = (page: Page, name: string): Locator =>
  page.getByTestId('g-alts').locator('.g-alt').filter({ has: page.locator('.g-alt-name').getByText(name, { exact: true }) });

/** Picks the arrangement named `name` from the pictures: drawn and built (build.preview, build.apply), worker round trips. */
async function pickAlt(page: Page, name: string): Promise<void> {
  const canvas = page.getByTestId('viewer-canvas');
  const before = await canvas.getAttribute('data-connector-placement');
  await alt(page, name).click();
  await expect(alt(page, name)).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect(canvas).not.toHaveAttribute('data-connector-placement', before ?? '', { timeout: 30_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
}

// ── B3b: hand editing of the picked layout, in Hooks' panel, which the guided flow opens as a drawer ("None of these:
// let me place the hooks myself"). Add, move, remove, undo and redo, by the view and by the list; the red hook's two
// fixes; Remove all. The download card's part is the edited layout. ──
/** A click, or on a touch screen a tap, on the view at the hole `site`'s mark (the marks let the pointer through). */
async function tapHole(page: Page, site: string): Promise<void> {
  const mark = page.locator(`[data-testid="hole-mark"][data-site="${site}"]`);
  await expect(mark).toBeVisible();
  await mark.scrollIntoViewIfNeeded();
  const box = await mark.boundingBox();
  if (!box) throw new Error('the hole has no mark');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** The edit's check has answered and the edited layout is built: worker round trips (place.check, build.preview, build.apply). */
async function editBuilt(page: Page): Promise<void> {
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-checked', '1', { timeout: 30_000 });
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-blocked', '0');
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
}

async function editHooks(a: FlowA): Promise<void> {
  const { page } = a;
  const row = (site: string) => page.locator(`[data-testid^="hook-row-"][data-site="${site}"]`);
  await expect(page.getByTestId('hooks-edit')).toBeVisible();
  const before = await page.locator('[data-testid^="hook-row-"]').count();
  // Two empty holes in the middle of the part's back, away from its edges: tapped where they are drawn, beside the drawer
  // on a wide screen and above the sheet on a phone (owner decision 60).
  const [first = '', second = ''] = await page.locator('[data-testid="hole-mark"]:not([hidden])').evaluateAll((els) => {
    const at = els.map((el) => {
      const r = el.getBoundingClientRect();
      return { site: el.getAttribute('data-site') ?? '', free: el.getAttribute('data-kind') === 'free', x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    const cx = (Math.min(...at.map((m) => m.x)) + Math.max(...at.map((m) => m.x))) / 2;
    const cy = (Math.min(...at.map((m) => m.y)) + Math.max(...at.map((m) => m.y))) / 2;
    return at.filter((m) => m.free).sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy)).map((m) => m.site);
  });
  // Add: a tap on an empty hole (a store change, then place.check, build.preview and build.apply in the worker).
  await tapHole(page, first);
  await expect(row(first)).toHaveCount(1);
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Hook and anti-swing foot, edited');
  await editBuilt(page);
  // Move: select the hook by a tap, its Move button, then a tap on another hole.
  await tapHole(page, first);
  await expect(row(first)).toHaveAttribute('data-selected', '1');
  await row(first).locator('[data-testid^="hook-move-"]').click();
  await tapHole(page, second);
  await expect(row(second)).toHaveCount(1);
  await expect(row(first)).toHaveCount(0);
  await editBuilt(page);
  // Remove it, from the list.
  await row(second).locator('[data-testid^="hook-remove-"]').click();
  await expect(page.locator('[data-testid^="hook-row-"]')).toHaveCount(before);
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: remove hook');
  // Undo: the hook is back where it was moved to; the layout that goes on to the download is the edited one.
  await page.getByTestId('edit-undo').click();
  await expect(row(second)).toHaveAttribute('data-user', '1');
  await expect(page.locator('[data-testid^="hook-row-"]')).toHaveCount(before + 1);
  await editBuilt(page);
  // Redo, and undo again.
  await page.getByTestId('edit-redo').click();
  await expect(page.locator('[data-testid^="hook-row-"]')).toHaveCount(before);
  await page.getByTestId('edit-undo').click();
  await expect(row(second)).toHaveCount(1);
  await editBuilt(page);
  // The list's own way, as the keyboard has it: every empty hole in turn from the menu and Add hook, until one is
  // red with a nearest good hole (a hole at the part's edge); each of the others is undone again.
  const addAt = page.getByTestId('add-at');
  const options = await addAt.locator('option').evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value));
  let red = '';
  for (const value of options) {
    await addAt.selectOption(value);
    await page.getByTestId('add-here').click();
    await expect(row(value)).toHaveCount(1);
    await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-checked', '1', { timeout: 30_000 });
    if ((await row(value).locator('[data-testid^="hook-fix-"]:not([data-testid^="hook-fix-remove-"])').count()) > 0) {
      red = value;
      break;
    }
    await page.getByTestId('edit-undo').click();
    await expect(row(value)).toHaveCount(0);
  }
  expect(red, 'a hole where a hook is red and has a nearest good hole').not.toBe('');
  await expect(page.getByTestId('hooks-primary')).toBeDisabled();
  // Move it to the nearest good hole: the status line says where it went.
  await row(red).locator('[data-testid^="hook-fix-"]:not([data-testid^="hook-fix-remove-"])').click();
  await expect(row(red)).toHaveCount(0);
  await expect(page.getByTestId('edit-notice')).toContainText('Moved to the nearest good hole');
  await editBuilt(page);
  // Undo the fix, then the red hook's other button: Remove this hook.
  await page.getByTestId('edit-undo').click();
  await expect(row(red)).toHaveCount(1);
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-blocked', '1', { timeout: 30_000 });
  await row(red).locator('[data-testid^="hook-fix-remove-"]').click();
  await expect(row(red)).toHaveCount(0);
  await editBuilt(page);
  // Move from the list: the menu of empty holes opens, Cancel closes it, Move here sends the hook.
  await row(second).locator('[data-testid^="hook-move-"]').click();
  await expect(page.getByTestId('hook-move-panel')).toBeVisible();
  await page.getByTestId('move-cancel').click();
  await expect(page.getByTestId('hook-move-panel')).toHaveCount(0);
  await row(second).locator('[data-testid^="hook-move-"]').click();
  await page.getByTestId('move-to').selectOption(first);
  await page.getByTestId('move-here').click();
  await expect(row(first)).toHaveCount(1);
  await expect(row(second)).toHaveCount(0);
  await editBuilt(page);
  // Remove all, and its one undo step.
  await page.getByTestId('remove-all').click();
  await expect(page.locator('[data-testid^="hook-row-"]')).toHaveCount(0);
  await expect(page.getByTestId('hooks-primary')).toBeDisabled();
  await page.getByTestId('edit-undo').click();
  await expect(page.locator('[data-testid^="hook-row-"]')).toHaveCount(before + 1);
  await expect(row(first)).toHaveAttribute('data-user', '1');
  await editBuilt(page);
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Hook and anti-swing foot, edited');
}
// ── end B3b ──

export async function pass(a: FlowA): Promise<void> {
  const { page } = a;
  const canvas = page.getByTestId('viewer-canvas');
  const help = page.getByTestId('g-hooks').locator('.g-help');
  switch (a.visit) {
    case 'skadis': {
      // Use was answered "pulled often": skadify picks Top and bottom hooks and says why (autoLayout; GF14), found and
      // built at once (place.suggest, build.preview, build.apply): worker round trips that produce no bytes. Its top
      // hooks leave room for a lock plug: the card says so, with the plugs' link (an anchor the page never requests).
      await expect(page.getByTestId('g-hooks-good')).toBeEnabled({ timeout: 30_000 });
      await expect(help).toHaveText('Top and bottom hooks: only a lock plug stops it lifting off when you pull things out.');
      await expect(page.getByTestId('g-hooks-lock').locator('a')).toHaveAttribute('href', 'https://makerworld.com/en/models/92747');
      await expect(canvas).toHaveAttribute('data-connector-placement', /^balanced/);
      // No, this isn't right: the other arrangements, drawn; skadify's pick is the one pressed, and the only one marked.
      await page.getByTestId('g-hooks-no').click();
      await expect(page.getByTestId('g-alts').locator('.g-alt')).not.toHaveCount(0);
      const ours = page.getByTestId('g-alts').locator('.g-alt').filter({ has: page.locator('.g-alt-note') });
      await expect(ours).toHaveCount(1);
      await expect(ours.locator('.g-alt-note')).toHaveText('skadify’s pick');
      await expect(ours).toHaveAttribute('aria-pressed', 'true');
      // A click shows one on the part and picks it; then another.
      await pickAlt(page, 'Top hooks only');
      await pickAlt(page, 'Hook and anti-swing foot');
      await expect(ours).toHaveAttribute('aria-pressed', 'false');
      // B3b: none of these, placed by hand. Hooks' panel opens as a drawer with the picked layout to edit.
      await page.getByTestId('g-manual').click();
      await inDrawer(page, 'hooks');
      await expect(page.getByTestId('hooks-picked-name')).toHaveText('Hook and anti-swing foot');
      await editHooks(a);
      await relaid(page);
      // Close leads back to the pictures; Looks good! takes the edited layout to the download card.
      await page.getByTestId('g-drawer-close').click();
      await expect(page.getByTestId('g-alts')).toBeVisible();
      await page.getByTestId('g-hooks-good').click();
      await built(page);
      return;
    }
    case 'slots':
      // The new board took Hooks' answer and every one after it (owner decision 17): a slot board has one layout, picked
      // and built by skadify (the pick is a layout kind, which a change of board keeps, change 9), and Looks good! leads
      // on to the download card; Fit and Print are skadify's.
      await expect(page.getByTestId('g-hooks-good')).toBeEnabled({ timeout: 30_000 });
      await expect(help).toHaveText('Slots on a backing plate.');
      await page.getByTestId('g-hooks-good').click();
      await built(page);
      return;
    default:
      throw new Error(`hooks: no pass on visit ${a.visit}`);
  }
}
