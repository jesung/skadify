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
import { answerUse, built, cardReady, dropFile, dropTo, engineReady, inDrawer, layoutRuns, looksGood, openFit, openGuided, pickBoardCard, relaid, seated, shot, toDownload, workspace } from './helpers.ts';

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
  // The three words stand in the order of the hook width, rising left to right as Adjust's slider runs (owner,
  // 2026-12-25: "flipped backwards compared to the mm value"): Loose is the narrowest hook.
  await expect(page.getByTestId('fit-words').locator('label')).toHaveText(['Loose', 'Normal', 'Snug']);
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
  await expect(details.getByTestId('fit-test-pieces')).toContainText('A, B and C (1, 2 and 3 notches) go from tighter to looser: hooks 4.65, 4.6 and 4.5 mm wide.');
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
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.65 mm wide for a 5 mm hole.');
  await expect(page.getByTestId('fit-untested')).toBeVisible();
  // The button that answers: at `/` it reads Done (skadify answered Fit on the way; the drawer leads back).
  await expect(page.getByTestId('fit-primary')).toHaveText('Done');
  await relaid(page);
  await inDrawer(page, 'fit');
  // A pick is not saved; the step's answer saves it.
  expect((await stored(page)).settings?.fit).toBeUndefined();

  // Adjust on Skadis: the one number, 4.4 to 4.7 mm in seven stops, the three words marked (owner decision 79); a
  // value that is none of the words is Custom.
  await page.getByTestId('fit-adjust-open').click();
  const range = page.getByTestId('fit-adjust-range');
  await expect(range).toHaveAttribute('aria-valuetext', '4.65 mm, Snug');
  await expect(range).toHaveAttribute('max', '6');
  await expect(page.locator('.fit-adjust-row > span')).toHaveText(['4.4', '4.7']);
  await expect(page.getByTestId('fit-adjust-marks')).toHaveText('Marks: Loose 4.5, Normal 4.6, Snug 4.65.');
  await expect(page.getByTestId('fit-not-offered')).toHaveCount(0);
  expect(await range.evaluate((el) => [...((el as HTMLInputElement).list?.options ?? [])].map((o) => o.value))).toEqual(['2', '4', '5']);
  await expectTargets(page, phone, [range]);
  await range.focus();
  await page.keyboard.press('End');
  await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.7 mm');
  await expect(page.getByTestId('fit-value')).toHaveText('Custom · You chose');
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.7 mm wide for a 5 mm hole.');
  await page.keyboard.press('ArrowLeft');
  await expect(range).toHaveAttribute('aria-valuetext', '4.65 mm, Snug');
  await expect(page.getByTestId('fit-word-snug')).toBeChecked();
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

// Beta in the interface (DESIGN §7.1; owner, 2026-12-25 and 2027-01-01): what has not been printed and tried is tagged
// where it is chosen, with the word alone: the pill or "(Beta)", and no line. Nothing a tag stands beside changes.
/** The test id of the last paragraph inside the fold `id`. */
const lastLine = (page: Page, id: string): Promise<string | null> => page.getByTestId(id).evaluate((el) => [...el.querySelectorAll('p')].at(-1)?.getAttribute('data-testid') ?? null);

