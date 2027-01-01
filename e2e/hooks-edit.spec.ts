// Hooks, hand editing (B3b; owner decision 4; combined spec §7b; fable-review changes 4, 8 and 10), on the desktop and
// the phone project: add by a tap on a hole, move, remove, and undo each; Remove all as one undo step; a hook over a
// hollow turns red, holds the primary and the fix clears it; the summary rows follow the hooks; the same journey from
// the list with the keyboard alone; slot boards' words; a hand-placed piece survives a re-layout on the same side. At `/`
// the hooks placed by hand are Hooks' panel, opened as a drawer from the hooks card (on a phone, a sheet over the lower
// part of the view); its primary answers Hooks, and skadify answers Fit and Print, so it leads to the download card.
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { LAYOUT_NAME } from '../src/app/copy/hooks.ts';
import { binaryStl, binOnPlate, box, meshOf } from '../test/fixtures/gen.ts';
import { answerUse, built, cardReady, dropTo, inDrawer, looksGood, openFit, openGuided, openHandPlacement, pickBoardCard, relaid, shot, viewerReady } from './helpers.ts';

const LANDING = 'B3b';
const HOLLOW = 'This hook is over a hollow in the back, so it would not be attached.';

/** A 160 × 20 × 120 slab with a 40 × 40 window through it at the centre: holes over the window are over a hollow. */
const windowSlab = () => meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([160, 20, 120], true)).subtract(keep(Manifold.cube([40, 40, 40], true)))));

