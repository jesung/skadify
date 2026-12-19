// Fit (B4; combined spec §8; fable-review changes 1 and 5), on the desktop and the phone project: three words, the
// untested state in words, Adjust, the lettered fit test and what its file holds, the fit saved per board with its day
// (app/settings.ts) and remembered after a reload, and the test with no model loaded at /fit-test/. At `/` Fit's panel
// is the drawer the download card opens ("Hooks too tight or loose"): skadify answered Fit itself on the way, so the
// panel's button that answers reads Done and leads back to the download card, and the fit test is its second button.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { REMEMBER_OFF, SETTINGS_KEY } from '../src/app/settings.ts';
import { binaryStl, binOnPlate } from '../test/fixtures/gen.ts';
import { storageProblems } from '../test/storageAudit.ts';
import { download, modelOf, objectNames } from './flowA/context.ts';
import { built, dropTo, inDrawer, openFit, openGuided, pickBoardCard, relaid, shot, toDownload, workspace } from './helpers.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Today as the fit lines write it (`17 Dec`) and as it is stored (`2026-12-17`), in the browser's own time. */
async function todayIn(page: Page): Promise<{ text: string; iso: string }> {
  const [y, m, d] = await page.evaluate(() => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth(), now.getDate()];
  });
  const pad = (n: number): string => String(n).padStart(2, '0');
  return { text: `${d} ${MONTHS[m ?? 0]}`, iso: `${y}-${pad((m ?? 0) + 1)}-${pad(d ?? 1)}` };
}

/** Everything this origin keeps in localStorage, and the settings parsed. */
async function stored(page: Page): Promise<{ raw: Record<string, string>; settings: Record<string, unknown> | null }> {
  const raw = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k) ?? ''])));
  const value = raw[SETTINGS_KEY];
  return { raw, settings: value === undefined ? null : (JSON.parse(value) as Record<string, unknown>) };
}

/** binOnPlate on the board picked (Skadis's card when the board card asks), on to the download card, and Fit's drawer. */
async function toFit(page: Page): Promise<void> {
  if (await page.getByTestId('g-board').isVisible()) await pickBoardCard(page);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await toDownload(page);
  await openFit(page);
}

/**
 * Another board from its picture, the strip's Board, and on to Fit's drawer: the board change asks Hooks again
 * (flow.ts), and skadify answers Fit on the way.
 */
async function toFitOn(page: Page, board: 'skadis' | 'multiboard'): Promise<void> {
  if ((await workspace(page).getAttribute('data-drawer')) !== null) await page.getByTestId('g-drawer-close').click();
  await page.getByTestId('g-step-board').click();
  await page.getByTestId(`g-board-${board}`).click();
  await toDownload(page);
  await openFit(page);
}

/** Picks one of the three words by its label (the radio itself is hidden under it). */
async function word(page: Page, label: 'Snug' | 'Normal' | 'Loose'): Promise<void> {
  await page.getByTestId('fit-words').getByText(label, { exact: true }).click();
  await expect(page.getByTestId(`fit-word-${label.toLowerCase()}`)).toBeChecked();
}

async function expectTargets(page: Page, phone: boolean, locators: Locator[]): Promise<void> {
  if (!phone) return;
  for (const l of locators) {
    const box = await l.boundingBox();
    expect(box, 'a target is laid out').not.toBeNull();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0), `a target of at least 44 px: ${await l.textContent()}`).toBeGreaterThanOrEqual(44);
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide, 'no sideways scroll').toBeLessThanOrEqual(0);
}