test('Beta in the Fit drawer: both folds say (Beta), no pill beside Adjust (owner decision 80) and no line anywhere; on Multiboard only the Spacing fold @phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  const phone = info.project.name === 'phone';
  await openGuided(page);
  await toFit(page);
  const panel = page.getByTestId('panel-fit');
  const boardT = page.getByTestId('board-t-open');
  const spacing = page.getByTestId('spacing-open');
  const adjust = page.getByTestId('fit-adjust-open');

  // At 5 mm, Spacing 0 and Normal: both folds closed, each named by its question and tagged in words.
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.6 mm wide for a 5 mm hole.');
  await expect(boardT).toHaveText('Board thicker or thinner than usual? (Beta)');
  await expect(spacing).toHaveText('Hooks far apart don’t line up? (Beta)');
  expect(await page.getByTestId('board-t').evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  expect(await page.getByTestId('spacing-fit').evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  // No pill in a fold's title (it would be underlined with it).
  await expect(boardT.locator('.g-beta')).toHaveCount(0);
  await expect(spacing.locator('.g-beta')).toHaveCount(0);

  // No pill beside Adjust: the line is the number and the button.
  await expect(page.getByTestId('fit-small')).toHaveText('Hook 4.6 mm wide for a 5 mm hole. Adjust…');
  await expect(page.getByTestId('fit-small').locator('.g-beta')).toHaveCount(0);
  await expect(adjust).toHaveText('Adjust…');
  await expect(adjust).toHaveAccessibleName('Adjust…');
  await expectTargets(page, phone, [boardT, spacing, adjust]);

  // Adjust opened: under the slider its marks, and which way to go when there is one; no Beta word.
  await adjust.click();
  await expect(page.getByTestId('fit-adjust-range')).toBeVisible();
  await expect(page.getByTestId('fit-adjust')).not.toContainText(/Beta/);
  await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.6 mm');
  // Each fold opened: its help line is its last line, and nothing else in the fold moved or changed.
  await spacing.click();
  await expect(page.getByTestId('spacing-help')).toBeVisible();
  expect(await lastLine(page, 'spacing-fit')).toBe('spacing-help');
  await expect(page.getByTestId('spacing-box')).toHaveValue('0');
  await expect(page.getByTestId('spacing-warning')).toHaveCount(0);
  await boardT.click();
  await expect(page.getByTestId('board-t-help')).toBeVisible();
  expect(await lastLine(page, 'board-t')).toBe('board-t-help');
  await expect(page.getByTestId('board-t-box')).toHaveValue('5');
  await expect(spacing).toHaveText('Hooks far apart don’t line up? (Beta)');
  await expect(boardT).toHaveText('Board thicker or thinner than usual? (Beta)');
  // With Adjust and both folds open: no Beta line anywhere in the page, and no pill and no tag's id in the panel.
  await expect(page.locator('[data-testid^="beta-line-"]')).toHaveCount(0);
  await expect(panel.locator('.g-beta')).toHaveCount(0);
  await expect(panel.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(panel).not.toContainText(/Beta:/);
  // The three targets keep their size, nothing scrolls sideways.
  await expectTargets(page, phone, [boardT, spacing, adjust]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
  // A tag is words: nothing was built again for it, the fit is as it was, and nothing of it is stored.
  await expect(page.getByTestId('fit-value')).toHaveText('Normal · Chosen for you: the usual fit.');
  await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.6 mm wide for a 5 mm hole.');
  expect((await stored(page)).settings?.fit).toBeUndefined();
  expect((await stored(page)).settings?.thickness).toBeUndefined();
  expect(JSON.stringify((await stored(page)).raw)).not.toMatch(/beta/i);

  // A slot board: Spacing's fold is tagged in the board's word; the hook width and the board thickness are not there.
  await toFitOn(page, 'multiboard');
  await expect(spacing).toHaveText('Slots far apart don’t line up? (Beta)');
  await expect(page.getByTestId('board-t')).toHaveCount(0);
  await adjust.click();
  await expect(page.getByTestId('slot-fit-box')).toBeVisible();
  // The fold is open, as it was left on Skadis: the board change does not close it (TODO.md, "Beta until the owner
  // prints", Queued).
  expect(await page.getByTestId('spacing-fit').evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
  await expect(page.getByTestId('spacing-help')).toBeVisible();
  expect(await lastLine(page, 'spacing-fit')).toBe('spacing-help');
  await expect(panel.locator('.g-beta')).toHaveCount(0);
  await expect(panel.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(panel).not.toContainText(/hook/i);
  await expectTargets(page, phone, [spacing, adjust]);
});

test('/fit-test/: no Beta word on the page, on Skadis after "None of them fit" or on a slot board @phone', async ({ page }) => {
  /** Nothing of a tag: no element whose test id starts `beta-`, no pill, and the word nowhere in the page's own content. */
  const untagged = async (): Promise<void> => {
    await expect(page.locator('[data-testid^="beta-"]')).toHaveCount(0);
    await expect(page.locator('.g-beta')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/\bBeta\b/);
  };
  await page.goto('/fit-test/');
  await expect(page.getByTestId('fit-page-heading')).toHaveText('Fit test for your SKADIS board');
  await untagged();
  // None of them fit opens the slider: under it, its marks, then which way to go, and nothing else.
  await page.getByTestId('fit-test-none').click();
  const adjust = page.getByTestId('fit-adjust');
  const lines = (): Promise<(string | null)[]> => adjust.locator('p').evaluateAll((ps) => ps.map((p) => p.getAttribute('data-testid')));
  const ends = adjust.locator('.fit-adjust-row > span');
  await expect(adjust.getByTestId('fit-adjust-range')).toBeVisible();
  await expect(adjust.getByTestId('fit-adjust-marks')).toHaveText('Marks: Loose 4.5, Normal 4.6, Snug 4.65.');
  await expect(adjust.getByTestId('fit-adjust-note')).toHaveText('All too tight? Move left, to a narrower hook. All rattle? Move right, to a wider one.');
  expect(await lines()).toEqual(['fit-adjust-marks', 'fit-adjust-note']);
  await expect(ends).toHaveText(['4.4', '4.7']);
  await untagged();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
  // The slider works as before: a value set with it is saved untested.
  await page.getByTestId('fit-adjust-range').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fit-adjusted')).toContainText('untested. Saved for your SKADIS board on this device.');
  await untagged();
  // A slot board: the same.
  for (const board of ['Multiboard', 'openGrid']) {
    await page.getByTestId('fit-page-boards').getByText(board, { exact: true }).click();
    await expect(page.getByTestId('fit-page-heading')).toHaveText(`Fit test for your ${board} board`);
    // Another board is its own test from the start: its slider is opened again.
    await expect(page.getByTestId('fit-adjust')).toHaveCount(0);
    await page.getByTestId('fit-test-none').click();
    await expect(page.getByTestId('fit-adjust-range')).toBeVisible();
    // A slot board's slider is as it was: one line, no marks, the ends in words.
    await expect(adjust.getByTestId('fit-adjust-note')).toHaveText('All too tight? Move toward Loose. All rattle? Move toward Snug.');
    expect(await lines()).toEqual(['fit-adjust-note']);
    await expect(page.locator('datalist')).toHaveCount(0);
    await expect(ends).toHaveText(['Snug', 'Loose']);
    await untagged();
  }
});

// Fit widths (owner decisions 79 and 80): the slider ends at 4.7 mm. A wider width already stored is never changed
// unasked: it is in use, shown, and one more stop until the slider moves.
const NOT_OFFERED = (v: number): string => `${v} mm is no longer offered. It stays until you move the slider.`;
const MARKS = 'Marks: Loose 4.5, Normal 4.6, Snug 4.65.';
const rawSettings = (page: Page): Promise<string | null> => page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY);

for (const v of [4.8, 4.9]) {
  test(`a stored ${v} mm, no longer offered: in use and shown, one more stop in Adjust until the slider moves, and unchanged until then @phone`, async ({ page }) => {
    test.setTimeout(120_000);
    await returnVisit(page, { board: 'skadis', fit: { skadis: { value: v, testedOn: '2026-12-17', spacing: 0.5 } } });
    await toFit(page);
    const before_ = await rawSettings(page);
    await expect(page.getByTestId('fit-number')).toHaveText(`Hook ${v} mm wide for a 5 mm hole.`);
    await expect(page.getByTestId('fit-value')).toHaveText('Custom · Remembered: tested 17 Dec on your SKADIS board');
    await expect(page.locator('[data-testid^="fit-word-"]:checked')).toHaveCount(0);
    await page.getByTestId('fit-adjust-open').click();
    const adjust = page.getByTestId('fit-adjust');
    const range = page.getByTestId('fit-adjust-range');
    const ends = adjust.locator('.fit-adjust-row > span');
    await expect(range).toHaveAttribute('max', '7');
    await expect(range).toHaveValue('7');
    await expect(range).toHaveAttribute('aria-valuetext', `${v} mm, Custom`);
    await expect(ends).toHaveText(['4.4', String(v)]);
    await expect(page.getByTestId('fit-adjust-value')).toHaveText(`${v} mm`);
    await expect(adjust.getByTestId('fit-not-offered')).toHaveText(NOT_OFFERED(v));
    expect(await adjust.locator('p').evaluateAll((ps) => ps.map((p) => p.getAttribute('data-testid')))).toEqual(['fit-adjust-marks', 'fit-not-offered']);
    // Opening all of it changed nothing stored.
    expect(await rawSettings(page)).toBe(before_);

    // One step left: 4.7, and the width is gone from the slider for good.
    await range.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.7 mm');
    await expect(range).toHaveAttribute('max', '6');
    await expect(ends).toHaveText(['4.4', '4.7']);
    await expect(adjust.getByTestId('fit-not-offered')).toHaveCount(0);
    await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.7 mm wide for a 5 mm hole.');
    await page.keyboard.press('End');
    await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.7 mm');
    // A pick is saved on the step's answer, as ever: until Done the record holds the old width.
    await relaid(page);
    expect(((await stored(page)).settings?.fit as Record<string, unknown>).skadis).toEqual({ value: v, testedOn: '2026-12-17', spacing: 0.5 });
    await page.getByTestId('fit-primary').click();
    await built(page);
    // The save drops the stored Spacing today (queued in TODO.md).
    expect(((await stored(page)).settings?.fit as Record<string, unknown>).skadis).toEqual({ value: 4.7, testedOn: null });
  });
}

test('/fit-test/: a stored 4.8 mm is the slider’s last stop and is said; moving the slider saves the new width, untested @phone', async ({ page }) => {
  await page.goto('/fit-test/');
  const { iso } = await todayIn(page);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify({ board: 'skadis', fit: { skadis: { value: 4.8, testedOn: '2026-12-17' } }, changed: iso })] as const);
  await page.reload();
  const before_ = await rawSettings(page);
  await expect(page.getByTestId('fit-page-remembered')).toHaveText('Custom · Remembered: tested 17 Dec on your SKADIS board');
  await page.getByTestId('fit-test-none').click();
  const adjust = page.getByTestId('fit-adjust');
  const range = page.getByTestId('fit-adjust-range');
  await expect(range).toHaveAttribute('max', '7');
  await expect(adjust.locator('.fit-adjust-row > span')).toHaveText(['4.4', '4.8']);
  await expect(adjust.getByTestId('fit-not-offered')).toHaveText(NOT_OFFERED(4.8));
  expect(await adjust.locator('p').evaluateAll((ps) => ps.map((p) => p.getAttribute('data-testid')))).toEqual(['fit-adjust-marks', 'fit-not-offered', 'fit-adjust-note']);
  expect(await rawSettings(page)).toBe(before_);
  await range.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('fit-adjusted')).toHaveText('Set to 4.7 mm, untested. Saved for your SKADIS board on this device.');
  await expect(adjust.getByTestId('fit-not-offered')).toHaveCount(0);
  await expect(range).toHaveAttribute('max', '6');
  expect((await stored(page)).settings?.fit).toEqual({ skadis: { value: 4.7, testedOn: null } });
});

test('/fit-test/: A on Skadis sets Snug, 4.65 mm, tested today @phone', async ({ page }) => {
  await page.goto('/fit-test/');
  await page.getByTestId('fit-letter-A').click();
  await expect(page.getByTestId('fit-result')).toHaveText('A fits: hooks set to Snug. Saved for your SKADIS board on this device.');
  const day = await todayIn(page);
  expect((await stored(page)).settings).toEqual({ fit: { skadis: { value: 4.65, testedOn: day.iso } }, changed: day.iso });
});

// The Adjust box's sizes (Step 0.5 of the landing): the marks' line is one row, the slider keeps its height, the line
// for a width no longer offered is whole and inside the screen, nothing scrolls sideways. The phone project is
// 390 × 844 with touch; the desktop project runs 1280 × 720 and the two small screens.
for (const size of [null, { width: 320, height: 568 }, { width: 390, height: 600 }]) {
  test.describe(`the Adjust box${size ? ` at ${size.width} × ${size.height}` : ''}`, () => {
    if (size) test.use({ viewport: size });
    test(`the marks are one row, the slider 44 px high, the line for a stored 4.8 mm whole, no sideways scroll${size ? '' : ' @phone'}`, async ({ page }) => {
      test.setTimeout(120_000);
      const measure = async (notOffered: boolean): Promise<void> => {
        const adjust = page.getByTestId('fit-adjust');
        await adjust.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        const width = page.viewportSize()?.width ?? 0;
        const marks = await adjust.getByTestId('fit-adjust-marks').boundingBox();
        await expect(adjust.getByTestId('fit-adjust-marks')).toHaveText(MARKS);
        expect(Math.round(marks?.height ?? 0), 'the marks are one row').toBe(18);
        expect(Math.round((await adjust.getByTestId('fit-adjust-range').boundingBox())?.height ?? 0), 'the slider’s height').toBe(44);
        await expect(adjust.getByTestId('fit-not-offered')).toHaveCount(notOffered ? 1 : 0);
        for (const line of await adjust.locator('p').all()) {
          const box = await line.boundingBox();
          expect(box !== null && box.x >= 0 && box.x + box.width <= width, 'a line is inside the screen').toBe(true);
          expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth), 'a line is whole').toBe(true);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
      };
      // The Fit drawer, with a stored 4.8 mm, then moved off it.
      await returnVisit(page, { board: 'skadis', fit: { skadis: { value: 4.8, testedOn: '2026-12-17' } } });
      await toFit(page);
      await page.getByTestId('fit-adjust-open').click();
      await measure(true);
      await page.getByTestId('fit-adjust-range').focus();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.7 mm');
      await measure(false);
      // The page: the record still holds 4.8 (nothing was answered in the drawer).
      await page.goto('/fit-test/');
      await page.getByTestId('fit-test-none').click();
      await measure(true);
      await page.getByTestId('fit-adjust-range').focus();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByTestId('fit-adjusted')).toBeVisible();
      await measure(false);
    });
  });
}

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