const phone = (info: TestInfo): boolean => info.project.name === 'phone';
const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const rows = (page: Page): Locator => page.locator('[data-testid^="hook-row-"]');
const marks = (page: Page, kind: 'free' | 'hook'): Locator => page.locator(`[data-testid="hole-mark"][data-kind="${kind}"]:not([hidden])`);
const markAt = (page: Page, site: string): Locator => page.locator(`[data-testid="hole-mark"][data-site="${site}"]`);
const rowAt = (page: Page, site: string): Locator => page.locator(`[data-testid^="hook-row-"][data-site="${site}"]`);
const sitesOf = (page: Page): Promise<string[]> => rows(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-site') ?? '').sort());

/** The sites of the empty holes, nearest the middle of the part first: away from its edges. */
async function freeByCentre(page: Page): Promise<string[]> {
  const found = await page.locator('[data-testid="hole-mark"]:not([hidden])').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { site: el.getAttribute('data-site') ?? '', free: el.getAttribute('data-kind') === 'free', x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
  // The middle of the marks is the middle of the part's back (the phone's view aims below it, clear of the legend).
  const xs = found.map((m) => m.x);
  const ys = found.map((m) => m.y);
  const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const d = (m: { x: number; y: number }): number => Math.hypot(m.x - cx, m.y - cy);
  return found.filter((m) => m.free).sort((a, b) => d(a) - d(b)).map((m) => m.site);
}

/** A click (a tap on the phone project) on the canvas at the centre of a hole's mark: marks let the pointer through. */
async function tapMark(page: Page, info: TestInfo, mark: Locator): Promise<void> {
  await expect(mark).toBeVisible();
  // On the phone the list lies under the view: after a button in it, the user scrolls back up to the view.
  await mark.scrollIntoViewIfNeeded();
  const box = await mark.boundingBox();
  if (!box) throw new Error('the mark has no box');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (phone(info)) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** The edit's check has answered and, unless a hook is red or none is left, its build is done. */
async function settled(page: Page, blocked = false): Promise<void> {
  const edit = page.getByTestId('hooks-edit');
  await expect(edit).toHaveAttribute('data-checked', '1', { timeout: 30_000 });
  await expect(edit).toHaveAttribute('data-blocked', blocked ? '1' : '0');
  if (blocked) await expect(page.getByTestId('hooks-primary')).toBeDisabled();
  else await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
}

/**
 * Drops `bytes` at `/` on Skadis (or `system`), confirms the seat, answers Use "Not sure" (Skadis), and opens the hooks
 * placed by hand: on Skadis from the other arrangements' card, with the picture of kind `kind` picked first; on a slot
 * board straight from the hooks card's decline (`kind` null: the layout skadify picked).
 */
async function toEdit(page: Page, kind: string | null, name = 'binOnPlate.stl', bytes?: Uint8Array, system?: 'multiboard' | 'opengrid'): Promise<void> {
  // The screenshots' size from the start (helpers' `shot` sets it on the desktop project): a resize at the shot would
  // catch the view between its clear and its next frame.
  if (process.env.SHOTS && (page.viewportSize()?.width ?? 0) > 600) await page.setViewportSize({ width: 1280, height: 800 });
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page, system ?? 'skadis');
  await dropTo(page, { name, bytes: bytes ?? binaryStl(await binOnPlate()) });
  await looksGood(page);
  if (!system) await answerUse(page, 'unsure');
  if (kind === null) await openHandPlacement(page);
  else {
    await cardReady(page, 'g-hooks-good');
    await page.getByTestId('g-hooks-no').click();
    const alt = page.getByTestId('g-alts').locator('.g-alt').filter({ has: page.locator('.g-alt-name').getByText(LAYOUT_NAME[kind] ?? kind, { exact: true }) });
    await alt.click();
    await expect(alt).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
    await page.getByTestId('g-manual').click();
    await inDrawer(page, 'hooks');
  }
  await expect(page.getByTestId('hooks-edit')).toBeVisible();
  await expect(page.getByTestId('hole-layer')).toBeVisible();
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
}

test('Skadis: add by a tap on a hole, move and remove a hook, and undo each @phone', async ({ page }, info) => {
  await toEdit(page, 'balanced');
  const verb = phone(info) ? 'Tap' : 'Click';
  await expect(page.getByTestId('edit-hint')).toHaveText(`${verb} an empty hole to add a hook. ${verb} a hook to move or remove it.`);
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top and bottom hooks');
  await expect(page.getByTestId('hooks-picked-mark')).toHaveText('You chose');
  // The view: the back of the part faces the user, straight on; the Back view / Front view buttons give way to the holes.
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-camera-side', 'behind');
  await expect(page.getByTestId('view-side')).toHaveCount(0);
  // Both B3a buttons stay.
  await expect(page.getByTestId('compare-again')).toBeVisible();
  await expect(page.getByTestId('hooks-primary')).toHaveText('These hooks are right');
  const before = await sitesOf(page);
  expect(before.length).toBeGreaterThanOrEqual(3);
  await expect(marks(page, 'hook')).toHaveCount(before.length);
  // Every entry names its place: row 1 is the top row.
  await expect(page.getByTestId('hook-name-1')).toHaveText(/^Hook 1: row 1 \(top\), hole \d+$/);
  // Nothing to undo yet: the button is there, and does nothing.
  await expect(page.getByTestId('edit-undo')).toHaveAttribute('aria-disabled', 'true');
  await shot(page, info, LANDING, 'edit-after-pick');

  // Add: a tap on an empty hole acts at once.
  const [added = '', moved = ''] = await freeByCentre(page);
  if (!phone(info)) {
    // The pointer over an empty hole says what a click does.
    const box = await markAt(page, added).boundingBox();
    if (!box) throw new Error('no box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.hole-tip')).toHaveText('Click: add a hook here');
    await expect(markAt(page, added)).toHaveAttribute('data-hover', '1');
  }
  await tapMark(page, info, markAt(page, added));
  await expect(rows(page)).toHaveCount(before.length + 1);
  await expect(markAt(page, added)).toHaveAttribute('data-kind', 'hook');
  await expect(rowAt(page, added)).toHaveAttribute('data-user', '1');
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top and bottom hooks, edited');
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: add hook');
  await settled(page);
  // The connectors drawn are the edit's, and the board's used holes follow it.
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-connector-placement', /\+edit\d+$/);
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-board-used', String(before.length + 1));
  // Undo, then redo.
  await page.getByTestId('edit-undo').click();
  expect(await sitesOf(page)).toEqual(before);
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top and bottom hooks');
  await expect(page.getByTestId('edit-redo')).toHaveText('Redo: add hook');
  await page.getByTestId('edit-redo').click();
  await expect(rowAt(page, added)).toHaveCount(1);
  await settled(page);

  // Select: a tap on a hook; its entry is marked and offers Move and Remove this hook.
  await tapMark(page, info, markAt(page, added));
  await expect(markAt(page, added)).toHaveAttribute('data-selected', '1');
  const row = rowAt(page, added);
  await expect(row).toHaveAttribute('data-selected', '1');
  await expect(row.locator('[data-testid^="hook-move-"]')).toHaveText('Move');
  await expect(row.locator('[data-testid^="hook-remove-"]')).toHaveText('Remove this hook');
  await shot(page, info, LANDING, 'hook-selected');
  // Move: then a tap on an empty hole.
  await row.locator('[data-testid^="hook-move-"]').click();
  await expect(page.getByTestId('hole-layer')).toHaveAttribute('data-moving', '1');
  expect(moved).not.toBe('');
  await tapMark(page, info, markAt(page, moved));
  await expect(rowAt(page, moved)).toHaveCount(1);
  await expect(rowAt(page, added)).toHaveCount(0);
  await expect(markAt(page, added)).toHaveAttribute('data-kind', 'free');
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: move hook');
  await settled(page);
  await page.getByTestId('edit-undo').click();
  await expect(rowAt(page, added)).toHaveCount(1);
  await expect(rowAt(page, moved)).toHaveCount(0);
  await settled(page);

  // Remove: the selected hook's own button.
  await tapMark(page, info, markAt(page, added));
  await rowAt(page, added).locator('[data-testid^="hook-remove-"]').click();
  await expect(rowAt(page, added)).toHaveCount(0);
  expect(await sitesOf(page)).toEqual(before);
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: remove hook');
  await page.getByTestId('edit-undo').click();
  await expect(rowAt(page, added)).toHaveCount(1);
  await settled(page);
  expect(await sitesOf(page)).toEqual([...before, added].sort());
  expect(await sideways(page)).toBeLessThanOrEqual(0);

  // The primary answers the step for the edited layout, and the flow moves on: skadify answers Fit and Print, so the
  // download card, its part built.
  await page.getByTestId('hooks-primary').click();
  await built(page);
  await expect(page.getByTestId('hole-layer')).toBeHidden();
});

// Owner, 2026-12-18 (TODO GF2): the mouse over a hook's row in the list, or the keyboard in it, lights that hook in the view.
test('pointing at a row of the list lights its hook in the view: the mouse over it, or the keyboard in it', async ({ page }) => {
  await toEdit(page, 'balanced');
  await settled(page);
  const rows = page.locator('[data-testid^="hook-row-"]');
  expect(await rows.count()).toBeGreaterThan(1);
  const lit = page.locator('[data-testid="hole-mark"][data-pointed="1"]');
  // The mouse rests where the link that opened the drawer was, which may be over a row of the list (it depends on
  // the height of the picked summary above the list): away from the list first.
  await page.getByTestId('question-hooks').hover();
  await expect(lit).toHaveCount(0);
  const siteOf = async (k: number): Promise<string> => (await rows.nth(k).getAttribute('data-site')) ?? '';
  // The mouse over the first row: its hook, and only it, is lit; over the second, the second.
  await rows.nth(0).hover();
  await expect(lit).toHaveCount(1);
  await expect(lit).toHaveAttribute('data-site', await siteOf(0));
  await expect(lit).toHaveAttribute('data-kind', 'hook');
  await rows.nth(1).hover();
  await expect(lit).toHaveAttribute('data-site', await siteOf(1));
  // Away from the list: nothing is lit.
  await page.getByTestId('question-hooks').hover();
  await expect(lit).toHaveCount(0);
  // The keyboard in a row (Tab to its Move button) lights its hook.
  await page.getByTestId('question-hooks').focus();
  await tabTo(page, page.getByTestId('hook-move-2'));
  await expect(lit).toHaveAttribute('data-site', await siteOf(1));
  // The mouse over another row lights that one; the mouse away again, the keyboard's row is lit again.
  await rows.nth(0).hover();
  await expect(lit).toHaveAttribute('data-site', await siteOf(0));
  await page.getByTestId('question-hooks').hover();
  await expect(lit).toHaveAttribute('data-site', await siteOf(1));
  // The keyboard out of the list: nothing.
  await page.getByTestId('question-hooks').focus();
  await expect(lit).toHaveCount(0);
  // Pointing changes nothing else: no hook selected, no undo step.
  await expect(page.locator('[data-testid="hole-mark"][data-selected="1"]')).toHaveCount(0);
  await expect(page.getByTestId('edit-undo')).toHaveAttribute('aria-disabled', 'true');
  // A click ends the keyboard's pointing, also on the button the keyboard had focused: with the mouse away, nothing
  // is lit (a tap is the same).
  await tabTo(page, page.getByTestId('hook-move-2'));
  await expect(lit).toHaveAttribute('data-site', await siteOf(1));
  await page.getByTestId('hook-move-2').click();
  await page.getByTestId('question-hooks').hover();
  await expect(lit).toHaveCount(0);
});

// TODO GF2's other half: the mouse over a hook in the view lights its row in the list.
test('the mouse over a hook in the view lights its row in the list; away, none', async ({ page }) => {
  await toEdit(page, 'balanced');
  await settled(page);
  const lit = page.locator('[data-testid^="hook-row-"][data-lit="1"]');
  await expect(lit).toHaveCount(0);
  const marks = page.locator('[data-testid="hole-mark"][data-kind="hook"]');
  for (const k of [0, 1]) {
    const mark = marks.nth(k);
    const box = (await mark.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(lit).toHaveCount(1);
    await expect(lit).toHaveAttribute('data-site', (await mark.getAttribute('data-site')) ?? '');
  }
  // An empty hole lights no row; off the view, none.
  const free = page.locator('[data-testid="hole-mark"][data-kind="free"]').first();
  const box = (await free.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(lit).toHaveCount(0);
  await page.getByTestId('question-hooks').hover();
  await expect(lit).toHaveCount(0);
  // The keyboard in a row and the mouse on another hook, then an edit that redraws the marks (Move selects): the
  // keyboard's hook keeps its ring.
  const rows = page.locator('[data-testid^="hook-row-"]');
  await page.getByTestId('question-hooks').focus();
  await tabTo(page, page.getByTestId('hook-move-2'));
  const ringed = page.locator('[data-testid="hole-mark"][data-pointed="1"]');
  await expect(ringed).toHaveAttribute('data-site', (await rows.nth(1).getAttribute('data-site')) ?? '');
  const first = (await marks.nth(0).boundingBox())!;
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await expect(lit).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="hole-mark"][data-selected="1"]')).toHaveCount(1);
  // Move keeps the focus in its row (the menu of holes opens below the list), so the keyboard still points at it.
  expect(await rows.nth(1).evaluate((row) => row.contains(document.activeElement))).toBe(true);
  await expect(ringed).toHaveAttribute('data-site', (await rows.nth(1).getAttribute('data-site')) ?? '');
});

test('Remove all is one undo step; with no hooks the primary waits and the step says why @phone', async ({ page }, info) => {
  await toEdit(page, 'balanced');
  const before = await sitesOf(page);
  await expect(page.getByTestId('remove-all')).toHaveText('Remove all added hooks');
  await page.getByTestId('remove-all').click();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByTestId('edit-issue')).toHaveText('The part cannot hang with no hooks. Add at least one.');
  // Said once: the summary's "Fits your part?" row says No, and the sentence is the status line's alone.
  await expect(page.getByTestId('hooks-picked-facts').locator('dd[data-fact="fits"]')).toHaveText('No');
  await expect(page.getByTestId('placement-step').getByText('The part cannot hang with no hooks. Add at least one.')).toHaveCount(1);
  await settled(page, true);
  await expect(page.getByTestId('hooks-primary')).toHaveText('These hooks are right');
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-connector-triangles', '0');
  await expect(marks(page, 'hook')).toHaveCount(0);
  await shot(page, info, LANDING, 'no-hooks-left');
  // One step back brings every hook back.
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: remove all added hooks');
  await page.getByTestId('edit-undo').click();
  expect(await sitesOf(page)).toEqual(before);
  await expect(page.getByTestId('edit-issue')).toHaveCount(0);
  await expect(page.getByTestId('edit-undo')).toHaveAttribute('aria-disabled', 'true');
  await settled(page);
});

test('a hook over a hollow turns red, holds the primary and the download; the nearest-hole fix clears it @phone', async ({ page }, info) => {
  await toEdit(page, 'top', 'windowSlab.stl', binaryStl(await windowSlab()));
  const before = await sitesOf(page);
  // The empty hole nearest the middle of the view lies over the window.
  const [hollow = ''] = await freeByCentre(page);
  await tapMark(page, info, markAt(page, hollow));
  const row = rowAt(page, hollow);
  await expect(row).toHaveAttribute('data-status', 'hollow', { timeout: 30_000 });
  await settled(page, true);
  // Hatched red in the view, with its reason attached to it in the list, and both fixes.
  await expect(markAt(page, hollow)).toHaveAttribute('data-state', 'red');
  const n = ((await row.getAttribute('data-testid')) ?? '').replace('hook-row-', '');
  await expect(page.getByTestId(`hook-problem-${n}`).locator('p')).toHaveText(HOLLOW);
  await expect(page.getByTestId(`hook-fix-${n}`)).toHaveText('Move it to the nearest good hole');
  await expect(page.getByTestId(`hook-fix-remove-${n}`)).toHaveText('Remove this hook');
  await expect(page.locator('[data-testid="hole-mark"][data-nearest="1"]')).toHaveCount(1);
  // The primary is disabled and says what to do; the summary and the step list say it too.
  await expect(page.getByTestId('hooks-primary')).toBeDisabled();
  await expect(page.getByTestId('hooks-primary')).toHaveText('Fix the red hook first');
  await expect(page.getByTestId('hooks-picked-facts').locator('dd[data-fact="fits"]')).toContainText('No');
  await shot(page, info, LANDING, 'red-hook');
  // Nothing goes on to the download for it: closed, the drawer gives way to the arrangements' card, whose Looks good!
  // waits too; its link opens the hooks placed by hand again, the red hook as it was.
  await page.getByTestId('g-drawer-close').click();
  await expect(page.getByTestId('g-hooks-good')).toBeDisabled();
  // Back to the hooks card: its help says why Looks good! waits, and minimized it keeps that line with its title while
  // the key folds away (owner decision 74).
  await page.getByTestId('g-back').click();
  const hooksCard = page.getByTestId('g-hooks');
  const why = hooksCard.locator('.g-help');
  await expect(page.getByTestId('g-hooks-good')).toBeDisabled();
  await expect(why).toHaveText(HOLLOW);
  await hooksCard.getByTestId('g-min').click();
  await expect(why).toHaveText(HOLLOW);
  await expect(why).toBeVisible();
  await expect(hooksCard.locator('.g-key')).toBeHidden();
  await hooksCard.getByTestId('g-min').click();
  await page.getByTestId('g-hooks-no').click();
  await expect(page.getByTestId('g-alts')).toBeVisible();
  await page.getByTestId('g-manual').click();
  await inDrawer(page, 'hooks');
  await expect(row).toHaveAttribute('data-status', 'hollow');
  // The one-click fix: the hook moves to the dashed hole and is fine there.
  const nearest = (await page.locator('[data-testid="hole-mark"][data-nearest="1"]').getAttribute('data-site')) ?? '';
  await page.getByTestId(`hook-fix-${n}`).click();
  await expect(rowAt(page, nearest)).toHaveAttribute('data-status', 'ok', { timeout: 30_000 });
  await expect(rowAt(page, hollow)).toHaveCount(0);
  await settled(page);
  await expect(page.getByTestId('hooks-primary')).toHaveText('These hooks are right');
  await expect(page.locator('[data-testid="hole-mark"][data-state="red"]')).toHaveCount(0);
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: move hook');
  // Which hole it went to was skadify's choice: the status line names it (owner decision 20).
  const fixed = ((await rowAt(page, nearest).locator('.hook-name').textContent()) ?? '');
  await expect(page.getByTestId('edit-notice')).toHaveText(`Moved to the nearest good hole. It is now ${fixed}.`);
  // Back to red by Undo (the line goes with it), then the other fix: Remove this hook.
  await page.getByTestId('edit-undo').click();
  await expect(page.getByTestId('edit-notice')).toBeHidden();
  await expect(rowAt(page, hollow)).toHaveAttribute('data-status', 'hollow', { timeout: 30_000 });
  await settled(page, true);
  const again = ((await rowAt(page, hollow).getAttribute('data-testid')) ?? '').replace('hook-row-', '');
  await page.getByTestId(`hook-fix-remove-${again}`).click();
  await settled(page);
  expect(await sitesOf(page)).toEqual(before);
  // Built again: the primary leads on to the download card, its part built.
  await page.getByTestId('hooks-primary').click();
  await built(page);
});

test('the summary rows follow the hooks: without the lower hooks it can swing @phone', async ({ page }) => {
  await toEdit(page, 'balanced');
  const swings = page.getByTestId('hooks-picked-facts').locator('dd[data-fact="swings"]');
  await expect(swings).toHaveText('Steady');
  // The lower hooks are the entries not in row 1.
  for (;;) {
    const lower = page.locator('[data-testid^="hook-name-"]').filter({ hasNotText: 'row 1 (top)' });
    if ((await lower.count()) === 0) break;
    const n = ((await lower.first().getAttribute('data-testid')) ?? '').replace('hook-name-', '');
    const count = await rows(page).count();
    await page.getByTestId(`hook-remove-${n}`).click();
    await expect(rows(page)).toHaveCount(count - 1);
  }
  await settled(page);
  await expect(swings).toHaveText((await rows(page).count()) === 1 ? 'Swings: one hook' : 'Can swing');
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top and bottom hooks, edited');
  // The filament follows too: fewer hooks, and a value once the edit is built.
  await expect(page.getByTestId('hooks-picked-facts').locator('dd[data-fact="filament"]')).toContainText(/(about \d+|under 1) g/);
});

/** Presses Tab until `target` has the focus: the keyboard's own way to it. */
async function tabTo(page: Page, target: Locator, back = false): Promise<void> {
  for (let k = 0; k < 80; k++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
  }
  throw new Error('the keyboard never reached the target');
}

test('the same journey from the list with the keyboard alone: add, move, remove, undo, fix @phone', async ({ page }, info) => {
  await toEdit(page, 'top', 'windowSlab.stl', binaryStl(await windowSlab()));
  const before = await sitesOf(page);
  // From the question, as the frame leaves the focus after a step change.
  await page.getByTestId('question-hooks').focus();
  // Add: the menu of empty holes, then its button.
  const addAt = page.getByTestId('add-at');
  await tabTo(page, addAt);
  await page.keyboard.press('ArrowDown');
  const added = await addAt.inputValue();
  await expect(addAt.locator('option:checked')).toHaveText(/^row \d+( \(top\))?, hole \d+$/);
  await tabTo(page, page.getByTestId('add-here'));
  await page.keyboard.press('Enter');
  await expect(rowAt(page, added)).toHaveCount(1);
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: add hook');
  await shot(page, info, LANDING, 'list-keyboard-focus');
  // Move it: its Move button opens the menu of empty holes; Move here sends it.
  const n = ((await rowAt(page, added).getAttribute('data-testid')) ?? '').replace('hook-row-', '');
  await tabTo(page, page.getByTestId(`hook-move-${n}`), true);
  await expect(page.getByTestId(`hook-move-${n}`)).toHaveAccessibleName(`Move hook ${n}`);
  await page.keyboard.press('Enter');
  const moveTo = page.getByTestId('move-to');
  await tabTo(page, moveTo);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const moved = await moveTo.inputValue();
  await tabTo(page, page.getByTestId('move-here'));
  await page.keyboard.press('Enter');
  await expect(rowAt(page, moved)).toHaveCount(1);
  await expect(rowAt(page, added)).toHaveCount(0);
  // The button went with the menu: the focus is on the list, not lost to the page.
  await expect(page.getByTestId('hook-list')).toBeFocused();
  // Undo the move, by keyboard.
  await tabTo(page, page.getByTestId('edit-undo'), true);
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: move hook');
  await page.keyboard.press('Enter');
  await expect(rowAt(page, added)).toHaveCount(1);
  // The Undo button keeps the focus.
  await expect(page.getByTestId('edit-undo')).toBeFocused();
  // Remove it.
  const m = ((await rowAt(page, added).getAttribute('data-testid')) ?? '').replace('hook-row-', '');
  await tabTo(page, page.getByTestId(`hook-remove-${m}`));
  await expect(page.getByTestId(`hook-remove-${m}`)).toHaveAccessibleName(`Remove hook ${m}`);
  await page.keyboard.press('Enter');
  await expect(rowAt(page, added)).toHaveCount(0);
  await expect(page.getByTestId('hook-list')).toBeFocused();
  expect(await sitesOf(page)).toEqual(before);
  await settled(page);
  // Remove all, and undo it.
  await tabTo(page, page.getByTestId('remove-all'));
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(0);
  await tabTo(page, page.getByTestId('edit-undo'), true);
  await page.keyboard.press('Enter');
  expect(await sitesOf(page)).toEqual(before);
  // A hook over the hollow, from the list: every empty hole is tried until one is red; its fix is a button too.
  const options = await addAt.locator('option').evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value));
  let red = '';
  for (const value of options) {
    await addAt.selectOption(value);
    await page.getByTestId('add-here').click();
    await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-checked', '1', { timeout: 30_000 });
    if ((await rowAt(page, value).getAttribute('data-status')) === 'hollow') {
      red = value;
      break;
    }
    await page.getByTestId('edit-undo').click();
    await expect(rowAt(page, value)).toHaveCount(0);
  }
  expect(red, 'a hole over the window').not.toBe('');
  const r = ((await rowAt(page, red).getAttribute('data-testid')) ?? '').replace('hook-row-', '');
  await expect(page.getByTestId(`hook-problem-${r}`).locator('p')).toHaveText(HOLLOW);
  await tabTo(page, page.getByTestId(`hook-fix-${r}`));
  await page.keyboard.press('Enter');
  await settled(page);
  await expect(page.locator('[data-testid^="hook-row-"][data-status="hollow"]')).toHaveCount(0);
  await expect(page.getByTestId('hook-list')).toBeFocused();
  // The primary by keyboard: the flow moves on to the download card (skadify answers Fit and Print).
  await tabTo(page, page.getByTestId('hooks-primary'));
  await page.keyboard.press('Enter');
  await built(page);
});

