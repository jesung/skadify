// Flow A, step 7 Fit (B4) at `/`: Fit's panel, which the download card opens as a drawer ("Hooks too tight or loose"):
// pick a word, download the fit test, answer a letter (which closes it), Spacing, the board thickness (L4c1), the same
// download with them; on slot boards Adjust's slot fit (slider and text box), and the slot fit test.
import { expect, type Page } from '@playwright/test';
import { built, download, fitTestDownload, inDrawer, modelOf, objectNames, openFitDetails, relaid, type FlowA } from './context.ts';

/** The hook fit test a user downloads (owner decision 33): the fit question's own three pieces, whatever the Spacing. */
const HOOK_COUPON_NAMES = ['A · 1 notch — hook 4.70 mm (tighter)', 'B · 2 notches — hook 4.60 mm', 'C · 3 notches — hook 4.50 mm (looser)'];
const SLOT_COUPON_NAMES = ['A · 1 notch — Slot fit −1.0% (tighter)', 'B · 2 notches — Slot fit 0%', 'C · 3 notches — Slot fit +1.0% (looser)'];

/** The size of everything in a 3MF model along x, y and z, mm. */
function extent(model: string): number[] {
  const at = [...model.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
  expect(at.length).toBeGreaterThan(0);
  return [0, 1, 2].map((k) => Math.max(...at.map((v) => v[k] ?? NaN)) - Math.min(...at.map((v) => v[k] ?? NaN)));
}

/** Picks one of the three words by its label (the radio itself is hidden under it). */
async function word(page: Page, label: 'Snug' | 'Normal' | 'Loose'): Promise<void> {
  await page.getByTestId('fit-words').getByText(label, { exact: true }).click();
  await expect(page.getByTestId(`fit-word-${label.toLowerCase()}`)).toBeChecked();
}

/** The download card's link to Fit: its panel in the drawer. */
async function openFit(page: Page): Promise<void> {
  await page.getByTestId('g-fit').click();
  await inDrawer(page, 'fit');
}

/** Fit's button, which reads Done in the drawer: back to the download card, its part built. */
async function done(page: Page): Promise<void> {
  await expect(page.getByTestId('fit-primary')).toHaveText('Done');
  await page.getByTestId('fit-primary').click();
  await built(page);
}

export async function pass(a: FlowA): Promise<void> {
  const { page } = a;
  switch (a.visit) {
    case 'skadis': {
      await built(page);
      await openFit(page);
      // The paragraph about this device (owner decision 28) sits beside Fit's controls too.
      await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toHaveAttribute('data-state', 'on');
      // What a fit test is, in one sentence; its details are in the pop-up and not on the screen.
      await expect(page.getByTestId('panel-fit').getByTestId('fit-test-what')).toHaveText('A fit test is a few small test pieces. Print them once to find how tight hooks should be for your board and printer.');
      // First visit: Normal, chosen for you, untested, said in words.
      await expect(page.getByTestId('fit-value')).toHaveText('Normal · Chosen for you: the usual fit.');
      await expect(page.getByTestId('fit-untested')).toHaveText('Not tested on your board.');
      await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.6 mm wide for a 5 mm hole.');
      // Pick a word: a store change that lays the hooks out again at that width (worker round trips), no bytes.
      await word(page, 'Loose');
      await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.5 mm wide for a 5 mm hole.');
      await relaid(page);
      await inDrawer(page, 'fit');
      // Download the test: bytes the geometry worker made, saved through a blob URL (§2.2), no request. The panel's
      // fit-test button opens the pop-up by the same press (owner, 2026-12-17: one click, not two).
      await expect(page.getByTestId('fit-test-file')).toHaveCount(0);
      // The pop-up says what the file holds, and the file holds it: every test piece counted and named, and no other.
      const saved = await fitTestDownload(
        a,
        'fit-test',
        async (details) => {
          await expect(details.getByTestId('fit-test-file')).toHaveAttribute('data-pieces', String(HOOK_COUPON_NAMES.length));
          await expect(details.getByTestId('fit-test-file')).toHaveText('The file holds 3 test pieces: A, B and C. Print them as they lie in the file, without supports.');
          await expect(details.getByTestId('fit-test-others')).toHaveCount(0);
          await expect(details.getByTestId('fit-test-pieces')).toContainText('A, B and C (1, 2 and 3 notches) go from tighter to looser: hooks 4.7, 4.6 and 4.5 mm wide');
          await expect(details).not.toContainText(/\b[D-H]\b|on supports/);
          // Built for the usual board: no line on its thickness (L4c1).
          await expect(details.getByTestId('fit-test-built')).toHaveCount(0);
        },
        'fit-test-open',
      );
      expect(saved.suggestedFilename()).toBe('skadify-fit-test-skadis.3mf');
      const plain = await modelOf(saved);
      expect(objectNames(plain)).toEqual(HOOK_COUPON_NAMES);
      expect(plain.match(/<metadata /g)).toHaveLength(1);
      // Answer a letter: the fit is set and saved on this device (app/settings.ts), and the click is the step's answer
      // (owner, 2026-12-17: a clicked answer moves on), which closes the drawer. A store change and worker round trips,
      // no request.
      {
        const before = a.requests();
        await page.getByTestId('fit-letter-B').click();
        await built(page);
        expect(a.requests(), 'a letter of the fit test makes no request').toBe(before);
      }
      await openFit(page);
      await expect(page.getByTestId('fit-result')).toHaveText('B fits: hooks set to Normal. Saved for your SKADIS board on this device.');
      await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.6 mm wide for a 5 mm hole.');
      await relaid(page);
      // Spacing (owner decisions 19, 20): a typed value is a store change that draws and builds the part again (worker
      // round trips, no request); the panel names it.
      const before = a.requests();
      const spacing = page.getByTestId('spacing-box');
      await expect(spacing).toHaveValue('0');
      // Spacing is behind its fold while it is 0 and nothing warns.
      await expect(spacing).toBeHidden();
      await page.getByTestId('spacing-open').click();
      await spacing.fill('0.3');
      await spacing.press('Enter');
      await expect(spacing).toHaveValue('0.3');
      await relaid(page);
      await expect(page.getByTestId('fit-spacing')).toHaveText('Also built with Spacing +0.3%, set below.');
      // No test piece of the download has connectors that Spacing moves: no line claims one.
      await expect(page.getByTestId('spacing-coupons')).toHaveCount(0);
      expect(a.requests(), 'Spacing makes no request').toBe(before);
      // The board's thickness (L4c1): behind its fold while it is the usual 5 mm. A typed value is a store change that
      // finds the layouts again and builds the part for that board (worker round trips, no request); the panel names it.
      {
        const before = a.requests();
        const thickness = page.getByTestId('board-t-box');
        await expect(page.getByTestId('board-t')).toHaveCount(1);
        await expect(thickness).toBeHidden();
        await expect(page.getByTestId('fit-board-t')).toHaveCount(0);
        await page.getByTestId('board-t-open').click();
        await expect(page.getByTestId('board-t-open')).toHaveText('Board thicker or thinner than usual?');
        await expect(thickness).toHaveValue('5');
        await expect(thickness).toHaveAttribute('inputmode', 'decimal');
        await expect(page.getByTestId('board-t-reset')).toHaveCount(0);
        await expect(page.getByTestId('board-t-help')).toHaveText('Measure your board: the hooks are built to reach that far behind it.');
        await expect(page.getByTestId('board-t-range')).toHaveAttribute('aria-valuetext', '5 mm, the usual board');
        // A non-number goes back.
        await thickness.fill('thick');
        await thickness.press('Enter');
        await expect(thickness).toHaveValue('5');
        // The slider by keyboard, and the fit test opened before it settles: what the slider showed is built, not
        // dropped, and the test's screen and its pop-up, which holds the download, name the board the pieces are for.
        await page.getByTestId('board-t-range').press('ArrowLeft');
        await expect(thickness).toHaveValue('4.95');
        const details = await openFitDetails(a, 'fit-test', 'fit-test-again');
        await expect(details.getByTestId('fit-test-built')).toHaveText('Built for a board 4.95 mm thick.');
        await details.getByTestId('fit-details-close').click();
        await expect(details).toHaveCount(0);
        await expect(page.getByTestId('board-t')).toHaveCount(0);
        await expect(page.getByTestId('fit-board-t')).toHaveText('Built for a board 4.95 mm thick.');
        await page.getByTestId('fit-test-back').click();
        await relaid(page);
        await inDrawer(page, 'fit');
        await expect(page.getByTestId('fit-board-t')).toHaveText('Built for a board 4.95 mm thick, set below.');
        // Held open by what it holds.
        await expect(thickness).toBeVisible();
        await expect(thickness).toHaveValue('4.95');
        // A value typed with the unit shown beside the box is taken.
        await thickness.fill('4 mm');
        await thickness.press('Enter');
        await expect(thickness).toHaveValue('4');
        await relaid(page);
        await inDrawer(page, 'fit');
        await expect(page.getByTestId('fit-board-t')).toHaveText('Built for a board 4 mm thick, set below.');
        await expect(page.getByTestId('board-t-range')).toHaveAttribute('aria-valuetext', '4 mm, thinner than usual');
        await expect(page.getByTestId('board-t-reset')).toHaveAccessibleName('Reset Board thickness to 5 mm');
        // Fit keeps its answer, and Spacing its value.
        await expect(page.getByTestId('fit-number')).toHaveText('Hook 4.6 mm wide for a 5 mm hole.');
        await expect(spacing).toHaveValue('0.3');
        expect(a.requests(), 'the board thickness makes no request').toBe(before);
      }
      // The fit test's download with a Spacing and a board thickness set is the same three pieces, none named with
      // either; the pop-up says by the download which board they are for, and they are built for it: 1 mm less deep.
      const spread = await fitTestDownload(
        a,
        'fit-test',
        async (details) => {
          await expect(details.getByTestId('fit-test-spacing')).toHaveCount(0);
          await expect(details).not.toContainText('Spacing');
          await expect(details.getByTestId('fit-test-built')).toHaveText('Built for a board 4 mm thick.');
        },
        'fit-test-again',
      );
      expect(objectNames(await modelOf(spread))).toEqual(HOOK_COUPON_NAMES);
      // The three pieces lie along y, each as deep as the board is thick and more.
      const [usual, thin] = [extent(plain), extent(await modelOf(spread))];
      expect(thin[0]).toBeCloseTo(usual[0] ?? NaN, 3);
      expect((usual[1] ?? NaN) - (thin[1] ?? NaN)).toBeCloseTo(3, 3);
      expect(thin[2]).toBeCloseTo(usual[2] ?? NaN, 3);
      await page.getByTestId('fit-test-back').click();
      await inDrawer(page, 'fit');
      await done(page);
      return;
    }
    case 'slots': {
      await built(page);
      await openFit(page);
      const box = page.getByTestId('slot-fit-box');
      await expect(page.getByTestId('question-fit')).toHaveText('How tight should the slots be?');
      // A slot board has no thickness to set (L4c1).
      await expect(page.getByTestId('spacing-fit')).toHaveCount(1);
      await expect(page.getByTestId('board-t')).toHaveCount(0);
      await expect(page.getByTestId('fit-board-t')).toHaveCount(0);
      // Another board has its own fit: untested, Normal (openGrid after Multiboard's −1.0 % below).
      await expect(page.getByTestId('fit-value')).toHaveText('Normal · Chosen for you: the usual fit.');
      await expect(page.getByTestId('fit-number')).toHaveText('Slot fit 0 %.');
      // Adjust: the one number for this board, today's slider and text box.
      await page.getByTestId('fit-adjust-open').click();
      await expect(box).toHaveValue('0');
      await expect(page.getByTestId('slot-fit-opening')).toHaveText('Opening 15.30 mm');
      await expect(page.getByTestId('slot-fit-reset')).toHaveCount(0);
      if (a.system === 'multiboard') {
        // Slot fit (owner, 2026-12-16: slider and text box): a typed value is clamped to the range, a non-number goes
        // back, each committed value is a store change that re-runs the layouts and the build (worker round trips).
        // A keypad with a minus key on iOS (its "decimal" keypad has none).
        await expect(box).toHaveAttribute('inputmode', 'text');
        await box.fill('20');
        await box.press('Enter');
        await expect(box).toHaveValue('7.5');
        await expect(page.getByTestId('slot-fit-opening')).toHaveText('Opening 16.45 mm');
        await expect(page.getByTestId('slot-fit-range')).toHaveAttribute('aria-valuetext', '+7.5%, opening 16.45 mm');
        await relaid(page);
        await box.fill('abc');
        await box.press('Enter');
        await expect(box).toHaveValue('7.5');
        await box.fill('-1');
        await box.blur();
        await expect(box).toHaveValue('-1');
        await expect(page.getByTestId('slot-fit-opening')).toHaveText('Opening 15.15 mm');
        await relaid(page);
        // The panel names the fit: −1.0 % is Snug, and untested; Spacing, set on the Skadis visit, still stands.
        await expect(page.getByTestId('fit-value')).toHaveText(/^Snug · /);
        await expect(page.getByTestId('fit-untested')).toHaveText('Not tested on your board.');
        await expect(page.getByTestId('spacing-box')).toHaveValue('0.3');
        await expect(page.getByTestId('fit-number')).toHaveText('Slot fit −1.0 %.');
        await done(page);
        const tight = await download(page, 'g-download-go');
        expect(tight.suggestedFilename()).toBe('binOnPlate-multiboard-slot.3mf');
        // Built at −1.0 %: a different solid from the 0 % download's.
        expect(await modelOf(tight)).not.toBe(a.memo.built);
        await page.getByTestId('g-after-back').click();
        await built(page);
        // The slider by keyboard: one step, committed after it settles; Reset goes back to 0 %. Adjust stays open.
        await openFit(page);
        await expect(box).toBeVisible();
        await page.getByTestId('slot-fit-range').focus();
        await page.keyboard.press('ArrowRight');
        await expect(box).toHaveValue('-0.5');
        await expect(page.getByTestId('fit-value')).toHaveText(/^Custom · /);
        await relaid(page);
        await page.getByTestId('slot-fit-reset').click();
        await expect(box).toHaveValue('0');
        await expect(page.getByTestId('slot-fit-reset')).toHaveCount(0);
        // Reset went: the focus moved to the range, not to the page (§9.8).
        await expect(page.getByTestId('slot-fit-range')).toBeFocused();
        await relaid(page);
        await box.fill('-1');
        await box.press('Enter');
        await relaid(page);
      }
      await done(page);
      return;
    }
    case 'slot-coupons': {
      // The slot test pieces: bytes the geometry worker made, saved through a blob URL (§2.2), no request. The panel's
      // fit-test button opens the pop-up by the same press.
      await openFit(page);
      const slots = await fitTestDownload(
        a,
        'fit-test',
        async (details) => {
          await expect(details.getByTestId('fit-test-file')).toHaveText('The file holds 3 test pieces: A, B and C. Print them as they lie in the file, slot face down.');
          await expect(details.getByTestId('fit-test-others')).toHaveCount(0);
        },
        'fit-test-open',
      );
      expect(slots.suggestedFilename()).toBe(`skadify-fit-test-${a.system}.3mf`);
      expect(objectNames(await modelOf(slots))).toEqual(SLOT_COUPON_NAMES);
      await page.getByTestId('fit-test-back').click();
      await done(page);
      return;
    }
    default:
      throw new Error(`fit: no pass on visit ${a.visit}`);
  }
}
