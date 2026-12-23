// The shell around the app and the secondary pages (DESIGN §9.1, §9.9, §9.10, §9.11): the shared
// header and footer, the themes, and the layout from wide to narrow.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { REMEMBER_OFF, SETTINGS_KEY } from '../src/app/settings.ts';
import { dropFile, openGuided, openModelDrawer, pickBoardCard, viewerReady, workspace } from './helpers.ts';

const FAKE_F3D = readFileSync(new URL('../test/fixtures/static/fake.f3d', import.meta.url));
/** package.json's version: the number the build writes into the header (tools/build-info.ts; version.test). */
const { version: VERSION } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

const FOOTER = 'skadify runs entirely in your browser. Nothing you open here is uploaded.';
const PAGES = [
  ['privacy', 'Privacy'],
  ['help', 'Help'],
  ['fit-test', 'Fit test'],
] as const;

/**
 * Owner decision 42: the version beside the wordmark, its full line as the title, and the GitHub mark at the right
 * end, a link the user follows in a new tab (nothing requested; the e2e privacy specs see every request).
 */
async function expectHeaderExtras(page: Page): Promise<void> {
  const version = page.getByTestId('header-version');
  expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  await expect(version).toHaveText(`v${VERSION}`);
  await expect(version).toHaveAttribute('title', new RegExp(`^Version ${VERSION.replaceAll('.', '\\.')} \\(([0-9a-f]{7}(\\+dirty)?|unknown)\\)$`));
  const brand = await page.getByTestId('wordmark').boundingBox();
  const at = await version.boundingBox();
  // Beside the wordmark, on its line, at the left.
  expect(at && brand && at.x > brand.x + brand.width && at.x - (brand.x + brand.width) < 12 && Math.abs(at.y + at.height - (brand.y + brand.height)) < 6).toBe(true);
  const source = page.getByTestId('header-source');
  await expect(source).toHaveAttribute('href', 'https://github.com/jesung/skadify');
  await expect(source).toHaveAttribute('target', '_blank');
  await expect(source).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(source).toHaveAccessibleName('skadify on GitHub');
  await expect(source.locator('svg path')).toHaveCount(1);
}

for (const [path, title] of PAGES) {
  test(`/${path}/ has the shared header and footer`, async ({ page }) => {
    await page.goto(`/${path}/`);
    await expect(page).toHaveTitle(`${title} — skadify`);
    await expect(page.getByTestId('page-title')).toHaveText(title);
    for (const [other] of PAGES) {
      const link = page.getByTestId(`nav-${other}`);
      if (other === path) await expect(link).toHaveAttribute('aria-current', 'page');
      else await expect(link).not.toHaveAttribute('aria-current');
    }
    await expect(page.getByTestId('privacy-badge')).toHaveAttribute('href', '../privacy/');
    await expect(page.getByTestId('footer-text')).toHaveText(FOOTER);
    await expect(page.getByTestId('version')).toHaveText(/^Version \d+\.\d+\.\d+ \(([0-9a-f]{7}(\+dirty)?|unknown)\)$/);
    await expectHeaderExtras(page);
    if (path === 'privacy') await expect(page.getByTestId('privacy-limits').locator('> li')).toHaveCount(7);

    await page.getByTestId('wordmark').click();
    await expect(page).toHaveURL('/');
    // The wordmark leads to the guided flow, the default: its board pictures.
    await expect(page.getByTestId('g-board')).toBeVisible();
    await expectHeaderExtras(page);
    for (const [other] of PAGES) await expect(page.getByTestId(`nav-${other}`)).not.toHaveAttribute('aria-current');
    await expect(page.getByTestId('nav-privacy')).toHaveAttribute('href', './privacy/');
  });
}

