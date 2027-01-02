// The guided flow (app/guided.ts; storyboard in docs/launch/design/storyboard): the page at `/`, where every spec runs
// (GF1). Its cards' own tests, then the pins of what the nine-step panels still do for it, and the guided tests that took
// the place of those panels' specs.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ALLOWED_KEYS, REMEMBER_OFF, SETTINGS_KEY, today } from '../src/app/settings.ts';
import { binaryStl, binOnPlate, box, tray } from '../test/fixtures/gen.ts';
import { sampleBinFile } from '../test/fixtures/sampleBin.ts';
import { answerUse, built, cardReady, dropFile, dropLargeStl, dropTo, engineReady, holdableWorker, inDrawer, looksGood, openFit, openGuided, openHandPlacement, openModelDrawer, openSideList, pickBoardCard, workspace, seated, toDownload, viewerReady } from './helpers.ts';

const ready = async (page: Page, id: string, timeout = 60_000): Promise<void> => {
  await expect(page.getByTestId(id)).toBeEnabled({ timeout });
};

test('board, file, Looks good, use, Looks good, download: six presses @phone', async ({ page, baseURL }) => {
  // No upload on the guided path either: every request is a GET of the site's own files (the CSP forbids the rest;
  // e2e/privacy.spec.ts proves the rule itself).
  const requests: string[] = [];
  page.on('request', (r) => requests.push(`${r.method()} ${new URL(r.url()).origin}`));
  // The stopped card is for work that stopped: it never shows on a run where nothing did, not even for a frame.
  await page.addInitScript(() => {
    const w = window as unknown as { stoppedSeen: number };
    w.stoppedSeen = 0;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="g-stopped"]')) w.stoppedSeen++;
    }).observe(document, { subtree: true, childList: true });
  });
  await page.goto('/');
  // Nothing of the nine-step frame shows: no step list, no side panel.
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(page.getByTestId('sidebar')).toBeHidden();
  // The paragraph about this device sits with the board pictures, whose pick is stored (owner decision 28), and the
  // version line shows.
  await expect(page.getByTestId('g-board').locator('.device-note')).toBeVisible();
  await expect(page.getByTestId('g-board').getByTestId('version')).toHaveText(/^Version \d+\.\d+\.\d+ /);
  // At the foot of the view, at the right, not just under the cards (owner, 2026-12-18).
  const view = await page.getByTestId('g-board').boundingBox();
  const line = await page.getByTestId('g-board').getByTestId('version').boundingBox();
  const cards = await page.locator('.g-boards').boundingBox();
  expect(view && line && cards && view.y + view.height - (line.y + line.height) < 20 && view.x + view.width - (line.x + line.width) < 40 && line.y - (cards.y + cards.height) > 60).toBe(true);
  await page.getByTestId('g-board-skadis').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await page.getByTestId('g-sample-planter').click();
  // Side and way up, chosen by skadify and shown: the side is filled, and one press confirms both.
  await ready(page, 'g-seat-good');
  await expect(page.getByTestId('g-seat').locator('.g-help')).toHaveText('skadify picked this side and this way up: it keeps the opening facing up.');
  await expect.poll(async () => Number(await page.locator('[data-testid="viewer"] canvas').getAttribute('data-filled'))).toBeGreaterThan(0);
  await expect(page.getByTestId('g-rotate')).toBeHidden();
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-rarely').click();
  // The hooks, picked for the answer and named with the reason.
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 60_000 });
  await page.getByTestId('g-hooks-good').click();
  // Fit and Print are not asked: the download card is next.
  await ready(page, 'g-download-go');
  await expect(page.getByTestId('g-download')).toContainText('Ready to print');
  const download = page.waitForEvent('download');
  await page.getByTestId('g-download-go').click();
  expect((await download).suggestedFilename()).toBe('sample-planter-skadis-hook.3mf');
  await expect(page.getByTestId('g-after')).toContainText('Saved');
  // The version stays in sight through the flow, beside the wordmark (owner decision 42), where the footer is gone.
  await expect(page.getByTestId('header-version')).toBeVisible();
  await expect(page.getByTestId('version')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { stoppedSeen: number }).stoppedSeen)).toBe(0);
  const own = `GET ${new URL(baseURL ?? '').origin}`;
  expect(requests.filter((r) => r !== own && !r.startsWith('GET null'))).toEqual([]);
});

// Owner, 2026-12-18: three named samples below Choose a file, each with a small picture of its model, on a phone as on a
// desktop (both projects run this).
test('the drop card: Choose a file, then the three samples below it with their pictures, each a full tap high @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  await page.goto('/');
  // On a phone the view has its full height before a model too, not the nine-step panels' 40 % (owner, 2026-12-18).
  if (phone) {
    expect((await page.getByTestId('stage').boundingBox())!.height).toBeGreaterThanOrEqual(480);
    expect((await page.getByTestId('g-board').boundingBox())!.height).toBeGreaterThanOrEqual(480);
  }
  await page.getByTestId('g-board-skadis').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await expect(page.getByTestId('g-choose')).toHaveText('Choose a file');
  await expect(page.getByTestId('g-samples')).toHaveAccessibleName('Or try a sample:');
  const names = { planter: 'Wall planter', 'headphone-hanger': 'Headphone hanger', tray: 'Tray' };
  await expect(page.getByTestId('g-samples').getByRole('button')).toHaveText(Object.values(names));
  // Each picture is drawn from the shapes the page asked for when idle; it is decoration, the name is the label.
  for (const [id, name] of Object.entries(names)) {
    const button = page.getByTestId(`g-sample-${id}`);
    await expect(button.locator('svg.g-sample-pic path').first()).toBeAttached();
    await expect(button.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    await expect(button).toHaveAccessibleName(name);
  }
  if (phone) expect((await page.getByTestId('stage').boundingBox())!.height).toBeGreaterThanOrEqual(480);
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const [choose, card, stage] = [await box('g-choose'), await box('g-drop'), await box('stage')];
  const tops = new Set<number>();
  for (const id of Object.keys(names)) {
    const b = await box(`g-sample-${id}`);
    expect(b.y, id).toBeGreaterThanOrEqual(choose.y + choose.height);
    expect(b.height, id).toBeGreaterThanOrEqual(44);
    tops.add(Math.round(b.y));
  }
  // The three on one row.
  expect(tops.size).toBe(1);
  expect(choose.height).toBeGreaterThanOrEqual(44);
  // The card is whole inside the view.
  expect(card.x).toBeGreaterThanOrEqual(stage.x);
  expect(card.y).toBeGreaterThanOrEqual(stage.y);
  expect(card.x + card.width).toBeLessThanOrEqual(stage.x + stage.width + 0.5);
  expect(card.y + card.height).toBeLessThanOrEqual(stage.y + stage.height + 0.5);
  // and clear of the status line at the foot of the view.
  expect(card.y + card.height).toBeLessThanOrEqual((await box('status-text')).y);
  // The pictures' drawing order and seams are checked by eye on these, in both schemes.
  await info.attach(`drop-card-${info.project.name}-light`, { body: await page.getByTestId('g-drop').screenshot(), contentType: 'image/png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await info.attach(`drop-card-${info.project.name}-dark`, { body: await page.getByTestId('g-drop').screenshot(), contentType: 'image/png' });
});

test('the tray, from its button to its download @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-tray').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-rarely').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 60_000 });
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  const download = page.waitForEvent('download');
  await page.getByTestId('g-download-go').click();
  expect((await download).suggestedFilename()).toBe('sample-tray-skadis-hook.3mf');
});

test('a plain tray, dropped: seated by a long wall with its opening up, not by its floor (§6.6) @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  // 200 × 150 × 30 with no back plate: its floor is five times the area of a long wall.
  await dropFile(page, 'tray.stl', binaryStl(await tray()));
  await ready(page, 'g-seat-good');
  await expect(page.getByTestId('g-seat').locator('.g-help')).toHaveText('skadify picked this side and this way up: it keeps the opening facing up.');
  // The long wall at y = 0 is on the board and the arrow points along the opening, the file's +Z here.
  await expect(page.getByTestId('mount-face')).toHaveText('Back: the −Y side');
  const canvas = page.locator('[data-testid="viewer"] canvas');
  await expect(canvas).toHaveAttribute('data-arrow', '1');
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await expect.poll(async () => Number(await canvas.getAttribute('data-filled'))).toBeGreaterThan(0);
});

test('a sample whose shapes file cannot be had says so, and the drop card stays @phone', async ({ page }) => {
  // The page asks for the shapes when idle (app/sample.ts); here every such request fails.
  await page.route(/\/assets\/sampleShapes-[\w-]+\.js$/, (route) => route.abort());
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  // No pictures without the shapes: the names stand alone.
  await expect(page.getByTestId('g-samples').getByRole('button')).toHaveText(['Wall planter', 'Headphone hanger', 'Tray']);
  await expect(page.getByTestId('g-samples').locator('svg')).toHaveCount(0);
  await page.getByTestId('g-sample-planter').click();
  await expect(page.getByTestId('load-error-message')).toHaveText('Something went wrong inside skadify.');
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await expect(page.getByTestId('g-samples')).toBeVisible();
});

test('a file that cannot be read says so over the board pictures @phone', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('g-board')).toBeVisible();
  const dataTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([1, 2, 3])], 'broken.stl'));
    return transfer;
  });
  await page.dispatchEvent('body', 'drop', { dataTransfer });
  const banner = page.getByTestId('load-error');
  await expect(banner).toBeVisible();
  // Not under the card: the banner's own middle is what a click there hits.
  const box = await banner.boundingBox();
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.closest('[data-testid="load-error"]') !== null, [(box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2]);
  expect(hit).toBe(true);
});

test('another Use answer picks the hooks again, before and after Looks good @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-planter').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  // Light to heavy, in reading order (owner decision 56): each answer to the right of the one before on its row, or on
  // a row below it (a phone wraps them).
  const answers = page.getByTestId('g-use').locator('.g-answer');
  await expect(answers).toHaveText(['It’s light and I move it around', 'Things sit in it; I rarely pull at it', 'I pull things out of it often']);
  const boxes = await answers.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, bottom: r.bottom }; }));
  for (let i = 1; i < boxes.length; i++) {
    const [a, b] = [boxes[i - 1]!, boxes[i]!];
    expect(b.y >= a.bottom - 1 || (Math.abs(b.y - a.y) < 2 && b.x > a.x), `answer ${i + 1} reads after answer ${i}`).toBe(true);
  }
  await page.getByTestId('g-use-rarely').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 60_000 });
  await page.getByTestId('g-step-use').click();
  await page.getByTestId('g-use-light').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top hooks only', { timeout: 60_000 });
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  await page.getByTestId('g-step-use').click();
  await page.getByTestId('g-use-rarely').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 60_000 });
});

test('"No, this isn’t right" opens the way to change it, and nothing else does @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-planter').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-no').click();
  await expect(page.getByTestId('g-rotate-cw')).toHaveAccessibleName('Rotate 90° clockwise');
  await expect(page.getByTestId('g-rotate-ccw')).toHaveAccessibleName('Rotate 90° counterclockwise');
  // The keyboard's way to another side: the list, in a drawer; Close leads back.
  await page.getByTestId('g-side-list').click();
  await expect(page.locator('section[data-step="side"]')).toBeVisible();
  await page.getByTestId('g-drawer-close').click();
  await expect(page.getByTestId('g-seat')).toBeVisible();
  await page.getByTestId('g-rotate-cw').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-rotate-ccw').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-unsure').click();
  await expect(page.getByTestId('g-hooks')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('g-hooks-no').click();
  // The other arrangements, as pictures; a click shows one on the part and it is the one built.
  await expect(page.getByTestId('g-alts').locator('.g-alt')).not.toHaveCount(0);
  await page.getByTestId('g-alt-1').click();
  await expect(page.getByTestId('g-alt-1')).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  // The slicer decides the print position (owner, 2026-12-18): the card names none and offers none. The one exception
  // is the button "My model will be printed sideways with supports" (owner decision 85, which amends decision 37),
  // which stands in the heading (owner decision 90): the bar holds none of these words, and in the heading they are
  // in that button's own text only.
  await expect(page.getByTestId('g-download')).toContainText('The part lies as it does in your file.');
  await expect(page.getByTestId('g-download').locator('.g-head [data-testid="g-sideways"]')).toHaveText('My model will be printed sideways with supports');
  await expect(page.getByTestId('g-download').locator('.g-bar')).not.toContainText(/support|turn the part|position/i);
  const besides = await page.getByTestId('g-download').evaluate((card) => {
    const copy = card.cloneNode(true) as Element;
    copy.querySelector('[data-testid="g-sideways"]')?.remove();
    return { card: copy.textContent ?? '', head: copy.querySelector('.g-head')?.textContent ?? '' };
  });
  expect(besides.head).toContain('The part lies as it does in your file.');
  expect(besides.head).not.toMatch(/support|turn the part|position/i);
  expect(besides.card).not.toMatch(/support|turn the part|position/i);
  await expect(page.getByTestId('g-print')).toHaveCount(0);
  // Fit is behind a link: the panel opens as a drawer and its button leads back.
  await page.getByTestId('g-fit').click();
  await expect(page.getByTestId('panel-fit')).toBeVisible();
  // Hook width rises left to right, 4.4 to 4.7 (owner decision 79): the ends read their numbers.
  await page.getByTestId('fit-adjust-open').click();
  await page.getByTestId('fit-adjust-range').focus();
  await page.keyboard.press('Home');
  await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.4 mm');
  await expect(page.locator('.fit-adjust-row > span').first()).toHaveText('4.4');
  await page.keyboard.press('End');
  await expect(page.getByTestId('fit-adjust-value')).toHaveText('4.7 mm');
  await page.getByTestId('g-drawer-close').click();
  await expect(page.getByTestId('g-download')).toBeVisible();
});

