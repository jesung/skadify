// Hooks, compare (B3a; combined spec §7a; changes 1, 2, 3, 4 and 8), on the desktop and the phone project: every layout
// as a column (cards on the phone) with the same rows, nothing preselected, no way on without a pick; under every layout
// with room for a lock plug, the room line and the plugs' link (GF14); a preview per layout; cells that equal the facts
// functions' output for the built layout. At `/` skadify picks a layout for the Use answer and shows it on the hooks
// card; the comparison is reached from the hooks placed by hand (Hooks' panel, as a drawer: on a phone a sheet over the
// lower part of the view) by "Compare the options again", which opens it on that pick. `/` draws no Preview line over
// the view: what the view shows is read off its canvas.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mountContext } from '../src/analysis/mountFrame.ts';
import { comparison } from '../src/app/compare.ts';
import { FACT_LABELS } from '../src/app/layoutFacts.ts';
import { bodyProps } from '../src/geom/massprops.ts';
import { NO_PACE } from '../src/geom/pace.ts';
import { distanceToEdge, summedArea } from '../src/geom/raster.ts';
import { suggest } from '../src/placement/search.ts';
import type { SuggestResult } from '../src/systems/types.ts';
import { binaryStl, binOnPlate, box, slab } from '../test/fixtures/gen.ts';
import { answerUse, built, cardReady, dropFile, dropTo, inDrawer, looksGood, openFit, openGuided, openHandPlacement, pickBoardCard, relaid, shot, viewerReady, type BoardId, type UseAnswer } from './helpers.ts';

const KEYS = ['lifts', 'swings', 'filament', 'pieces', 'fits'] as const;
const LABELS = KEYS.map((k) => FACT_LABELS[k]);

const isCards = async (page: Page): Promise<boolean> => (await page.getByTestId('compare').getAttribute('data-layout')) === 'cards';
/** The cell of column `n` and row `key`, in the table or in the card. */
const cell = async (page: Page, n: number, key: string): Promise<Locator> =>
  (await isCards(page)) ? page.getByTestId(`compare-facts-${n}`).locator(`dd[data-fact="${key}"]`) : page.getByTestId(`compare-cell-${n}-${key}`);
const column = (page: Page, kind: string): Locator => page.locator(`[data-testid^="compare-col-"][data-kind="${kind}"]`);
const numberOf = async (col: Locator): Promise<number> => Number(((await col.getAttribute('data-testid')) ?? '').replace('compare-col-', ''));
const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Brings column `n` to the user's attention: its button focused (wide), or its card swiped into view (phone). */
async function point(page: Page, n: number): Promise<void> {
  if (await isCards(page)) await page.getByTestId(`compare-col-${n}`).scrollIntoViewIfNeeded();
  else await page.getByTestId(`compare-pick-${n}`).focus();
}

/** The hooks card's way to the comparison: the hooks placed by hand, in their drawer, then Compare the options again. */
async function compareAgain(page: Page): Promise<void> {
  await openHandPlacement(page);
  await page.getByTestId('compare-again').click();
  await expect(page.getByTestId('compare')).toBeVisible({ timeout: 30_000 });
}

/**
 * At `/` (opened): `board` picked, `bytes` dropped and seated, Use answered `use` (Skadis; null on a slot board, which
 * has no Use), and the comparison opened from the hooks card (compareAgain).
 */
async function toCompare(page: Page, use: UseAnswer | null, name = 'binOnPlate.stl', bytes?: Uint8Array, board: BoardId = 'skadis'): Promise<void> {
  await pickBoardCard(page, board);
  await dropTo(page, { name, bytes: bytes ?? binaryStl(await binOnPlate()) });
  await looksGood(page);
  if (use !== null) {
    // A user who takes their time at Use: the layouts are found and the first drawn before the answer.
    await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
    await expect(page.getByTestId('viewer-canvas')).not.toHaveAttribute('data-connector-triangles', '0', { timeout: 30_000 });
    // A clicked answer is the answer: it moves on to Hooks, where skadify picks a layout for it.
    await answerUse(page, use);
  }
  await compareAgain(page);
}

