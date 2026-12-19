// Feedback (DESIGN §9.11, F1): the dialog from the header, its preview, and the link it offers.
import { expect, test, type Page } from '@playwright/test';
import { binaryStl, binOnPlate } from '../test/fixtures/gen.ts';
import { dropTo, openGuided, pickBoardCard, toDownload } from './helpers.ts';

const ISSUES = 'https://github.com/jesung/skadify/issues/new';
const PLAIN =
  'Nothing is sent by skadify. Your browser opens GitHub with this text in a new tab, and you choose whether to submit it. You need a GitHub account.';
const SENT = 'Opening GitHub sends this text to GitHub. Submitting it there makes it a public issue under your GitHub account.';
const VERSION = /^skadify: Version \d+\.\d+\.\d+ \(([0-9a-f]{7}(\+dirty)?|unknown)\)$/;

const linkOf = async (page: Page): Promise<URL> => new URL((await page.getByTestId('feedback-open').getAttribute('href')) ?? '');

test('the header opens the dialog on every page', async ({ page }) => {
  for (const path of ['/', '/privacy/', '/help/', '/fit-test/']) {
    await page.goto(path);
    await page.getByTestId('header-feedback').click();
    const dialog = page.getByTestId('header-feedback-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-labelledby', 'header-feedback-title');
    await expect(page.getByTestId('feedback-plain')).toHaveText(PLAIN);
    await expect(page.getByTestId('feedback-sent')).toHaveText(SENT);
    const preview = (await page.getByTestId('feedback-preview').inputValue()).split('\n');
    expect(preview[0]).toBe('Title: Feedback');
    expect(preview[2]).toBe('---');
    expect(preview[3]).toMatch(VERSION);
    // The app knows the wall system from step 1; the pages know nothing of the user's choices.
    expect(preview.slice(4)).toEqual(path === '/' ? ['Wall system: Skadis-compatible pegboard'] : []);
    // No model: no file name offer.
    await expect(page.getByTestId('feedback-file')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('header-feedback')).toBeFocused();
  }
});

test('the dialog traps focus and Cancel closes it', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-feedback').click();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('dialog') !== null)).toBe(true);
  }
  await page.getByTestId('feedback-cancel').click();
  await expect(page.getByTestId('header-feedback-dialog')).toBeHidden();
});

test('after a download the header’s dialog has the choices, and the file name only when ticked', async ({ page }) => {
  test.setTimeout(60_000);
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await toDownload(page);
  // The download card's other format; the print position is skadify's at `/`: as the part lies in the file (owner
  // decision 37), so the hooks are never narrowed for it.
  await page.getByTestId('g-format').click();
  await expect(page.getByTestId('g-download-go')).toHaveText('Download STL');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  expect(await saved.failure()).toBeNull();
  await expect(page.getByTestId('g-after')).toBeVisible();

  // The header's dialog, for a comment and the file name.
  await page.getByTestId('header-feedback').click();
  const preview = page.getByTestId('feedback-preview');
  const text = (await preview.inputValue()).split('\n');
  expect(text[0]).toBe('Title: Feedback');
  expect(text[3]).toMatch(VERSION);
  expect(text.slice(4)).toEqual([
    'Wall system: Skadis-compatible pegboard',
    'Connector: Skadis hook',
    expect.stringMatching(/^Layout: [A-Za-z ,]+$/),
    'Export format: STL',
    'Orientation: As in your file',
  ]);
  await expect(preview).toHaveAttribute('readonly', '');

  const link = page.getByTestId('feedback-open');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  let url = await linkOf(page);
  expect(`${url.origin}${url.pathname}`).toBe(ISSUES);
  expect([...url.searchParams.keys()].sort()).toEqual(['body', 'title']);
  expect(url.searchParams.get('title')).toBe('Feedback');
  expect(url.href).not.toContain('binOnPlate');
  await expect(page.getByTestId('feedback-file')).not.toBeChecked();

  await page.getByTestId('feedback-comment').fill('Works well & fast');
  await expect(preview).toHaveValue(/^Title: Feedback: Works well & fast\n\nWorks well & fast\n\n---\n/);
  await page.getByTestId('feedback-file').check();
  await expect(preview).toHaveValue(/File name: binOnPlate\.stl$/);
  url = await linkOf(page);
  expect(url.searchParams.get('title')).toBe('Feedback: Works well & fast');
  expect(url.searchParams.get('body')).toBe((await preview.inputValue()).split('\n\n').slice(1).join('\n\n'));
  await page.getByTestId('feedback-file').uncheck();
  expect(await preview.inputValue()).not.toContain('binOnPlate');
  expect((await linkOf(page)).href).not.toContain('binOnPlate');
});