test('the card is a flat bar at the foot of the view: Back, the decline, Looks good', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-planter').click();
  await ready(page, 'g-seat-good');
  // Left to right, on one line, at the foot of the view; the part has the rest of it.
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const [back, no, good, stage] = [await box('g-back'), await box('g-seat-no'), await box('g-seat-good'), await box('stage')];
  expect(back.x + back.width).toBeLessThan(no.x);
  expect(no.x + no.width).toBeLessThan(good.x);
  const bar = (await page.locator('.g-bar').boundingBox())!;
  expect(bar.height).toBeLessThan(90);
  expect(Math.round(bar.y + bar.height)).toBe(Math.round(stage.y + stage.height));
  // What is coloured on the part is named.
  await expect(page.getByTestId('g-key')).toContainText('Side on the board');
  await expect(page.getByTestId('g-key')).toContainText('Where hooks could go');

  // Back walks the cards the way they came, and each goes on again from where it is.
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-seat-no')).toBeVisible();
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-back').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-often').click();
  await expect(page.getByTestId('g-hooks')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-use')).toBeVisible();
  await page.getByTestId('g-use-often').click();
  await ready(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  await page.getByTestId('g-back').click();
  await ready(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  await page.getByTestId('g-back').click();
  await page.getByTestId('g-back').click();
  await page.getByTestId('g-back').click();
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await page.getByTestId('g-keep').click();
  await ready(page, 'g-download-go');
});

/** The tip lies between the card's heading and its bar, touching neither. */
async function tipClear(page: Page): Promise<void> {
  const tip = (await page.getByTestId('g-tips').boundingBox())!;
  const head = (await page.locator('.g-head').boundingBox())!;
  const bar = (await page.locator('.g-bar').boundingBox())!;
  expect(tip.y).toBeGreaterThanOrEqual(head.y + head.height);
  expect(tip.y + tip.height).toBeLessThanOrEqual(bar.y);
}

/** From the board card to the after card: Skadis and the sample planter, Use answered, the hooks as offered. */
async function toAfter(page: Page, use: 'rarely' | 'often'): Promise<void> {
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-planter').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId(`g-use-${use}`).click();
  await ready(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  await expect(page.getByTestId('g-after')).toBeVisible();
}

/** The after card again: Back to the download card, and download. */
async function downloadAgain(page: Page): Promise<void> {
  await page.getByTestId('g-after-back').click();
  await ready(page, 'g-download-go');
  await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  await expect(page.getByTestId('g-after')).toBeVisible();
}

/**
 * Every tip in turn, by Next tip, until it wraps to the first: their ids. Each lies clear of the heading and the bar;
 * each link and source is a plain anchor in a new tab, to an allowlisted page or one of the site's own; with touch
 * every target of the box is at least 44 px.
 */
async function everyTip(page: Page, phone: boolean): Promise<string[]> {
  const allowlist = readFileSync(new URL('../tools/url-allowlist.txt', import.meta.url), 'utf8').split('\n');
  const tips = page.getByTestId('g-tips');
  const tip = page.getByTestId('g-tip');
  const seen: string[] = [];
  for (;;) {
    const id = (await tip.getAttribute('data-tip'))!;
    if (seen[0] === id) return seen;
    expect(seen.length).toBeLessThan(12);
    seen.push(id);
    for (const a of await tips.locator('a').all()) {
      await expect(a).toHaveAttribute('target', '_blank');
      await expect(a).toHaveAttribute('rel', 'noreferrer noopener');
      const href = (await a.getAttribute('href'))!;
      if (href.startsWith('./')) expect(['./fit-test/', './privacy/']).toContain(href);
      else expect(allowlist).toContain(href);
    }
    if (phone) {
      for (const target of await tips.locator('button, a').all()) {
        const b = (await target.boundingBox())!;
        expect(Math.min(b.width, b.height), `${id}: ${await target.innerText()}`).toBeGreaterThanOrEqual(44);
      }
    }
    await tipClear(page);
    await page.getByTestId('g-tip-next').click();
  }
}

// "Did you know?" (owner decisions 29, 58 and 72, GF15): one tip above the after card's bar. It asks nothing and
// requests nothing; Next tip wraps, each download starts on the next tip, and the × hides the tips until the page is
// loaded again, storing nothing. On Skadis the two hook tips come first; after "I pull things out of it often" the
// lock-plug tip never shows (its hooks card has said it), so there are nine.
test('the after card shows one tip at a time, which Next tip changes and the × hides for the visit @phone', async ({ page, baseURL }, info) => {
  const requests = new Set<string>();
  page.on('request', (r) => requests.add(new URL(r.url()).origin));
  await toAfter(page, 'often');
  const tips = page.getByTestId('g-tips');
  const tip = page.getByTestId('g-tip');
  await expect(tips.locator('#g-tips-title')).toHaveText('Did you know?');
  await expect(tip).toHaveAttribute('data-tip', 'hook-upright');
  await expect(tip.locator('.g-tip-title')).toHaveText('Built to print standing up');
  await expect(tip.getByTestId('g-tip-source')).toHaveText('skadify’s hook code (GitHub)');
  await expect(tip.getByTestId('g-tip-source')).toHaveAttribute('href', 'https://github.com/jesung/skadify/blob/main/src/systems/skadis.ts');
  await expect(page.getByTestId('g-tips-never')).toHaveText('Don’t show tips again');
  for (const id of ['g-after-back', 'g-another']) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
  expect(await everyTip(page, info.project.name === 'phone')).toEqual([
    'hook-upright',
    'hook-fit',
    'heat',
    'holes-print-small',
    'elephant-foot',
    'shrinkage',
    'creep',
    'private',
    'open',
  ]);
  // Wrapped to the first. The tips about skadify link the site's own privacy page and skadify's source; the fit test
  // is the site's own page too, in a new tab, so the part stays loaded here.
  await expect(tip).toHaveAttribute('data-tip', 'hook-upright');
  const link = async (id: string): Promise<[string | null, string | null]> => {
    while ((await tip.getAttribute('data-tip')) !== id) await page.getByTestId('g-tip-next').click();
    const a = page.getByTestId('g-tip-link');
    return [await a.textContent(), await a.getAttribute('href')];
  };
  expect(await link('holes-print-small')).toEqual(['Fit test page', './fit-test/']);
  expect(await link('private')).toEqual(['Privacy page', './privacy/']);
  await expect(page.getByTestId('g-tip-source')).toHaveCount(0);
  expect(await link('open')).toEqual(['Source code (GitHub)', 'https://github.com/jesung/skadify']);
  // The next download starts on the next tip.
  await downloadAgain(page);
  await expect(tip).toHaveAttribute('data-tip', 'hook-fit');
  // The × hides them, the focus goes to the card's title, and they stay hidden for the visit.
  await page.getByTestId('g-tips-close').click();
  await expect(tips).toHaveCount(0);
  await expect(page.getByTestId('g-tips-hidden')).toHaveCount(0);
  await expect(page.getByTestId('g-after').locator('#g-title')).toBeFocused();
  await downloadAgain(page);
  await expect(tips).toHaveCount(0);
  // Nothing was stored for it, and nothing was requested but the site's own files.
  const stored = await page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY);
  expect(JSON.parse(stored ?? '{}')).not.toHaveProperty('tips');
  expect([...requests]).toEqual([new URL(baseURL!).origin]);
  // A new visit shows them again, from the first.
  await toAfter(page, 'often');
  await expect(tip).toHaveAttribute('data-tip', 'hook-upright');
});

// The lock-plug tip (owner decisions 3, 57 and 58): first, and only where the layout as it stands leaves a lock plug its
// room and the hooks card did not already say so. Since GF14 the layout "I rarely pull at it" is given has the room.
test('the lock-plug tip shows first on the layout "rarely" is given, with its link and no source', async ({ page }) => {
  await toAfter(page, 'rarely');
  const tip = page.getByTestId('g-tip');
  await expect(tip).toHaveAttribute('data-tip', 'lock-plug');
  await expect(tip).toContainText('A lock plug in the slot may help.');
  const link = page.getByTestId('g-tip-link');
  await expect(link).toHaveText('Lock plugs to try (MakerWorld, untested by us)');
  await expect(link).toHaveAttribute('href', 'https://makerworld.com/en/models/92747');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noreferrer noopener');
  await expect(page.getByTestId('g-tip-source')).toHaveCount(0);
  expect(await everyTip(page, false)).toEqual([
    'lock-plug',
    'hook-upright',
    'hook-fit',
    'heat',
    'holes-print-small',
    'elephant-foot',
    'shrinkage',
    'creep',
    'private',
    'open',
  ]);
});

// "Don’t show tips again" (owner decision 72): stored as `tips: 'off'`, under its old name, while this device remembers
// choices. The paragraph about this device names it "tips hidden", and the box stays closed after a reload. With
// remembering off nothing is stored, and a line says the tips are hidden for this visit only.
test('"Don’t show tips again" is remembered as tips: off, and with remembering off a line says so and nothing is stored @phone', async ({ page }) => {
  await toAfter(page, 'rarely');
  await page.getByTestId('g-tips-never').click();
  await expect(page.getByTestId('g-tips')).toHaveCount(0);
  await expect(page.getByTestId('g-tips-hidden')).toHaveCount(0);
  await expect(page.getByTestId('g-after').locator('#g-title')).toBeFocused();
  const stored = async (): Promise<string | null> => page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY);
  expect(JSON.parse((await stored()) ?? '{}')).toEqual({ board: 'skadis', use: 'stays-put', tips: 'off', changed: today() });
  // The paragraph about this device names it: at once (`controller.settingsChanged`) in the app's own, which stands
  // behind the card here, then in Fit's drawer, from the download card, and on the next visit.
  const remembered = 'Your choices are remembered here too (board, use, tips hidden).';
  await expect(page.getByTestId('device-note')).toHaveAttribute('data-saved', 'board use tips');
  await expect(page.getByTestId('device-note')).toContainText(remembered);
  await page.getByTestId('g-after-back').click();
  await ready(page, 'g-download-go');
  await openFit(page);
  await expect(page.getByTestId('panel-fit').getByTestId('device-note')).toContainText(remembered);
  await page.getByTestId('g-drawer-close').click();
  await ready(page, 'g-download-go');
  await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  await expect(page.getByTestId('g-after')).toBeVisible();
  await expect(page.getByTestId('g-tips')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('g-board').getByTestId('device-note')).toContainText(remembered);
  await toAfter(page, 'rarely');
  await expect(page.getByTestId('g-tips')).toHaveCount(0);
  // Remembering switched off: the tips show again, "Don’t show tips again" stores nothing, and the line says so.
  await page.evaluate(([key, off]) => localStorage.setItem(key, off), [SETTINGS_KEY, REMEMBER_OFF] as const);
  await toAfter(page, 'rarely');
  await expect(page.getByTestId('g-tips')).toBeVisible();
  await page.getByTestId('g-tips-never').click();
  const line = page.getByTestId('g-tips-hidden');
  await expect(line).toHaveText('Tips hidden for this visit. Your choices are not remembered, so they’ll be back next time.');
  await expect(line).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('g-tips')).toHaveCount(0);
  expect(await stored()).toBe(REMEMBER_OFF);
  // Hidden for the visit: the next download shows neither the box nor the line.
  await downloadAgain(page);
  await expect(page.getByTestId('g-tips')).toHaveCount(0);
  await expect(line).toHaveCount(0);
  expect(await stored()).toBe(REMEMBER_OFF);
});

// A failed save of "Don’t show tips again" removes the whole stored record (saveSettings), as any failed write does:
// the line says the tips are back next time, and the paragraph about this device stops naming what was remembered.
test('"Don’t show tips again" with the browser’s storage full: the line says so, and nothing is named as remembered', async ({ page }) => {
  await toAfter(page, 'rarely');
  const note = page.getByTestId('device-note');
  await expect(note).toHaveAttribute('data-saved', 'board use');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await page.getByTestId('g-tips-never').click();
  await expect(page.getByTestId('g-tips-hidden')).toHaveText('Tips hidden for this visit. This browser couldn’t save that, so they’ll be back next time.');
  expect(await page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY)).toBeNull();
  // No paragraph names anything any more (the app's own one goes, with nothing stored).
  await expect(page.locator('[data-testid="device-note"]:not([data-saved=""])')).toHaveCount(0);
});

// Owner, 2026-12-18, on a Samsung S22: "the 'Looks good!' and 'back' buttons are pushed below the fold". At 360 px the
// header and the step strip wrap; the page keeps the screen's height and the view takes what is left, so the bar is on
// the screen, and the board screen scrolls in its own box (TODO GF10). 360 × 648: the S22's window under Chrome's bars.
test('on a narrow phone the bar is on the screen, every card, and the page itself never scrolls @phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 648 });
  await page.goto('/');
  const onScreen = async (id: string): Promise<void> => {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(648);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(648);
  };
  // The board screen: its list scrolls in its own box, which ends at the screen's foot.
  await expect(page.getByTestId('g-board-skadis')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(648);
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-tray').click();
  await ready(page, 'g-seat-good');
  await onScreen('g-seat-good');
  await onScreen('g-back');
  await page.getByTestId('g-seat-good').click();
  await expect(page.getByTestId('g-use')).toBeVisible();
  await onScreen('g-use-rarely');
  await page.getByTestId('g-use-rarely').click();
  await ready(page, 'g-hooks-good');
  await onScreen('g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  await onScreen('g-download-go');
  // The after card with each of its tips (GF15), the longest among them: the tip sits on the bar and under the
  // heading, and pushes nothing.
  await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  await expect(page.getByTestId('g-tips')).toBeVisible();
  const heights: Record<string, number> = {};
  for (;;) {
    const id = (await page.getByTestId('g-tip').getAttribute('data-tip'))!;
    if (id in heights) break;
    heights[id] = Math.round((await page.getByTestId('g-tips').boundingBox())!.height);
    await onScreen('g-another');
    await onScreen('g-after-back');
    await tipClear(page);
    await page.getByTestId('g-tip-next').click();
  }
  // Every tip there is on Skadis: this layout leaves a lock plug its room.
  expect(Object.keys(heights)).toHaveLength(10);
  const longest = Object.entries(heights).sort((x, y) => y[1] - x[1])[0]!;
  test.info().annotations.push({ type: 'longest tip at 360 × 648', description: `${longest[0]}, ${longest[1]} px` });
  await page.getByTestId('g-after-back').click();
  await ready(page, 'g-download-go');
  // 'often' (GF14): the hooks card grows by the lock-plug notes under its help line; its bar stays on the screen.
  await page.getByTestId('g-back').click();
  await ready(page, 'g-hooks-good');
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-use')).toBeVisible();
  await page.getByTestId('g-use-often').click();
  await ready(page, 'g-hooks-good');
  await expect(page.getByTestId('g-hooks-lock')).toBeVisible();
  await onScreen('g-hooks-good');
  await onScreen('g-back');
  await onScreen('g-hooks-lock');
});

// GF14 (owner decisions 57 and 68): no Lock-plug ready layout. After "I pull things out of it often" the hooks card picks
// Top and bottom hooks and, while its top hooks leave room for a lock plug, says so under its help line: the room line,
// a plain link to plugs that fit, and that they are not test-printed. The link opens another site in a new tab; the page
// never requests it.
test('"often" shows the lock-plug note on the hooks card; "rarely" does not @phone', async ({ page }, info) => {
  const origin = new URL(test.info().project.use.baseURL ?? 'http://localhost:4173').origin;
  const navigations: string[] = [];
  const foreign: string[] = [];
  page.on('framenavigated', (frame) => frame === page.mainFrame() && navigations.push(frame.url()));
  page.on('request', (r) => new URL(r.url()).origin !== origin && !r.url().startsWith('blob:') && !r.url().startsWith('data:') && foreign.push(r.url()));
  const popups: Page[] = [];
  page.context().on('page', (p) => popups.push(p));
  await openGuided(page);
  await pickBoardCard(page);
  await toUseCard(page);
  await page.getByTestId('g-use-often').click();
  await ready(page, 'g-hooks-good');
  const card = page.getByTestId('g-hooks');
  await expect(card.locator('.g-help')).toHaveText('Top and bottom hooks: only a lock plug stops it lifting off when you pull things out.');
  const notes = page.getByTestId('g-hooks-lock');
  await expect(notes).toBeVisible();
  await expect(notes.locator('[data-lock="height"]')).toHaveText(/^Room for a lock plug: about \d+\.\d mm is free above each top hook\.$/);
  const link = notes.locator('a');
  await expect(link).toHaveText('Lock plugs that fit (MakerWorld, new tab)');
  await expect(link).toHaveAttribute('href', 'https://makerworld.com/en/models/92747');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /\bnoreferrer\b/);
  await expect(notes.locator('[data-lock="untested"]')).toHaveText('skadify has not test-printed these plugs.');
  // Under the help line, in the card's heading.
  await expect(card.locator('.g-head .g-help + .lock-notes')).toHaveCount(1);
  if (info.project.name === 'phone') expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  // The drawer's picked summary says the same.
  const line = (await notes.locator('[data-lock="height"]').textContent()) ?? '';
  await openHandPlacement(page);
  await expect(page.getByTestId('hooks-picked-lock').locator('[data-lock="height"]')).toHaveText(line);
  // Close leads back to the pictures, Back to the hooks card, Back again to Use.
  await page.getByTestId('g-drawer-close').click();
  await expect(page.getByTestId('g-alts')).toBeVisible();
  await page.getByTestId('g-back').click();
  await expect(card).toBeVisible();
  await page.getByTestId('g-back').click();
  // 'rarely' on the same part: the same layout, its own reason, no notes.
  await expect(page.getByTestId('g-use')).toBeVisible();
  await page.getByTestId('g-use-rarely').click();
  await ready(page, 'g-hooks-good');
  await expect(card.locator('.g-help')).toHaveText('Top and bottom hooks: steady, but it lifts off if pulled straight up.');
  await expect(page.getByTestId('g-hooks-lock')).toHaveCount(0);
  // Nothing was fetched from the link's site, no tab opened, and the main frame stayed on the origin.
  expect(foreign).toEqual([]);
  expect(popups).toEqual([]);
  expect(navigations.every((url) => new URL(url).origin === origin)).toBe(true);
  expect(new URL(page.url()).origin).toBe(origin);
});

// README's "Flight mode" check, as a user would run it: load the page, wait for the geometry engine, go offline, and
// keep using it. A dropped file goes from the drop to its download with the network off, so every file the flow needs
// was loaded before: nothing the flow asks for after the load may fail.
test('offline after the load: a dropped file goes from the drop to its download @phone', async ({ page, context }) => {
  await page.goto('/');
  await engineReady(page);
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(new URL(r.url()).pathname));
  await page.getByTestId('g-board-skadis').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await dropFile(page, 'tray.stl', binaryStl(await tray()));
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-rarely').click();
  await ready(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  const download = page.waitForEvent('download');
  await page.getByTestId('g-download-go').click();
  expect((await download).suggestedFilename()).toBe('tray-skadis-hook.3mf');
  await expect(page.getByTestId('g-after')).toContainText('Saved');
  expect(failed).toEqual([]);
});