// L4c2: the board thickness is a draft until its Use button or Enter, leaving the standard is asked, an applied value
// is remembered, and a remembered one is in use and named as a warning on the next visit.
const PROMINENT_4 = 'Not the standard board: built for a board 4 mm thick.';

/** A dated record put under the settings key, then the app loaded again with it: a return visit. */
async function returnVisit(page: Page, record: Record<string, unknown>): Promise<void> {
  await openGuided(page);
  const { iso } = await todayIn(page);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify({ ...record, changed: iso })] as const);
  await page.reload();
  await engineReady(page);
}

/** The cards answered as far as the hooks card, ready. */
async function onToHooksCard(page: Page): Promise<void> {
  const guided = page.getByTestId('guided');
  for (let guard = 0; guard < 12; guard++) {
    const screen = await guided.getAttribute('data-screen');
    if (screen === 'hooks') return cardReady(page, 'g-hooks-good');
    if (screen === 'seat') await looksGood(page);
    else if (screen === 'use') await answerUse(page);
    else if (screen === 'wait' || screen === 'reading') await expect(guided).not.toHaveAttribute('data-screen', screen, { timeout: 60_000 });
    else throw new Error(`onToHooksCard: stuck at the ${screen} screen`);
  }
  throw new Error('onToHooksCard: too many cards');
}