test('Skadis, compared again: the same rows in every column, skadify’s pick the one column marked, no primary; the page never leaves the origin @phone', async ({ page }, info) => {
  const origin = new URL(test.info().project.use.baseURL ?? 'http://localhost:4173').origin;
  const navigations: string[] = [];
  const foreign: string[] = [];
  page.on('framenavigated', (frame) => frame === page.mainFrame() && navigations.push(frame.url()));
  page.on('request', (r) => new URL(r.url()).origin !== origin && !r.url().startsWith('blob:') && !r.url().startsWith('data:') && foreign.push(r.url()));
  const popups: Page[] = [];
  page.context().on('page', (p) => popups.push(p));
  await openGuided(page);
  await viewerReady(page);
  await toCompare(page, 'unsure');
  await expect(page.getByTestId('question-hooks')).toHaveText('How should it hold on?');
  await expect(page.locator('.step-panel-hooks .step-help')).toHaveText('Pick one. You can still move every hook.');
  const cards = info.project.name === 'phone';
  expect(await isCards(page)).toBe(cards);
  await expect(page.getByTestId(cards ? 'compare-cards' : 'compare-table')).toBeVisible();
  await expect(page.getByTestId(cards ? 'compare-table' : 'compare-cards')).toHaveCount(0);
  const columns = page.locator('[data-testid^="compare-col-"]');
  const count = await columns.count();
  expect(count).toBeGreaterThanOrEqual(2);
  // Whatever layouts the engine returned: each has the five rows, in the one order.
  if (cards) for (let n = 0; n < count; n++) await expect(page.getByTestId(`compare-facts-${n}`).locator('dt')).toHaveText(LABELS);
  else await expect(page.locator('.compare-table tbody th')).toHaveText(LABELS);
  for (let n = 0; n < count; n++) for (const key of KEYS) await expect(await cell(page, n, key)).not.toBeEmpty();
  // "Lifts off if pulled up?" comes first and is heavier than the other rows.
  const weight = (l: Locator): Promise<number> => l.evaluate((el) => Number(getComputedStyle(el).fontWeight));
  expect(await weight(await cell(page, 0, 'lifts'))).toBeGreaterThan(await weight(await cell(page, 0, 'swings')));
  // No print time anywhere, and filament in grams with its small print once its preview has arrived.
  for (let n = 0; n < count; n++) {
    if ((await page.getByTestId(`compare-col-${n}`).getAttribute('data-fits')) !== '1') continue;
    await expect(await cell(page, n, 'filament')).toHaveText(/^(about \d+ g|under 1 g)PLA, connectors only$/, { timeout: 60_000 });
  }
  await expect(page.getByTestId('compare')).not.toContainText(/\bmin\b|minutes|hours/);
  await expect(page.getByTestId('compare-supports')).toHaveText('Every option prints with supports.');
  // Use was answered "Not sure", which suggests nothing: no Suggested mark. skadify picked the engine's first layout
  // (autoLayout), and the comparison opens on that pick, so its column is the one marked; nothing is picked while it
  // compares.
  await expect(page.locator('[data-testid^="compare-mark-"]')).toHaveCount(1);
  await expect(page.getByTestId('compare-mark-0')).toHaveText('You chose');
  await expect(page.getByTestId('hooks-picked')).toHaveCount(0);
  // No way on in the panel without a pick: no primary.
  await expect(page.locator('.step-panel-hooks .button-primary')).toHaveCount(0);
  await expect(page.getByTestId('hooks-primary')).toHaveCount(0);
  await expect(page.getByTestId('compare-pick-0')).toHaveText('Pick this one');
  expect((await page.getByTestId('compare-pick-0').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  // The model shows the first column.
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-connector-placement', (await page.getByTestId('compare-col-0').getAttribute('data-id')) ?? '');
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await shot(page, info, 'B3a', 'compare-nothing-picked');

  // No Lock-plug ready column (GF14): every layout whose top hooks leave room for a lock plug says so under its column,
  // with a plain link that opens another site in a new tab, and the caveat. On this part every layout has room.
  await expect(column(page, 'lock')).toHaveCount(0);
  const fitting = page.locator('[data-testid^="compare-col-"][data-fits="1"]');
  await expect(page.locator('[data-testid^="compare-lock-"]')).toHaveCount(await fitting.count());
  const room = fitting.first();
  const n = await numberOf(room);
  // The rows say the layout as built (owner decision 68, option A): the plug is the user's own addition.
  await expect(await cell(page, n, 'lifts')).toHaveText('Yes');
  await expect(await cell(page, n, 'pieces')).toHaveText('1');
  const notes = page.getByTestId(`compare-lock-${n}`);
  await expect(notes.locator('[data-lock="height"]')).toHaveText(/^Room for a lock plug: about \d+\.\d mm is free above each top hook\.$/);
  const link = notes.locator('a');
  await expect(link).toHaveText('Lock plugs that fit (MakerWorld, new tab)');
  await expect(link).toHaveAttribute('href', 'https://makerworld.com/en/models/92747');
  await expect(link).toHaveAttribute('rel', 'noreferrer noopener');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(notes.locator('[data-lock="untested"]')).toHaveText('skadify has not test-printed these plugs.');
  await point(page, n);
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-connector-placement', (await room.getAttribute('data-id')) ?? '', { timeout: 30_000 });
  if (cards) expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await shot(page, info, 'B3a', 'compare-lock-column');
  // Nothing was fetched from the link's site, no tab opened, and the main frame stayed on the origin.
  expect(foreign).toEqual([]);
  expect(popups).toEqual([]);
  expect(navigations.every((url) => new URL(url).origin === origin)).toBe(true);
  expect(new URL(page.url()).origin).toBe(origin);
});

test('the table and the facts functions agree: every cell equals layoutFacts’ output for that layout, built here by the same engine @phone', async ({ page }) => {
  // The same part, back and up as the app finds them (the −Y side, +Z up), searched in this process.
  const mesh = await binOnPlate();
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, { n: [0, -1, 0], d: 4 }, [0, 0, 1], props.com ?? [0, 0, 0], props.volume, NO_PACE);
  const input = { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
  const found = await suggest({ systemId: 'skadis', connectorId: 'auto', attach: 'auto', params: {} }, input, NO_PACE);
  const result: SuggestResult = { connectorId: 'skadis.hook', attach: 'fused', suggestions: found.suggestions, failure: found.failure };
  // The filament needs the kernel, which this process does not load: its cell is checked against the build below.
  const expected = comparison(result, 'skadis', 'rarely', () => undefined);
  const GRAMS = /^(about \d+ g|under 1 g)PLA, connectors only$/;

  await openGuided(page);
  await toCompare(page, 'rarely');
  const columns = page.locator('[data-testid^="compare-col-"]');
  await expect(columns).toHaveCount(expected.columns.length);
  for (const [n, want] of expected.columns.entries()) {
    const col = page.getByTestId(`compare-col-${n}`);
    await expect(col).toHaveAttribute('data-kind', want.kind);
    await expect(page.locator(`#compare-name-${n}`)).toHaveText(want.name);
    for (const row of want.rows) {
      const text = want.unfit !== null && row.key === 'fits' ? row.value : `${row.value}${row.small ?? ''}`;
      const shown = await cell(page, n, row.key);
      if (row.key === 'filament' && want.unfit === null) await expect(shown, `${want.kind} filament`).toHaveText(GRAMS, { timeout: 60_000 });
      else await expect(shown, `${want.kind} ${row.key}`).toHaveText(text);
    }
    // The notes under the column: the room for a lock plug where its top hooks leave some (GF14), as the function says.
    const notes = page.getByTestId(`compare-lock-${n}`);
    if (want.lockLine === null) await expect(notes, `${want.kind} lock notes`).toHaveCount(0);
    else await expect(notes.locator('[data-lock="height"]'), `${want.kind} lock line`).toHaveText(want.lockLine);
  }
  // The column's filament, from its preview, is what the build then adds (filamentText of the build's added volume).
  const previewed = (await (await cell(page, 0, 'filament')).textContent()) ?? '';
  // After a pick the summary reads the same function: the same words, the filament now from the build.
  const balanced = expected.columns[0];
  expect(balanced?.kind).toBe('balanced');
  await page.getByTestId('compare-pick-0').click();
  const summary = page.getByTestId('hooks-picked-facts');
  await expect(summary.locator('dt')).toHaveText(LABELS);
  for (const row of balanced?.rows ?? []) {
    const dd = summary.locator(`dd[data-fact="${row.key}"]`);
    if (row.key !== 'filament') await expect(dd).toHaveText(`${row.value}${row.small ?? ''}`);
  }
  // Built: the download card is titled by the build's summary, so the summary's filament, seen again from the hooks
  // card's hand placement, is the build's own.
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.getByTestId('hooks-primary').click();
  await built(page);
  await page.getByTestId('g-back').click();
  await openHandPlacement(page);
  await expect(summary.locator('dd[data-fact="filament"]')).toHaveText(GRAMS);
  await expect(summary.locator('dd[data-fact="filament"]')).toHaveText(previewed);
});

test('a suggestion: the Use answer puts its column first, where skadify’s pick is marked; preview, pick, compare again @phone', async ({ page }, info) => {
  await openGuided(page);
  await viewerReady(page);
  await toCompare(page, 'rarely');
  const canvas = page.getByTestId('viewer-canvas');
  const idOf = async (n: number): Promise<string> => (await page.getByTestId(`compare-col-${n}`).getAttribute('data-id')) ?? '';
  await expect(page.getByTestId('compare-col-0')).toHaveAttribute('data-kind', 'balanced');
  // skadify picked the suggested layout for the answer: its column carries the one mark, You chose (its Suggested
  // mark shows once another is picked, below). Compared again, nothing is picked: no primary.
  await expect(page.getByTestId('compare-mark-0')).toHaveText('You chose');
  await expect(page.locator('[data-testid^="compare-mark-"]')).toHaveCount(1);
  await expect(page.getByTestId('hooks-primary')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-connector-placement', await idOf(0));
  await shot(page, info, 'B3a', 'compare-suggestion');

  // A preview per layout: pointing at a column draws that layout on the model, labelled Preview.
  const count = await page.locator('[data-testid^="compare-col-"][data-fits="1"]').count();
  for (const n of [count - 1, 1]) {
    await point(page, n);
    await expect(canvas).toHaveAttribute('data-connector-placement', await idOf(n), { timeout: 30_000 });
    await expect(page.getByTestId(`compare-col-${n}`)).toHaveAttribute('data-previewed', '1');
    await expect(page.locator('[data-testid^="compare-col-"][data-previewed="1"]')).toHaveCount(1);
    await expect(page.getByTestId('hooks-primary')).toHaveCount(0);
  }
  // Pick it: the summary, You chose, and now a primary.
  const name = (await page.locator('#compare-name-1').textContent()) ?? '';
  const picked = await idOf(1);
  await page.getByTestId('compare-pick-1').click();
  await expect(page.getByTestId('compare')).toHaveCount(0);
  await expect(page.getByTestId('hooks-picked')).toHaveAttribute('data-id', picked);
  await expect(page.getByTestId('hooks-picked-name')).toHaveText(name);
  await expect(page.getByTestId('hooks-picked-mark')).toHaveText('You chose');
  await expect(page.getByTestId('question-hooks')).toBeFocused();
  await expect(canvas).toHaveAttribute('data-connector-placement', picked);
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('hooks-primary')).toBeInViewport({ ratio: 1 });
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  // The primary answers Hooks; skadify answers Fit and Print: the download card.
  await page.getByTestId('hooks-primary').click();
  await built(page);

  // Reopened (the download card's Back): the pick stands, on the hooks card and in its hand placement. Compare the
  // options again asks again: the pick is marked, and the panel has no primary.
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-hooks').locator('.g-help')).toContainText(name);
  await openHandPlacement(page);
  await expect(page.getByTestId('hooks-picked')).toBeVisible();
  await page.getByTestId('compare-again').click();
  await expect(page.getByTestId('compare')).toBeVisible();
  await expect(page.getByTestId('question-hooks')).toBeFocused();
  await expect(page.getByTestId('hooks-primary')).toHaveCount(0);
  await expect(page.getByTestId('compare-mark-1')).toHaveText('You chose');
  await expect(page.getByTestId('compare-mark-0')).toHaveText('Suggested: steady, but it lifts off if pulled straight up');
  await expect(page.getByTestId('compare-col-1')).toHaveAttribute('data-previewed', '1');
  if (info.project.name === 'phone') {
    // The list opened on the picked card: it is the one across the screen.
    const across = async (): Promise<boolean> => {
      const box = await page.getByTestId('compare-col-1').boundingBox();
      return box !== null && box.x >= 0 && box.x + box.width <= 390;
    };
    await expect.poll(across).toBe(true);
  }
  // Another pick replaces it: one that is not skadify's for this answer, so the next model shows whose pick it gets.
  const other = (await page.locator('#compare-name-2').textContent()) ?? '';
  const otherKind = (await page.getByTestId('compare-col-2').getAttribute('data-kind')) ?? '';
  expect(otherKind).not.toBe('balanced');
  await page.getByTestId('compare-pick-2').click();
  await expect(page.getByTestId('hooks-picked-name')).toHaveText(other);

  // A pick belongs to its model: another file starts with nothing picked, so skadify picks for the answer again.
  await dropFile(page, 'slab.stl', binaryStl(await slab()));
  await looksGood(page);
  // Use asks again for the new model (owner decision 17), its answer kept and lit; a click answers it again.
  await expect(page.getByTestId('g-use-rarely')).toHaveClass(/g-answer-lit/, { timeout: 30_000 });
  await answerUse(page, 'rarely');
  await cardReady(page, 'g-hooks-good');
  await expect(page.getByTestId('g-hooks').locator('.g-help')).toContainText('Top and bottom hooks');
  await expect(page.getByTestId('g-hooks').locator('.g-help')).not.toContainText(other);
  await compareAgain(page);
  await expect(page.getByTestId('hooks-picked')).toHaveCount(0);
  const chosen = page.locator('[data-testid^="compare-col-"]').filter({ has: page.locator('[data-testid^="compare-mark-"]', { hasText: 'You chose' }) });
  await expect(chosen).toHaveCount(1);
  await expect(chosen).toHaveAttribute('data-kind', 'balanced');
});

test('a layout that does not fit: its column is last, greyed, says Not built and why, and has no button @phone', async ({ page }, info) => {
  await openGuided(page);
  await viewerReady(page);
  // The slab's back has no room for every style.
  await toCompare(page, 'unsure', 'slab.stl', binaryStl(await slab()));
  const fits = await page.locator('[data-testid^="compare-col-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-fits')));
  expect(fits).toContain('0');
  expect(fits).toContain('1');
  // Those that fit first, those that do not at the end.
  expect(fits.join('')).toMatch(/^1+0+$/);
  const n = fits.indexOf('0');
  await expect(page.getByTestId(`compare-unfit-${n}`)).toHaveText('Not built: it does not fit on this side of your part.');
  await expect(page.getByTestId(`compare-pick-${n}`)).toHaveCount(0);
  await expect(await cell(page, n, 'fits')).toHaveText('No');
  await expect(await cell(page, n, 'filament')).toHaveText('—');
  await expect(page.locator('[data-testid^="compare-pick-"]')).toHaveCount(fits.filter((f) => f === '1').length);
  const colour = (l: Locator): Promise<string> => l.evaluate((el) => getComputedStyle(el).color);
  expect(await colour(page.locator(`#compare-name-${n}`))).not.toBe(await colour(page.locator('#compare-name-0')));
  // A card that is not built leaves the model as it is.
  const drawn = await page.getByTestId('viewer-canvas').getAttribute('data-connector-placement');
  if (await isCards(page)) {
    await page.getByTestId(`compare-col-${n}`).scrollIntoViewIfNeeded();
    // Swiped across the screen. Its height is the tallest card's, which the sheet shows only in part: since GF14 every
    // column with room carries the lock-plug notes, and on the slab that is under 80 % of it.
    await expect(page.getByTestId(`compare-col-${n}`)).toBeInViewport();
    const width = page.viewportSize()?.width ?? 390;
    await expect.poll(async () => {
      const box = await page.getByTestId(`compare-col-${n}`).boundingBox();
      return box !== null && box.x >= 0 && box.x + box.width <= width;
    }).toBe(true);
    await page.waitForTimeout(400);
  }
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-connector-placement', drawn ?? '');
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  // The screenshot's size first, and a drawn frame at that size: the view draws on demand, and a picture taken in the
  // same task as the resize showed an empty canvas.
  if (!(await isCards(page))) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  await shot(page, info, 'B3a', 'compare-greyed-column');
});