test('light and dark follow the system', async ({ page }) => {
  await page.goto('/');
  const expected = {
    dark: { bg: 'rgb(19, 21, 23)', stage: 'rgb(28, 31, 34)', text: 'rgb(230, 232, 234)' },
    light: { bg: 'rgb(236, 235, 230)', stage: 'rgb(221, 219, 212)', text: 'rgb(36, 39, 42)' },
  } as const;
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme });
    const { bg, stage, text } = expected[colorScheme];
    await expect(page.locator('body')).toHaveCSS('background-color', bg);
    await expect(page.getByTestId('stage')).toHaveCSS('background-color', stage);
    await expect(page.locator('body')).toHaveCSS('color', text);
  }
});

test('wide layout, then narrowed', async ({ page }) => {
  await openGuided(page);
  await viewerReady(page);
  // The view takes the whole width (the guided cards lie over it), with no panel column beside it.
  const width = page.viewportSize()?.width ?? 0;
  const stage = await page.getByTestId('stage').boundingBox();
  if (!stage) throw new Error('the stage is not laid out');
  expect(stage.width).toBeGreaterThanOrEqual(width - 1);
  await expect(page.getByTestId('sidebar')).toBeHidden();
  // Where a drawer opens, it is the panel column at the view's right edge, at least as wide as the column was.
  await pickBoardCard(page);
  await openModelDrawer(page);
  const panel = await page.getByTestId('sidebar').boundingBox();
  if (!panel) throw new Error('the drawer is not laid out');
  expect(panel.width).toBeGreaterThanOrEqual(320);
  expect(panel.x + panel.width).toBeGreaterThanOrEqual(stage.x + stage.width - 1);
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'model');

  // Until the viewer's ResizeObserver runs, the canvas keeps its old width, and only the .viewer
  // clip keeps it from widening the page. The window's resize event comes first in the frame that
  // applies the new size, so the width is read there: a read after setViewportSize races the observer.
  await page.evaluate(() => {
    const width = new Promise<number>((resolve) => {
      addEventListener('resize', () => resolve(document.documentElement.scrollWidth), { once: true });
    });
    Object.defineProperty(window, '__widthOnResize', { value: width });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => Reflect.get(window, '__widthOnResize') as Promise<number>)).toBeLessThanOrEqual(390);
});