test('C on Skadis gives 4.5 mm, is saved per board with its day, and comes back Remembered; Multiboard is untested @phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  const phone = info.project.name === 'phone';
  await openGuided(page);
  await toFit(page);

  // First visit: Normal, chosen for you, and untested in words; the fit test's button opens it and answers nothing.
  await expect(page.getByTestId('question-fit')).toHaveText('How tight should the hooks be?');
  await expect(page.getByTestId('fit-value')).toHaveText('Normal · Chosen for you: the usual fit.');
  await expect(page.getByTestId('fit-untested')).toHaveText('Not tested on your board.');
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.6 mm wide for a 5 mm hole.');
  await expect(page.getByTestId('fit-test-open')).toHaveText('Print a fit test first');
  // The button that answers: at `/` it reads Done (skadify answered Fit on the way; the drawer leads back).
  await expect(page.getByTestId('fit-primary')).toHaveText('Done');
  // What a fit test is, in one sentence (owner's review, 2026-12-17: "Make it clear what it is"); no details here.
  await expect(page.getByTestId('panel-fit').getByTestId('fit-test-what')).toHaveText('A fit test is a few small test pieces. Print them once to find how tight hooks should be for your board and printer.');
  await expect(page.getByTestId('panel-fit')).not.toContainText(/The file holds|print on supports|notch/);
  await expectTargets(page, phone, [
    page.getByTestId('fit-words').getByText('Snug', { exact: true }),
    page.getByTestId('fit-primary'),
    page.getByTestId('fit-no-board'),
    page.getByTestId('fit-adjust-open'),
    page.getByTestId('fit-test-open'),
  ]);
  await shot(page, info, 'B4', 'fit-untested');
  await page.getByTestId('fit-test-open').click();
  await inDrawer(page, 'fit');

  // That one press opens the fit test's pop-up (owner, 2026-12-17: one click, not two): a modal dialog, labelled by
  // its title, with the focus inside it.
  const test_ = page.getByTestId('fit-test');
  const get = test_.getByTestId('fit-test-get');
  const details = page.getByTestId('fit-details');
  await expect(details).toBeVisible();
  expect(await details.evaluate((el) => el.matches(':modal'))).toBe(true);
  await expect(details).toHaveAccessibleName('The fit test pieces');
  expect(await details.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  // Tab stays inside it: its two buttons, round and round.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await details.evaluate((el) => el.contains(document.activeElement) || document.activeElement === document.body)).toBe(true);
  }
  await expect(details.getByTestId('fit-test-download')).toHaveText('Download the fit test pieces');
  // What the file holds, as the engine builds it (owner decision 33): the question's own three pieces and no others.
  await expect(details.getByTestId('fit-test-file')).toHaveText('The file holds 3 test pieces: A, B and C. Print them as they lie in the file, without supports.');
  await expect(details.getByTestId('fit-test-others')).toHaveCount(0);
  // The set's reading instructions in full: the pieces the file holds, and none it does not.
  await expect(details.locator('.fit-details-heading')).toHaveText('Telling the test pieces apart');
  await expect(details.locator('[data-testid="fit-test-pieces"] li')).toHaveCount(2);
  await expect(details.getByTestId('fit-test-pieces')).toContainText('Each test piece has a raised letter.');
  await expect(details.getByTestId('fit-test-pieces')).toContainText('A, B and C (1, 2 and 3 notches) go from tighter to looser: hooks 4.7, 4.6 and 4.5 mm wide');
  await expect(details).not.toContainText(/\b[D-H]\b|on supports|Spacing|narrower|[Ee]ight/);
  await expect(details.getByTestId('fit-test-spacing')).toHaveCount(0);
  await expect(details).not.toContainText(/coupon|\bplates?\b/i);
  // It fits the screen and scrolls inside itself; nothing scrolls sideways.
  const [dbox, view] = [await details.boundingBox(), page.viewportSize()];
  expect(dbox && view && dbox.x >= 0 && dbox.y >= 0 && dbox.x + dbox.width <= view.width && dbox.y + dbox.height <= view.height).toBe(true);
  await expectTargets(page, phone, [details.getByTestId('fit-test-download'), details.getByTestId('fit-details-close')]);
  await shot(page, info, 'B4', 'test-details');
  const [fromDetails] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), details.getByTestId('fit-test-download').click()]);
  const names = objectNames(await modelOf(fromDetails));
  expect(names.map((n) => n.charAt(0))).toEqual(['A', 'B', 'C']);
  await expect(details.getByTestId('fit-test-file')).toHaveAttribute('data-pieces', String(names.length));
  // Escape closes it, and the focus goes to the button that opens it again.
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(get).toBeFocused();

  // The test screen behind it: three numbered steps, each letter named with its notch, the tip for this part.
  // The paragraph about this device is on the test's screen too, once: a letter's fit is saved from here.
  await expect(page.getByTestId('device-note')).toHaveCount(1);
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toContainText('Your choices are remembered here too (board).');
  await expect(page.getByTestId('panel-fit').getByTestId('saved-forget')).toBeVisible();
  // Its first step is one button; the details and the download are in its pop-up, not on the screen.
  await expect(get).toHaveText('Get the fit test pieces');
  await expect(test_.getByTestId('fit-test-what')).toHaveCount(0);
  await expect(page.getByTestId('fit-test-file')).toHaveCount(0);
  await expect(page.getByTestId('fit-test-download')).toHaveCount(0);
  await expect(test_).not.toContainText(/The file holds|print on supports|The others/);
  // The button opens the pop-up again; its own Close gives the focus back too.
  await get.click();
  await details.getByTestId('fit-details-close').click();
  await expect(details).toHaveCount(0);
  await expect(get).toBeFocused();
  await expect(test_).not.toContainText(/coupon|\bplates?\b/i);
  await expect(page.getByTestId('fit-test-try')).toHaveText('On your real board, push A, B and C into a hole, one at a time.');
  await expect(page.getByTestId('fit-test-pick')).toHaveText(`${phone ? 'Tap' : 'Click'} the letter that slides in with a little resistance and does not wobble.`);
  await expect(page.locator('[data-testid^="fit-letter-"]')).toHaveText(['A · 1 notch', 'B · 2 notches', 'C · 3 notches']);
  await expect(page.getByTestId('fit-test-tip')).toHaveText(/^Between two letters\? Take the looser one: your part has \d+ hooks?\.$/);
  await expectTargets(page, phone, [get, page.getByTestId('fit-letter-A'), page.getByTestId('fit-letter-C'), page.getByTestId('fit-test-none'), page.getByTestId('fit-test-back')]);
  await shot(page, info, 'B4', 'test-screen');
  if (phone) {
    await page.getByTestId('fit-letter-A').scrollIntoViewIfNeeded();
    await shot(page, info, 'B4', 'test-screen-letters');
  }

  // C fits: Loose, 4.5 mm, saved for this board, and the click is the answer (owner, 2026-12-17: a clicked answer
  // moves on): the drawer closes on the download card, its title focused, the part built at that fit.
  await page.getByTestId('fit-letter-C').click();
  await built(page);
  await expect(page.getByTestId('g-download').locator('#g-title')).toBeFocused();
  // Back on Fit, the fit is the letter's, and the line says where it was saved.
  await openFit(page);
  await expect(page.getByTestId('fit-test')).toHaveCount(0);
  await expect(page.getByTestId('fit-result')).toHaveText('C fits: hooks set to Loose. Saved for your SKADIS board on this device.');
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.5 mm wide for a 5 mm hole.');
  await expect(page.getByTestId('fit-word-loose')).toBeChecked();
  await expect(page.getByTestId('fit-untested')).toHaveCount(0);
  const day = await todayIn(page);
  await expect(page.getByTestId('fit-value')).toHaveText(`Loose · You chose: tested ${day.text} on your SKADIS board`);

  // The stored JSON: the fit per board and its day, the day of the last change, and nothing about the model.
  const kept = await stored(page);
  expect(Object.keys(kept.raw)).toEqual([SETTINGS_KEY]);
  expect(kept.settings?.fit).toEqual({ skadis: { value: 4.5, testedOn: day.iso } });
  expect(Object.keys(kept.settings ?? {}).filter((k) => !['board', 'fit', 'use', 'changed'].includes(k))).toEqual([]);
  expect(storageProblems(kept.raw, { fileNames: ['binOnPlate.stl'], dimensions: [] })).toEqual([]);

  await relaid(page);
  await shot(page, info, 'B4', 'result-line');
  await expect(page.getByTestId('fit-primary')).toHaveText('Done');
  if (phone) {
    await page.getByTestId('fit-primary').scrollIntoViewIfNeeded();
    await shot(page, info, 'B4', 'result-line-answers');
  }
  await page.getByTestId('fit-primary').click();
  await built(page);

  // A reload: the model is gone, never kept; the fit is Remembered with its day, pre-filled, and waits to be used.
  await page.reload();
  await expect(page.getByTestId('sidebar')).toHaveAttribute('data-engine', 'ready', { timeout: 15_000 });
  await expect(workspace(page)).toHaveAttribute('data-model', '0');
  await toFit(page);
  await expect(page.getByTestId('fit-value')).toHaveText(`Loose · Remembered: tested ${day.text} on your SKADIS board`);
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.5 mm wide for a 5 mm hole.');
  await expect(page.getByTestId('fit-primary')).toHaveText('Done');
  await shot(page, info, 'B4', 'return-remembered');
  if (phone) {
    await page.getByTestId('fit-primary').scrollIntoViewIfNeeded();
    await shot(page, info, 'B4', 'return-remembered-answers');
  }

  // Multiboard has its own fit: none yet, so Normal and untested.
  await toFitOn(page, 'multiboard');
  await expect(page.getByTestId('question-fit')).toHaveText('How tight should the slots be?');
  await expect(page.getByTestId('fit-value')).toHaveText('Normal · Chosen for you: the usual fit.');
  await expect(page.getByTestId('fit-untested')).toHaveText('Not tested on your board.');
  await expect(page.getByTestId('fit-number')).toHaveText('Slot fit 0 %.');

  // Back on Skadis its own fit is back.
  await toFitOn(page, 'skadis');
  await expect(page.getByTestId('fit-value')).toHaveText(`Loose · Remembered: tested ${day.text} on your SKADIS board`);
});