/** binOnPlate dropped and the cards answered as far as the hooks card, ready. */
async function toHooksCard(page: Page, board: 'skadis' | 'opengrid' = 'skadis'): Promise<void> {
  if (await page.getByTestId('g-board').isVisible()) await pickBoardCard(page, board);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await onToHooksCard(page);
}

// L4c2b: the pop-up of a return visit, asked once per visit over the first card that names the remembered thickness.
const AGAIN_LINES_4 = [
  'Last time you set a board 4 mm thick, and it is in use again. A SKÅDIS board is 5 mm thick.',
  'Measure your board first: hooks built for the wrong thickness may not go in, or may hang loose.',
];
const title = (page: Page): Locator => page.locator('#g-title');

test('board thickness: the slider and the box are drafts; only Use or Enter applies, and leaving the standard is asked once', async ({ page }) => {
  test.setTimeout(120_000);
  await openGuided(page);
  await toFit(page);
  const box = page.getByTestId('board-t-box');
  const range = page.getByTestId('board-t-range');
  const use = page.getByTestId('board-t-use');
  const draft = page.getByTestId('board-t-draft');
  const ask = page.getByTestId('board-t-ask');
  const line = page.getByTestId('fit-board-t');
  await page.getByTestId('board-t-open').click();
  await expect(box).toHaveValue('5');
  const runs = await layoutRuns(page);

  // A drag from 5, a pause longer than any settle time, and a release: a draft only. No pop-up, nothing applied.
  const at = await range.boundingBox();
  if (!at) throw new Error('no slider');
  const y = at.y + at.height / 2;
  await page.mouse.move(at.x + (at.width * 2) / 5, y);
  await page.mouse.down();
  // The value follows the pointer: a fifth of the track to the left in small steps, thinner at each, never thicker
  // (the Use button and Reset come under the row, so the track keeps its place and length under the pointer).
  let last = Number(await range.inputValue());
  expect(Math.abs(last - 5), 'the press is at 5 mm').toBeLessThanOrEqual(0.2);
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(at.x + at.width * (2 / 5 - i / 100), y);
    await expect(box, `the box follows the slider at step ${i}`).toHaveValue(await range.inputValue());
    const now = Number(await range.inputValue());
    expect(now, `step ${i} of the drag`).toBeLessThanOrEqual(last);
    last = now;
  }
  await page.waitForTimeout(600);
  await expect(ask).toHaveCount(0);
  await page.mouse.up();
  await page.waitForTimeout(600);
  expect(await range.boundingBox(), 'the slider did not move or change length').toEqual(at);
  const dragged = Number(await box.inputValue());
  // A fifth of a 5 mm track from 5: 4 mm, give or take the thumb's own width.
  expect(Math.abs(dragged - 4)).toBeLessThanOrEqual(0.25);
  await expect(use).toHaveText(`Use ${dragged} mm`);
  await expect(draft).toHaveText(`${dragged} mm is not in use yet. Press Use ${dragged} mm.`);
  await expect(ask).toHaveCount(0);
  await expect(line).toHaveCount(0);
  expect(await runs(), 'a slider drag asks for no layout').toBe(0);
  expect((await stored(page)).settings?.thickness).toBeUndefined();
  // Reset on a draft alone puts the draft back: nothing was applied, so nothing is built.
  await page.getByTestId('board-t-reset').click();
  await expect(box).toHaveValue('5');
  await expect(use).toHaveCount(0);
  await expect(draft).toHaveText('');
  await expect(page.getByTestId('board-t-reset')).toHaveCount(0);
  await expect(range).toBeFocused();

  // The slider by keyboard: five ticks of 0.05 are a draft of 4.75, said under the row; Enter asks, once, for 4.75.
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await expect(box).toHaveValue('4.75');
  await expect(use).toHaveText('Use 4.75 mm');
  await expect(draft).toHaveText('4.75 mm is not in use yet. Press Use 4.75 mm.');
  await expect(draft).toHaveAttribute('role', 'status');
  await expect(range).toHaveAttribute('aria-valuetext', '4.75 mm, thinner than usual');
  await expect(line).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(ask).toHaveCount(1);
  await expect(ask.locator('p').first()).toHaveText('A SKÅDIS board is 5 mm thick. You set 4.75 mm.');
  await expect(ask.getByTestId('board-t-ask-use')).toHaveText('Build for a 4.75 mm board');
  await expect(ask.getByTestId('board-t-ask-keep')).toBeFocused();
  // Keeping the standard changes nothing and keeps the draft; the focus goes to the box.
  await ask.getByTestId('board-t-ask-keep').click();
  await expect(ask).toHaveCount(0);
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('4.75');
  await expect(line).toHaveCount(0);
  expect(await runs(), 'a declined thickness asks for no layout').toBe(0);

  // The range ends at 8 mm: 8 can be used, 8.01 is refused.
  await expect(range).toHaveAttribute('max', '8');
  await box.fill('8');
  await expect(use).toHaveText('Use 8 mm');
  await box.fill('8.01');
  await expect(page.getByTestId('board-t-refused')).toHaveText('8.01 is outside 3 to 8 mm, so it cannot be used. The thickness is still 5 mm.');
  await expect(use).toHaveCount(0);

  // A typed 4 left unapplied, and the fit test opened: no pop-up of the thickness, the test is for the standard board
  // and says nothing of a thickness, and back in the drawer the box shows what is in use.
  await box.fill('4');
  await expect(use).toHaveText('Use 4 mm');
  await page.getByTestId('fit-test-open').click();
  const details = page.getByTestId('fit-details');
  await expect(details).toBeVisible();
  await expect(ask).toHaveCount(0);
  await expect(details.getByTestId('fit-test-built')).toHaveCount(0);
  await details.getByTestId('fit-details-close').click();
  await expect(page.getByTestId('board-t')).toHaveCount(0);
  await expect(line).toHaveCount(0);
  await page.getByTestId('fit-test-back').click();
  await inDrawer(page, 'fit');
  await page.getByTestId('board-t-open').click();
  await expect(box).toHaveValue('5');
  await expect(use).toHaveCount(0);
  await expect(line).toHaveCount(0);
  expect(await runs(), 'an unapplied thickness asks for no layout').toBe(0);
  expect((await stored(page)).settings?.thickness).toBeUndefined();

  // A draft does not wait in a closed drawer either: closed with "4.5" typed, it opens on what is in use.
  await box.fill('4.5');
  await expect(use).toHaveText('Use 4.5 mm');
  await page.getByTestId('fit-primary').click();
  await built(page);
  await expect(page.getByTestId('g-board-t')).toHaveCount(0);
  await expect(page.getByTestId('board-t-again')).toHaveCount(0);
  await openFit(page);
  await expect(page.getByTestId('board-t-use')).toHaveCount(0);
  await expect(line).toHaveCount(0);
  await page.getByTestId('board-t-open').click();
  await expect(box).toHaveValue('5');
});