test.describe('narrow from the start', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the privacy popover opens under the wrapped header', async ({ page }) => {
    await openGuided(page);
    await page.getByTestId('privacy-badge').click();
    const popover = page.locator('#privacy-popover');
    await expect(popover).toBeVisible();
    const header = await page.getByTestId('header').boundingBox();
    const box = await popover.boundingBox();
    if (!header || !box) throw new Error('the header or the popover is not laid out');
    expect(header.height, 'the header wraps').toBeGreaterThan(48);
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
  });

  test('the Fusion figure keeps its size and scrolls in its frame', async ({ page }) => {
    await openGuided(page);
    await dropFile(page, 'fake.f3d', FAKE_F3D);
    const figure = await page.getByTestId('f3d-figure').boundingBox();
    if (!figure) throw new Error('the figure is not laid out');
    // At 720 px wide its 13 px labels render at 13 px; scaled to the panel they were about 6 px.
    expect(figure.width).toBe(720);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

// Owner decision 46: a phone's header takes two rows at every popular phone width (Android 360 to 412, iPhone 375 to
// 440): the wordmark, the version, the badge's short words and the GitHub mark on the first, the pages and Feedback on
// the second. A window wide enough keeps one row and the badge's full words.
test('on a phone the header takes two rows @phone', async ({ page }) => {
  await page.goto('/');
  const box = async (id: string) => {
    const b = await page.getByTestId(id).boundingBox();
    if (!b) throw new Error(`${id} is not laid out`);
    return b;
  };
  const middle = (b: { y: number; height: number }): number => b.y + b.height / 2;
  const badge = page.getByTestId('privacy-badge');
  for (const [width, height] of [[360, 780], [375, 667], [390, 844], [393, 852], [412, 915], [414, 896], [430, 932], [440, 956]] as const) {
    await page.setViewportSize({ width, height });
    const first = await Promise.all(['wordmark', 'header-version', 'privacy-badge', 'header-source'].map(box));
    for (const b of first) expect(Math.abs(middle(b) - middle(first[0]!)), `${width} px: on the wordmark's row`).toBeLessThan(12);
    const end = Math.max(...first.map((b) => b.y + b.height));
    const second = await Promise.all(['nav-fit-test', 'nav-help', 'nav-privacy', 'header-feedback'].map(box));
    for (const b of second) {
      expect(b.y, `${width} px: on the second row`).toBeGreaterThanOrEqual(end - 1);
      expect(Math.abs(middle(b) - middle(second[0]!)), `${width} px: one second row`).toBeLessThan(4);
    }
    const header = await box('header');
    expect(header.y + header.height - Math.max(...second.map((b) => b.y + b.height)), `${width} px: no third row`).toBeLessThan(3);
    await expect(badge).toHaveText('Never uploaded', { useInnerText: true });
    await expect(badge).toHaveAccessibleName('Never uploaded');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width} px: no sideways scroll`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(badge).toHaveText('Your model is never uploaded', { useInnerText: true });
  const [mark, nav] = await Promise.all(['wordmark', 'nav-help'].map(box));
  expect(Math.abs(middle(nav!) - middle(mark!)), 'one row at 800 px').toBeLessThan(12);
});

// Owner decisions 52, 54, 55 and 64: the pages' words are in their HTML, for a reader that runs no script.
const SUMMARY_STEPS = [
  'Pick your board.',
  'Drop an STL, 3MF or OBJ file, or try a sample.',
  'skadify finds the side that goes against the board and the way up, and places the hooks. Change anything you like.',
  'Download a 3MF or STL and print it.',
];

test('the pages’ words are in their HTML before any script runs', async ({ request }) => {
  const help = await (await request.get('/help/')).text();
  expect(help).toContain('<h1 data-testid="page-title">Help</h1>');
  expect(help).toContain('<h2 id="steps">The steps</h2>');
  expect(help).toContain('data-testid="footer"');
  const privacy = await (await request.get('/privacy/')).text();
  expect(privacy).toContain('<h1 data-testid="page-title">Privacy</h1>');
  expect(privacy).toContain('Remembering is on unless you switch it off here.');
  // What this device has saved is left out: the build cannot know it, and a reader that runs no script would take it
  // for fact.
  expect(privacy).not.toContain('data-testid="privacy-remember"');
  expect(privacy).not.toContain('data-testid="privacy-storage-state"');
  const home = await (await request.get('/')).text();
  const noscript = /<noscript>([\s\S]*?)<\/noscript>/.exec(home)?.[1] ?? '';
  expect(noscript).toContain('<h1>skadify: hang your 3D prints on a wall board</h1>');
  for (const step of SUMMARY_STEPS) expect(noscript).toContain(`<li>${step}</li>`);
  expect(noscript).toContain('Everything happens in your browser. Your model is never uploaded.');
  expect(noscript).toContain('skadify runs in your browser and needs JavaScript.');
  // The app's own root stays empty: the app renders into it.
  expect(home).toContain('<div id="app"></div>');
});

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('Help and Privacy show their content and header, and the home page its summary', async ({ page }) => {
    await page.goto('/help/');
    await expect(page.getByTestId('page-title')).toHaveText('Help');
    await expect(page.getByRole('heading', { name: 'The steps' })).toBeVisible();
    await expect(page.getByTestId('wordmark')).toBeVisible();
    await expect(page.getByTestId('footer-text')).toHaveText(FOOTER);
    await page.goto('/privacy/');
    await expect(page.getByTestId('page-title')).toHaveText('Privacy');
    await expect(page.getByTestId('privacy-limits').locator('> li')).toHaveCount(7);
    await expect(page.getByTestId('privacy-remember')).toHaveCount(0);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'skadify: hang your 3D prints on a wall board' })).toBeVisible();
    await expect(page.locator('.static-summary li')).toHaveText(SUMMARY_STEPS);
    // By class: Playwright's text search skips what is inside <noscript>, scripting off or not.
    await expect(page.locator('.static-summary-js')).toHaveText('skadify runs in your browser and needs JavaScript.');
    await expect(page.locator('.static-summary-js')).toBeVisible();
    await expect(page.locator('.static-summary a')).toHaveText(['Help', 'Privacy', 'Fit test']);
    await expect(page.locator('.static-summary a').first()).toHaveAttribute('href', './help/');
  });
});

test('with JavaScript on, each page is drawn once, the stored switch shows, and the summary does not', async ({ page }) => {
  for (const path of ['/help/', '/privacy/']) {
    await page.goto(path);
    await expect(page.getByTestId('header-version')).toBeVisible();
    await expect(page.locator('#app > header')).toHaveCount(1);
    await expect(page.locator('#app > main')).toHaveCount(1);
    await expect(page.locator('#app > footer')).toHaveCount(1);
  }
  // The build leaves the switch out; the script adds it as stored: a browser that stored "off" sees off.
  await page.addInitScript(([key, off]) => localStorage.setItem(key, off), [SETTINGS_KEY, REMEMBER_OFF] as const);
  await page.goto('/privacy/');
  await expect(page.getByTestId('privacy-remember')).not.toBeChecked();
  await expect(page.getByTestId('privacy-storage-state')).toHaveAttribute('data-state', 'off');
  await page.goto('/');
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(page.locator('.static-summary')).toBeHidden();
});

// Owner decision 69: the AGPL's notices one click away. Every page's footer links the Privacy page's licence section,
// whose words are the owner's, verbatim; its links open GitHub in a new tab, and the third-party notices are the site's.
const LICENCE_TEXT =
  'skadify is © Jesung Park and free software: you may share and change it under the GNU Affero General Public License, version 3 only. It comes with no warranty. The licence and the source code are on GitHub. Other terms are available on request. The licences of the code skadify uses from others are in THIRD_PARTY_LICENSES.txt.';

test('every page’s footer links the licence, whose section says it in the owner’s words', async ({ page, request }) => {
  for (const path of ['/', '/help/', '/privacy/', '/fit-test/']) {
    await page.goto(path);
    const link = page.getByTestId('footer-licence').first();
    await expect(link).toHaveText('Licence');
    expect(new URL((await link.getAttribute('href')) ?? '', page.url()).pathname + new URL((await link.getAttribute('href')) ?? '', page.url()).hash).toBe('/privacy/#licence');
  }
  await page.goto('/help/');
  await page.getByTestId('footer-licence').click();
  await expect(page).toHaveURL(/\/privacy\/#licence$/);
  await expect(page.getByRole('heading', { name: 'Licence' })).toBeInViewport();
  const section = page.getByTestId('privacy-licence');
  await expect(section).toHaveText(LICENCE_TEXT);
  const links = section.locator('a');
  await expect(links).toHaveText(['licence', 'source code', 'Other terms', 'THIRD_PARTY_LICENSES.txt']);
  const hrefs = await links.evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  expect(hrefs).toEqual([
    'https://github.com/jesung/skadify/blob/main/LICENSE',
    'https://github.com/jesung/skadify',
    'https://github.com/jesung/skadify/blob/main/COMMERCIAL.md',
    new URL('/THIRD_PARTY_LICENSES.txt', page.url()).href,
  ]);
  for (const n of [0, 1, 2]) {
    await expect(links.nth(n)).toHaveAttribute('target', '_blank');
    await expect(links.nth(n)).toHaveAttribute('rel', 'noopener noreferrer');
  }
  const notices = await request.get('/THIRD_PARTY_LICENSES.txt');
  expect(notices.status()).toBe(200);
  expect(await notices.text()).toContain('==== preact ');
});