test('untested: a word, Custom from Adjust, "Use …, untested" and "No board nearby?" @phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  const phone = info.project.name === 'phone';
  await openGuided(page);
  await toFit(page);

  await word(page, 'Snug');
  await expect(page.getByTestId('fit-value')).toHaveText('Snug · You chose');
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.7 mm wide for a 5 mm hole.');
  await expect(page.getByTestId('fit-untested')).toBeVisible();
  // The button that answers: at `/` it reads Done (skadify answered Fit on the way; the drawer leads back).
  await expect(page.getByTestId('fit-primary')).toHaveText('Done');
  await relaid(page);
  await inDrawer(page, 'fit');
  // A pick is not saved; the step's answer saves it.
  expect((await stored(page)).settings?.fit).toBeUndefined();

  // Adjust on Skadis: the one number, 4.4 to 4.9 mm; a value between the words is Custom.
  await page.getByTestId('fit-adjust-open').click();
  const range = page.getByTestId('fit-adjust-range');
  await expect(range).toHaveAttribute('aria-valuetext', '4.7 mm, Snug');
  await expectTargets(page, phone, [range]);
  await range.focus();
  await page.keyboard.press('End');
  await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.9 mm');
  await expect(page.getByTestId('fit-value')).toHaveText('Custom · You chose');
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.9 mm wide for a 5 mm hole.');
  await page.keyboard.press('Home');
  await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.4 mm');
  await shot(page, info, 'B4', 'adjust-skadis');
  for (const word_ of ['snug', 'normal', 'loose']) await expect(page.getByTestId(`fit-word-${word_}`)).not.toBeChecked();
  await relaid(page);

  // The button that answers (Done at `/`) answers the step, and saves the value with no test day.
  await expect(page.getByTestId('fit-primary')).toHaveText('Done');
  await page.getByTestId('fit-primary').click();
  await built(page);
  expect((await stored(page)).settings?.fit).toEqual({ skadis: { value: 4.4, testedOn: null } });

  // "No board nearby? Keep Normal" answers too, and saves Normal untested.
  await openFit(page);
  await page.getByTestId('fit-no-board').click();
  await built(page);
  expect((await stored(page)).settings?.fit).toEqual({ skadis: { value: 4.6, testedOn: null } });

  // A slot board's Adjust: today's Slot fit slider and text box, its help in "test pieces".
  await toFitOn(page, 'multiboard');
  await page.getByTestId('fit-adjust-open').click();
  await expect(page.getByTestId('slot-fit-box')).toHaveValue('0');
  await expect(page.getByTestId('fit-adjust')).toContainText('Slot wiggles on your board? Go tighter (−). Won’t slide on? Go looser (+).');
  await expect(page.getByTestId('fit-adjust')).not.toContainText(/coupon/i);
  if (phone) await page.getByTestId('fit-adjust').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, info, 'B4', 'adjust-multiboard');
});