// Owner decision 53: on a phone the step strip is one line, the five numbers with the current step's name beside its
// number; the other names stay each button's accessible name. With touch each number is a 44 px target.
test('on a phone the step strip is one line, naming the step you are on @phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.goto('/');
  const strip = page.getByTestId('g-steps');
  const keys = ['board', 'part', 'use', 'hooks', 'download'] as const;
  const names = ['Board', 'Your part', 'Use', 'Hooks', 'Download'];
  const check = async (now: (typeof keys)[number]): Promise<void> => {
    for (const width of [320, 360, 375, 390, 412, 440]) {
      await page.setViewportSize({ width, height: 800 });
      const boxes = await Promise.all(keys.map(async (k) => (await page.getByTestId(`g-step-${k}`).boundingBox())!));
      for (const b of boxes) {
        expect(Math.abs(b.y - boxes[0]!.y), `${width} px: one line`).toBeLessThan(1);
        expect(Math.min(b.width, b.height), `${width} px: a 44 px target`).toBeGreaterThanOrEqual(44);
      }
      expect((await strip.boundingBox())!.height, `${width} px: one line high`).toBeLessThanOrEqual(46);
      for (const [i, k] of keys.entries()) {
        const name = page.getByTestId(`g-step-${k}`).locator('.g-step-name');
        await expect(page.getByTestId(`g-step-${k}`)).toHaveAccessibleName(names[i]!);
        if (k === now) await expect(name).toBeVisible();
        else expect(await name.evaluate((el) => el.getBoundingClientRect().width), `${width} px: ${k}'s name off screen`).toBeLessThanOrEqual(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width} px: no sideways scroll`).toBeLessThanOrEqual(0);
    }
  };
  await check('board');
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-tray').click();
  await ready(page, 'g-seat-good');
  await check('part');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-rarely').click();
  await ready(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  await check('download');
});

// The waiting card's bar covers the status strip, Cancel and all: the card has its own while the work can be cancelled,
// pressed here as a mouse or a finger does (Playwright clicks only what is on top), and the drop card comes back.
test('a file being read can be cancelled from its card @phone', async ({ page }) => {
  await page.goto('/');
  await engineReady(page);
  await page.getByTestId('g-board-skadis').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  await dropLargeStl(page, 4_000_000);
  await expect(page.getByTestId('status-text')).toHaveText('WORKING: reading the model', { timeout: 10_000 });
  await expect(page.getByTestId('g-wait')).toContainText('Reading your file');
  await page.getByTestId('g-cancel').click();
  await expect(page.getByTestId('g-drop')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('g-cancel')).toHaveCount(0);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
});

// Owner decision 61: cancelling a new file's load returns to where you were. The part on screen keeps its layouts, so
// its hooks card comes back as it was, not "That stopped before it finished".
test('a new file cancelled while it loads leaves the last part’s hooks card as it was', async ({ page }) => {
  await page.goto('/');
  await engineReady(page);
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-tray').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-rarely').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 60_000 });
  await ready(page, 'g-hooks-good');
  await dropLargeStl(page, 4_000_000);
  await expect(page.getByTestId('g-wait')).toContainText('Reading your file', { timeout: 10_000 });
  await page.getByTestId('g-cancel').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 10_000 });
  await expect(page.getByTestId('g-hooks-good')).toBeEnabled();
  await expect(page.getByTestId('g-stopped')).toHaveCount(0);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  // And it goes on as before: its download is the tray's.
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  const download = page.waitForEvent('download');
  await page.getByTestId('g-download-go').click();
  expect((await download).suggestedFilename()).toBe('sample-tray-skadis-hook.3mf');
});

/** The centre of the lowest hole mark drawn. */
const lowestMark = (page: Page): Promise<number> =>
  page.locator('[data-testid="hole-mark"]:not([hidden])').evaluateAll((els) => Math.max(...els.map((el) => { const r = el.getBoundingClientRect(); return r.y + r.height / 2; })));

// Owner decision 60: on a phone, placing hooks by hand is a sheet over the lower part of the screen, and the view fits
// the holes above it, so an empty hole is tapped where it is drawn (Playwright taps only what is on top) and adds a hook.
test('on a phone, hooks are placed by hand on the board above the sheet @phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-planter').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-rarely').click();
  await ready(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-no').click();
  await page.getByTestId('g-manual').click();
  const sheet = page.getByTestId('sidebar');
  await expect(sheet).toBeVisible();
  const view = page.viewportSize()!;
  const box = (await sheet.boundingBox())!;
  expect(box.y, 'the sheet covers the lower part only').toBeGreaterThan(view.height * 0.5);
  expect(Math.round(box.width)).toBe(view.width);
  const marks = page.locator('[data-testid="hole-mark"]:not([hidden])');
  await expect(marks.first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => lowestMark(page), { message: 'every hole drawn above the sheet' }).toBeLessThan(box.y);
  const rows = page.locator('[data-testid^="hook-row-"]');
  const before = await rows.count();
  // Marks let the pointer through to the view: a tap at a free hole's centre lands on the view, not on the sheet.
  const free = (await page.locator('[data-testid="hole-mark"][data-kind="free"]:not([hidden])').first().boundingBox())!;
  const [x, y] = [free.x + free.width / 2, free.y + free.height / 2];
  expect(await page.evaluate(([px, py]) => !!document.elementFromPoint(px!, py!)?.closest('[data-testid="stage"]'), [x, y]), 'the hole is on the view').toBe(true);
  await page.touchscreen.tap(x, y);
  await expect(rows).toHaveCount(before + 1);
});

// The same from the hooks card itself: on a slot board "No, this isn't right" opens hand placement at once, from the
// card's short bar; the holes are framed above the sheet once it is laid out, not above the bar it replaced.
test('on a phone, hand placement opened from the hooks card frames the holes above the sheet @phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.goto('/');
  await page.getByTestId('g-board-multiboard').click();
  await page.getByTestId('g-sample-planter').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await ready(page, 'g-hooks-no');
  await page.getByTestId('g-hooks-no').click();
  const sheet = page.getByTestId('sidebar');
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId('g-manual')).toHaveCount(0);
  const box = (await sheet.boundingBox())!;
  await expect(page.locator('[data-testid="hole-mark"]:not([hidden])').first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => lowestMark(page), { message: 'every hole drawn above the sheet' }).toBeLessThan(box.y);
});

// Owner decision 59: with no 3D view the guided page cannot go on; a page in the cards' place says why and what to do.
test('without WebGL the guided page explains how to turn 3D graphics on @phone', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return ['webgl', 'webgl2', 'experimental-webgl'].includes(type) ? null : Reflect.apply(getContext, this, [type, ...rest]);
    } as typeof getContext;
  });
  await page.goto('/');
  const notice = page.getByTestId('no-view');
  await expect(notice).toHaveAttribute('data-kind', 'unavailable', { timeout: 15_000 });
  await expect(notice.getByRole('heading')).toHaveText('skadify needs a 3D view');
  await expect(notice).toContainText('Use graphics acceleration when available');
  await expect(notice).toContainText('Use hardware acceleration when available');
  await expect(notice).toContainText('Lockdown Mode');
  // Nothing goes on without the view: no board card, no drop card, no step strip; the header stays.
  await expect(page.getByTestId('g-board-skadis')).toHaveCount(0);
  await expect(page.getByTestId('g-drop')).toHaveCount(0);
  await expect(page.locator('.g-steps')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Help' })).toBeVisible();
  // The page fits a phone's width.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a 3D view that fails to load offers a reload in the cards’ place', async ({ page }) => {
  await page.route('**/assets/viewer-*.js', (route) => route.abort());
  await page.goto('/');
  const notice = page.getByTestId('no-view');
  await expect(notice).toHaveAttribute('data-kind', 'failed', { timeout: 15_000 });
  await expect(notice.getByRole('heading')).toHaveText('The 3D view didn’t load');
  await expect(page.getByTestId('g-board-skadis')).toHaveCount(0);
  // The reload loads the page again, the view with it.
  await page.unroute('**/assets/viewer-*.js');
  await page.getByTestId('no-view-reload').click();
  await expect(page.getByTestId('viewer')).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
  await expect(page.getByTestId('no-view')).toHaveCount(0);
});

// ── Pins for GF1's third landing: work the nine-step panels did for `/`. ──
// Two effects of the nine-step panels did work for `/` and moved to `ui/Guided.tsx` before those panels went (GF1, the
// third landing): each test below fails with its effect gone.
// The seat card asks for the example of the pose shown (controller.exampleFor), which its Looks good! waits for
// (canConfirmHangs): a fresh drop is confirmed once its example is drawn.
test('a fresh drop: the seat card’s Looks good! is enabled once the example of the pose shown is drawn @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropFile(page, 'tray.stl', binaryStl(await tray()));
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
  await cardReady(page, 'g-seat-good');
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).not.toHaveAttribute('data-example-triangles', '0');
  await expect(canvas).toHaveAttribute('data-example-at', /\S/);
});

// The guided page ends the after card (controller.backToReview) once Review is no longer the step shown: the part
// opened again from the step names and confirmed unchanged leads back to the download card, not to "Saved".
test('after a download, Your part and Looks good! with nothing changed lead to the download card, not the after card @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, 'tray');
  await toDownload(page);
  const download = page.waitForEvent('download');
  await page.getByTestId('g-download-go').click();
  expect((await download).suggestedFilename()).toBe('sample-tray-skadis-hook.3mf');
  await expect(page.getByTestId('g-after')).toContainText('Saved');
  await page.getByTestId('g-step-part').click();
  await seated(page);
  await page.getByTestId('g-seat-good').click();
  await expect(page.getByTestId('g-download-go')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('g-after')).toHaveCount(0);
  await built(page);
});

// ── Model before a file (GF1: in place of the Model panel's own before a file). ──
// Before a file (the empty Model panel did this in the nine-step frame, model.spec.ts): the view shows the board picked,
// with nothing on it, and the drop card names the formats skadify reads, once.
test('before a file the view shows the board picked, empty, and the drop card names the formats once @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  const card = page.getByTestId('g-drop');
  await expect(card.locator('.g-help')).toContainText('Reads STL, 3MF, OBJ, PLY and GLB.');
  expect((await card.textContent())?.split('Reads STL').length).toBe(2);
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).toHaveAttribute('data-board', '1', { timeout: 15_000 });
  await expect(canvas).toHaveAttribute('data-board-used', '0');
});

// ── The board card's stored board (GF1: in place of the Board panel's spec). ──
const storedSettings = (page: Page): Promise<string | null> => page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY);
/** A stored record as app/settings.ts writes it: the values, then the day of the last change (owner decision 28). */
const keptRecord = (settings: object): string => JSON.stringify({ ...settings, changed: today() });
const litBoards = (page: Page) => page.getByTestId('g-board').locator('.g-board-lit');
/** Seeds the stored board `board` once, before the first load only (a reload keeps what the page stored since). */
async function seedBoard(page: Page, board: string): Promise<void> {
  await page.addInitScript(([key, value]) => {
    if (sessionStorage.getItem('seeded') === null) localStorage.setItem(key, value);
    sessionStorage.setItem('seeded', '1');
  }, [SETTINGS_KEY, keptRecord({ board })] as const);
}

test('the board card: nothing lit or stored before a pick; the picture clicked is stored; after a reload it is lit from your last visit and waits; Forget returns to a first visit @phone', async ({ page }, info) => {
  await openGuided(page);
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(litBoards(page)).toHaveCount(0);
  // Every picture is a target of at least 44 px, and nothing scrolls sideways.
  for (const id of ['skadis', 'multiboard', 'opengrid']) expect((await page.getByTestId(`g-board-${id}`).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // Nothing is written before the user picks; the picture clicked is the answer, and stored.
  expect(await storedSettings(page)).toBeNull();
  await page.getByTestId('g-board-multiboard').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  expect(await storedSettings(page)).toBe(keptRecord({ board: 'multiboard' }));
  // The stored JSON holds only keys app/settings.ts defines, under its one key.
  const keys = Object.keys(JSON.parse((await storedSettings(page)) ?? '{}') as object);
  expect(keys.every((k) => (ALLOWED_KEYS.top as readonly string[]).includes(k))).toBe(true);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([SETTINGS_KEY]);

  // A reload: the board is lit, from your last visit, and it does not answer the card (owner decision 17).
  await page.reload();
  await engineReady(page);
  await expect(litBoards(page)).toHaveCount(1);
  await expect(page.getByTestId('g-board-multiboard')).toHaveClass(/g-board-lit/);
  await expect(page.getByTestId('g-board-multiboard').locator('.g-board-line')).toHaveText('From your last visit');
  // It waits: nothing moves on by itself.
  await page.waitForTimeout(500);
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(page.getByTestId('g-drop')).toHaveCount(0);
  // The paragraph beside the pictures names what is stored; Forget confirms once.
  const card = page.getByTestId('g-board');
  const note = card.getByTestId('device-note');
  await expect(note).toHaveText('Your file stays on this device and nothing is uploaded. Your choices are remembered here too (board). Change · Forget now');
  const forget = card.getByTestId('saved-forget');
  await expect(forget).toHaveText('Forget now');
  // A touch target of at least 44 px on the phone; with a fine pointer it is a link in the paragraph's line.
  const target = await forget.boundingBox();
  if (info.project.name === 'phone') expect(Math.min(target?.width ?? 0, target?.height ?? 0)).toBeGreaterThanOrEqual(44);
  await forget.click();
  // Forget's wording is the privacy page's (owner decision 28): remembering stays on.
  await expect(card.getByTestId('saved-confirm')).toContainText(
    'Forget your board, fit and usual choices on this device? Later choices are remembered unless you switch remembering off.',
  );
  await expect(card.getByTestId('saved-forget-yes')).toHaveText('Forget them');
  await expect(card.getByTestId('saved-forget-no')).toHaveText('Keep them');
  // Keep them: nothing changes.
  await card.getByTestId('saved-forget-no').click();
  expect(await storedSettings(page)).toBe(keptRecord({ board: 'multiboard' }));
  await expect(litBoards(page)).toHaveCount(1);
  // Forget them: the visit is a first visit again, and stays one after a reload.
  await forget.click();
  await card.getByTestId('saved-forget-yes').click();
  expect(await storedSettings(page)).toBeNull();
  await expect(litBoards(page)).toHaveCount(0);
  await expect(note).toHaveText('Your file stays on this device and nothing is uploaded. Your choices will be remembered here. Change');
  await page.reload();
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(litBoards(page)).toHaveCount(0);
});

test('a remembered board that the user changes is their own choice', async ({ page }) => {
  await seedBoard(page, 'opengrid');
  await openGuided(page);
  await expect(page.getByTestId('g-board-opengrid')).toHaveClass(/g-board-lit/);
  await expect(page.getByTestId('g-board-opengrid').locator('.g-board-line')).toHaveText('From your last visit');
  // The user's click on another picture is their answer, and what is stored now.
  await page.getByTestId('g-board-skadis').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  expect(await storedSettings(page)).toBe(keptRecord({ board: 'skadis' }));
  // Back on the board card, their board is lit, and not as one from the last visit.
  await page.getByTestId('g-step-board').click();
  await expect(page.getByTestId('g-board-skadis')).toHaveClass(/g-board-lit/);
  await expect(litBoards(page)).toHaveCount(1);
  await expect(page.getByTestId('g-board').getByText('From your last visit')).toHaveCount(0);
});

test('a file dropped before a board is picked answers nothing: the board card still asks and none is drawn; the picture clicked draws its board behind the part @phone', async ({ page }) => {
  await openGuided(page);
  await viewerReady(page);
  await dropFile(page, 'binOnPlate.stl', binaryStl(await binOnPlate()));
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  // Owner decision 17: the drop is read, and the board card waits with nothing lit and nothing stored.
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(litBoards(page)).toHaveCount(0);
  expect(await storedSettings(page)).toBeNull();
  // The part is held with no board picked for the user, no side marked and no up arrow.
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).toHaveAttribute('data-model-triangles', '44');
  await expect(canvas).toHaveAttribute('data-board', '0');
  await expect(canvas).toHaveAttribute('data-arrow', '0');
  await expect(canvas).toHaveAttribute('data-back-tint', '0');
  // The user's own picture is the answer: their board is drawn behind the part, and the seat card asks.
  await page.getByTestId('g-board-opengrid').click();
  await seated(page);
  await expect(canvas).toHaveAttribute('data-board', '1');
});

test('remembering switched off: a board picked is not saved, no line says it is, and nothing is lit on the next visit @phone', async ({ page }) => {
  await page.addInitScript(([key, off]) => localStorage.setItem(key, off), [SETTINGS_KEY, REMEMBER_OFF] as const);
  await openGuided(page);
  const note = page.getByTestId('g-board').getByTestId('device-note');
  await expect(note).toHaveAttribute('data-state', 'off');
  await expect(note).toHaveText('Your file stays on this device and nothing is uploaded. Your choices are not remembered. Change');
  await expect(litBoards(page)).toHaveCount(0);
  // In use for this visit; only the marker is stored, and no line claims a saved board.
  await page.getByTestId('g-board-multiboard').click();
  await expect(page.getByTestId('g-drop')).toBeVisible();
  expect(await storedSettings(page)).toBe(REMEMBER_OFF);
  await expect(page.getByTestId('device-note')).toHaveCount(0);
  await page.getByTestId('g-step-board').click();
  await expect(page.getByTestId('g-board-multiboard')).toHaveClass(/g-board-lit/);
  await expect(note).toHaveText('Your file stays on this device and nothing is uploaded. Your choices are not remembered. Change');
  await expect(page.getByTestId('g-board').getByTestId('saved-forget')).toHaveCount(0);
  expect(await storedSettings(page)).toBe(REMEMBER_OFF);
  await page.reload();
  await viewerReady(page);
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(litBoards(page)).toHaveCount(0);
  await expect(page.getByTestId('g-board').getByText('From your last visit')).toHaveCount(0);
});

test('the privacy page’s switch, off in another tab: the remembered board goes dark and the paragraph says nothing is remembered', async ({ page, context }) => {
  await seedBoard(page, 'opengrid');
  await openGuided(page);
  const note = page.getByTestId('g-board').getByTestId('device-note');
  await expect(page.getByTestId('g-board-opengrid')).toHaveClass(/g-board-lit/);
  await expect(note).toHaveText('Your file stays on this device and nothing is uploaded. Your choices are remembered here too (board). Change · Forget now');
  const other = await context.newPage();
  await other.goto('/privacy/');
  await other.getByTestId('privacy-remember').click();
  await expect(other.getByTestId('privacy-remember')).not.toBeChecked();
  await expect(note).toHaveAttribute('data-state', 'off');
  await expect(note).toHaveText('Your file stays on this device and nothing is uploaded. Your choices are not remembered. Change');
  await expect(litBoards(page)).toHaveCount(0);
  await expect(page.getByTestId('g-board').getByText('From your last visit')).toHaveCount(0);
  expect(await storedSettings(page)).toBe(REMEMBER_OFF);
});

// ── The use card's stored answer (GF1: in place of the Use panel's spec). ──
const storedUse = (page: Page): Promise<string | null> =>
  page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { use?: string }).use ?? null, SETTINGS_KEY);
const toUseCard = async (page: Page): Promise<void> => {
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
};

test('the use card: nothing lit or stored on a first visit, every answer a full tap high; a click is the answer and is stored; "Not sure" stores none @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await toUseCard(page);
  const card = page.getByTestId('g-use');
  await expect(card.locator('#g-title')).toHaveText('How will you use it?');
  await expect(card.locator('.g-answer-lit')).toHaveCount(0);
  expect(await storedUse(page)).toBeNull();
  // Every answer is at least 44 px high (decision 8), and nothing scrolls sideways.
  for (const target of await card.locator('.g-answer').all()) expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // A click is the answer, kept on this device, and the hooks card follows.
  await page.getByTestId('g-use-light').click();
  await cardReady(page, 'g-hooks-good');
  expect(await storedUse(page)).toBe('light-moved');
  // "Not sure" is an answer like the others: its click answers, keeps no answer, and moves on.
  await page.getByTestId('g-step-use').click();
  await page.getByTestId('g-use-unsure').click();
  await cardReady(page, 'g-hooks-good');
  expect(await storedUse(page)).toBeNull();
  await page.getByTestId('g-step-use').click();
  await expect(card.locator('.g-answer-lit')).toHaveCount(0);
});

test('a remembered Use answer is lit on the next visit and waits for a click; the hooks are picked for it; another answer is stored @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await toUseCard(page);
  await page.getByTestId('g-use-light').click();
  await cardReady(page, 'g-hooks-good');
  // Only the board, the use and the day of the last change are stored: no model data, no layout.
  expect(await storedSettings(page)).toBe(keptRecord({ board: 'skadis', use: 'light-moved' }));

  await page.reload();
  await engineReady(page);
  await pickBoardCard(page);
  await toUseCard(page);
  // The stored answer is lit, and nothing answered the card: the layouts found in the background do not move it.
  await expect(page.getByTestId('g-use-light')).toHaveClass(/g-answer-lit/);
  await expect(page.getByTestId('g-use').locator('.g-answer-lit')).toHaveCount(1);
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.waitForTimeout(500);
  await expect(page.getByTestId('g-use')).toBeVisible();
  await expect(page.getByTestId('g-hooks')).toHaveCount(0);
  // Its click answers it: the remembered answer sets the hooks, Top hooks only.
  await page.getByTestId('g-use-light').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top hooks only', { timeout: 60_000 });
  expect(await storedUse(page)).toBe('light-moved');
  // Opened again, the answer is lit; another answer is the user's own, is what is stored now, and picks again.
  await page.getByTestId('g-step-use').click();
  await expect(page.getByTestId('g-use-light')).toHaveClass(/g-answer-lit/);
  await page.getByTestId('g-use-often').click();
  // Top and bottom hooks, with the lock-plug notes under the help line (GF14).
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 60_000 });
  await expect(page.getByTestId('g-hooks-lock')).toBeVisible();
  expect(await storedUse(page)).toBe('pulled-often');
});

test('on Multiboard there is no Use card: the seat card’s Looks good! goes straight to the slots, and no answer is stored @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page, 'multiboard');
  await expect(page.getByTestId('g-step-use')).toHaveCount(0);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await looksGood(page);
  await expect(page.getByTestId('g-hooks')).toContainText('Here’s where the slots go', { timeout: 60_000 });
  await expect(page.getByTestId('g-use')).toHaveCount(0);
  expect(await storedUse(page)).toBeNull();
});

// ── The seat card's way up (GF1: in place of the Hangs panel's spec). ──
const sampleBin = async (): Promise<{ name: string; bytes: Uint8Array }> => ({ name: 'sample-bin', bytes: new Uint8Array(await (await sampleBinFile()).arrayBuffer()) });
/** The pose's example is drawn: the seat card is ready, and the view has its connectors. */
async function exampleDrawn(page: Page): Promise<void> {
  await seated(page);
  await expect(page.getByTestId('viewer-canvas')).not.toHaveAttribute('data-example-triangles', '0');
}
/** The part's top edge and its example are drawn above the card's bar, which lies over the bottom of the view. */
async function clearOfBar(page: Page): Promise<void> {
  const canvas = page.getByTestId('viewer-canvas');
  await expect
    .poll(async () => {
      const [view, bar] = await Promise.all([canvas.boundingBox(), page.locator('.g-bar').boundingBox()]);
      const share = Number(await canvas.getAttribute('data-must-see-bottom'));
      if (!view || !bar || !(share > 0)) return 'not drawn';
      return view.y + share * view.height <= bar.y ? 'clear' : `under the bar: ${share} of the view, bar from ${(bar.y - view.y) / view.height}`;
    })
    .toBe('clear');
}
/** The height (model Z, mm) of the example's centre. */
const exampleZ = async (page: Page): Promise<number> => Number(((await page.getByTestId('viewer-canvas').getAttribute('data-example-at')) ?? '').split(',')[2]);
const NO_HOOKS = 'No hooks fit on this side this way up. Click another side, or rotate it.';

test('the seat card on Skadis: example hooks at the top, above the bar; a flip moves them to the new top at once; Looks good! takes them away @phone', async ({ page }, info) => {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropTo(page, await sampleBin());
  await exampleDrawn(page);
  // The view: from the front of the board, the board with the holes the example uses, the arrow, and the example (its
  // own layer: no connectors of a chosen layout yet), named in the card's key.
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).toHaveAttribute('data-camera-side', 'front');
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await expect(canvas).toHaveAttribute('data-board', '1');
  await expect(canvas).toHaveAttribute('data-arrow', '1');
  await expect(canvas).toHaveAttribute('data-connector-triangles', '0');
  await expect(canvas).toHaveAttribute('data-board-used-in-holes', '1');
  expect(Number(await canvas.getAttribute('data-board-used'))).toBeGreaterThan(0);
  await expect(page.getByTestId('g-key')).toContainText('Where hooks could go');
  await clearOfBar(page);
  // The sample bin's back wall is 110 mm high: the hooks hold on near its top.
  const top = await exampleZ(page);
  expect(top).toBeGreaterThan(55);
  await page.getByTestId('g-seat-no').click();
  if (info.project.name === 'phone') {
    for (const id of ['g-rotate-ccw', 'g-rotate-cw', 'g-flip', 'g-seat-good']) {
      const b = await page.getByTestId(id).boundingBox();
      expect(Math.round(b?.height ?? 0), `${id} height`).toBeGreaterThanOrEqual(44);
      expect(Math.round(b?.width ?? 0), `${id} width`).toBeGreaterThanOrEqual(44);
    }
  }

  // Flip: the pose turns at once and the example follows to the new top edge, the bin's floor end. Timed in the page,
  // from the click to the frame that draws the new example.
  const before = await canvas.getAttribute('data-example-at');
  const elapsed = await page.evaluate(
    (before) =>
      new Promise<number>((resolve) => {
        const canvas = document.querySelector<HTMLElement>('[data-testid="viewer-canvas"]');
        const button = document.querySelector<HTMLElement>('[data-testid="g-flip"]');
        if (!canvas || !button) throw new Error('no canvas or button');
        const t0 = performance.now();
        const seen = new MutationObserver(() => {
          const at = canvas.dataset.exampleAt ?? '';
          if (at === '' || at === before) return;
          seen.disconnect();
          resolve(performance.now() - t0);
        });
        seen.observe(canvas, { attributes: true, attributeFilter: ['data-example-at'] });
        button.click();
      }),
    before,
  );
  info.annotations.push({ type: 'flip-to-example-ms', description: String(Math.round(elapsed)) });
  // The brief's budget is about half a second; the bound leaves room for a machine shared with other test runs.
  expect(elapsed).toBeLessThan(2_000);
  await exampleDrawn(page);
  expect(await exampleZ(page)).toBeLessThan(55);
  await clearOfBar(page);
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,-1');
  // Flipped back, then rotated on the board a quarter turn counterclockwise and back.
  await page.getByTestId('g-flip').click();
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await page.getByTestId('g-rotate-ccw').click();
  await expect(canvas).toHaveAttribute('data-camera-up', '-1,0,0');
  await page.getByTestId('g-rotate-cw').click();
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await exampleDrawn(page);
  expect(await exampleZ(page)).toBeGreaterThan(55);

  // Looks good!: the example leaves the view, and the use card asks.
  await page.getByTestId('g-seat-good').click();
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await expect(canvas).toHaveAttribute('data-example-triangles', '0');
});

test('the pose is never confirmed unseen: Looks good! waits for the example of the pose shown @phone', async ({ page }) => {
  const answers = await holdableWorker(page);
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, await sampleBin());
  await exampleDrawn(page);
  await page.getByTestId('g-seat-no').click();
  await expect(page.getByTestId('g-seat-good')).toBeEnabled();
  // A turn whose answers are held: the old example no longer counts, and Looks good! waits.
  await answers.hold();
  await page.getByTestId('g-flip').click();
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  // The turn's own answer, then the search's, then the preview's: Looks good! stays disabled until the last.
  await expect.poll(answers.answers).toBe(1);
  await answers.pass();
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-camera-up', '0,0,-1');
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  await expect.poll(answers.answers).toBe(1);
  await answers.pass();
  await expect.poll(answers.answers).toBe(1);
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-example-triangles', '0');
  await answers.release();
  await exampleDrawn(page);
  await page.getByTestId('g-seat-good').click();
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
});

test('too small to hold on: the seat card says no hooks fit, Looks good! waits, and a turn or another side is offered @phone', async ({ page }) => {
  await openGuided(page);
  await viewerReady(page);
  await pickBoardCard(page);
  await dropFile(page, 'small.stl', binaryStl(await box(8, 4, 8)));
  // A part this small is asked for its unit first: millimetres, as the file says.
  await inDrawer(page, 'model');
  await page.getByTestId('unit-banner-keep').click();
  const help = page.getByTestId('g-seat').locator('.g-help');
  await expect(help).toHaveText(NO_HOOKS, { timeout: 20_000 });
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  // Its help says why Looks good! waits: minimized, the card keeps that line with its title; the key folds away
  // (owner decision 74).
  await page.getByTestId('g-seat').getByTestId('g-min').click();
  await expect(help).toHaveText(NO_HOOKS);
  await expect(page.getByTestId('g-key')).toBeHidden();
  await page.getByTestId('g-seat').getByTestId('g-min').click();
  await expect(page.getByTestId('g-key')).toBeVisible();
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-example-triangles', '0');
  // A turn is offered at once, and is answered the same way here.
  await page.getByTestId('g-rotate-ccw').click();
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-camera-up', '-1,0,0');
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 20_000 });
  await expect(help).toHaveText(NO_HOOKS);
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
  // Another side, from the list: the click is the answer and comes back to the seat card, which answers for it.
  await page.getByTestId('g-side-list').click();
  await inDrawer(page, 'side');
  await expect(page.getByTestId('question-side')).toBeFocused();
  await page.getByTestId('side-option-2').click();
  await expect(page.getByTestId('g-seat')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('side-option-2')).toHaveAttribute('aria-selected', 'true');
  await expect(help).toHaveText(NO_HOOKS, { timeout: 20_000 });
  await expect(page.getByTestId('g-seat-good')).toBeDisabled();
});

for (const system of ['multiboard', 'opengrid'] as const) {
  test(`${system}: the seat card shows the backing plate where hooks would be, and says slots, never hook @phone`, async ({ page }) => {
    await openGuided(page);
    await viewerReady(page);
    await pickBoardCard(page, system);
    await dropTo(page, await sampleBin());
    await exampleDrawn(page);
    const card = page.getByTestId('g-seat');
    await expect(page.getByTestId('g-key')).toContainText('Where the slots could go');
    await expect(card).not.toContainText(/hook/i);
    const canvas = page.getByTestId('viewer-canvas');
    await expect(canvas).toHaveAttribute('data-camera-side', 'front');
    await clearOfBar(page);
    // A flip moves the plate to the new top edge.
    const top = await exampleZ(page);
    await page.getByTestId('g-seat-no').click();
    await page.getByTestId('g-flip').click();
    await expect(canvas).toHaveAttribute('data-camera-up', '0,0,-1');
    await exampleDrawn(page);
    await expect.poll(() => exampleZ(page)).not.toBe(top);
    expect(await exampleZ(page)).toBeLessThan(top);
    await expect(card).not.toContainText(/hook/i);
    await page.getByTestId('g-seat-good').click();
    await expect(page.getByTestId('g-hooks')).toContainText('Here’s where the slots go', { timeout: 60_000 });
  });
}

test('a bar that covers more of the view: the seat card frames the top edge and the example above it @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page, 'multiboard');
  await viewerReady(page);
  await dropTo(page, await sampleBin());
  await exampleDrawn(page);
  await clearOfBar(page);
  const canvas = page.getByTestId('viewer-canvas');
  const before = Number(await canvas.getAttribute('data-must-see-bottom'));
  // The backing plate sits about half way down the view. A bar grown to cover the view from 45 % down (a larger text
  // size, a longer wording) would lie over it: the next framing, after a turn, moves the camera instead.
  expect(before).toBeGreaterThan(0.45);
  await page.locator('.g-bar').evaluate((bar) => {
    const view = document.querySelector('[data-testid="viewer-canvas"]')?.getBoundingClientRect();
    if (!view) throw new Error('no view');
    const grow = bar.getBoundingClientRect().top - (view.top + 0.45 * view.height);
    (bar as HTMLElement).style.paddingTop = `${grow}px`;
  });
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-rotate-ccw').click();
  await exampleDrawn(page);
  await clearOfBar(page);
  await page.getByTestId('g-rotate-cw').click();
  await expect(canvas).toHaveAttribute('data-camera-up', '0,0,1');
  await exampleDrawn(page);
  await clearOfBar(page);
  expect(Number(await canvas.getAttribute('data-must-see-bottom'))).toBeLessThan(0.45);
  await expect(canvas).toHaveAttribute('data-camera-side', 'front');
});

// ── The side changed once the part is laid out (GF1: in place of Side's Change from the review). ──
test('from the download card, the side list: the side that stands leads back to it; another side asks the seat card again, then Use @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, await sampleBin());
  await toDownload(page);
  await page.getByTestId('g-step-part').click();
  await openSideList(page);
  await expect(page.getByTestId('side-option-0')).toHaveAttribute('aria-selected', 'true');
  // A click on the side that stands is the answer again, and leads back to the download card.
  await page.getByTestId('side-option-0').click();
  await built(page);
  // Another side un-answers every step after Side (owner decision 17): its click is the answer, and the seat card asks
  // for the new side; its Looks good! moves exactly one card, to Use.
  await page.getByTestId('g-step-part').click();
  await openSideList(page);
  await page.getByTestId('side-option-2').click();
  await seated(page);
  await expect(page.getByTestId('side-option-2')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('guided')).toHaveAttribute('data-screen', 'seat');
  await looksGood(page);
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
});

// ── Fit's own fit test, from the download card's drawer (GF1: in place of the "I printed a fit test" dialog's test). ──
test('the Fit drawer’s fit test: None of them fit opens Adjust from the tested fit @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await toDownload(page);
  await openFit(page);
  // C fits: the letter is the answer, which closes the drawer.
  await page.getByTestId('fit-test-open').click();
  await page.getByTestId('fit-details').getByTestId('fit-details-close').click();
  await page.getByTestId('fit-letter-C').click();
  await built(page);
  // With the fit tested, the step's button opens the fit test again; None of them fit, behind it, opens Adjust from the
  // tested fit, and the drawer stays.
  await openFit(page);
  await expect(page.getByTestId('fit-value')).toHaveAttribute('data-tested', '1');
  await page.getByTestId('fit-test-again').click();
  await page.getByTestId('fit-details').getByTestId('fit-details-close').click();
  await page.getByTestId('fit-test-none').click();
  await inDrawer(page, 'fit');
  await expect(page.getByTestId('fit-test')).toHaveCount(0);
  await expect(page.getByTestId('fit-adjust')).toBeVisible();
  await expect(page.getByTestId('fit-adjust-note')).toHaveText('All too tight? Move left, to a narrower hook. All rattle? Move right, to a wider one.');
  await expect(page.getByTestId('fit-adjust-range')).toHaveAttribute('aria-valuetext', '4.5 mm, Loose');
});

// ── Steps reopened, and the hooks placed by hand (GF1: in place of Review's Change in the hooks specs). ──
// For hooks-compare.spec.ts's test of Review's Change (GF1 L2): at `/` the step strip reopens a done step, and one
// answered again with nothing changed leads back to the download card, the part as it was.
test('Use and Hooks reopened from the step strip with nothing changed each lead back to the download card @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, 'tray');
  await looksGood(page);
  await page.getByTestId('g-use-rarely').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks', { timeout: 60_000 });
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  const canvas = page.getByTestId('viewer-canvas');
  const drawn = await canvas.getAttribute('data-connector-placement');
  // Use, its answer standing and lit: the same answer leads back.
  await page.getByTestId('g-step-use').click();
  await expect(page.getByTestId('g-use-rarely')).toHaveClass(/g-answer-lit/);
  await page.getByTestId('g-use-rarely').click();
  await built(page);
  await expect(canvas).toHaveAttribute('data-connector-placement', drawn ?? '');
  // Hooks, its pick standing: Looks good! leads back.
  await page.getByTestId('g-step-hooks').click();
  await expect(page.getByTestId('g-hooks')).toContainText('Top and bottom hooks');
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  await expect(canvas).toHaveAttribute('data-connector-placement', drawn ?? '');
});

// For hooks-edit.spec.ts's test of an edit made from Review's Change (GF1 L2): at `/` the download card's Back leads to
// the hooks card, and the hooks placed by hand from there; the edit is what the next download holds, and no hook's
// place is kept on this device.
test('hooks placed by hand after a download: the next download is the edited part, and nothing of the edit is stored @phone', async ({ page }) => {
  await openGuided(page);
  const stored = (): Promise<string> => page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
  const save = async (): Promise<Buffer> => {
    const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
    expect(saved.suggestedFilename()).toBe('binOnPlate-skadis-hook.3mf');
    const chunks: Buffer[] = [];
    for await (const chunk of await saved.createReadStream()) chunks.push(chunk as Buffer);
    await expect(page.getByTestId('g-after')).toContainText('Saved');
    return Buffer.concat(chunks);
  };
  await pickBoardCard(page);
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await looksGood(page);
  await page.getByTestId('g-use-rarely').click();
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  const first = await save();
  // Back to the download card, then to the hooks card, and the hooks placed by hand (the arrangements' card's link).
  await page.getByTestId('g-after-back').click();
  await built(page);
  await page.getByTestId('g-back').click();
  await cardReady(page, 'g-hooks-good');
  const before = await stored();
  await page.getByTestId('g-hooks-no').click();
  await page.getByTestId('g-manual').click();
  await expect(workspace(page)).toHaveAttribute('data-drawer', 'hooks');
  // A hook added from the list, at the first empty hole where it is fine.
  const addAt = page.getByTestId('add-at');
  const edit = page.getByTestId('hooks-edit');
  let added = '';
  for (const value of await addAt.locator('option').evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value))) {
    await addAt.selectOption(value);
    await page.getByTestId('add-here').click();
    await expect(page.locator(`[data-testid^="hook-row-"][data-site="${value}"]`)).toHaveCount(1);
    await expect(edit).toHaveAttribute('data-checked', '1', { timeout: 30_000 });
    if ((await edit.getAttribute('data-blocked')) === '0') {
      added = value;
      break;
    }
    await page.getByTestId('edit-undo').click();
    await expect(page.locator(`[data-testid^="hook-row-"][data-site="${value}"]`)).toHaveCount(0);
  }
  expect(added, 'an empty hole where a hook is fine').not.toBe('');
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top and bottom hooks, edited');
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('hooks-primary').click();
  await built(page);
  const second = await save();
  expect(second.equals(first), 'the edited part is another file').toBe(false);
  expect(await stored()).toBe(before);
});

// ── The step strip (GF1: in place of the step list's tests). ──
// The step strip, as the nine-step list was (frame.spec.ts): a step not reached cannot be opened, nor the one shown; a
// done one reopens with its answer; a turn of the part reopened asks every step after it again, Use with its answer kept.
test('the step strip: a step not reached cannot be opened; Use reopens with its answer; a turn of the reopened part asks Use again, its answer kept @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, 'planter');
  const step = (k: string) => page.getByTestId(`g-step-${k}`);
  await expect(step('part')).toHaveAttribute('aria-current', 'step');
  for (const k of ['part', 'use', 'hooks', 'download']) await expect(step(k), k).toBeDisabled();
  await expect(step('board')).toBeEnabled();
  await looksGood(page);
  await page.getByTestId('g-use-rarely').click();
  await ready(page, 'g-hooks-good');
  await expect(step('hooks')).toHaveAttribute('aria-current', 'step');
  await expect(step('download')).toBeDisabled();
  // Use reopens with its answer lit; another answer goes back to the hooks, picked for it.
  await step('use').click();
  await expect(page.getByTestId('g-use-rarely')).toHaveClass(/g-answer-lit/);
  await page.getByTestId('g-use-often').click();
  await expect(page.getByTestId('g-hooks')).toBeVisible({ timeout: 60_000 });
  await expect(step('hooks')).toHaveAttribute('aria-current', 'step');
  // A turn in the reopened part unconfirms the pose: every step after it asks again, Use with its answer kept.
  await step('part').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-no').click();
  await page.getByTestId('g-rotate-cw').click();
  await expect(step('use')).toBeDisabled();
  await expect(step('hooks')).toBeDisabled();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('g-use-often')).toHaveClass(/g-answer-lit/);
  await page.getByTestId('g-use-often').click();
  await expect(page.getByTestId('g-hooks')).toBeVisible({ timeout: 60_000 });
});

// A slot board's strip (the nine-step list had eight steps there): no Use, and Slots where Hooks was.
test('on a slot board the step strip has no Use and names the slots, and the hooks card follows the seat card @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page, 'multiboard');
  await expect(page.getByTestId('g-steps').getByRole('button')).toHaveCount(4);
  await expect(page.getByTestId('g-step-use')).toHaveCount(0);
  await expect(page.getByTestId('g-step-hooks')).toHaveAccessibleName('Slots');
  await dropTo(page, 'planter');
  await looksGood(page);
  await expect(page.getByTestId('g-hooks')).toContainText('Here’s where the slots go', { timeout: 60_000 });
  await expect(page.getByTestId('g-step-hooks')).toHaveAttribute('aria-current', 'step');
});

// ── Slot boards' words and file names (GF1: in place of the Review and Print specs' slot tests). ──
// On a slot board every card that names what skadify adds says slots, never hook (the nine-step review and its hang
// guide did too), Fit's test pieces included, and the part and its fit test are named for the board.
test('Multiboard: the hooks, download and after cards say slots, never hook, and the files are named for the board @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page, 'multiboard');
  await dropTo(page, { name: 'binOnPlate.stl', bytes: binaryStl(await binOnPlate()) });
  await looksGood(page);
  // No Use on a slot board: the hooks card is next.
  await cardReady(page, 'g-hooks-good');
  await expect(page.getByTestId('g-hooks')).toContainText('Here’s where the slots go');
  await expect(page.getByTestId('g-hooks')).not.toContainText(/hook/i);
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  const card = page.getByTestId('g-download');
  await expect(card.getByTestId('g-fit')).toHaveText('Slots too tight or loose');
  await expect(card).not.toContainText(/hook/i);
  // The fit test, from Fit's drawer: its pop-up never says hook, and its file is the board's.
  await openFit(page);
  await expect(page.getByTestId('question-fit')).toHaveText('How tight should the slots be?');
  await page.getByTestId('fit-test-open').click();
  const details = page.getByTestId('fit-details');
  await expect(details).toBeVisible();
  await expect(details).not.toContainText(/hook/i);
  const [piece] = await Promise.all([page.waitForEvent('download'), details.getByTestId('fit-test-download').click()]);
  expect(piece.suggestedFilename()).toBe('skadify-fit-test-multiboard.3mf');
  await details.getByTestId('fit-details-close').click();
  await page.getByTestId('g-drawer-close').click();
  await built(page);
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  expect(saved.suggestedFilename()).toBe('binOnPlate-multiboard-slot.3mf');
  const after = page.getByTestId('g-after');
  await expect(after.locator('#g-title')).toHaveText('Saved binOnPlate-multiboard-slot.3mf');
  await expect(after.locator('.g-help')).toHaveText('Open it in your slicer and check the preview before you print.');
  await expect(after).not.toContainText(/hook/i);
  await expect(page.getByTestId('g-another')).toHaveText('Hang another part');
  // Its tips (GF15), each in turn: the seven that say nothing of hooks, none of the Skadis hook's.
  const seen: string[] = [];
  for (;;) {
    const id = (await page.getByTestId('g-tip').getAttribute('data-tip'))!;
    if (seen.includes(id)) break;
    seen.push(id);
    await expect(after).not.toContainText(/hook/i);
    await page.getByTestId('g-tip-next').click();
  }
  expect(seen).toEqual(['heat', 'holes-print-small', 'elephant-foot', 'shrinkage', 'creep', 'private', 'open']);
});

// From the deleted frame.spec.ts: on a phone a drawer's fixed primary would cover a focused control; the drawer's own
// scroll padding keeps it clear (GF19, closed with owner decision 82's landing).
test('a control focused behind the fixed primary scrolls clear of it @phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the primary is fixed on phones only');
  // A short phone: with the file's table under its fold, Model's controls end above the bar on a tall one.
  await page.setViewportSize({ width: 390, height: 600 });
  await openGuided(page);
  // At `/` the panels show only as drawers, which keep the fixed primary on a phone: Model's, opened by its size
  // question, is the one whose controls reach under it.
  await pickBoardCard(page);
  await openModelDrawer(page);
  await expect(page.getByTestId('model-size')).toBeAttached({ timeout: 30_000 });
  const bar = page.locator('.step-panel:not([hidden]) .step-primary');
  const { padding, height } = await bar.evaluate((el) => ({
    padding: parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom),
    height: el.getBoundingClientRect().height,
  }));
  // The scroll padding covers the whole bar.
  expect(padding).toBeGreaterThanOrEqual(height);
  // The first control laid out under the bar, or below it, at the top of the page, focused as Tab would (a click scrolls on its own).
  await page.evaluate(() => window.scrollTo(0, 0));
  const hidden = await page.evaluate(() => {
    const top = innerHeight - document.querySelector('.step-panel:not([hidden]) .step-primary')!.getBoundingClientRect().height;
    const controls = [...document.querySelectorAll<HTMLElement>('.step-panel:not([hidden]) .step-answers :is(button, select, input, a[href])')];
    const under = controls.filter((el) => {
      const r = el.getBoundingClientRect();
      // Under the bar or below it: either way the browser's own scroll would leave it behind the bar.
      return r.height > 0 && r.bottom > top;
    });
    under[0]?.setAttribute('data-under-bar', '');
    return under.length;
  });
  expect(hidden, 'a control lies under or below the bar at the top of the page').toBeGreaterThan(0);
  const control = page.locator('[data-under-bar]');
  await control.focus();
  await expect(control).toBeFocused();
  const [c, b] = await Promise.all([control.boundingBox(), bar.boundingBox()]);
  if (!c || !b) throw new Error('the control or the bar is not laid out');
  expect(c.y + c.height).toBeLessThanOrEqual(b.y);
});

/**
 * A control of the open drawer is scrolled half under its fixed primary, where the browser's own scroll on focus would
 * leave it (it is inside the drawer's box), then focused as Tab would: it ends above the bar, by the drawer's own
 * scroll padding (GF19). A control wholly below the fold would not tell: Chromium centres that one with or without.
 */
async function focusedClearsBar(page: Page): Promise<void> {
  const bar = page.locator('.step-panel:not([hidden]) .step-primary');
  await page.locator('.step-panels').evaluate((el) => el.scrollTo(0, 0));
  const under = await page.evaluate(() => {
    const top = document.querySelector('.step-panel:not([hidden]) .step-primary')!.getBoundingClientRect().top;
    const controls = [...document.querySelectorAll<HTMLElement>('.step-panel:not([hidden]) :is(button, select, input, a[href]):not(:disabled)')];
    const found = controls.filter((el) => {
      const r = el.getBoundingClientRect();
      if (el.closest('.step-primary') || r.height === 0 || r.bottom <= top) return false;
      // One that can take the focus (not inside a closed part of the panel): tried without scrolling.
      el.focus({ preventScroll: true });
      const takes = document.activeElement === el;
      el.blur();
      return takes;
    });
    document.querySelector('[data-under-bar]')?.removeAttribute('data-under-bar');
    const control = found[0];
    if (!control) return null;
    control.setAttribute('data-under-bar', '');
    // Its lower half under the bar's top edge.
    const r = control.getBoundingClientRect();
    document.querySelector('.step-panels')!.scrollBy(0, r.bottom - r.height / 2 - top);
    const now = control.getBoundingClientRect();
    return { top: now.top, bottom: now.bottom, bar: top };
  });
  if (!under) throw new Error('no control lies under or below the bar');
  expect(under.top, 'the control starts above the bar').toBeLessThan(under.bar);
  expect(under.bottom, 'and ends under it').toBeGreaterThan(under.bar);
  const control = page.locator('[data-under-bar]');
  await control.focus();
  await expect(control).toBeFocused();
  const [c, b] = await Promise.all([control.boundingBox(), bar.boundingBox()]);
  if (!c || !b) throw new Error('the control or the bar is not laid out');
  expect(c.y + c.height).toBeLessThanOrEqual(b.y);
}

test.describe('a phone 600 px high', () => {
  test.use({ viewport: { width: 390, height: 600 } });

  test('a control focused behind the fixed primary of the hooks\' sheet and of Fit\'s drawer scrolls clear of it @phone', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'the primary is fixed on phones only');
    test.setTimeout(120_000);
    await openGuided(page);
    await pickBoardCard(page);
    await dropTo(page, 'planter');
    await looksGood(page);
    await answerUse(page);
    await openHandPlacement(page);
    await focusedClearsBar(page);
    await page.getByTestId('g-drawer-close').click();
    await toDownload(page);
    await openFit(page);
    await focusedClearsBar(page);
  });
});

// Owner decision 82 moved Model's drawer only. Side's list and Fit still lie over the whole of a phone's view, the
// hooks placed by hand keep their sheet over its lower 45 %, and on a desktop the view keeps its full width under
// each of the three.
test('the drawers of Side, Hooks and Fit lie where they did: over a phone\'s view, and over the right of a desktop\'s @phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  const phone = info.project.name === 'phone';
  const boxes = async (): Promise<{ stage: DOMRect; panel: DOMRect; width: number }> =>
    page.evaluate(() => ({
      stage: document.querySelector('[data-testid="stage"]')!.getBoundingClientRect().toJSON() as DOMRect,
      panel: document.querySelector('.step-panels')!.getBoundingClientRect().toJSON() as DOMRect,
      width: innerWidth,
    }));
  const overView = async (sheet: boolean): Promise<void> => {
    const { stage, panel, width } = await boxes();
    // The view is as wide as the window under every one of them.
    expect(stage.width).toBe(width);
    if (!phone) {
      expect(panel.width).toBe(440);
      expect(panel.right).toBe(width);
    } else if (sheet) {
      expect(panel.width).toBe(width);
      expect(Math.abs(panel.height - stage.height * 0.45)).toBeLessThanOrEqual(1);
      expect(Math.abs(panel.bottom - stage.bottom)).toBeLessThanOrEqual(1);
    } else {
      expect(panel.width).toBe(width);
      expect(Math.abs(panel.top - stage.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(panel.height - stage.height)).toBeLessThanOrEqual(1);
    }
  };
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, 'planter');
  await openSideList(page);
  await overView(false);
  await page.getByTestId('g-drawer-close').click();
  await looksGood(page);
  await answerUse(page);
  await openHandPlacement(page);
  await overView(true);
  await page.getByTestId('g-drawer-close').click();
  await toDownload(page);
  await openFit(page);
  await overView(false);
});

// Owner decision 74, on 0.9.8 on a phone: the hooks card "covers up half my screen without any way to dismiss or
// minimize". Its heading shrinks to the title and back; the button stays where it was pressed, so a second press at
// the same point brings the card back; the bar never changes; the next card starts whole.
test('a card’s heading minimizes to its title and back, with its button in place; the next card is whole @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  await page.goto('/');
  await page.getByTestId('g-board-skadis').click();
  await page.getByTestId('g-sample-planter').click();
  await ready(page, 'g-seat-good');
  // The seat card's "No, this isn't right" detour is the same card under another title: it starts whole.
  const seat = page.getByTestId('g-seat');
  await seat.getByTestId('g-min').click();
  await expect(seat.locator('.g-help')).toBeHidden();
  await page.getByTestId('g-seat-no').click();
  await expect(seat.getByTestId('g-min')).toHaveAttribute('aria-expanded', 'true');
  await expect(seat.locator('.g-help')).toBeVisible();
  await page.getByTestId('g-back').click();
  await ready(page, 'g-seat-good');
  await page.getByTestId('g-seat-good').click();
  await page.getByTestId('g-use-often').click();
  await ready(page, 'g-hooks-good');
  const card = page.getByTestId('g-hooks');
  const head = card.locator('.g-head');
  const min = card.getByTestId('g-min');
  const help = card.locator('.g-help');
  const notes = card.getByTestId('g-hooks-lock');
  await expect(help).toBeVisible();
  await expect(notes).toBeVisible();
  await expect(min).toHaveAttribute('aria-expanded', 'true');
  await expect(min).toHaveAttribute('aria-label', 'Minimize this card');
  const at = (await min.boundingBox())!;
  if (phone) expect(Math.min(at.width, at.height)).toBeGreaterThanOrEqual(44);
  const whole = (await head.boundingBox())!;
  const press = async (): Promise<void> => {
    const x = at.x + at.width / 2;
    const y = at.y + at.height / 2;
    if (phone) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  await press();
  await expect(min).toHaveAttribute('aria-expanded', 'false');
  await expect(min).toHaveAttribute('aria-label', 'Show this card in full');
  await expect(help).toBeHidden();
  await expect(notes).toBeHidden();
  await expect(card.locator('#g-title')).toBeVisible();
  const small = (await head.boundingBox())!;
  expect(small.height).toBeLessThan(whole.height * 0.6);
  expect(small.width).toBeCloseTo(whole.width, 0);
  const moved = (await min.boundingBox())!;
  expect(Math.abs(moved.x - at.x) + Math.abs(moved.y - at.y)).toBeLessThan(1);
  await expect(page.getByTestId('g-hooks-good')).toBeEnabled();
  // A second press at the same point brings it all back.
  await press();
  await expect(min).toHaveAttribute('aria-expanded', 'true');
  await expect(help).toBeVisible();
  await expect(notes).toBeVisible();
  // So does a press on the title.
  await press();
  await expect(help).toBeHidden();
  await card.locator('#g-title').click();
  await expect(help).toBeVisible();
  // Minimized when leaving, the next card starts whole.
  await press();
  await expect(help).toBeHidden();
  await page.getByTestId('g-hooks-good').click();
  await ready(page, 'g-download-go');
  const next = page.getByTestId('g-download');
  await expect(next.getByTestId('g-min')).toHaveAttribute('aria-expanded', 'true');
  await expect(next.locator('.g-help')).toBeVisible();
});

// ── Beta in the interface (DESIGN §7.1; owner, 2026-12-25 and 2027-01-01): what has not been printed and tried is
// tagged where it is chosen, with the word alone: a pill, and no line. Which sample layouts carry the tag is TODO.md's
// table ("Beta until the owner prints"): none, since the planter and the tray were printed and hung. The tagged card
// here is a 200 × 160 box's, whose top hooks are 160 mm apart. The card of the other arrangements carries no tag (it
// has no room for one on a short phone): the tag is the hooks card's, for the layout in use.
const wideBox = async (): Promise<{ name: string; bytes: Uint8Array }> => ({ name: 'wide.stl', bytes: binaryStl(await box(200, 20, 160)) });
const noSideways = async (page: Page): Promise<void> => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
/** Of a card: its controls whose centre is under something else, and its heading's lines that reach under its bar. */
const hidden = (page: Page, id: string): Promise<{ untappable: (string | null)[]; covered: string[]; controls: number }> =>
  page.getByTestId(id).evaluate((card) => {
    const bar = (card.querySelector('.g-bar') as Element).getBoundingClientRect();
    const controls = [...card.querySelectorAll('button, a[href]')].filter((el) => el.getBoundingClientRect().height > 0);
    const hit = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return at !== null && el.contains(at);
    };
    return {
      controls: controls.length,
      untappable: controls.filter((el) => !hit(el)).map((el) => el.getAttribute('data-testid')),
      covered: [...card.querySelectorAll('.g-head :is(h2, p, li)')].filter((el) => el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().bottom > bar.top).map((el) => el.textContent ?? ''),
    };
  });
/** Of a card: how far its heading ends above its bar, px (negative: under it), and the rows of its help line. */
const headOf = (page: Page, id: string): Promise<{ clear: number; rows: number }> =>
  page.getByTestId(id).evaluate((card) => {
    const help = card.querySelector('.g-help') as HTMLElement;
    return {
      clear: (card.querySelector('.g-bar') as Element).getBoundingClientRect().top - (card.querySelector('.g-head') as Element).getBoundingClientRect().bottom,
      rows: Math.round(help.getBoundingClientRect().height / parseFloat(getComputedStyle(help).lineHeight)),
    };
  });

test('the board card: Skadis has no Beta tag; Multiboard and openGrid each have one @phone', async ({ page }) => {
  await openGuided(page);
  await expect(page.getByTestId('g-board')).toBeVisible();
  await expect(page.getByTestId('g-board-skadis').locator('.g-beta')).toHaveCount(0);
  await expect(page.getByTestId('g-board-skadis').locator('.g-board-name')).toHaveText('IKEA SKADIS');
  for (const board of ['multiboard', 'opengrid'] as const) {
    await expect(page.getByTestId(`g-board-${board}`).locator('.g-beta')).toHaveCount(1);
    await expect(page.getByTestId(`g-board-${board}`).locator('.g-beta')).toHaveText('Beta');
  }
  await expect(page.getByTestId('g-board-multiboard').locator('.g-board-name')).toHaveText('MultiboardBeta');
  await expect(page.getByTestId('g-board-opengrid').locator('.g-board-name')).toHaveText('openGridBeta');
});

test('the planter was printed and hung: its hooks card has no Beta tag, nor has the other arrangements’ card or the download card @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, 'planter');
  await looksGood(page);
  await answerUse(page, 'unsure');
  await ready(page, 'g-hooks-good');
  // The hooks card: its title, help line and buttons as they were, and no tag.
  const card = page.getByTestId('g-hooks');
  await expect(card.locator('#g-title')).toHaveText('Here’s where the hooks go');
  await expect(card.locator('.g-help')).toHaveText('Top and bottom hooks.');
  await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(card.locator('.g-beta')).toHaveCount(0);
  await expect(page.locator('[data-testid^="beta-line-"]')).toHaveCount(0);
  await expect(page.getByTestId('g-hooks-good')).toBeEnabled();
  await expect(page.getByTestId('g-hooks-good')).toBeInViewport({ ratio: 1 });
  await noSideways(page);
  if (phone) {
    // The view's part is still seen between the card's heading and its bar.
    const [head, bar] = [await card.locator('.g-head').boundingBox(), await card.locator('.g-bar').boundingBox()];
    expect((bar?.y ?? 0) - ((head?.y ?? 0) + (head?.height ?? 0)), 'the view between the heading and the bar').toBeGreaterThanOrEqual(150);
  }

  // "No, this isn't right": the other arrangements' card carries no tag, in a button or over them.
  await page.getByTestId('g-hooks-no').click();
  const alts = page.getByTestId('g-alts');
  await expect(alts).toBeVisible();
  await expect(alts.locator('.g-alt .g-alt-name')).toHaveText(['Top and bottom hooks', 'Hook and anti-swing foot', 'Hooks in every row', 'Top hooks only']);
  await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(alts.locator('.g-beta')).toHaveCount(0);
  await expect(page.getByTestId('g-alt-1')).toHaveAccessibleName('Hook and anti-swing foot');
  await expect(page.getByTestId('g-alt-0')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('g-hooks-good')).toBeInViewport({ ratio: 1 });
  await noSideways(page);
  // Another arrangement picked and built: the hooks card it leaves has no tag either, nor has the download card.
  await page.getByTestId('g-alt-3').click();
  await expect(page.getByTestId('g-alt-3')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await ready(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  await expect(page.getByTestId('g-download').locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(page.getByTestId('g-download').locator('.g-beta')).toHaveCount(0);
});

test('Beta on a 200 × 160 box: its hooks are further apart than was printed, so the hooks card’s help line ends in the pill; no line says why, and the tagged layout is built like any other @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, await wideBox());
  await looksGood(page);
  await answerUse(page, 'rarely');
  await ready(page, 'g-hooks-good');
  const card = page.getByTestId('g-hooks');
  const pill = card.getByTestId('beta-apart');
  await expect(card.locator('#g-title')).toHaveText('Here’s where the hooks go');
  // One pill, inside the help line, after its last word with one plain space between.
  await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(1);
  await expect(card.locator('.g-beta')).toHaveCount(1);
  await expect(card.locator('.g-help [data-testid="beta-apart"]')).toHaveCount(1);
  await expect(pill).toHaveText('Beta');
  await expect(pill).toBeVisible();
  expect(await card.locator('.g-help').evaluate((el) => el.textContent)).toBe('Top and bottom hooks: steady, but it lifts off if pulled straight up. Beta');
  expect(await pill.evaluate((el) => [el.tagName, (el as HTMLElement).tabIndex, el.getAttribute('title'), el.getAttribute('role')])).toEqual(['SPAN', -1, null, null]);
  expect(await pill.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the word is whole').toBe(true);
  // No line anywhere in the page says what was printed.
  await expect(page.locator('[data-testid^="beta-line-"]')).toHaveCount(0);
  await expect(card).not.toContainText(/Beta:|printed/);
  await expect(page.getByTestId('g-hooks-good')).toBeEnabled();
  await expect(page.getByTestId('g-hooks-good')).toBeInViewport({ ratio: 1 });
  await noSideways(page);
  // Minimized, the card hides the help line and the pill with it.
  await card.getByTestId('g-min').click();
  await expect(pill).toBeHidden();
  await card.getByTestId('g-min').click();
  await expect(pill).toBeVisible();
  // The other arrangements' card carries no tag, though every one of them is beyond what was printed.
  await page.getByTestId('g-hooks-no').click();
  const alts = page.getByTestId('g-alts');
  await expect(alts).toBeVisible();
  await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(alts.locator('.g-beta')).toHaveCount(0);
  await page.getByTestId('g-back').click();
  await expect(pill).toBeVisible();
  // The tag disables nothing: the layout is built, and the download card says nothing of it.
  await page.getByTestId('g-hooks-good').click();
  await built(page);
  await expect(page.getByTestId('g-download').locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(page.getByTestId('g-download').locator('.g-beta')).toHaveCount(0);
});

// The hooks card on the smallest phone, after "I pull things out of it often" (its tallest heading: the lock-plug
// notes) and with no board thickness set. The pill is a word of the help line and adds no row to it: the heading ends
// 3 px above the bar, with the pill or without. That margin, and the 12 px the help line's last row has to spare with
// the pill in it, are measured in this machine's Chromium with its fonts: the interface's font is `system-ui`, which
// is whatever the machine has. A failure here on another machine, or after a browser or font update, with no change
// to the card is the font first: measure the rows again (TODO.md, "Beta until the owner prints", has the numbers and
// what was measured) before anything else. The test is not to be loosened.
for (const what of ['wide', 'planter'] as const) {
  test(`the hooks card at 320 × 568 after "often", ${what === 'wide' ? 'tagged (a 200 × 160 box): the pill is in the help line’s last row' : 'untagged (the planter)'}, and nothing of its heading is under its bar @phone`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openGuided(page);
    await pickBoardCard(page);
    await dropTo(page, what === 'wide' ? await wideBox() : 'planter');
    await looksGood(page);
    await answerUse(page, 'often');
    await ready(page, 'g-hooks-good');
    const card = page.getByTestId('g-hooks');
    await expect(card.getByTestId('g-hooks-lock')).toBeVisible();
    await expect(card.getByTestId('g-board-t')).toHaveCount(0);
    const help = card.locator('.g-help');
    expect(await help.evaluate((el) => el.textContent)).toBe(`Top and bottom hooks: only a lock plug stops it lifting off when you pull things out.${what === 'wide' ? ' Beta' : ''}`);
    await expect(card.locator('.g-beta')).toHaveCount(what === 'wide' ? 1 : 0);
    // The help line is two rows, with the pill as without it.
    const { clear, rows } = await headOf(page, 'g-hooks');
    expect(rows, 'the help line’s rows').toBe(2);
    if (what === 'wide') {
      // The pill stands in the last row, beside the last word, inside the line.
      const at = await help.evaluate((el) => {
        const [line, pill] = [el.getBoundingClientRect(), (el.querySelector('.g-beta') as Element).getBoundingClientRect()];
        return { inLastRow: pill.top > line.top + line.height / 2 && pill.bottom <= line.bottom + 1, inside: pill.left >= line.left && pill.right <= line.right + 0.5 };
      });
      expect(at).toEqual({ inLastRow: true, inside: true });
    }
    // The heading ends above the bar (3 px measured), no line of it is covered, and every control can be pressed.
    expect(clear, 'the heading ends above the bar').toBeGreaterThanOrEqual(0);
    const state = await hidden(page, 'g-hooks');
    expect(state).toMatchObject({ untappable: [], covered: [] });
    expect(state.controls).toBeGreaterThanOrEqual(4);
    await noSideways(page);
  });
}

test('the headphone hanger: no arrangement has hooks further apart than was printed, so nothing is tagged before or after another is picked @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, 'headphone-hanger');
  await looksGood(page);
  // "It holds something light": skadify picks Top hooks only.
  await answerUse(page, 'light');
  await ready(page, 'g-hooks-good');
  const card = page.getByTestId('g-hooks');
  await expect(card.locator('.g-help')).toContainText('Top hooks only');
  await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await page.getByTestId('g-hooks-no').click();
  const alts = page.getByTestId('g-alts');
  await expect(alts.locator('.g-alt .g-alt-name')).toHaveText(['Top and bottom hooks', 'Hook and anti-swing foot', 'Hooks in every row', 'Top hooks only']);
  await expect(page.getByTestId('g-alt-3')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('g-alt-3')).toHaveAccessibleName(/^Top hooks only\s*skadify’s pick$/);
  await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
  // Each other arrangement picked in turn (40 mm across, 80 mm down): back on the hooks card, no tag.
  for (const [n, name] of [[0, 'Top and bottom hooks'], [1, 'Hook and anti-swing foot'], [2, 'Hooks in every row']] as const) {
    await page.getByTestId(`g-alt-${n}`).click();
    await expect(page.getByTestId(`g-alt-${n}`)).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
    await page.getByTestId('g-back').click();
    await expect(card).toBeVisible();
    await expect(card.locator('.g-help')).toContainText(name);
    await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(0);
    await expect(card.locator('.g-beta')).toHaveCount(0);
    await page.getByTestId('g-hooks-no').click();
    await expect(alts).toBeVisible();
  }
});

test('a 40 × 40 back: no arrangement has hooks further apart than was printed, so nothing is tagged on the hooks card or on the other arrangements’ card, before or after another is picked @phone', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, { name: 'small.stl', bytes: binaryStl(await box(40, 20, 40)) });
  await looksGood(page);
  await answerUse(page, 'unsure');
  await ready(page, 'g-hooks-good');
  const card = page.getByTestId('g-hooks');
  await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await page.getByTestId('g-hooks-no').click();
  const alts = page.getByTestId('g-alts');
  await expect(alts).toBeVisible();
  // More than one arrangement to choose from, as on the samples, and the card as it was before the tags.
  expect(await alts.locator('.g-alt').count()).toBeGreaterThan(1);
  await expect(alts.locator('.g-help')).toHaveText('Click one to see it on your part.');
  await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(alts.locator('.g-beta')).toHaveCount(0);
  // Another one picked: still nothing on either card.
  await page.getByTestId('g-alt-1').click();
  await expect(page.getByTestId('g-alt-1')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect(alts.locator('.g-beta')).toHaveCount(0);
  await page.getByTestId('g-back').click();
  await expect(card).toBeVisible();
  await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(card.locator('.g-beta')).toHaveCount(0);
});

for (const board of ['multiboard', 'opengrid'] as const) {
  test(`${board}: the hooks card carries no Beta tag (the board card’s pill is the slot boards’), and says nothing about hooks @phone`, async ({ page }) => {
    await openGuided(page);
    await pickBoardCard(page, board);
    await dropTo(page, 'planter');
    await looksGood(page);
    await ready(page, 'g-hooks-good');
    const card = page.getByTestId('g-hooks');
    await expect(card.locator('#g-title')).toHaveText('Here’s where the slots go');
    await expect(card.locator('[data-testid^="beta-"]')).toHaveCount(0);
    await expect(card.locator('.g-beta')).toHaveCount(0);
    await expect(card).not.toContainText('Beta');
    await expect(card).not.toContainText(/hook/i);
    await expect(page.getByTestId('g-hooks-good')).toBeInViewport({ ratio: 1 });
    await noSideways(page);
    // The download card says nothing of it either.
    await page.getByTestId('g-hooks-good').click();
    await built(page);
    await expect(page.getByTestId('g-download').locator('[data-testid^="beta-"]')).toHaveCount(0);
    await expect(page.getByTestId('g-download').locator('.g-beta')).toHaveCount(0);
  });
}

// The other arrangements' card carries no Beta tag, and is laid out as it was before the tags (lead decision,
// 2026-12-25): its heading hangs from the top of the view and its bar of buttons stands on the bottom, neither scrolls,
// and on a short phone the card has no height to give. A pill in each button and a line over them put the bar over the
// help line and a set thickness's warning at 390 × 667, and over the Minimize button at 390 × 600. The tag of the
// layout in use is the hooks card's. Held here on the planter, no layout of which is tagged, after "I pull things out
// of it often" (skadify's pick is marked: the card's tallest bar) and with a set board thickness named over the
// buttons (its tallest heading).
for (const size of [null, { width: 390, height: 667 }, { width: 390, height: 600 }]) {
  test(`the other arrangements’ card has no Beta tag and covers none of its own controls, ${size ? `at ${size.width} × ${size.height}` : 'at the project’s size'} @phone`, async ({ page }) => {
    if (size) await page.setViewportSize(size);
    const height = page.viewportSize()?.height ?? 0;
    await openGuided(page);
    await page.evaluate(
      ([key, record]) => {
        const now = new Date();
        const pad = (n: number): string => String(n).padStart(2, '0');
        localStorage.setItem(key, JSON.stringify({ ...record, changed: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` }));
      },
      [SETTINGS_KEY, { thickness: 4 }] as const,
    );
    await page.reload();
    await engineReady(page);
    await pickBoardCard(page);
    await dropTo(page, 'planter');
    await looksGood(page);
    await answerUse(page, 'often');
    await ready(page, 'g-hooks-good');
    // The return visit's question of the stored thickness, over the first card that names it: kept.
    await page.getByTestId('board-t-again-keep').click();
    await expect(page.getByTestId('board-t-again')).toHaveCount(0);

    // The hooks card, which carries the lock-plug notes and the thickness and no tag: nothing of it is under its bar
    // at these sizes, and every control can be pressed.
    const hooks = page.getByTestId('g-hooks');
    await expect(hooks.getByTestId('g-board-t')).toBeVisible();
    await expect(hooks.getByTestId('g-hooks-lock')).toBeVisible();
    await expect(hooks.locator('[data-testid^="beta-"]')).toHaveCount(0);
    await expect(hooks.locator('.g-beta')).toHaveCount(0);
    expect(await hidden(page, 'g-hooks')).toMatchObject({ untappable: [], covered: [] });

    await page.getByTestId('g-hooks-no').click();
    const alts = page.getByTestId('g-alts');
    await expect(alts).toBeVisible();
    await expect(alts.locator('.g-alt .g-alt-name')).toHaveText(['Top and bottom hooks', 'Hook and anti-swing foot', 'Hooks in every row', 'Top hooks only']);
    // No tag: no pill, no line, and a button holds its picture, its name and the pick's note, nothing else.
    await expect(alts.locator('[data-testid^="beta-"]')).toHaveCount(0);
    await expect(alts.locator('.g-beta')).toHaveCount(0);
    await expect(alts).not.toContainText('Beta');
    await expect(alts.locator('.g-alt > :not(.g-thumb, .g-alt-name, .g-alt-note)')).toHaveCount(0);
    await expect(alts.locator('.g-alt-note')).toHaveCount(1);
    await expect(alts.locator('.g-head-more > *')).toHaveCount(2);
    await expect(alts.locator('.g-help')).toHaveText('Click one to see it on your part.');
    await expect(alts.getByTestId('g-board-t')).toHaveText('Not the standard board: built for a board 4 mm thick.');
    // Every control of the card can be pressed where it stands: the four arrangements, the link to place the hooks by
    // hand, Back, "Looks good!" and the Minimize button.
    const state = await hidden(page, 'g-alts');
    expect(state.controls).toBe(8);
    expect(state.untappable).toEqual([]);
    for (const id of ['g-min', 'g-alt-0', 'g-alt-3', 'g-manual', 'g-back', 'g-hooks-good']) await expect(alts.getByTestId(id)).toBeVisible();
    // The help line and the thickness's warning end above the bar from 667 px of height. At 600 the bar reached over
    // them before the tags as well (the card's own limit: TODO.md, "Beta until the owner prints", queued); there only
    // the controls are held.
    if (height >= 667) expect(state.covered).toEqual([]);
    await noSideways(page);
    // Minimize is pressed, and the heading closes to its title.
    await alts.getByTestId('g-min').click();
    await expect(alts.getByTestId('g-min')).toHaveAttribute('aria-expanded', 'false');
    await expect(alts.locator('.g-help')).toBeHidden();
  });
}