test('Multiboard: a single column, Slots on a backing plate, the same rows, and never "hook" @phone', async ({ page }, info) => {
  await openGuided(page);
  await viewerReady(page);
  // A slot board has no Use; its hooks card's decline opens the slots placed by hand at once.
  await toCompare(page, null, 'binOnPlate.stl', undefined, 'multiboard');
  await expect(page.getByTestId('compare')).toHaveAttribute('data-slots', '1');
  await expect(page.locator('[data-testid^="compare-col-"]')).toHaveCount(1);
  await expect(page.locator('#compare-name-0')).toHaveText('Slots on a backing plate');
  if (await isCards(page)) await expect(page.getByTestId('compare-facts-0').locator('dt')).toHaveText(LABELS);
  else await expect(page.locator('.compare-table tbody th')).toHaveText(LABELS);
  await expect(await cell(page, 0, 'lifts')).toHaveText('Yes: it slides up off the snaps');
  await expect(await cell(page, 0, 'swings')).toHaveText(/^(Can turn on one snap|Steady)$/);
  await expect(await cell(page, 0, 'pieces')).toHaveText('1, plus Multiconnect snaps for your board (skadify does not make them)');
  await expect(await cell(page, 0, 'filament')).toHaveText(/^(about \d+ g|under 1 g)PLA, connectors only$/, { timeout: 60_000 });
  await expect(await cell(page, 0, 'fits')).toHaveText('Yes');
  // Slot boards say slot, backing plate and snap, never hook (change 8); the supports line is Skadis's.
  await expect(page.locator('.step-panel-hooks')).not.toContainText(/hook/i);
  await expect(page.getByTestId('viewer-canvas')).toHaveAttribute('data-connector-placement', (await page.getByTestId('compare-col-0').getAttribute('data-id')) ?? '');
  await expect(page.getByTestId('compare-supports')).toHaveCount(0);
  // The one mark is skadify's pick, You chose: the comparison opens on it.
  await expect(page.locator('[data-testid^="compare-mark-"]')).toHaveCount(1);
  await expect(page.getByTestId('compare-mark-0')).toHaveText('You chose');
  await expect(page.locator('[data-testid^="compare-lock-"]')).toHaveCount(0);
  await expect(page.getByTestId('hooks-primary')).toHaveCount(0);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await shot(page, info, 'B3a', 'compare-multiboard');
  // Beta's `apart` tag is Skadis's: no pill on the column or in the summary.
  await expect(page.locator('.step-panel-hooks [data-testid^="beta-"]')).toHaveCount(0);
  await page.getByTestId('compare-pick-0').click();
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Slots on a backing plate');
  await expect(page.locator('.step-panel-hooks [data-testid^="beta-"]')).toHaveCount(0);
  await expect(page.locator('.step-panel-hooks')).not.toContainText(/hook/i);
  await expect(page.getByTestId('hooks-primary')).toHaveText('These slots are right');
  await page.getByTestId('hooks-primary').click();
  await built(page);
});