test('a return visit with a stored thickness: asked once over the first card that names it; Keep changes nothing, and it is named as a warning on every screen that names a build; Reset removes it', async ({ page }) => {
  test.setTimeout(120_000);
  await returnVisit(page, { thickness: 4 });
  const ask = page.getByTestId('board-t-ask');
  const again = page.getByTestId('board-t-again');
  const card = page.getByTestId('g-board-t');
  await expect(ask).toHaveCount(0);
  // The cards that name no thickness: board, seat and use. Nothing is asked there.
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(again).toHaveCount(0);
  await pickBoardCard(page);
  await expect(again).toHaveCount(0);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await expect(again).toHaveCount(0);
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await expect(again).toHaveCount(0);
  await answerUse(page);
  // The hooks card, where the layout is judged: the pop-up is over it, on the button that changes nothing.
  await cardReady(page, 'g-hooks-good');
  await expect(again).toBeVisible();
  await expect(again.getByTestId('board-t-again-title')).toHaveText('Still a 4 mm board?');
  await expect(again).toHaveAccessibleName('Still a 4 mm board?');
  await expect(again.locator('p')).toHaveText(AGAIN_LINES_4);
  await expect(again.locator('button')).toHaveText(['Keep 4 mm', 'Use the standard 5 mm', 'Don’t ask me again on this device']);
  await expect(again.getByTestId('board-t-again-keep')).toBeFocused();
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(card).toHaveClass('card-warning');
  await expect(card).toHaveAttribute('role', 'note');
  const before = (await stored(page)).raw;
  await again.getByTestId('board-t-again-keep').click();
  await expect(again).toHaveCount(0);
  await expect(title(page)).toBeFocused();
  expect((await stored(page)).raw).toEqual(before);
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(ask).toHaveCount(0);
  // The other arrangements.
  await page.getByTestId('g-hooks-no').click();
  await expect(page.getByTestId('g-alts')).toBeVisible();
  await expect(page.getByTestId('g-alts').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(card).toHaveClass('card-warning');
  await expect(again).toHaveCount(0);
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-hooks')).toBeVisible();
  await expect(again).toHaveCount(0);
  // The download card.
  await toDownload(page);
  await expect(page.getByTestId('g-download').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(card).toHaveClass('card-warning');
  await expect(ask).toHaveCount(0);
  await expect(again).toHaveCount(0);
  // Fit: the panel's line, and the control open on the value in use, with Reset.
  await openFit(page);
  await expect(ask).toHaveCount(0);
  await expect(again).toHaveCount(0);
  await expect(page.getByTestId('fit-board-t')).toHaveText('Not the standard board: built for a board 4 mm thick, set below.');
  await expect(page.getByTestId('fit-board-t')).toHaveClass('card-warning');
  await expect(page.getByTestId('board-t-box')).toBeVisible();
  await expect(page.getByTestId('board-t-box')).toHaveValue('4');
  await expect(page.getByTestId('board-t-use')).toHaveCount(0);
  await expect(page.getByTestId('board-t-reset')).toBeVisible();
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toContainText('board thickness');
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).not.toContainText('thickness question off');
  // The fit test is built for it, and says so in its pop-up.
  await page.getByTestId('fit-test-open').click();
  await expect(page.getByTestId('fit-details').getByTestId('fit-test-built')).toHaveText(PROMINENT_4);
  await expect(page.getByTestId('fit-details').getByTestId('fit-test-built')).toHaveClass('card-warning');
  await page.getByTestId('fit-details').getByTestId('fit-details-close').click();
  await expect(page.getByTestId('fit-board-t')).toHaveText(PROMINENT_4);
  await expect(again).toHaveCount(0);
  await page.getByTestId('fit-test-back').click();
  // The control is back on the screen: what is typed the moment it is there stays typed, and Enter applies it
  // (between two values off the standard, unasked).
  await page.getByTestId('board-t-box').fill('4.5');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('board-t-box')).toHaveValue('4.5');
  await expect(page.getByTestId('board-t-use')).toHaveText('Use 4.5 mm');
  await page.getByTestId('board-t-box').press('Enter');
  await expect(page.getByTestId('fit-board-t')).toHaveText('Not the standard board: built for a board 4.5 mm thick, set below.');
  await relaid(page);
  await inDrawer(page, 'fit');
  expect((await stored(page)).settings?.thickness).toBe(4.5);
  await expect(ask).toHaveCount(0);
  await expect(again).toHaveCount(0);
  // Reset: the standard at once, unasked; the line goes everywhere and the stored item with it.
  await page.getByTestId('board-t-reset').click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByTestId('board-t-box')).toHaveValue('5');
  await relaid(page);
  await inDrawer(page, 'fit');
  await expect(page.getByTestId('fit-board-t')).toHaveCount(0);
  expect((await stored(page)).settings?.thickness).toBeUndefined();
  await expect(again).toHaveCount(0);
  await page.getByTestId('fit-primary').click();
  await built(page);
  await expect(card).toHaveCount(0);
  await expect(again).toHaveCount(0);
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-hooks')).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(again).toHaveCount(0);
});