// ── "My model will be printed sideways with supports" (owner decision 85; DESIGN §6.12, "The button at `/`"). ──
// A toggle on the SKADIS download card: in its heading, under the help line, on a screen 560 px high or taller, and
// in its bar on a shorter one (owner decision 90). Pressed, the part is built again with its hooks 0.4 mm narrower and
// a line under the button says so, in the shown build's own numbers. skadify detects nothing about how the file lies; the
// button is a field of the page, not a setting: it is stored nowhere and sent nowhere.
const SIDEWAYS_WORDS = 'My model will be printed sideways with supports';
const sidewaysLine = (built: string): string => `Hooks built ${built} mm wide, 0.4 mm narrower.`;
/** The sample tray on SKADIS, to its download card, built. */
async function trayBuilt(page: Page, board: 'skadis' | 'multiboard' | 'opengrid' = 'skadis'): Promise<void> {
  await pickBoardCard(page, board);
  await dropTo(page, 'tray');
  await toDownload(page);
}
/** The button pressed (by a click), and the part built again: narrowed (`on`) or at the set width. */
async function pressSideways(page: Page, on: boolean): Promise<void> {
  await page.getByTestId('g-sideways').click();
  await expect(page.getByTestId('g-sideways')).toHaveAttribute('aria-pressed', String(on));
  if (on) await expect(page.getByTestId('g-sideways-line')).toBeVisible({ timeout: 60_000 });
  else await expect(page.getByTestId('g-sideways-line')).toBeHidden({ timeout: 60_000 });
  await built(page);
}
/** Download, its name and bytes, and Back from the after card to the download card. */
async function saveAndBack(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  const bytes = readFileSync((await saved.path()) as string);
  await expect(page.getByTestId('g-after')).toContainText('Saved');
  await page.getByTestId('g-after-back').click();
  await built(page);
  return { name: saved.suggestedFilename(), bytes };
}

