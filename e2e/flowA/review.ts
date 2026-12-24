// Flow A, step 9 Review at `/`: the download card and the After card (B5): the part's downloads (export.encode, saved
// through blob URLs, §2.2) in both formats, Hang another part, and the feedback form's link, which is read and never
// followed.
import { readFileSync } from 'node:fs';
import { expect, type Download, type Page } from '@playwright/test';
import { SETTINGS_KEY } from '../../src/app/settings.ts';
import { built, download, inDrawer, modelOf, relaid, type FlowA } from './context.ts';

/** The download card's format: its Download button names it, and the card's link turns to the other. */
async function format(page: Page, name: '3MF' | 'STL'): Promise<void> {
  const go = page.getByTestId('g-download-go');
  if ((await go.textContent())?.includes(`Download ${name}`) !== true) await page.getByTestId('g-format').click();
  await expect(go).toContainText(`Download ${name}`);
}

/** The part's download, which shows the After card, under `name`. */
async function downloadPart(page: Page, name: string): Promise<Download> {
  const saved = await download(page, 'g-download-go');
  expect(saved.suggestedFilename()).toBe(name);
  await expect(page.getByTestId('g-after')).toContainText(`Saved ${name}`);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  return saved;
}

/** Back from the After card to the download card. */
async function backToDownload(page: Page): Promise<void> {
  await page.getByTestId('g-after-back').click();
  await built(page);
}

export async function pass(a: FlowA): Promise<void> {
  const { page } = a;
  switch (a.visit) {
    case 'skadis': {
      await built(page);
      // The board thickness set in Fit (L4c1, L4c2, owner decision 20): the download card and the hooks card name what
      // is built as a warning, and the feedback text carries the number the user typed. After Reset all are gone, and
      // so is the stored item. No request.
      {
        const before = a.requests();
        const preview = page.getByTestId('feedback-preview');
        const line = page.getByTestId('g-board-t');
        const stored = (): Promise<unknown> =>
          page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { thickness?: unknown }).thickness ?? null, SETTINGS_KEY);
        await expect(line).toHaveText('Not the standard board: built for a board 4 mm thick.');
        await expect(line).toHaveClass('card-warning');
        await expect(line).toHaveAttribute('role', 'note');
        expect(await stored()).toBe(4);
        // The hooks card, where the layout is judged, says it too.
        await page.getByTestId('g-back').click();
        await expect(page.getByTestId('g-hooks')).toBeVisible();
        await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveText('Not the standard board: built for a board 4 mm thick.');
        await expect(page.getByTestId('g-hooks').getByTestId('g-board-t')).toHaveClass('card-warning');
        await page.getByTestId('g-hooks-good').click();
        await built(page);
        await page.getByTestId('header-feedback').click();
        await expect(preview).toHaveValue(/\nSpacing: \+0\.3%\nBoard thickness: 4 mm\n/);
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('header-feedback-dialog')).toBeHidden();
        await page.getByTestId('g-fit').click();
        await inDrawer(page, 'fit');
        await expect(page.getByTestId('board-t-box')).toBeVisible();
        await expect(page.getByTestId('board-t-box')).toHaveValue('4');
        // Reset goes back to the standard at once, unasked, and removes the stored item.
        await page.getByTestId('board-t-reset').click();
        await expect(page.getByTestId('board-t-ask')).toHaveCount(0);
        await expect(page.getByTestId('board-t-box')).toHaveValue('5');
        await expect(page.getByTestId('board-t-reset')).toHaveCount(0);
        await expect(page.getByTestId('board-t-range')).toBeFocused();
        await relaid(page);
        await inDrawer(page, 'fit');
        await expect(page.getByTestId('fit-board-t')).toHaveCount(0);
        expect(await stored()).toBeNull();
        await expect(page.getByTestId('panel-fit').getByTestId('device-note')).not.toContainText('board thickness');
        await page.getByTestId('fit-primary').click();
        await built(page);
        await expect(line).toHaveCount(0);
        await page.getByTestId('g-back').click();
        await expect(page.getByTestId('g-hooks')).toBeVisible();
        await expect(line).toHaveCount(0);
        await page.getByTestId('g-hooks-good').click();
        await built(page);
        await page.getByTestId('header-feedback').click();
        await expect(preview).toHaveValue(/\nSpacing: \+0\.3%\n/);
        await expect(preview).not.toHaveValue(/Board thickness/);
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('header-feedback-dialog')).toBeHidden();
        expect(a.requests(), 'the board thickness on the cards and in the feedback text makes no request').toBe(before);
      }
      // Owner decision 37: the part is downloaded as it lies in the file; the card offers no position.
      await expect(page.getByTestId('g-download')).toContainText('The part lies as it does in your file.');
      for (const [kind, name] of [
        ['3MF', 'binOnPlate-skadis-hook.3mf'],
        ['STL', 'binOnPlate-skadis-hook.stl'],
      ] as const) {
        await format(page, kind);
        const before = a.requests();
        const saved = await downloadPart(page, name);
        const bytes = readFileSync(await saved.path());
        if (kind === 'STL') expect(bytes.length).toBe(84 + 50 * bytes.readUInt32LE(80));
        else expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
        expect(a.requests(), 'the download and the After card make no request').toBe(before);
        if (kind === 'STL') {
          // The feedback form (§9.11), from the header's dialog: its link is a plain anchor, which the test does not
          // follow. It carries the board and settings, never the file's name (unless ticked) or anything of the model.
          await page.getByTestId('header-feedback').click();
          const link = page.getByTestId('feedback-open');
          await expect(link).toBeVisible();
          expect(await link.evaluate((el) => el.tagName)).toBe('A');
          await expect(link).toHaveAttribute('target', '_blank');
          await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
          await expect(page.getByTestId('feedback-file')).not.toBeChecked();
          const href = (await link.getAttribute('href')) ?? '';
          expect(href.startsWith('https://github.com/jesung/skadify/issues/new?')).toBe(true);
          expect(href).not.toContain('binOnPlate');
          expect(href).not.toContain('SENTINEL_cafe');
          await page.keyboard.press('Escape');
          await expect(page.getByTestId('header-feedback-dialog')).toBeHidden();
          expect(a.requests(), 'the feedback dialog makes no request').toBe(before);
          // Hang another part: the drop card for the next file, which keeps this part until one is read.
          await page.getByTestId('g-another').click();
          await expect(page.getByTestId('g-drop')).toBeVisible();
          await page.getByTestId('g-keep').click();
          await built(page);
        } else await backToDownload(page);
      }
      return;
    }
    case 'slots': {
      await built(page);
      await format(page, '3MF');
      const before = a.requests();
      const saved = await downloadPart(page, `binOnPlate-${a.system}-slot.3mf`);
      expect(readFileSync(await saved.path()).subarray(0, 2).toString('latin1')).toBe('PK');
      a.memo.built = await modelOf(saved);
      expect(a.requests(), 'the download and the After card make no request').toBe(before);
      await backToDownload(page);
      return;
    }
    default:
      throw new Error(`review: no pass on visit ${a.visit}`);
  }
}