test('the return visit’s pop-up: Escape is Keep, and a reload asks again; it fits a phone @phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  const phone = info.project.name === 'phone';
  await returnVisit(page, { thickness: 4 });
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page);
  await expect(again).toBeVisible();
  await expect(again.getByTestId('board-t-again-keep')).toBeFocused();
  // Inside the screen, nothing scrolls sideways, and each button is a target of at least 44 px.
  const box = await again.boundingBox();
  const view = page.viewportSize();
  expect(box && view && box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, 'the pop-up is inside the screen').toBe(true);
  await expect(again.locator('button')).toHaveCount(3);
  await expectTargets(page, phone, [again.getByTestId('board-t-again-keep'), again.getByTestId('board-t-again-standard'), again.getByTestId('board-t-again-never')]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
  await shot(page, info, 'L4c2b', 'board-thickness-again');
  const before = (await stored(page)).raw;
  await page.keyboard.press('Escape');
  await expect(again).toHaveCount(0);
  await expect(title(page)).toBeFocused();
  expect((await stored(page)).raw).toEqual(before);
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  // Once per visit is once per load of the page.
  await page.reload();
  await engineReady(page);
  await toHooksCard(page);
  await expect(again).toBeVisible();
  await expect(again.getByTestId('board-t-again-title')).toHaveText('Still a 4 mm board?');
});

test('the return visit’s pop-up: Use the standard 5 mm puts 5 mm in use and removes the stored thickness', async ({ page }) => {
  test.setTimeout(120_000);
  await returnVisit(page, { board: 'skadis', thickness: 4 });
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page);
  await expect(again).toBeVisible();
  await again.getByTestId('board-t-again-standard').click();
  await expect(again).toHaveCount(0);
  await expect(title(page)).toBeFocused();
  await relaid(page);
  await cardReady(page, 'g-hooks-good');
  await expect(page.getByTestId('g-hooks')).toBeVisible();
  await expect(page.getByTestId('g-board-t')).toHaveCount(0);
  const { settings } = await stored(page);
  expect(settings).toMatchObject({ board: 'skadis' });
  expect(settings?.thickness).toBeUndefined();
  expect(settings?.thicknessAsk).toBeUndefined();
  await toDownload(page);
  await expect(page.getByTestId('g-board-t')).toHaveCount(0);
  await expect(again).toHaveCount(0);
});

test('the return visit’s pop-up: Don’t ask me again on this device is stored beside the thickness, named as stored, and ends with a new thickness', async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  await returnVisit(page, { thickness: 4 });
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.reload();
  await engineReady(page);
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page);
  await expect(again).toBeVisible();
  await again.getByTestId('board-t-again-never').click();
  await expect(again).toHaveCount(0);
  await expect(title(page)).toBeFocused();
  expect((await stored(page)).settings).toMatchObject({ thickness: 4, thicknessAsk: 'off' });
  expect(storageProblems((await stored(page)).raw, { fileNames: ['binOnPlate.stl'], dimensions: [] })).toEqual([]);
  // Still named: the thickness is never in use unsaid.
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await toDownload(page);
  await openFit(page);
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toContainText('(board, board thickness, thickness question off)');
  // Every request was for one of the site's own files.
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.filter((url) => !url.startsWith(`${baseURL}/`) && !url.startsWith('blob:'))).toEqual([]);

  // The next visit: not asked, and named on both cards.
  await page.reload();
  await engineReady(page);
  await toHooksCard(page);
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(again).toHaveCount(0);
  await toDownload(page);
  await expect(page.getByTestId('g-download').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(again).toHaveCount(0);
  // A new thickness: "don't ask" was for 4 mm and goes with it, so the visit after asks about 4.5 mm.
  await openFit(page);
  await page.getByTestId('board-t-box').fill('4.5');
  await page.getByTestId('board-t-box').press('Enter');
  await relaid(page);
  await inDrawer(page, 'fit');
  const { settings } = await stored(page);
  expect(settings?.thickness).toBe(4.5);
  expect(settings?.thicknessAsk).toBeUndefined();
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).not.toContainText('thickness question off');
  await page.reload();
  await engineReady(page);
  await toHooksCard(page);
  await expect(again).toBeVisible();
  await expect(again.getByTestId('board-t-again-title')).toHaveText('Still a 4.5 mm board?');
});

test('the return visit’s pop-up: a Don’t ask that cannot be saved is said, and the pop-up stays', async ({ page }) => {
  test.setTimeout(120_000);
  await returnVisit(page, { thickness: 4 });
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page);
  await expect(again.getByTestId('board-t-again-never')).toBeVisible();
  // The record goes while the pop-up is open (no `storage` event in the tab that removed it).
  await page.evaluate((key) => localStorage.removeItem(key), SETTINGS_KEY);
  await again.getByTestId('board-t-again-never').click();
  await expect(again).toBeVisible();
  await expect(again.getByTestId('board-t-again-unsaved')).toHaveText('That could not be saved on this device. 4 mm stays in use for this visit.');
  await expect(again.getByTestId('board-t-again-unsaved')).toHaveAttribute('role', 'alert');
  await expect(again.getByTestId('board-t-again-never')).toHaveCount(0);
  await expect(again.getByTestId('board-t-again-keep')).toBeFocused();
  expect((await stored(page)).settings).toBeNull();
  await again.getByTestId('board-t-again-keep').click();
  await expect(again).toHaveCount(0);
  await expect(title(page)).toBeFocused();
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
});

test('the return visit’s pop-up never opens over Feedback: it waits, and is raised as Feedback closes', async ({ page }) => {
  test.setTimeout(120_000);
  await returnVisit(page, { thickness: 4 });
  const again = page.getByTestId('board-t-again');
  await pickBoardCard(page);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('header-feedback').click();
  const feedback = page.getByTestId('header-feedback-dialog');
  await expect(feedback).toBeVisible();
  // A real press cannot reach a card under a modal: this stands in for a card that arrives while Feedback is open.
  await page.getByTestId('g-use-unsure').dispatchEvent('click');
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4, { timeout: 60_000 });
  await expect(again).toBeAttached();
  await expect(again).toBeHidden();
  await expect(feedback).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(feedback).toBeHidden();
  await expect(again).toBeVisible();
  await expect(again.getByTestId('board-t-again-keep')).toBeFocused();
  await again.getByTestId('board-t-again-keep').click();
  await expect(again).toHaveCount(0);
  await expect(title(page)).toBeFocused();
});