test('a window made narrow: the cards open on the layout previewed in the table, so the card in view is still the one drawn', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the desktop project');
  await openGuided(page);
  await toCompare(page, 'often');
  await expect(page.getByTestId('compare')).toHaveAttribute('data-layout', 'table');
  // Preview a column that is not the first, without picking it.
  const id = (await page.getByTestId('compare-col-2').getAttribute('data-id')) ?? '';
  await point(page, 2);
  const canvas = page.getByTestId('viewer-canvas');
  await expect(canvas).toHaveAttribute('data-connector-placement', id, { timeout: 30_000 });
  // The window narrows (a rotated tablet, a resized window): the cards replace the table.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('compare')).toHaveAttribute('data-layout', 'cards');
  const card = page.locator('.compare-card').nth(2);
  await expect(card).toHaveAttribute('data-id', id);
  // The page is brought to the list; the list itself is not scrolled by the test.
  const list = page.getByTestId('compare-cards');
  await list.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const centred = async (): Promise<number> =>
    list.evaluate((el) => {
      const box = (el.children[2] as Element).getBoundingClientRect();
      const frame = el.getBoundingClientRect();
      return Math.abs((box.left + box.right) / 2 - (frame.left + frame.right) / 2);
    });
  expect(await centred()).toBeLessThan(40);
  await expect(card).toHaveAttribute('data-previewed', '1');
  await expect(page.locator('.compare-card').nth(0)).not.toBeInViewport({ ratio: 0.5 });
  // Nothing was picked, and the model still shows the same layout once the list has settled.
  await page.waitForTimeout(400);
  await expect(canvas).toHaveAttribute('data-connector-placement', id);
  expect(await centred()).toBeLessThan(40);
  await expect(page.getByTestId('hooks-picked')).toHaveCount(0);
});