test('/fit-test/: the test for a board with no model, its download and its answer, and nothing sent @phone', async ({ page, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = info.project.name === 'phone';
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/fit-test/');
  await expect(page.getByTestId('page-title')).toHaveText('Fit test');
  await expect(page.getByTestId('fit-page-heading')).toHaveText('Fit test for your SKADIS board');
  await page.getByTestId('fit-page-boards').getByText('Multiboard', { exact: true }).click();
  await expect(page.getByTestId('fit-page-heading')).toHaveText('Fit test for your Multiboard board');
  // Slot boards say slot and snap, never hook (change 8).
  await expect(page.getByTestId('fit-test-try')).toHaveText('On your real board, slide A, B and C down onto a snap, one at a time.');
  await expect(page.getByTestId('fit-test')).not.toContainText(/hook/i);
  // What a fit test is, once on the page, and one button; the details and the download are in the pop-up.
  await expect(page.getByTestId('fit-test-what')).toHaveCount(1);
  await expect(page.getByTestId('fit-test-what')).toHaveText('A fit test is a few small test pieces. Print them once to find how tight slots should be for your board and printer.');
  await expect(page.getByTestId('fit-test-file')).toHaveCount(0);
  const get = page.getByTestId('fit-test-get');
  await expectTargets(page, phone, [page.locator('.fit-board', { hasText: 'Multiboard' }), page.getByTestId('fit-letter-A'), get, page.getByTestId('fit-test-none')]);
  await get.click();
  const details = page.getByTestId('fit-details');
  await expect(details).toBeVisible();
  expect(await details.evaluate((el) => el.matches(':modal'))).toBe(true);
  await expect(details.getByTestId('fit-test-file')).toHaveText('The file holds 3 test pieces: A, B and C. Print them as they lie in the file, slot face down.');
  await expect(details.getByTestId('fit-test-others')).toHaveCount(0);
  await expect(details.getByTestId('fit-test-pieces')).toContainText('They go from tighter to looser: A · 1 notch is Slot fit −1.0% (opening 15.15 mm)');
  await expect(details).not.toContainText(/hook|coupon/i);
  await expectTargets(page, phone, [details.getByTestId('fit-test-download'), details.getByTestId('fit-details-close')]);

  const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), details.getByTestId('fit-test-download').click()]);
  expect(saved.suggestedFilename()).toBe('skadify-fit-test-multiboard.3mf');
  expect(await saved.failure()).toBeNull();
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(get).toBeFocused();

  await page.getByTestId('fit-letter-C').click();
  await expect(page.getByTestId('fit-result')).toHaveText('C fits: slots set to Loose. Saved for your Multiboard board on this device.');
  const day = await todayIn(page);
  const kept = await stored(page);
  expect(Object.keys(kept.raw)).toEqual([SETTINGS_KEY]);
  expect(kept.settings).toEqual({ fit: { multiboard: { value: 1, testedOn: day.iso } }, changed: day.iso });
  await expect(page.getByTestId('fit-page-remembered')).toHaveText(`Loose · Remembered: tested ${day.text} on your Multiboard board`);

  // None of them fit: which way to go, and the page's own slider (back with the owner's review of 2026-12-17). A
  // value set with it is saved for this board, untested.
  await page.getByTestId('fit-test-none').click();
  await expect(page.getByTestId('fit-adjust-note')).toHaveText('All too tight? Move toward Loose. All rattle? Move toward Snug.');
  const range = page.getByTestId('fit-adjust-range');
  await expect(range).toBeVisible();
  await expectTargets(page, phone, [range]);
  await range.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fit-adjusted')).toContainText('untested. Saved for your Multiboard board on this device.');
  const fitOf = async (): Promise<{ value: number; testedOn: string | null } | undefined> =>
    ((await stored(page)).settings?.fit as Record<string, { value: number; testedOn: string | null }> | undefined)?.multiboard;
  expect((await fitOf())?.testedOn).toBeNull();
  expect((await fitOf())?.value).not.toBe(1);
  // A letter answered after it is the answer again, tested.
  await page.getByTestId('fit-letter-C').click();
  await expect(page.getByTestId('fit-adjusted')).toHaveCount(0);
  expect(await fitOf()).toEqual({ value: 1, testedOn: day.iso });

  // Skadis's file holds the question's three too (owner decision 33): the page's pop-up names them, and how to read
  // each.
  await page.getByTestId('fit-page-boards').getByText('SKADIS', { exact: true }).click();
  await expect(page.getByTestId('fit-test-what')).toHaveText('A fit test is a few small test pieces. Print them once to find how tight hooks should be for your board and printer.');
  await get.click();
  await expect(details).toBeVisible();
  await expect(details.getByTestId('fit-test-file')).toHaveText('The file holds 3 test pieces: A, B and C. Print them as they lie in the file, without supports.');
  await expect(details.getByTestId('fit-test-others')).toHaveCount(0);
  await expect(details.locator('.fit-details-heading')).toHaveText('Telling the test pieces apart');
  await expect(details.locator('[data-testid="fit-test-pieces"] li')).toHaveCount(2);
  await expect(details).not.toContainText(/\b[D-H]\b|on supports/);
  const [dbox, view] = [await details.boundingBox(), page.viewportSize()];
  expect(dbox && view && dbox.x >= 0 && dbox.y >= 0 && dbox.x + dbox.width <= view.width && dbox.y + dbox.height <= view.height).toBe(true);
  await shot(page, info, 'B4', 'test-no-model-page');
  await details.getByTestId('fit-details-close').click();
  await expect(details).toHaveCount(0);

  // Every request was for one of the site's own files.
  expect(requests.filter((url) => !url.startsWith(`${baseURL}/`) && !url.startsWith('blob:'))).toEqual([]);

  // In the app, Multiboard's fit is the one the page saved: Remembered, with its day.
  await openGuided(page);
  await pickBoardCard(page, 'multiboard');
  await toFit(page);
  await expect(page.getByTestId('fit-value')).toHaveText(`Loose · Remembered: tested ${day.text} on your Multiboard board`);
  await expect(page.getByTestId('fit-number')).toHaveText('Slot fit +1.0 %.');
});