test('the return visit’s pop-up, removed by a file dropped under it, is asked again at the new part’s hooks card', async ({ page }) => {
  test.setTimeout(120_000);
  await returnVisit(page, { thickness: 4 });
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page);
  await expect(again).toBeVisible();
  const guided = page.getByTestId('guided');
  await dropFile(page, 'second.stl', binaryStl(await binOnPlate()));
  // The card of the new part: no pop-up over it, and nothing was confirmed.
  await expect(guided).not.toHaveAttribute('data-screen', 'hooks', { timeout: 30_000 });
  await expect(again).toHaveCount(0);
  await seated(page);
  await expect(again).toHaveCount(0);
  await onToHooksCard(page);
  await expect(again).toBeVisible();
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  expect((await stored(page)).settings?.thickness).toBe(4);
});

test('the return visit’s pop-up while remembering is off: Keep and the standard, and no Don’t ask', async ({ page }) => {
  test.setTimeout(120_000);
  await returnVisit(page, { thickness: 4 });
  // Switched off after start-up restored the thickness: 4 mm stays in use for the visit, and nothing is stored.
  await page.evaluate(([key, off]) => localStorage.setItem(key, off), [SETTINGS_KEY, REMEMBER_OFF] as const);
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page);
  await expect(again).toBeVisible();
  await expect(again.locator('button')).toHaveText(['Keep 4 mm', 'Use the standard 5 mm']);
  await expect(again.getByTestId('board-t-again-never')).toHaveCount(0);
  await expect(again.getByTestId('board-t-again-unsaved')).toHaveCount(0);
  await again.getByTestId('board-t-again-keep').click();
  await expect(again).toHaveCount(0);
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  expect((await stored(page)).raw[SETTINGS_KEY]).toBe(REMEMBER_OFF);
});

test('Forget in this tab while “don’t ask” was in effect: the thickness stays in use, so the next card that names it asks', async ({ page }) => {
  test.setTimeout(180_000);
  await returnVisit(page, { thickness: 4, thicknessAsk: 'off' });
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page);
  await expect(again).toHaveCount(0);
  await toDownload(page);
  await expect(again).toHaveCount(0);
  await openFit(page);
  const fit = page.getByTestId('panel-fit');
  await fit.getByTestId('saved-forget').click();
  await fit.getByTestId('saved-forget-yes').click();
  expect((await stored(page)).settings).toBeNull();
  // No host in a drawer; with a model loaded Forget keeps the thickness in use, now with nothing standing for it.
  await expect(again).toHaveCount(0);
  await page.getByTestId('fit-primary').click();
  await expect(page.getByTestId('g-download').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(again).toBeVisible();
  // Nothing is stored to hang "don't ask" on.
  await expect(again.locator('button')).toHaveText(['Keep 4 mm', 'Use the standard 5 mm']);
  await expect(again.getByTestId('board-t-again-keep')).toBeFocused();
  await again.getByTestId('board-t-again-keep').click();
  await expect(again).toHaveCount(0);
  await expect(title(page)).toBeFocused();
  await expect(page.getByTestId('g-download').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  expect((await stored(page)).settings).toBeNull();
});

test('Forget with no model loaded: the control, not yet shown, goes back to the standard with the thickness', async ({ page }) => {
  await returnVisit(page, { thickness: 4 });
  // Fit's panel is in the page before any model, hidden: its control holds the stored thickness.
  const box = page.getByTestId('board-t-box');
  await expect(box).toHaveValue('4');
  await expect(page.getByTestId('board-t-again')).toHaveCount(0);
  await expect(page.getByTestId('fit-board-t')).toHaveCount(1);
  const card = page.getByTestId('g-board');
  await card.getByTestId('saved-forget').click();
  await card.getByTestId('saved-forget-yes').click();
  expect((await stored(page)).settings).toBeNull();
  await expect(page.getByTestId('fit-board-t')).toHaveCount(0);
  // No draft of the forgotten value is left behind, waiting for a Use.
  await expect(box).toHaveValue('5');
  await expect(page.getByTestId('board-t-use')).toHaveCount(0);
  await expect(page.getByTestId('board-t-reset')).toHaveCount(0);
  await expect(page.getByTestId('board-t-draft')).toHaveText('');
});

test('a stored thickness on openGrid: it waits in the record, unused and unnamed', async ({ page }) => {
  test.setTimeout(120_000);
  await returnVisit(page, { board: 'opengrid', thickness: 4 });
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page, 'opengrid');
  await expect(page.getByTestId('g-board-t')).toHaveCount(0);
  await expect(again).toHaveCount(0);
  await toDownload(page);
  await expect(page.getByTestId('g-board-t')).toHaveCount(0);
  await expect(again).toHaveCount(0);
  await openFit(page);
  await expect(page.getByTestId('fit-board-t')).toHaveCount(0);
  await expect(page.getByTestId('board-t')).toHaveCount(0);
  await expect(page.getByTestId('board-t-ask')).toHaveCount(0);
  await expect(again).toHaveCount(0);
  expect((await stored(page)).settings).toMatchObject({ board: 'opengrid', thickness: 4 });
});

test('a stored thickness that waited on openGrid is asked about the first time a Skadis card names it', async ({ page }) => {
  test.setTimeout(120_000);
  await returnVisit(page, { thickness: 4 });
  const again = page.getByTestId('board-t-again');
  await toHooksCard(page, 'opengrid');
  await expect(page.getByTestId('g-board-t')).toHaveCount(0);
  await expect(again).toHaveCount(0);
  await page.getByTestId('g-step-board').click();
  await page.getByTestId('g-board-skadis').click();
  await expect(page.getByTestId('g-board')).toBeHidden({ timeout: 30_000 });
  await onToHooksCard(page);
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(again).toBeVisible();
  await expect(again.getByTestId('board-t-again-title')).toHaveText('Still a 4 mm board?');
});