test('a wide part: the wide-spacing warning stays with its column and with the picked summary, as Fit words it; Spacing is named where it is applied @phone', async ({ page }, info) => {
  await openGuided(page);
  await viewerReady(page);
  // 200 mm wide: some layouts put their outer hooks far enough apart to warn (owner decision 19). Which ones is the
  // engine's and app/spacing.ts's to say: the test reads it off the screen.
  await toCompare(page, 'unsure', 'wide.stl', binaryStl(await box(200, 20, 160)));
  const WARNS = /apart: the outer ones may not go in if your print shrinks more than \d+\.\d\d %\. Check your slicer’s filament shrinkage setting, or set Spacing in Fit \(not both\)\.$/;
  const count = await page.locator('[data-testid^="compare-col-"][data-fits="1"]').count();
  const fits: string[] = [];
  for (let n = 0; n < count; n++) fits.push(((await (await cell(page, n, 'fits')).textContent()) ?? '').replace(/^Yes/, ''));
  const warned = fits.findIndex((text) => WARNS.test(text));
  expect(warned, 'a column with the warning').toBeGreaterThanOrEqual(0);
  // The warning is a column's own: every cell is "Yes" with its warning or "Yes" alone.
  for (const text of fits) expect(text === '' || WARNS.test(text)).toBe(true);
  await expect(page.getByTestId('hooks-spacing')).toHaveCount(0);
  await point(page, warned);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await shot(page, info, 'B3a', 'compare-wide-spacing');
  // Picked: the summary keeps it, and Fit, where the setting is, says the same words.
  const warning = fits[warned] ?? '';
  await page.getByTestId(`compare-pick-${warned}`).click();
  const summaryFits = page.getByTestId('hooks-picked-facts').locator('dd[data-fact="fits"]');
  await expect(summaryFits).toHaveText(`Yes${warning}`);
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('hooks-primary').click();
  // Fit, from the download card's link, in its drawer.
  await openFit(page);
  await expect(page.getByTestId('spacing-warning')).toHaveText(warning);
  // Spacing set in Fit: the layouts are drawn and built with it, so Hooks names it (owner decision 20), and the warning
  // is the one for that Spacing.
  await page.getByTestId('spacing-box').fill('0.3');
  await page.getByTestId('spacing-box').press('Enter');
  await expect(page.getByTestId('spacing-warning')).toContainText('Spacing +0.3%');
  const spaced = (await page.getByTestId('spacing-warning').textContent()) ?? '';
  expect(spaced).toContain('Spacing +0.3%');
  await relaid(page);
  await inDrawer(page, 'fit');
  // Fit's Done, the download card's Back, and the hooks placed by hand: Hooks' panel again.
  await page.getByTestId('fit-primary').click();
  await built(page);
  await page.getByTestId('g-back').click();
  await openHandPlacement(page);
  await expect(page.getByTestId('hooks-spacing')).toHaveText('Spacing +0.3%: the connectors are built further apart sideways by 0.3% (set in Fit).');
  await expect(summaryFits).toHaveText(`Yes${spaced}`, { timeout: 30_000 });
  await page.getByTestId('compare-again').click();
  await expect(page.getByTestId('compare')).toBeVisible();
  await expect(page.getByTestId('hooks-spacing')).toHaveText('Spacing +0.3%: the connectors are built further apart sideways by 0.3% (set in Fit).');
  await expect(await cell(page, warned, 'fits')).toHaveText(`Yes${spaced}`);
  // The column is drawn again at that Spacing: its filament cell is filled once more.
  await expect(await cell(page, warned, 'filament')).toHaveText(/^(about \d+ g|under 1 g)PLA, connectors only$/, { timeout: 60_000 });
});