test('printed sideways with supports: pressed, the part is built 0.4 mm narrower and the card says so; pressed again, the download is the first one byte for byte @phone', async ({ page }) => {
  test.setTimeout(120_000);
  await openGuided(page);
  await trayBuilt(page);
  const card = page.getByTestId('g-download');
  const button = card.getByTestId('g-sideways');
  const line = card.getByTestId('g-sideways-line');
  // In the heading, under the help line, with its line under it (owner decision 90); the bar holds neither, and its
  // middle the links alone. A toggle, off; the line is in the page and hidden.
  await expect(button).toHaveText(SIDEWAYS_WORDS);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(button).toHaveAttribute('aria-disabled', 'false');
  expect(await card.locator('#g-head-more').evaluate((more) => [...more.children].map((el) => el.getAttribute('data-testid') ?? el.className))).toEqual(['g-help', 'g-sideways', 'g-sideways-line']);
  await expect(card.locator('.g-bar [data-testid="g-sideways"], .g-bar [data-testid="g-sideways-line"]')).toHaveCount(0);
  expect(await card.locator('.g-bar-mid').evaluate((mid) => [...mid.children].map((el) => el.className))).toEqual(['g-links']);
  await expect(line).toHaveCount(1);
  await expect(line).toBeHidden();
  const a = await saveAndBack(page);
  expect(a.name).toBe('sample-tray-skadis-hook.3mf');
  await pressSideways(page, true);
  await expect(card).toContainText('Ready to print');
  await expect(line).toHaveText(sidewaysLine('4.2'));
  // The same name, other bytes: only the width of what skadify adds differs. It stays on through the download and Back.
  const b = await saveAndBack(page);
  expect(b.name).toBe(a.name);
  expect(b.bytes.equals(a.bytes)).toBe(false);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText(sidewaysLine('4.2'));
  await pressSideways(page, false);
  await expect(line).toHaveText('');
  const c = await saveAndBack(page);
  expect(c.name).toBe(a.name);
  expect(c.bytes.equals(a.bytes)).toBe(true);
});