test('the part is built with the chosen fit: Loose gives another solid than Normal; the drawer’s Done comes back @phone', async ({ page }) => {
  test.setTimeout(120_000);
  await openGuided(page);
  await toFit(page);
  await page.getByTestId('fit-primary').click();
  // The part's download from the download card; the after card's way back returns to it.
  const download_ = async (): Promise<string> => {
    await built(page);
    const model = await modelOf(await download(page, 'g-download-go'));
    await page.getByTestId('g-after-back').click();
    return model;
  };
  const normal = await download_();
  await openFit(page);
  // Answered and kept: the untested line stays, in words.
  await expect(page.getByTestId('fit-untested')).toHaveText('Not tested on your board.');
  await word(page, 'Loose');
  await relaid(page);
  // The layout the user had is kept: Hooks is not asked again, and the drawer's Done goes back to the download card.
  await page.getByTestId('fit-primary').click();
  await expect(page.getByTestId('g-download')).toBeVisible();
  const loose = await download_();
  expect(loose).not.toBe(normal);
  await openFit(page);
  await word(page, 'Normal');
  await relaid(page);
  await page.getByTestId('fit-primary').click();
  await expect(page.getByTestId('g-download')).toBeVisible();
  expect(await download_()).toBe(normal);
});

test('remembering switched off: a fit test’s answer holds for the visit, is not saved, and no line says it is @phone', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(([key, off]) => localStorage.setItem(key, off), [SETTINGS_KEY, REMEMBER_OFF] as const);
  const raw = (): Promise<string | null> => page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY);

  // The page: the answer is taken, and the line says it is not remembered (owner decision 28).
  await page.goto('/fit-test/');
  await page.getByTestId('fit-letter-C').click();
  await expect(page.getByTestId('fit-result')).toHaveText('C fits: hooks set to Loose. Not remembered on this device.');
  await expect(page.getByTestId('fit-page-remembered')).toHaveCount(0);
  expect(await raw()).toBe(REMEMBER_OFF);
  // None of them fit: the slider starts from the fit in use and goes on from where it was left, press after press,
  // though nothing is saved.
  await page.getByTestId('fit-test-none').click();
  const range = page.getByTestId('fit-adjust-range');
  await expect(range).toHaveAttribute('aria-valuetext', '4.5 mm, Loose');
  await range.focus();
  const seen = ['4.5 mm, Loose'];
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('ArrowRight');
    await expect(range).not.toHaveAttribute('aria-valuetext', seen.at(-1) ?? '');
    seen.push((await range.getAttribute('aria-valuetext')) ?? '');
    await expect(page.getByTestId('fit-adjusted')).toHaveText('Not remembered on this device.');
  }
  expect(new Set(seen).size).toBe(4);
  expect(await raw()).toBe(REMEMBER_OFF);

  // The app: nothing came from the page, the fixed line says so, and the Fit step's own test answers the same way.
  await openGuided(page);
  await toFit(page);
  await expect(page.getByTestId('fit-value')).toHaveText('Normal · Chosen for you: the usual fit.');
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toHaveText('Your file stays on this device and nothing is uploaded. Your choices are not remembered. Change');
  await page.getByTestId('fit-test-open').click();
  await page.getByTestId('fit-details').getByTestId('fit-details-close').click();
  // The letter is the answer and moves on, to the download card; back on Fit the line says the fit is not remembered.
  await page.getByTestId('fit-letter-C').click();
  await built(page);
  await openFit(page);
  await expect(page.getByTestId('fit-result')).toHaveText('C fits: hooks set to Loose. Not remembered on this device.');
  await expect(page.getByTestId('fit-word-loose')).toBeChecked();
  await relaid(page);
  await page.getByTestId('fit-primary').click();
  await built(page);
  await expect(page.getByTestId('device-note')).toHaveCount(0);
  expect(await raw()).toBe(REMEMBER_OFF);
});