// Beta in the interface (DESIGN §7.1; owner, 2026-12-25 and 2027-01-01): a layout with hooks or tabs further apart
// than was printed and tried (80 mm across, 100 mm down) carries the pill in its column and, picked, after its name in
// the summary. No line says what was printed.

/** The comparison of `mesh` hung by its −Y side at y = −`d`, +Z up, as this process's own engine finds it. */
async function comparisonOf(mesh: Awaited<ReturnType<typeof box>>, d: number) {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, { n: [0, -1, 0], d }, [0, 0, 1], props.com ?? [0, 0, 0], props.volume, NO_PACE);
  const input = { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
  const found = await suggest({ systemId: 'skadis', connectorId: 'auto', attach: 'auto', params: {} }, input, NO_PACE);
  const result: SuggestResult = { connectorId: 'skadis.hook', attach: 'fused', suggestions: found.suggestions, failure: found.failure };
  return comparison(result, 'skadis', 'unsure', () => undefined);
}

test('Beta: a column is tagged exactly when its layout’s hooks or tabs are further apart than was printed; a tagged pick carries the pill after its name in the summary, an untagged one nothing @phone', async ({ page }) => {
  test.setTimeout(120_000);
  // A 90 × 170 back: every layout has hooks 80 mm apart across, which is what was printed. Three reach 120 or 160 mm
  // down and are tagged; "Top hooks only" is not. Pinned first: the test stands on this mix, a tagged and an untagged
  // column in one comparison, and is not to be rewritten for another fixture if the engine answers otherwise
  // (test/unit/compare.test.ts holds the same four with their spans).
  const mesh = await box(90, 20, 170);
  const expected = await comparisonOf(mesh, 10);
  expect(expected.columns.map((c) => [c.kind, c.unfit !== null, c.beta])).toEqual([
    ['balanced', false, true],
    ['hook-tab', false, true],
    ['all-rows', false, true],
    ['top', false, false],
  ]);
  await openGuided(page);
  await viewerReady(page);
  await toCompare(page, 'unsure', 'mixed.stl', binaryStl(mesh));
  const compare = page.getByTestId('compare');
  await expect(page.locator('[data-testid^="compare-col-"]')).toHaveCount(expected.columns.length);
  for (const [n, want] of expected.columns.entries()) {
    const col = page.getByTestId(`compare-col-${n}`);
    await expect(col).toHaveAttribute('data-kind', want.kind);
    await expect(col).toHaveAttribute('data-fits', want.unfit === null ? '1' : '0');
    // The name reads as it did: the pill is its sibling, not inside it.
    await expect(page.locator(`#compare-name-${n}`)).toHaveText(want.name);
    await expect(page.locator(`#compare-name-${n} .g-beta`)).toHaveCount(0);
    const pill = col.getByTestId('beta-apart');
    await expect(pill, `${want.kind} is ${want.beta ? '' : 'not '}tagged`).toHaveCount(want.beta ? 1 : 0);
    await expect(col.locator('.g-beta')).toHaveCount(want.beta ? 1 : 0);
    if (!want.beta) continue;
    await point(page, n);
    await expect(pill).toHaveText('Beta');
    await expect(pill).toBeVisible();
    expect(await pill.evaluate((el) => el.previousElementSibling?.id), 'the pill follows the name').toBe(`compare-name-${n}`);
    expect(await pill.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the word is whole').toBe(true);
    // The button under the column is named by the layout alone, as before.
    await expect(page.getByTestId(`compare-pick-${n}`)).toHaveAccessibleDescription(want.name);
  }
  // No line under the comparison, or anywhere: the pills are the whole of it.
  await expect(page.locator('[data-testid^="beta-line-"]')).toHaveCount(0);
  await expect(page.locator('.step-panel-hooks [data-testid^="beta-"]')).toHaveCount(3);
  await expect(page.locator('.step-panel-hooks')).not.toContainText(/Beta:/);
  await expect(compare.getByTestId('compare-supports')).toHaveCount(1);
  expect(await sideways(page)).toBeLessThanOrEqual(0);

  // A tagged layout picked: its summary carries one pill, after the name and outside it, a space before it.
  const tagged = expected.columns.findIndex((c) => c.kind === 'balanced');
  await point(page, tagged);
  await page.getByTestId(`compare-pick-${tagged}`).click();
  const summary = page.getByTestId('hooks-picked');
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top and bottom hooks');
  await expect(summary.locator('[data-testid^="beta-"]')).toHaveCount(1);
  await expect(summary.locator('.g-beta')).toHaveCount(1);
  const pill = summary.locator('h3.hooks-picked-name').getByTestId('beta-apart');
  await expect(pill).toHaveText('Beta');
  await expect(pill).toBeVisible();
  expect(await pill.evaluate((el) => el.previousElementSibling?.getAttribute('data-testid'))).toBe('hooks-picked-name');
  expect(await pill.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the word is whole').toBe(true);
  expect(await summary.locator('h3.hooks-picked-name').evaluate((el) => el.textContent)).toBe('Top and bottom hooks Beta · You chose');
  await expect(page.locator('[data-testid^="beta-line-"]')).toHaveCount(0);
  await expect(page.getByTestId('hooks-picked-facts').locator('dt')).toHaveText(LABELS);
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  // The layout within what was printed, picked: no tag in the summary.
  await page.getByTestId('compare-again').click();
  await expect(compare).toBeVisible();
  await expect(summary).toHaveCount(0);
  const within = expected.columns.findIndex((c) => c.kind === 'top');
  await point(page, within);
  await page.getByTestId(`compare-pick-${within}`).click();
  await expect(page.getByTestId('hooks-picked-name')).toHaveText('Top hooks only');
  await expect(summary.locator('[data-testid^="beta-"]')).toHaveCount(0);
  await expect(summary.locator('.g-beta')).toHaveCount(0);
  expect(await summary.locator('h3.hooks-picked-name').evaluate((el) => el.textContent)).toBe('Top hooks only · You chose');
  // The guided hooks card reads the same: closed, the drawer leaves the card of a layout with no tag.
  await expect(page.getByTestId('hooks-primary')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('hooks-primary').click();
  await built(page);
  await expect(page.getByTestId('g-download').locator('.g-beta')).toHaveCount(0);
  await page.getByTestId('g-back').click();
  await expect(page.getByTestId('g-hooks')).toBeVisible();
  await expect(page.getByTestId('g-hooks').locator('.g-help')).toHaveText('Top hooks only.');
  await expect(page.getByTestId('g-hooks').locator('[data-testid^="beta-"]')).toHaveCount(0);
});

test('Beta on a 40 × 40 back: no layout is beyond what was printed, so no column is tagged @phone', async ({ page }) => {
  const mesh = await box(40, 20, 40);
  const expected = await comparisonOf(mesh, 10);
  expect(expected.columns.filter((c) => c.unfit === null).length).toBeGreaterThan(1);
  expect(expected.columns.map((c) => c.beta)).toEqual(expected.columns.map(() => false));
  await openGuided(page);
  await viewerReady(page);
  await toCompare(page, 'unsure', 'small.stl', binaryStl(mesh));
  await expect(page.locator('[data-testid^="compare-col-"]')).toHaveCount(expected.columns.length);
  for (const [n, want] of expected.columns.entries()) await expect(page.getByTestId(`compare-col-${n}`)).toHaveAttribute('data-kind', want.kind);
  await expect(page.getByTestId('compare-supports')).toHaveCount(1);
  await expect(page.locator('.step-panel-hooks [data-testid^="beta-"]')).toHaveCount(0);
  await expect(page.locator('.step-panel-hooks .g-beta')).toHaveCount(0);
});

test('Beta on a wide part: every layout of a 200 mm part is tagged, beside the wide-spacing warning, which keeps its own words @phone', async ({ page }) => {
  const mesh = await box(200, 20, 160);
  const expected = await comparisonOf(mesh, 10);
  expect(expected.columns.map((c) => c.beta)).toEqual(expected.columns.map(() => true));
  await openGuided(page);
  await viewerReady(page);
  await toCompare(page, 'unsure', 'wide.stl', binaryStl(mesh));
  await expect(page.locator('[data-testid^="compare-col-"]')).toHaveCount(expected.columns.length);
  for (const [n, want] of expected.columns.entries()) {
    await expect(page.getByTestId(`compare-col-${n}`)).toHaveAttribute('data-kind', want.kind);
    await expect(page.getByTestId(`compare-col-${n}`).getByTestId('beta-apart')).toHaveCount(1);
    await expect(page.locator(`#compare-name-${n}`)).toHaveText(want.name);
    // The warning (owner decision 19) is the facts' own, untouched by the tag.
    const fits = want.rows.find((r) => r.key === 'fits');
    await expect(await cell(page, n, 'fits')).toHaveText(`${fits?.value ?? ''}${fits?.small ?? ''}`);
  }
  expect(expected.columns.some((c) => (c.rows.find((r) => r.key === 'fits')?.small ?? '').includes('apart: the outer ones may not go in'))).toBe(true);
  await expect(page.locator('[data-testid^="beta-line-"]')).toHaveCount(0);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

// GF18: on a phone the comparison is in the hand-placement sheet (owner decision 60). Restored from the phone test GF1
// deleted (f5eae18), at `/`: the card in view is drawn above the sheet, and its rows and Pick show whole once scrolled to.
test('the phone: the comparison is cards in the sheet; the card in view is drawn above it, and its rows and Pick fit @phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the phone project');
  await openGuided(page);
  await viewerReady(page);
  await toCompare(page, 'often');
  const canvas = page.getByTestId('viewer-canvas');
  await expect(page.getByTestId('compare')).toHaveAttribute('data-layout', 'cards');
  await expect(page.getByTestId('compare-table')).toHaveCount(0);
  const cards = page.locator('.compare-card');
  const count = await cards.count();
  expect(count).toBeGreaterThanOrEqual(3);
  // One card fills the row; the next shows at the edge.
  const width = page.viewportSize()?.width ?? 390;
  const first = await cards.nth(0).boundingBox();
  const second = await cards.nth(1).boundingBox();
  expect(first?.width ?? 0).toBeGreaterThan(280);
  expect(second?.x ?? 0).toBeGreaterThan(300);
  expect(second?.x ?? 999).toBeLessThan(width);
  // What the sheet covers of the view, from its foot; the lowest of the part and its connectors drawn above it.
  const covered = async (): Promise<number> => {
    const sheet = await page.locator('.step-panels').boundingBox();
    const view = await canvas.boundingBox();
    return sheet && view ? (view.y + view.height - sheet.y) / view.height : 1;
  };
  const clear = async (): Promise<void> => {
    const free = 1 - (await covered());
    expect(free).toBeGreaterThan(0.3);
    await expect.poll(async () => Number((await canvas.getAttribute('data-must-see-bottom')) || 2), { timeout: 10_000 }).toBeLessThanOrEqual(free);
  };
  await clear();
  // Back view and Front view frame the part again, each still above the sheet (pressing the one selected too).
  for (const view of ['view-front', 'view-back', 'view-back']) {
    await page.getByTestId(view).click();
    await expect(page.getByTestId(view)).toHaveAttribute('aria-pressed', 'true');
    await clear();
  }
  // Swiping the list moves the cards, never the page; the card in view is the one drawn, still above the sheet.
  for (const n of [2, count - 1, 0]) {
    const id = (await cards.nth(n).getAttribute('data-id')) ?? '';
    await page.getByTestId('compare-cards').evaluate((el, n) => (el.children[n] as HTMLElement).scrollIntoView({ inline: 'center', block: 'nearest' }), n);
    await expect.poll(async () => { const b = await cards.nth(n).boundingBox(); return !!b && b.x >= 0 && b.x + b.width <= width; }).toBe(true);
    await expect(canvas).toHaveAttribute('data-connector-placement', id, { timeout: 30_000 });
    await expect(cards.nth(n)).toHaveAttribute('data-previewed', '1');
    await clear();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
  }
  // Every target of a card is at least 44 px high, and each built card has its Pick straight under its five rows.
  for (const target of await page.locator('.compare-card .compare-pick, .compare-card .lock-notes a').all()) {
    expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  for (let n = 0; n < count; n++) {
    if ((await cards.nth(n).getAttribute('data-fits')) !== '1') continue;
    await expect(cards.nth(n).locator('.facts + .compare-pick')).toHaveCount(1);
  }
  // On this phone and a smaller one, the card scrolled to shows its rows and its Pick whole, the part still above.
  for (const size of [null, { width: 360, height: 780 }]) {
    if (size) await page.setViewportSize(size);
    await cards.nth(0).evaluate((el) => el.scrollIntoView({ inline: 'center', block: 'start' }));
    await expect(cards.nth(0).locator('.facts')).toBeInViewport({ ratio: 1 });
    await expect(cards.nth(0).locator('.compare-pick')).toBeInViewport({ ratio: 1 });
    await clear();
  }
  await shot(page, info, 'GF18', 'compare-sheet');
});