test('the phone view of the holes: every hole and hook target is at least 44 px, and nothing scrolls sideways @phone', async ({ page }, info) => {
  test.skip(!phone(info), 'the phone project');
  await toEdit(page, 'balanced');
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-camera-side', 'behind');
  // Skadis holes are 20 mm apart on the diagonal: where the part fitted to the view would put them nearer than 44 px,
  // the view stands nearer (`data-edit-zoomed`; the part's foot then reaches past the view, and the list has every
  // hole). At `/` the view above the sheet is tall enough for this part as fitted, so whether it zooms is the view's to
  // say: the targets' sizes and spacing below are what must hold.
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-edit-zoomed', /^[01]$/);
  const all = page.locator('[data-testid="hole-mark"]:not([hidden])');
  const boxes = await all.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
    }),
  );
  expect(boxes.length).toBeGreaterThanOrEqual(8);
  for (const b of boxes) {
    expect(Math.round(b.w)).toBeGreaterThanOrEqual(44);
    expect(Math.round(b.h)).toBeGreaterThanOrEqual(44);
  }
  // Zoomed to the part plus one hole: on this part no two targets' centres are nearer than 44 px, so each hole has its
  // full target to itself.
  let nearest = Infinity;
  for (const a of boxes) for (const b of boxes) if (a !== b) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.y - b.y));
  expect(nearest).toBeGreaterThanOrEqual(44);
  // Every mark lies inside the view (at `/` the whole screen under the header; guided.spec.ts checks they are drawn above
  // the sheet).
  const stage = await page.getByTestId('stage').boundingBox();
  if (!stage) throw new Error('no stage');
  for (const b of boxes) {
    expect(b.x).toBeGreaterThanOrEqual(stage.x);
    expect(b.x).toBeLessThanOrEqual(stage.x + stage.width);
    expect(b.y).toBeGreaterThanOrEqual(stage.y);
    expect(b.y).toBeLessThanOrEqual(stage.y + stage.height);
  }
  // The list's buttons and menus are targets too.
  for (const control of await page.locator('.hooks-edit button, .hooks-edit select').all()) {
    const box = await control.boundingBox();
    if (!box) continue;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await shot(page, info, LANDING, 'phone-zoomed');
  // A tap between two holes goes to the nearer one.
  const free = page.locator('[data-testid="hole-mark"][data-kind="free"]:not([hidden])').first();
  const site = (await free.getAttribute('data-site')) ?? '';
  const box = await free.boundingBox();
  if (!box) throw new Error('no box');
  await page.touchscreen.tap(box.x + box.width / 2 + 15, box.y + box.height / 2 - 15);
  await expect(rowAt(page, site)).toHaveCount(1);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('Compare the options again and another pick: the earlier layout’s edits do not come back by Undo @phone', async ({ page }, info) => {
  await toEdit(page, 'balanced');
  const balanced = await sitesOf(page);
  const [added = ''] = await freeByCentre(page);
  await tapMark(page, info, markAt(page, added));
  await expect(rowAt(page, added)).toHaveCount(1);
  await settled(page);
  await page.getByTestId('compare-again').click();
  await expect(page.getByTestId('compare')).toBeVisible();
  await expect(page.getByTestId('hole-layer')).toBeHidden();
  const top = page.locator('[data-testid^="compare-col-"][data-kind="top"]');
  await page.getByTestId(`compare-pick-${((await top.getAttribute('data-testid')) ?? '').replace('compare-col-', '')}`).click();
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top hooks only');
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-edited', '0');
  await expect(page.getByTestId('edit-undo')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo');
  await expect(page.getByTestId('edit-redo')).toHaveCount(0);
  const topSites = await sitesOf(page);
  // The button does nothing: the new layout stays the engine's.
  await page.getByTestId('edit-undo').click({ force: true });
  expect(await sitesOf(page)).toEqual(topSites);
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-edited', '0');
  // Back on the first layout it is the engine's again, with nothing to undo or redo.
  await page.getByTestId('compare-again').click();
  const col = page.locator('[data-testid^="compare-col-"][data-kind="balanced"]');
  await page.getByTestId(`compare-pick-${((await col.getAttribute('data-testid')) ?? '').replace('compare-col-', '')}`).click();
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top and bottom hooks');
  expect(await sitesOf(page)).toEqual(balanced);
  await expect(page.getByTestId('edit-undo')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('edit-redo')).toHaveCount(0);
});

test('Multiboard: the same screen with slots and a backing plate, never a hook; a hand-placed slot stays through a re-layout @phone', async ({ page }, info) => {
  await toEdit(page, null, 'binOnPlate.stl', undefined, 'multiboard');
  const verb = phone(info) ? 'Tap' : 'Click';
  await expect(page.getByTestId('question-hooks')).toHaveText('How should it hold on?');
  await expect(page.getByTestId('edit-hint')).toHaveText(`${verb} an empty hole to add a slot. ${verb} a slot to move or remove it.`);
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Slots on a backing plate');
  await expect(page.getByTestId('hooks-primary')).toHaveText('These slots are right');
  await expect(page.getByTestId('remove-all')).toHaveText('Remove all added slots');
  await expect(page.getByTestId('hook-name-1')).toHaveText(/^Slot 1: row \d+( \(top\))?, hole \d+$/);
  await expect(page.getByTestId('placement-step')).not.toContainText(/hook/i);
  await shot(page, info, LANDING, 'multiboard-slots');
  const before = await sitesOf(page);
  const taken = (await page.getByTestId('hook-name-1').textContent()) ?? '';
  const row = /row \d+( \(top\))?/.exec(taken)?.[0] ?? '';
  // A slot in another row: the plate holds one row, so it is red, in the board's own words. (A hole at the part's
  // edge is red for the edge first: the holes of the other rows are tried until one is on the part.)
  const addAt = page.getByTestId('add-at');
  const options = await addAt.locator('option').evaluateAll((els) => els.map((el) => ({ value: (el as HTMLOptionElement).value, text: el.textContent ?? '' })));
  /** Adds a slot at each of `holes` in turn, undoing it again, until one has `status`; its site, or '' when none has. */
  const firstWith = async (holes: typeof options, status: string, keep: boolean): Promise<string> => {
    for (const o of holes) {
      await addAt.selectOption(o.value);
      await page.getByTestId('add-here').click();
      await expect(rowAt(page, o.value)).toHaveCount(1);
      await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-checked', '1', { timeout: 30_000 });
      const found = (await rowAt(page, o.value).getAttribute('data-status')) === status;
      if (found && keep) return o.value;
      if (found) await settled(page, status !== 'ok');
      if (found) return o.value;
      await page.getByTestId('edit-undo').click();
      await expect(rowAt(page, o.value)).toHaveCount(0);
    }
    return '';
  };
  const other = await firstWith(options.filter((o) => !o.text.startsWith(`${row},`)), 'off-row', true);
  expect(other, 'an empty hole in another row, on the part').not.toBe('');
  await settled(page, true);
  await expect(rowAt(page, other).locator('.hook-problem p')).toHaveText('This slot is not in the same row as the others. All slots share one row.');
  await expect(markAt(page, other)).toHaveAttribute('data-state', 'red');
  await expect(page.getByTestId('hooks-primary')).toHaveText('Fix the red slot first');
  await expect(page.getByTestId('placement-step')).not.toContainText(/hook/i);
  await expect(page.getByTestId('edit-undo')).toHaveText('Undo: add slot');
  await page.getByTestId('edit-undo').click();
  expect(await sitesOf(page)).toEqual(before);
  await settled(page);
  // A slot placed by hand in the plate's own row is the user's.
  const mine = await firstWith(options.filter((o) => o.text.startsWith(`${row},`)), 'ok', true);
  test.skip(mine === '', 'no good empty hole in the plate’s row on this part');
  await expect(rowAt(page, mine)).toHaveAttribute('data-user', '1');
  await settled(page);
  await page.getByTestId('hooks-primary').click();
  await built(page);
  // A change of the fit (Fit's own word, in its drawer from the download card) finds the layouts again on the same
  // side: the slot is still where the user put it, it is checked again at the new fit, and Hooks' answer stands (the
  // hooks are the ones the user confirmed): Fit's Done leads back to the download card, built.
  await openFit(page);
  await page.getByTestId('fit-words').getByText('Loose', { exact: true }).click();
  await expect(page.getByTestId('fit-word-loose')).toBeChecked();
  await relaid(page);
  await inDrawer(page, 'fit');
  await page.getByTestId('fit-primary').click();
  await built(page);
  // The hooks card again (the download card's Back), and the slots placed by hand from it.
  await page.getByTestId('g-back').click();
  await openHandPlacement(page);
  await expect(page.getByTestId('hooks-edit')).toBeVisible({ timeout: 30_000 });
  await expect(rowAt(page, mine)).toHaveAttribute('data-user', '1');
  expect(await sitesOf(page)).toEqual([...before, mine].sort());
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Slots on a backing plate, edited');
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-checked', '1', { timeout: 30_000 });
  await expect(page.getByTestId('hooks-edit')).toHaveAttribute('data-blocked', '0');
  // Nothing skadify did to the slots: the status line is empty.
  await expect(page.getByTestId('edit-notice')).toBeHidden();
  // Built: the primary leads on to the download card, its part built.
  await page.getByTestId('hooks-primary').click();
  await built(page);
});

// Beta's `apart` (DESIGN §7.1): a hand-edited layout is judged as it stands, and the two places that carry the pill of
// the layout in use agree: the drawer's summary and the hooks card. The other arrangements' card carries no tag. Held on
// a 200 × 160 box, whose "Top hooks only" has its outer hooks 160 mm apart: beyond the 80 mm that was printed.

/** The box dropped, "It holds something light" answered (Top hooks only), and the hooks placed by hand opened from the other arrangements' card. */
async function wideTopByHand(page: Page): Promise<{ alts: Locator; pressed: Locator }> {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'wide.stl', bytes: binaryStl(await box(200, 20, 160)) });
  await looksGood(page);
  await answerUse(page, 'light');
  await cardReady(page, 'g-hooks-good');
  // The hooks card of the layout as picked: the pill at the end of its help line.
  const help = page.getByTestId('g-hooks').locator('.g-help');
  await expect(help.getByTestId('beta-apart')).toHaveCount(1);
  expect(await help.evaluate((el) => el.textContent)).toBe('Top hooks only: quickest to hang and take off, but it can swing. Beta');
  await page.getByTestId('g-hooks-no').click();
  const alts = page.getByTestId('g-alts');
  const pressed = alts.locator('.g-alt[aria-pressed="true"]');
  await expect(pressed.locator('.g-alt-name')).toHaveText('Top hooks only');
  await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await page.getByTestId('g-manual').click();
  await inDrawer(page, 'hooks');
  const summary = page.getByTestId('hooks-picked');
  await expect(summary.getByTestId('beta-apart')).toHaveCount(1);
  expect(await summary.locator('h3.hooks-picked-name').evaluate((el) => el.textContent)).toBe('Top hooks only Beta · You chose');
  return { alts, pressed };
}