test('printed sideways with supports, by the keyboard: focus stays on the button while the part is joined and after, on and off, and the button does not move; the line is a status that was there before the press @phone', async ({ page }) => {
  await openGuided(page);
  await trayBuilt(page);
  const card = page.getByTestId('g-download');
  const button = card.getByTestId('g-sideways');
  const line = card.getByTestId('g-sideways-line');
  await expect(line).toHaveAttribute('role', 'status');
  await expect(line).toBeHidden();
  // The tab order follows what is seen, top to bottom (owner decision 90): Minimize, the button, Back.
  await card.getByTestId('g-min').focus();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card.getByTestId('g-back')).toBeFocused();
  // What has the focus, whether the button says it is disabled, and where the button is, each time the card changes
  // while it reads Joining.
  await page.evaluate(() => {
    const w = window as unknown as { joining: string[]; boxes: string[]; boxOf: () => string };
    w.joining = [];
    w.boxes = [];
    w.boxOf = () => {
      const r = (document.querySelector('[data-testid="g-sideways"]') as Element).getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map((n) => n.toFixed(1)).join(' ');
    };
    new MutationObserver(() => {
      const card = document.querySelector('[data-testid="g-download"]');
      if (!card?.querySelector('#g-title')?.textContent?.startsWith('Joining')) return;
      const b = card.querySelector('[data-testid="g-sideways"]');
      w.joining.push(`${document.activeElement?.getAttribute('data-testid')} ${b?.getAttribute('aria-disabled')} ${(b as HTMLButtonElement | null)?.disabled}`);
      w.boxes.push(w.boxOf());
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const joining = (): Promise<string[]> =>
    page.evaluate(() => {
      const w = window as unknown as { joining: string[] };
      return w.joining.splice(0);
    });
  // The button's box while joining (each change of the card) and now; the bar's height now.
  const boxes = (): Promise<string[]> =>
    page.evaluate(() => {
      const w = window as unknown as { boxes: string[]; boxOf: () => string };
      return [...w.boxes.splice(0), w.boxOf()];
    });
  const barHeight = async (): Promise<number> => (await card.locator('.g-bar').boundingBox())!.height;
  await page.mouse.move(0, 0);
  const [at] = await boxes();
  const bar = await barHeight();
  for (const on of [true, false]) {
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-pressed', String(on));
    if (on) await expect(line).toHaveText(sidewaysLine('4.2'), { timeout: 60_000 });
    else await expect(line).toBeHidden({ timeout: 60_000 });
    await built(page);
    // While joining: the focus is on the button, which is aria-disabled and never `disabled`.
    const seen = await joining();
    expect(seen.length, 'the card read Joining').toBeGreaterThan(0);
    expect([...new Set(seen)]).toEqual(['g-sideways true false']);
    // It does not move when pressed: the line opens under it and the heading grows downward; the bar is as tall.
    expect([...new Set(await boxes())], `the button's box, ${on ? 'on' : 'off'}`).toEqual([at]);
    expect(await barHeight(), `the bar's height, ${on ? 'on' : 'off'}`).toBe(bar);
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-disabled', 'false');
    await expect(line).toHaveAttribute('role', 'status');
  }
});

test('printed sideways with supports stays on through Fit and the format: the drawer and the card read the build’s own width at Normal, Loose and Snug @phone', async ({ page }) => {
  test.setTimeout(120_000);
  await openGuided(page);
  await trayBuilt(page);
  const button = page.getByTestId('g-sideways');
  const line = page.getByTestId('g-sideways-line');
  // Not narrowed, the drawer has no such sentence.
  await openFit(page);
  await expect(page.getByTestId('fit-narrower')).toHaveCount(0);
  await page.getByTestId('fit-primary').click();
  await built(page);
  await pressSideways(page, true);
  await openFit(page);
  // The drawer never shows 4.6 alone over a 4.2 build: the card's own sentence is under the number.
  await expect(page.getByTestId('fit-narrower')).toHaveText(sidewaysLine('4.2'));
  await expect(page.getByTestId('fit-number')).toContainText('4.6 mm');
  const words = page.getByTestId('fit-words');
  await words.getByText('Loose', { exact: true }).click();
  await expect(page.getByTestId('fit-number')).toContainText('4.5 mm');
  await expect(page.getByTestId('fit-narrower')).toHaveText(sidewaysLine('4.1'), { timeout: 60_000 });
  await words.getByText('Snug', { exact: true }).click();
  await expect(page.getByTestId('fit-number')).toContainText('4.65 mm');
  await expect(page.getByTestId('fit-narrower')).toHaveText(sidewaysLine('4.25'), { timeout: 60_000 });
  await page.getByTestId('fit-primary').click();
  await built(page);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText(sidewaysLine('4.25'));
  // "STL instead": both stay.
  await page.getByTestId('g-format').click();
  await expect(page.getByTestId('g-download-go')).toContainText('STL');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText(sidewaysLine('4.25'));
});

// Supports make the printed hook wider than built, so the narrowing is not counted as play: the warning is the one
// for the set width, pressed or not (the lead's default under decision 85, question 8; it awaits the owner).
test('printed sideways with supports leaves the wide-spacing warning as it is: a 200 × 160 box reads the same, letter for letter, before the press and after', async ({ page }) => {
  await openGuided(page);
  await pickBoardCard(page);
  await dropTo(page, await wideBox());
  await toDownload(page);
  const warning = async (): Promise<string> => {
    await openFit(page);
    await expect(page.getByTestId('spacing-warning')).toBeVisible();
    const text = (await page.getByTestId('spacing-warning').textContent()) ?? '';
    await page.getByTestId('fit-primary').click();
    await built(page);
    return text;
  };
  const before = await warning();
  expect(before).toMatch(/^Hooks \d+ mm apart: the outer ones may not go in/);
  await pressSideways(page, true);
  expect(await warning()).toBe(before);
});

test('printed sideways with supports is not kept and not sent: nothing of it is stored, no request is made from the press through the downloads and the press that turns it off, and a reload or a file loaded gives the button unpressed @phone', async ({ page }) => {
  test.setTimeout(180_000);
  await openGuided(page);
  await trayBuilt(page);
  const button = page.getByTestId('g-sideways');
  const line = page.getByTestId('g-sideways-line');
  const stored = (): Promise<string> =>
    page.evaluate(() => JSON.stringify([localStorage, sessionStorage].map((s) => Object.keys(s).sort().map((k) => [k, s.getItem(k)])).concat([[[location.href, document.cookie]]])));
  const before = await stored();
  const requests: string[] = [];
  page.on('request', (r) => requests.push(`${r.method()} ${r.url()}`));
  await pressSideways(page, true);
  await expect(line).toHaveText(sidewaysLine('4.2'));
  // Not a setting: the stores, the address and the cookies are what they were, and nothing was asked of any server.
  expect(before).not.toMatch(/sideways|narrow|margin/i);
  expect(await stored()).toBe(before);
  expect(requests).toEqual([]);
  // Nor by the narrowed build's download, the press that turns it off, or the download after that.
  await saveAndBack(page);
  await pressSideways(page, false);
  await saveAndBack(page);
  expect(await stored()).toBe(before);
  expect(requests).toEqual([]);
  await pressSideways(page, true);
  // A reload: off.
  await page.reload();
  await engineReady(page);
  await trayBuilt(page);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(line).toBeHidden();
  // On again, then a file is loaded ("my model" was the other one): off, and the part is built at the set width.
  await pressSideways(page, true);
  await dropFile(page, 'box.stl', binaryStl(await box(60, 20, 40)));
  await seated(page);
  await toDownload(page);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(line).toBeHidden();
  // "Hang another part" pressed and nothing loaded ("Keep the part I have"): still on, with its line.
  await pressSideways(page, true);
  await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  await page.getByTestId('g-another').click();
  await page.getByTestId('g-keep').click();
  await built(page);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText(sidewaysLine('4.2'));
  // It goes off when the file that link leads to is loaded.
  await Promise.all([page.waitForEvent('download'), page.getByTestId('g-download-go').click()]);
  await page.getByTestId('g-another').click();
  await page.getByTestId('g-sample-tray').click();
  await seated(page);
  await toDownload(page);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(line).toBeHidden();
});

for (const board of ['multiboard', 'opengrid'] as const) {
  test(`${board}: the download card has no "printed sideways with supports" button and no line @phone`, async ({ page }) => {
    await openGuided(page);
    await trayBuilt(page, board);
    await expect(page.getByTestId('g-download')).toBeVisible();
    await expect(page.getByTestId('g-sideways')).toHaveCount(0);
    await expect(page.getByTestId('g-sideways-line')).toHaveCount(0);
    await expect(page.getByTestId('g-download')).not.toContainText(/support/i);
  });
}

/**
 * On the download card: where the button stands, and whether its box and its line's (when shown) end above the bar's
 * top. In the bar both are inside it, so neither does.
 */
const aboveBar = (page: Page): Promise<{ place: 'head' | 'bar' | null; button: boolean; line: boolean }> =>
  page.getByTestId('g-download').evaluate((card): { place: 'head' | 'bar' | null; button: boolean; line: boolean } => {
    const top = (card.querySelector('.g-bar') as Element).getBoundingClientRect().top;
    const button = card.querySelector('[data-testid="g-sideways"]') as Element;
    const line = card.querySelector('[data-testid="g-sideways-line"]') as HTMLElement;
    return {
      place: button.closest('#g-head-more') ? 'head' : button.closest('.g-bar') ? 'bar' : null,
      button: button.getBoundingClientRect().bottom <= top,
      line: line.hidden === true || line.getBoundingClientRect().bottom <= top,
    };
  });

// A screen less than 560 px high (a phone on its side) has no room in the heading above the bar: there the button and
// its line stay in the bar, before the links, where a tap reaches them (owner decision 90, "go with A"). Turned
// upright the same button stands in the heading, and turned back in the bar: one in the page at any time, pressed as
// it was, its line's words kept. 560 is the lowest height at which the heading holds the button whole above the bar
// from 320 px wide; the pressed line's 8 px there are this machine's fonts', and are left to the 568 px rows below.
test('printed sideways with supports on a short screen: at 667 × 375 the button is in the bar and a tap presses it; turned upright it is in the heading, still pressed, with its line; at 320 × 560 the heading holds it clear of the bar @phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 667, height: 375 });
  await openGuided(page);
  await trayBuilt(page);
  const card = page.getByTestId('g-download');
  const button = page.getByTestId('g-sideways');
  const line = page.getByTestId('g-sideways-line');
  const inBar = async (): Promise<void> => {
    await expect(card.locator('.g-bar-mid > [data-testid="g-sideways"] + [data-testid="g-sideways-line"] + .g-links')).toHaveCount(1);
    await expect(card.locator('#g-head-more [data-testid="g-sideways"], #g-head-more [data-testid="g-sideways-line"]')).toHaveCount(0);
    await expect(button).toHaveCount(1);
    await expect(line).toHaveCount(1);
  };
  const inHead = async (): Promise<void> => {
    await expect(card.locator('#g-head-more > .g-help + [data-testid="g-sideways"] + [data-testid="g-sideways-line"]')).toHaveCount(1);
    await expect(card.locator('.g-bar [data-testid="g-sideways"], .g-bar [data-testid="g-sideways-line"]')).toHaveCount(0);
    await expect(button).toHaveCount(1);
    await expect(line).toHaveCount(1);
  };
  await inBar();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(line).toBeHidden();
  if (info.project.name === 'phone') await button.tap();
  else await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText(sidewaysLine('4.2'), { timeout: 60_000 });
  await built(page);
  await inBar();
  await expect(line).toBeVisible();
  await expect(line).toHaveAttribute('role', 'status');
  await page.mouse.move(0, 0);
  expect((await hidden(page, 'g-download')).untappable).toEqual([]);
  await noSideways(page);
  // Upright: the heading, pressed as it was, the status line with its words.
  await page.setViewportSize({ width: 390, height: 844 });
  await inHead();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toBeVisible();
  await expect(line).toHaveText(sidewaysLine('4.2'));
  await expect(line).toHaveAttribute('role', 'status');
  expect(await aboveBar(page)).toEqual({ place: 'head', button: true, line: true });
  // On its side again: the bar, and nothing lost.
  await page.setViewportSize({ width: 667, height: 375 });
  await inBar();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toBeVisible();
  await expect(line).toHaveText(sidewaysLine('4.2'));
  await expect(line).toHaveAttribute('role', 'status');
  await expect(card).toContainText('Ready to print');
  // One pixel under the line the bar still holds it; at the line the heading does, the button clear of the bar.
  await page.setViewportSize({ width: 320, height: 559 });
  await inBar();
  await page.setViewportSize({ width: 320, height: 560 });
  await inHead();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText(sidewaysLine('4.2'));
  expect((await aboveBar(page)).button, 'at 320 × 560 the button ends above the bar').toBe(true);
  await page.mouse.move(0, 0);
  expect((await hidden(page, 'g-download')).untappable).toEqual([]);
  await noSideways(page);
});

// Minimize folds the button and its line away with the help line. By visibility, never by `hidden()` above, which
// counts a control by its height: the folded button keeps its box. Nothing on the folded card then says the hooks are
// built narrower (TODO.md, "Printed sideways with supports", queued); the Fit drawer still does.
test('printed sideways with supports, pressed and minimized: the button and its line fold away and are out of the tab order; the Fit drawer still says the narrowing; shown again, the button is pressed and the line reads as before @phone', async ({ page }) => {
  test.setTimeout(120_000);
  await openGuided(page);
  await trayBuilt(page);
  const card = page.getByTestId('g-download');
  const button = card.getByTestId('g-sideways');
  const line = card.getByTestId('g-sideways-line');
  const min = card.getByTestId('g-min');
  await pressSideways(page, true);
  await expect(line).toHaveText(sidewaysLine('4.2'));
  await min.click();
  await expect(min).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toBeHidden();
  await expect(line).toBeHidden();
  await expect(card.locator('.g-help')).toBeHidden();
  await expect(card.locator('#g-title')).toHaveText('Ready to print');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText(sidewaysLine('4.2'));
  // Minimize, then Back: the folded button cannot be reached.
  await min.focus();
  await page.keyboard.press('Tab');
  await expect(card.getByTestId('g-back')).toBeFocused();
  // The Fit drawer, opened from the folded card, says it.
  await openFit(page);
  await expect(page.getByTestId('fit-narrower')).toHaveText(sidewaysLine('4.2'));
  await page.getByTestId('fit-primary').click();
  await built(page);
  // Back from the drawer the heading is whole again.
  await expect(min).toHaveAttribute('aria-expanded', 'true');
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toBeVisible();
  await expect(line).toHaveText(sidewaysLine('4.2'));
  // Folded and shown again by the Minimize button: the same.
  await min.click();
  await expect(button).toBeHidden();
  await expect(line).toBeHidden();
  await min.click();
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveText(sidewaysLine('4.2'));
});

// The button is a row of the heading for every SKADIS user on a screen 560 px high or taller, pressed or not, and the
// line under it one more (DESIGN §13, SIDEWAYS-HEADING, has the measured tables; every size here is 568 px high or
// taller). Every control can be pressed at every size and the page never scrolls sideways. The heading stays clear of
// the bar everywhere but on the smallest phone with a stored board thickness: there the last row of the thickness's
// warning is under the bar, by 2 px with the button off and by 20 px with it on (TODO.md, "Printed sideways with
// supports", queued), and only the controls are held, with the button's and the line's own boxes, which end above the
// bar in every cell. The 2 px is the touch layout's: in the desktop project that cell is clear unpressed. Like the
// hooks card's 3 px above, the margins at 320 × 568 are measured with this machine's fonts: the button ends 40 px
// above the bar there and the pressed line 16 px.
for (const size of [null, { width: 390, height: 667 }, { width: 390, height: 600 }, { width: 320, height: 568 }]) {
  for (const thickness of [false, true]) {
    test(`the download card with "printed sideways with supports", off and on, ${size ? `at ${size.width} × ${size.height}` : 'at the project’s size'}${thickness ? ', a board thickness of 4 mm stored' : ''}: every control can be pressed @phone`, async ({ page }, info) => {
      test.setTimeout(120_000);
      if (size) await page.setViewportSize(size);
      const smallest = size?.height === 568;
      await openGuided(page);
      if (thickness) {
        await page.evaluate(
          ([key, record]) => {
            const now = new Date();
            const pad = (n: number): string => String(n).padStart(2, '0');
            localStorage.setItem(key, JSON.stringify({ ...record, changed: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` }));
          },
          [SETTINGS_KEY, { thickness: 4 }] as const,
        );
        await page.reload();
        await engineReady(page);
      }
      await pickBoardCard(page);
      await dropTo(page, 'tray');
      await looksGood(page);
      await answerUse(page, 'often');
      await ready(page, 'g-hooks-good');
      if (thickness) await page.getByTestId('board-t-again-keep').click();
      await page.getByTestId('g-hooks-good').click();
      await built(page);
      const card = page.getByTestId('g-download');
      const line = card.getByTestId('g-sideways-line');
      if (thickness) await expect(card.getByTestId('g-board-t')).toHaveText('Not the standard board: built for a board 4 mm thick.');
      else await expect(card.getByTestId('g-board-t')).toHaveCount(0);
      const check = async (what: string, covers: boolean): Promise<void> => {
        // The pointer away: a hovered button is not what is measured.
        await page.mouse.move(0, 0);
        const state = await hidden(page, 'g-download');
        // Back, the button, the two links, Download and the Minimize button.
        expect(state.controls, what).toBeGreaterThanOrEqual(6);
        expect(state.untappable, what).toEqual([]);
        if (!covers) expect(state.covered, what).toEqual([]);
        await expect(card.getByTestId('g-sideways'), what).toBeInViewport({ ratio: 1 });
        await expect(card.getByTestId('g-download-go'), what).toBeInViewport({ ratio: 1 });
        // The button and its line are whole above the bar (`covered` reads the heading's h2, p and li only).
        expect(await aboveBar(page), what).toEqual({ place: 'head', button: true, line: true });
        await noSideways(page);
      };
      // Unpressed, the 2 px are the touch layout's: the desktop project holds the heading clear in that cell too.
      await check('off', smallest && thickness && info.project.name === 'phone');
      // Hidden, the line takes no room: the heading is as tall with it as with it taken out of the page.
      await expect(line).toBeHidden();
      const room = await line.evaluate((el) => {
        const head = el.closest('.g-head') as HTMLElement;
        const [parent, next] = [el.parentNode as Node, el.nextSibling];
        const withIt = head.getBoundingClientRect().height;
        parent.removeChild(el);
        const without = head.getBoundingClientRect().height;
        parent.insertBefore(el, next);
        return { withIt, without };
      });
      expect(room.withIt).toBeGreaterThan(0);
      expect(room.withIt, 'the hidden line takes no room').toBe(room.without);
      await pressSideways(page, true);
      await expect(line).toHaveText(sidewaysLine('4.2'));
      // One row.
      expect((await line.boundingBox())!.height, 'the line is one row').toBeLessThan(30);
      await check('on', smallest && thickness);
      if (smallest && !thickness) {
        // The widest number (Snug, 4.25 mm) is one row too, at 320 px.
        await openFit(page);
        await page.getByTestId('fit-words').getByText('Snug', { exact: true }).click();
        await expect(page.getByTestId('fit-narrower')).toHaveText(sidewaysLine('4.25'), { timeout: 60_000 });
        await page.getByTestId('fit-primary').click();
        await built(page);
        await expect(line).toHaveText(sidewaysLine('4.25'));
        expect((await line.boundingBox())!.height, 'the line is one row at Snug').toBeLessThan(30);
        await check('on, Snug', false);
      }
    });
  }
}