test('a typed thickness applied is in the record after a reload while remembering is on; while it is off it is used for the visit and not stored', async ({ page }) => {
  test.setTimeout(180_000);
  const apply4 = async (): Promise<void> => {
    await toFit(page);
    await page.getByTestId('board-t-open').click();
    await page.getByTestId('board-t-box').fill('4');
    await page.getByTestId('board-t-use').click();
    await page.getByTestId('board-t-ask').getByTestId('board-t-ask-use').click();
    await expect(page.getByTestId('board-t-ask')).toHaveCount(0);
    await relaid(page);
    await inDrawer(page, 'fit');
    await expect(page.getByTestId('fit-board-t')).toHaveText('Not the standard board: built for a board 4 mm thick, set below.');
  };
  await openGuided(page);
  await apply4();
  expect((await stored(page)).settings).toMatchObject({ board: 'skadis', thickness: 4 });
  expect(storageProblems((await stored(page)).raw, { fileNames: ['binOnPlate.stl'], dimensions: [] })).toEqual([]);
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toHaveAttribute('data-saved', 'board thickness');
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toContainText('Your choices are remembered here too (board, board thickness).');
  await page.reload();
  await engineReady(page);
  expect((await stored(page)).settings).toMatchObject({ board: 'skadis', thickness: 4 });

  // Remembering off: the same press builds for 4 mm, the paragraph says nothing is remembered, and nothing is stored.
  await page.evaluate(([key, off]) => localStorage.setItem(key, off), [SETTINGS_KEY, REMEMBER_OFF] as const);
  await page.reload();
  await engineReady(page);
  await apply4();
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toHaveText('Your file stays on this device and nothing is uploaded. Your choices are not remembered. Change');
  expect((await stored(page)).raw[SETTINGS_KEY]).toBe(REMEMBER_OFF);
  await page.getByTestId('fit-primary').click();
  await built(page);
  await expect(page.getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  // Typed and applied in this visit: answered already, so nothing asks, on the download card or the hooks card.
  await expect(page.getByTestId('board-t-again')).toHaveCount(0);
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText(PROMINENT_4);
  await expect(page.getByTestId('board-t-again')).toHaveCount(0);
  await page.reload();
  await engineReady(page);
  expect((await stored(page)).raw[SETTINGS_KEY]).toBe(REMEMBER_OFF);
});

test('the thickest board, 8 mm: asked, applied, stored, in use after a reload and asked about again', async ({ page }) => {
  test.setTimeout(180_000);
  const ask = page.getByTestId('board-t-ask');
  const again = page.getByTestId('board-t-again');
  await openGuided(page);
  await toFit(page);
  await page.getByTestId('board-t-open').click();
  await page.getByTestId('board-t-box').fill('8');
  await page.getByTestId('board-t-use').click();
  await expect(ask.locator('p')).toHaveText([
    'A SKÅDIS board is 5 mm thick. You set 8 mm.',
    'Measure your board first: hooks built for the wrong thickness may not go in, or may hang loose.',
  ]);
  await expect(ask.getByTestId('board-t-ask-use')).toHaveText('Build for an 8 mm board');
  await ask.getByTestId('board-t-ask-use').click();
  await expect(ask).toHaveCount(0);
  await relaid(page);
  await inDrawer(page, 'fit');
  await expect(page.getByTestId('fit-board-t')).toHaveText('Not the standard board: built for a board 8 mm thick, set below.');
  await expect(page.getByTestId('board-t-range')).toHaveAttribute('aria-valuetext', '8 mm, thicker than usual');
  expect((await stored(page)).settings).toMatchObject({ board: 'skadis', thickness: 8 });
  await page.getByTestId('fit-primary').click();
  await built(page);
  await expect(page.getByTestId('g-board-t')).toHaveText('Not the standard board: built for a board 8 mm thick.');

  // The next visit: 8 mm is still stored and in use, and the hooks card asks about it.
  await page.reload();
  await engineReady(page);
  expect((await stored(page)).settings).toMatchObject({ board: 'skadis', thickness: 8 });
  await toHooksCard(page);
  await expect(again).toBeVisible();
  await expect(again.getByTestId('board-t-again-title')).toHaveText('Still an 8 mm board?');
  await expect(again).toHaveAccessibleName('Still an 8 mm board?');
  await expect(again.locator('p')).toHaveText([
    'Last time you set a board 8 mm thick, and it is in use again. A SKÅDIS board is 5 mm thick.',
    'Measure your board first: hooks built for the wrong thickness may not go in, or may hang loose.',
  ]);
  await expect(again.locator('button')).toHaveText(['Keep 8 mm', 'Use the standard 5 mm', 'Don’t ask me again on this device']);
  await again.getByTestId('board-t-again-keep').click();
  await expect(again).toHaveCount(0);
  await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText('Not the standard board: built for a board 8 mm thick.');
  expect((await stored(page)).settings).toMatchObject({ board: 'skadis', thickness: 8 });
});

test('board thickness on a phone: a refusal without Enter, the pop-up inside the screen, 44 px targets @phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  const phone = info.project.name === 'phone';
  await openGuided(page);
  await toFit(page);
  const box = page.getByTestId('board-t-box');
  const use = page.getByTestId('board-t-use');
  const ask = page.getByTestId('board-t-ask');
  await page.getByTestId('board-t-open').click();
  // A phone's decimal keypad has no Enter: the refusal shows as the value is typed.
  await box.fill('45');
  await expect(page.getByTestId('board-t-refused')).toHaveText('45 is outside 3 to 8 mm, so it cannot be used. The thickness is still 5 mm.');
  await expect(page.getByTestId('board-t-refused')).toBeVisible();
  await expect(use).toHaveCount(0);
  await expect(page.getByTestId('fit-board-t')).toHaveCount(0);
  await expectTargets(page, phone, []);
  await box.fill('4');
  await expect(use).toHaveText('Use 4 mm');
  await use.scrollIntoViewIfNeeded();
  await expectTargets(page, phone, [use]);
  await use.click();
  await expect(ask).toBeVisible();
  const [at, view] = [await ask.boundingBox(), page.viewportSize()];
  if (!at || !view) throw new Error('no dialog box');
  expect(at.x, 'the pop-up is inside the screen').toBeGreaterThanOrEqual(0);
  expect(at.y).toBeGreaterThanOrEqual(0);
  expect(at.x + at.width).toBeLessThanOrEqual(view.width);
  expect(at.y + at.height).toBeLessThanOrEqual(view.height);
  await expectTargets(page, phone, [ask.getByTestId('board-t-ask-use'), ask.getByTestId('board-t-ask-keep')]);
  await ask.getByTestId('board-t-ask-use').click();
  await expect(ask).toHaveCount(0);
  await relaid(page);
  await inDrawer(page, 'fit');
  await expect(page.getByTestId('fit-board-t')).toHaveText('Not the standard board: built for a board 4 mm thick, set below.');
  await expect(page.getByTestId('fit-board-t')).toHaveClass('card-warning');
  await expectTargets(page, phone, []);
});