/** Its hooks removed from the list, one at a time, until one is left: how many were removed. */
async function cutToOne(page: Page): Promise<number> {
  const had = await rows(page).count();
  expect(had, 'more than one hook to start with').toBeGreaterThan(1);
  for (let left = had; left > 1; left--) {
    await rows(page).first().locator('[data-testid^="hook-remove-"]').click();
    await expect(rows(page)).toHaveCount(left - 1);
    await settled(page);
  }
  return had - 1;
}

test('Beta after a hand edit to within what was printed: the wide box’s "Top hooks only" cut to one hook loses the pill in the summary and on the hooks card', async ({ page }) => {
  const { alts, pressed } = await wideTopByHand(page);
  await cutToOne(page);
  const summary = page.getByTestId('hooks-picked');
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top hooks only, edited');
  await expect(summary.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(summary.locator('.g-beta')).toHaveCount(0);
  expect(await summary.locator('h3.hooks-picked-name').evaluate((el) => el.textContent)).toBe('Top hooks only, edited · You chose');
  // The drawer closed: the other arrangements' card, as it was, and the hooks card behind it without the pill.
  await page.getByTestId('g-drawer-close').click();
  await expect(alts).toBeVisible();
  await expect(pressed.locator('.g-alt-name')).toHaveText('Top hooks only');
  await expect(pressed).toHaveAccessibleName(/^Top hooks only\s*skadify’s pick$/);
  await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await page.getByTestId('g-back').click();
  const card = page.getByTestId('g-hooks');
  await expect(card).toBeVisible();
  await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(card.locator('.g-beta')).toHaveCount(0);
  await expect(card.locator('.g-help')).toHaveText('Top hooks only: quickest to hang and take off, but it can swing.');
});

test('Beta after a hand edit beyond what was printed: a hook added by hand 160 mm from the one left brings the pill to the summary and the hooks card', async ({ page }, info) => {
  const { alts, pressed } = await wideTopByHand(page);
  // Its hooks stand in one row, the outer two 4 holes of the row (160 mm) apart. All but the first are removed by hand.
  const col = (site: string): number => Number(site.split(',')[0]);
  const picked = (await sitesOf(page)).sort((a, b) => col(a) - col(b));
  const [left = '', far = ''] = [picked[0], picked.at(-1)];
  expect(picked.length, 'more than one hook to start with').toBeGreaterThan(1);
  expect([col(far) - col(left), far.split(',')[1]], 'the outer hooks are 160 mm apart in one row').toEqual([4, left.split(',')[1]]);
  for (const [k, site] of picked.slice(1).entries()) {
    await rowAt(page, site).locator('[data-testid^="hook-remove-"]').click();
    await expect(rows(page)).toHaveCount(picked.length - 1 - k);
    await settled(page);
  }
  expect(await sitesOf(page)).toEqual([left]);
  const summary = page.getByTestId('hooks-picked');
  await expect(summary.locator('[data-testid^="beta-"]')).toHaveCount(0);
  // A hook added by hand at the far hole: two hooks 160 mm apart, beyond the 80 mm across.
  await expect(markAt(page, far)).toHaveAttribute('data-kind', 'free');
  await tapMark(page, info, markAt(page, far));
  await expect(rows(page)).toHaveCount(2);
  await settled(page);
  // An edit, not the layout as picked: the name says so, and the pill stands after it.
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top hooks only, edited');
  await expect(summary.getByTestId('beta-apart')).toHaveCount(1);
  expect(await summary.locator('h3.hooks-picked-name').evaluate((el) => el.textContent)).toBe('Top hooks only, edited Beta · You chose');
  await expect(page.locator('[data-testid^="beta-line-"]')).toHaveCount(0);
  await page.getByTestId('g-drawer-close').click();
  await expect(alts).toBeVisible();
  await expect(pressed.locator('.g-alt-name')).toHaveText('Top hooks only');
  await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await page.getByTestId('g-back').click();
  const card = page.getByTestId('g-hooks');
  await expect(card).toBeVisible();
  await expect(card.locator('.g-help').getByTestId('beta-apart')).toHaveCount(1);
  await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(1);
  expect(await card.locator('.g-help').evaluate((el) => el.textContent)).toBe('Top hooks only: quickest to hang and take off, but it can swing. Beta');
});
