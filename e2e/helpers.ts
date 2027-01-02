// Shared by the specs; not a spec itself.
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { binaryStl, inches } from '../test/fixtures/gen.ts';


/**
 * Loads the guided flow at `/` (app/guided.ts; ui/Guided.tsx), the one page every visitor gets, and waits until the
 * geometry worker is up. Its cards carry the test ids `g-*`; what they do not ask opens one of four panels (Model,
 * Side's list, Fit, the hooks placed by hand) as a drawer.
 */
export async function openGuided(page: Page): Promise<void> {
  await page.goto('/');
  await engineReady(page);
}

/** The workspace, whose `data-drawer` names the panel the guided flow shows as a drawer (none: a card). */
export const workspace = (page: Page): Locator => page.locator('main.workspace');

/** Waits until the guided flow shows the panel of step `id` as a drawer. */
export async function inDrawer(page: Page, id: 'model' | 'side' | 'hooks' | 'fit', timeout = 30_000): Promise<void> {
  await expect(workspace(page)).toHaveAttribute('data-drawer', id, { timeout });
}

/** Waits until button `testId` of the card shown can be pressed (the work it waits for has answered). */
export async function cardReady(page: Page, testId: string, timeout = 60_000): Promise<void> {
  await expect(page.getByTestId(testId)).toBeEnabled({ timeout });
}

/**
 * Waits for the side's answer to the model just shown: the analysis that follows every drop and model update (§4.6)
 * ran inside the flow, and the seat card can confirm what it shows (no drawer over it, nothing in flight).
 */
export async function seated(page: Page, timeout = 60_000): Promise<void> {
  await cardReady(page, 'g-seat-good', timeout);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
}

/** The download card, its part built (the build's summary is what titles it Ready to print) and its Download ready. */
export async function built(page: Page, timeout = 60_000): Promise<void> {
  await expect(page.getByTestId('g-download')).toContainText('Ready to print', { timeout });
  await cardReady(page, 'g-download-go', timeout);
  await expect(page.getByTestId('status-text')).toHaveText('READY');
}

/** The layouts found again after a change (Hooks' panel, which the guided flow keeps for its drawer, not stale), and nothing in flight. */
export async function relaid(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="placement-step"]:not(.step-stale)')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
}

export type BoardId = 'skadis' | 'multiboard' | 'opengrid';

/**
 * The board card, answered as a user does: `board`'s picture clicked, which is the answer (owner, 2026-12-17). Before
 * a model the drop card follows; with one, the first card that asks.
 */
export async function pickBoardCard(page: Page, board: BoardId = 'skadis'): Promise<void> {
  await expect(page.getByTestId('g-board')).toBeVisible();
  await page.getByTestId(`g-board-${board}`).click();
  await expect(page.getByTestId('g-board')).toBeHidden({ timeout: 30_000 });
}

/**
 * The card that shows the connectors a part already has and asks whether they come off first (DESIGN §8.4), as the scan
 * opens it after the wait: the marking card with "Keep them" beside "Remove them", its status line ended, nothing in
 * flight, and, when a cut is offered ("Remove them" can be pressed), the red drawn. The view draws the red a frame
 * after the card comes, so it is waited for.
 */
export async function askedCard(page: Page, timeout = 60_000): Promise<void> {
  await expect(page.getByTestId('guided')).toHaveAttribute('data-screen', 'old-mount', { timeout });
  await expect(page.getByTestId('g-found-keep')).toBeVisible({ timeout });
  await expect(page.getByTestId('g-old-mount-go')).toBeVisible();
  await expect(page.getByTestId('g-old-mount-status')).toHaveText(/[^…]$/, { timeout });
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  if (await page.getByTestId('g-old-mount-go').isEnabled()) await expect(page.getByTestId('viewer-canvas')).not.toHaveAttribute('data-removal-triangles', '0');
}

/** That card's "Keep them": the seat card of the part as it is, ready to confirm what it shows. */
export async function keepThem(page: Page): Promise<void> {
  await askedCard(page);
  await page.getByTestId('g-found-keep').click();
  await seated(page);
}

/**
 * Records, from before the page loads and at every change of the page, the screen the guided flow is on and the text
 * of the marking card's status line (null while that card is not drawn): one record per change of the pair. Returns the
 * reader of the records so far. Nothing leaves the page.
 */
export async function screens(page: Page): Promise<() => Promise<{ screen: string; status: string | null }[]>> {
  await page.addInitScript(() => {
    const seen: { screen: string; status: string | null }[] = [];
    Object.assign(window, { screensSeen: seen });
    new MutationObserver(() => {
      const screen = document.querySelector('[data-testid="guided"]')?.getAttribute('data-screen');
      if (!screen) return;
      const status = document.querySelector('[data-testid="g-old-mount-status"]')?.textContent ?? null;
      const last = seen[seen.length - 1];
      if (!last || last.screen !== screen || last.status !== status) seen.push({ screen, status });
    }).observe(document, { subtree: true, attributes: true, childList: true, characterData: true });
  });
  return () => page.evaluate(() => (window as unknown as { screensSeen: { screen: string; status: string | null }[] }).screensSeen.slice());
}

export type SampleId = 'planter' | 'headphone-hanger' | 'tray';

/**
 * To the card that follows the wait: a sample's button on the drop card, or a file dropped on the page (a drop is
 * taken wherever the page is), and that card ready: the seat card, to confirm what it shows, or, for a part on which
 * skadify finds connectors, the card that asks (`card`). Board is answered first (pickBoardCard): before it, a drop
 * answers nothing. A file whose size is asked or that has a notice stops at Model's drawer instead (openModelDrawer),
 * one with no flat side at Side's.
 */
export async function dropTo(page: Page, what: SampleId | { name: string; bytes: Uint8Array }, card: 'seat' | 'asked' = 'seat'): Promise<void> {
  if (typeof what === 'string') {
    await expect(page.getByTestId('g-drop')).toBeVisible();
    await page.getByTestId(`g-sample-${what}`).click();
  } else await dropFile(page, what.name, what.bytes);
  await (card === 'asked' ? askedCard(page) : seated(page));
}

/** The seat card's Looks good!: side and way up confirmed together, and the seat card gone. */
export async function looksGood(page: Page): Promise<void> {
  await seated(page);
  await page.getByTestId('g-seat-good').click();
  await expect(page.getByTestId('g-seat')).toBeHidden({ timeout: 30_000 });
}

export type UseAnswer = 'light' | 'rarely' | 'often' | 'unsure';

/** The use card answered by a click (a clicked answer moves on; "Not sure" is the card's link), and the card gone. */
export async function answerUse(page: Page, answer: UseAnswer = 'unsure'): Promise<void> {
  await expect(page.getByTestId('g-use')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId(`g-use-${answer}`).click();
  await expect(page.getByTestId('g-use')).toBeHidden({ timeout: 30_000 });
}

/**
 * On to the download card, as a user who takes what is offered: "Keep them" on the card that asks, where it comes, the seat
 * card's Looks good!, Use answered "Not sure" (skadify then picks the engine's first layout), the hooks card's Looks
 * good!, until the part is built. A drawer, a stopped card or the after card is not answered here: it throws.
 */
export async function toDownload(page: Page): Promise<void> {
  const guided = page.getByTestId('guided');
  for (let guard = 0; guard < 12; guard++) {
    const screen = await guided.getAttribute('data-screen');
    if (screen === 'download') return built(page);
    if (screen === 'old-mount' && (await page.getByTestId('g-found-keep').count()) > 0) await keepThem(page);
    else if (screen === 'seat') await looksGood(page);
    else if (screen === 'use') await answerUse(page);
    else if (screen === 'hooks') {
      await cardReady(page, 'g-hooks-good');
      await page.getByTestId('g-hooks-good').click();
      await expect(guided).not.toHaveAttribute('data-screen', 'hooks', { timeout: 30_000 });
    } else if (screen === 'wait' || screen === 'reading') await expect(guided).not.toHaveAttribute('data-screen', screen, { timeout: 60_000 });
    else throw new Error(`toDownload: stuck at the ${screen} screen`);
  }
  throw new Error('toDownload: too many cards');
}

/**
 * Model's panel as the guided flow opens it, a drawer: a file whose size is asked (by default a slab made in inches,
 * 3.9 × 0.8 × 2.4 mm read in mm) or that has a notice, dropped once Board is answered.
 */
export async function openModelDrawer(page: Page, file?: { name: string; bytes: Uint8Array }): Promise<void> {
  const { name, bytes } = file ?? { name: 'inches.stl', bytes: binaryStl(await inches()) };
  await dropFile(page, name, bytes);
  await inDrawer(page, 'model');
}

/** Side's list, as a drawer: from the seat card, "No, this isn't right", then "Pick the side from a list". */
export async function openSideList(page: Page): Promise<void> {
  const no = page.getByTestId('g-seat-no');
  if (await no.isVisible()) await no.click();
  await page.getByTestId('g-side-list').click();
  await inDrawer(page, 'side');
}

/** Fit's panel, as a drawer: the download card's "Hooks too tight or loose" (on slot boards, its slots' link). */
export async function openFit(page: Page): Promise<void> {
  await built(page);
  await page.getByTestId('g-fit').click();
  await inDrawer(page, 'fit');
}

/**
 * Hooks' panel, placing the hooks by hand, as a drawer: from the hooks card, "No, this isn't right", then, where it
 * shows the other arrangements (Skadis with more than one), the link to place them by hand. On a slot board, and
 * wherever there is one arrangement, the decline opens hand placement at once.
 */
export async function openHandPlacement(page: Page): Promise<void> {
  await cardReady(page, 'g-hooks-good');
  await page.getByTestId('g-hooks-no').click();
  const manual = page.getByTestId('g-manual');
  await expect(manual.or(page.locator('main.workspace[data-drawer="hooks"]'))).toBeVisible({ timeout: 30_000 });
  if (await manual.isVisible()) await manual.click();
  await inDrawer(page, 'hooks');
}

/**
 * The card that removes the connectors a part already has (DESIGN §8.2), as a user gets to it: the scan has opened it
 * (the card that asks; nothing to press), or, on the seat card, its button "Remove connectors the part already has",
 * which stands in the bar of every state of that card (no detour first). And the card ready: its surfaces answered and
 * nothing of it working (each working line of its status ends "…"). Which of the two the page is on is read once it
 * has settled on one: the wait that comes before them is waited out, and the wait holds the seat card of a part that is
 * asked.
 */
export async function openOldMount(page: Page): Promise<void> {
  const guided = page.getByTestId('guided');
  await expect(guided).toHaveAttribute('data-screen', /^(old-mount|seat)$/, { timeout: 60_000 });
  if ((await guided.getAttribute('data-screen')) === 'old-mount') return askedCard(page);
  await cardReady(page, 'g-old-mount-link');
  await page.getByTestId('g-old-mount-link').click();
  await oldMountReady(page);
}

/** The marking card shown with nothing of it working: its status line has its sentence. */
export async function oldMountReady(page: Page, timeout = 30_000): Promise<void> {
  await expect(page.getByTestId('guided')).toHaveAttribute('data-screen', 'old-mount', { timeout });
  await expect(page.getByTestId('g-old-mount-status')).toHaveText(/[^…]$/, { timeout });
}

/**
 * Marks a surface in the view while the marking card is open and ready: clicks, or taps, down the canvas's centre
 * column, from under the heading's bottom edge to above the bar's top, until the card's `data-marks` rises (a click
 * that hit the part); returns the point. `pointOnPart` finds the part by the hover tint, which the card switches off.
 * A miss writes nothing, and neither does a click on the red (what is shown to come off is already chosen), which
 * asks the worker twice before it is known to change nothing. So a click is read only once its ray has answered and
 * nothing more is with the worker: the page counts the worker's answers and the calls still out (`holdableWorker`,
 * installed before the page loaded), and with the card ready nothing else is with the worker. The red is passed over
 * as a miss is.
 */
export async function markOnPart(page: Page, tap = false): Promise<[number, number]> {
  const card = page.getByTestId('g-old-mount');
  const [canvas, head, bar] = [await page.getByTestId('viewer-canvas').boundingBox(), await card.locator('.g-head').boundingBox(), await card.locator('.g-bar').boundingBox()];
  if (!canvas || !head || !bar) throw new Error('the marking card is not laid out');
  const answered = (): Promise<number> =>
    page.evaluate(() => {
      const seen = (window as unknown as { seenAnswers?: () => number }).seenAnswers;
      if (!seen) throw new Error('markOnPart counts the worker’s answers: call holdableWorker(page) before the page loads');
      return seen();
    });
  const marks = (await card.getAttribute('data-marks')) ?? '';
  const x = Math.round(canvas.x + canvas.width / 2);
  for (let y = Math.ceil(head.y + head.height) + 4; y < bar.y - 4; y += 10) {
    const before = await answered();
    await (tap ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    // The ray's answer, a hit or a miss; the card has drawn a hit a frame later.
    await expect.poll(answered, { message: `the ray of the click at ${x}, ${y} has answered`, intervals: [20, 50, 100], timeout: 30_000 }).toBeGreaterThan(before);
    await workerIdle(page);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
    if ((await card.getAttribute('data-marks')) === marks) continue; // a miss: the next point down
    await oldMountReady(page);
    return [x, y];
  }
  throw new Error('no point of the canvas’s centre column is over the part');
}

/** Nothing is with the worker: every call the page has sent it has been answered (`holdableWorker` counts them). */
export async function workerIdle(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { callsOut: () => number }).callsOut()), { message: 'every call to the worker has answered', intervals: [20, 50, 100], timeout: 30_000 })
    .toBe(0);
}

/** Waits until the geometry worker is up and its test cube measured (the sidebar's data-engine; no visible line). */
export async function engineReady(page: Page, timeout = 15_000): Promise<void> {
  await expect(page.getByTestId('sidebar')).toHaveAttribute('data-engine', 'ready', { timeout });
}

/** Drops a file on the page, as dragging it from the desktop would. */
export async function dropFile(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  const dataTransfer = await page.evaluateHandle(
    ({ bytes, name }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], name));
      return transfer;
    },
    { bytes: [...bytes], name },
  );
  await page.dispatchEvent('body', 'drop', { dataTransfer });
}

/** Waits until the lazily loaded 3D view is up. */
export async function viewerReady(page: Page): Promise<void> {
  await expect(page.getByTestId('viewer')).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
}

/** Starts or ends a drag of a file over the page, as dragging one from the desktop would. */
export async function dragFiles(page: Page, type: 'dragenter' | 'dragleave'): Promise<void> {
  const dataTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(1)], 'drag.stl'));
    return transfer;
  });
  await page.dispatchEvent('body', type, { dataTransfer });
}

/**
 * Drops a binary STL of `triangles` all-zero triangles, built in the page: sending the bytes
 * from here, as dropFile does, would serialise 50 bytes per triangle. The repair drops every
 * zero-area triangle, so a load that finishes ends in the `empty-model` error.
 */
export async function dropLargeStl(page: Page, triangles: number): Promise<void> {
  const dataTransfer = await page.evaluateHandle((n) => {
    const bytes = new Uint8Array(84 + 50 * n);
    new DataView(bytes.buffer).setUint32(80, n, true);
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'large.stl'));
    return transfer;
  }, triangles);
  await page.dispatchEvent('body', 'drop', { dataTransfer });
}

/**
 * Drops a 4 M-triangle STL and clicks Cancel while the geometry worker parses it. The strip names
 * the worker's own `parse` stage only once the load has reached the worker, so the cancel is the
 * worker's to handle: the parse paces (§4.4), so it is soft at the worker's next pace point; only
 * a machine stalled past HARD_CANCEL_MS would make it hard (terminate, respawn, replay);
 * privacy.spec's Flow A makes one hard on purpose. A click during main's file read would reject the
 * call before it was sent. The stage is read and Cancel clicked in the same task, so the load
 * cannot finish in between.
 */
export async function cancelLargeLoad(page: Page): Promise<void> {
  await dropLargeStl(page, 4_000_000);
  const clicked = await page.waitForFunction(
    (parsing) => {
      if (document.querySelector('[data-testid="status-text"]')?.textContent !== parsing) return false;
      const progress = document.querySelector('[data-testid="status-progress"]') !== null;
      const cancel = document.querySelector<HTMLButtonElement>('[data-testid="cancel"]');
      cancel?.click();
      return { progress, cancel: cancel !== null };
    },
    'WORKING: reading the model',
    { timeout: 5_000 },
  );
  expect(await clicked.jsonValue(), 'the strip while the worker parses').toEqual({ progress: true, cancel: true });
}

/**
 * Holds the geometry worker's answers in the page until release(): a slow model, deterministically.
 * Nothing leaves the page; it only delays messages from the app's own workers, including a worker
 * spawned while answers are held. It takes effect at the page's next navigation. The page also counts
 * the answers it has been given, held or not (`seenAnswers`), and the calls that are out with no answer given yet
 * (`callsOut`; a worker that is terminated takes its own along); `markOnPart` reads both.
 */
export async function holdableWorker(
  page: Page,
): Promise<{ hold: () => Promise<void>; release: () => Promise<void>; answers: () => Promise<number>; seen: () => Promise<number>; pass: () => Promise<void>; one: () => Promise<number> }> {
  await page.addInitScript(() => {
    const Native = window.Worker;
    let held: Array<() => void> | null = null;
    let answers = 0;
    let seen = 0;
    const out = new Map<Worker, Set<number>>();
    Object.assign(window, {
      callsOut: () => [...out.values()].reduce((sum, ids) => sum + ids.size, 0),
      holdAnswers: () => {
        held = [];
        answers = 0;
      },
      heldAnswers: () => answers,
      seenAnswers: () => seen,
      releaseAnswers: () => {
        const answers = held ?? [];
        held = null;
        for (const answer of answers) answer();
      },
      giveOne: () => {
        held?.shift()?.();
        return held?.length ?? 0;
      },
    });
    window.Worker = class extends Native {
      set onmessage(handler: ((event: MessageEvent) => void) | null) {
        super.onmessage =
          handler &&
          ((event) => {
            // An answer carries `ok`; a progress report does not.
            const answer = 'ok' in Object(event.data);
            const give = (): void => {
              if (answer) {
                seen++;
                out.get(this)?.delete((event.data as { id: number }).id);
              }
              handler(event);
            };
            if (!held) return give();
            if (answer) answers++;
            held.push(give);
          });
      }
      get onmessage(): ((event: MessageEvent) => void) | null {
        return super.onmessage;
      }
      postMessage(...args: unknown[]): void {
        const call = args[0] as { id?: number; op?: string } | null;
        if (typeof call?.op === 'string' && typeof call.id === 'number') {
          if (!out.has(this)) out.set(this, new Set());
          out.get(this)?.add(call.id);
        }
        (super.postMessage as (...a: unknown[]) => void)(...args);
      }
      terminate(): void {
        out.delete(this);
        super.terminate();
      }
    };
  });
  type Holding = { holdAnswers: () => void; releaseAnswers: () => void; heldAnswers: () => number; giveOne: () => number };
  return {
    hold: () => page.evaluate(() => (window as unknown as Holding).holdAnswers()),
    release: () => page.evaluate(() => (window as unknown as Holding).releaseAnswers()),
    /** How many answers (not progress reports) are held since hold(). */
    answers: () => page.evaluate(() => (window as unknown as Holding).heldAnswers()),
    /** How many answers the page has been given since it loaded, held first or not. */
    seen: () => page.evaluate(() => (window as unknown as { seenAnswers: () => number }).seenAnswers()),
    /**
     * Delivers the held answers and holds again in the same task: the call that follows them is sent from
     * microtasks, so its answer is held, not raced. Called once the answer it passes is held.
     */
    pass: () =>
      page.evaluate(() => {
        const w = window as unknown as Holding;
        w.releaseAnswers();
        w.holdAnswers();
      }),
    /**
     * Delivers the oldest held message alone, an answer or a progress report, and keeps holding; resolves to how many
     * are still held. What each report changes on the page can so be read before the next arrives.
     */
    one: () => page.evaluate(() => (window as unknown as Holding).giveOne()),
  };
}

/**
 * What the 3D view shows, from a screenshot of its canvas: a WebGL canvas cannot be read back in
 * the page. A pixel differs when a channel is more than 24 away from the stage's background.
 * - coverage: the fraction of differing pixels in the centre third (both axes);
 * - centreDiff: the centre pixel's largest channel difference;
 * - ratio: width over height of the differing pixels' bounding box, without the bottom 32 rows,
 *   which the status strip covers. A stretched projection changes it.
 */
export async function stagePixels(page: Page): Promise<{ coverage: number; centreDiff: number; ratio: number }> {
  const background = await page.getByTestId('stage').evaluate((stage) => getComputedStyle(stage).backgroundColor);
  // The legend and the status strip overlay the stage's corners (change 10), and at `/` the guided cards lie over the
  // view: hidden for the shot, so only the canvas's pixels count. Through the CSSOM: the page's CSP refuses the style
  // element that screenshot's `style` option injects.
  const overlays = (hide: boolean) =>
    page.evaluate((hide) => {
      for (const el of document.querySelectorAll<HTMLElement>('.legend, .status, [data-testid="guided"]')) el.style.visibility = hide ? 'hidden' : '';
    }, hide);
  await overlays(true);
  const png = await page.getByTestId('viewer-canvas').screenshot().finally(() => overlays(false));
  // Decoded in a blank page of the same context, so nothing runs in the app's page.
  const decoder = await page.context().newPage();
  try {
    return await decoder.evaluate(
      async ({ base64, background }) => {
        const stage = (background.match(/\d+/g) ?? []).map(Number);
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
        const { width, height } = bitmap;
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('no 2D context');
        context.drawImage(bitmap, 0, 0);
        const { data } = context.getImageData(0, 0, width, height);
        const diff = (x: number, y: number): number => {
          const i = 4 * (y * width + x);
          return Math.max(...[0, 1, 2].map((c) => Math.abs((data[i + c] ?? 0) - (stage[c] ?? 0))));
        };
        const [x0, x1] = [Math.floor(width / 3), Math.floor((2 * width) / 3)];
        const [y0, y1] = [Math.floor(height / 3), Math.floor((2 * height) / 3)];
        let covered = 0;
        const box = { minX: width, maxX: -1, minY: height, maxY: -1 };
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (diff(x, y) <= 24) continue;
            if (x >= x0 && x < x1 && y >= y0 && y < y1) covered++;
            // The shot can take a pixel row or column of the page around the canvas when the view starts on a
            // half pixel: the outer 2 px are not the model's.
            if (y >= height - 32 || y < 2 || x < 2 || x >= width - 2) continue;
            box.minX = Math.min(box.minX, x);
            box.maxX = Math.max(box.maxX, x);
            box.minY = Math.min(box.minY, y);
            box.maxY = Math.max(box.maxY, y);
          }
        }
        return {
          coverage: covered / ((x1 - x0) * (y1 - y0)),
          centreDiff: diff(Math.floor(width / 2), Math.floor(height / 2)),
          ratio: box.maxX < 0 ? 0 : (box.maxX - box.minX + 1) / (box.maxY - box.minY + 1),
        };
      },
      { base64: png.toString('base64'), background },
    );
  } finally {
    await decoder.close();
  }
}

/**
 * A landing's screenshots (COMMON.md): with SHOTS set, saves the page as `docs/launch/shots/<landing>/<state>-desktop.png`
 * at 1280 × 800, or `-phone.png` on the phone project as it is. Without SHOTS it does nothing.
 */
/**
 * Where the red of the marking card (what would come off) is drawn, from a screenshot of the canvas with the cards
 * hidden: the top, the foot and the two sides of the red pixels in page px, how many there are, and `at`, a point well
 * inside the red (the middle of its longest row), for a click on it. A pixel is red when its red channel is more than
 * 40 over both others (the part is grey, the stage near white). `count` 0: no red in sight.
 */
export async function redSpan(page: Page): Promise<{ top: number; bottom: number; left: number; right: number; count: number; at: [number, number] }> {
  const canvas = page.getByTestId('viewer-canvas');
  const overlays = (hide: boolean) =>
    page.evaluate((hide) => {
      for (const el of document.querySelectorAll<HTMLElement>('.legend, .status, [data-testid="guided"]')) el.style.visibility = hide ? 'hidden' : '';
    }, hide);
  await overlays(true);
  const [box, png] = await (async () => [(await canvas.boundingBox())!, await canvas.screenshot()] as const)().finally(() => overlays(false));
  const decoder = await page.context().newPage();
  try {
    const red = await decoder.evaluate(async (base64) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
      const { width, height } = bitmap;
      const context = new OffscreenCanvas(width, height).getContext('2d');
      if (!context) throw new Error('no 2D context');
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, width, height);
      let [first, last, left, right, count] = [height, -1, width, -1, 0];
      // The longest run of red in one row: its length, its row and its first pixel.
      let [longest, row, from] = [0, 0, 0];
      for (let y = 0; y < height; y++) {
        let run = 0;
        for (let x = 0; x < width; x++) {
          const i = 4 * (y * width + x);
          const r = data[i] ?? 0;
          if (r - (data[i + 1] ?? 0) <= 40 || r - (data[i + 2] ?? 0) <= 40) {
            run = 0;
            continue;
          }
          count++;
          first = Math.min(first, y);
          last = Math.max(last, y);
          left = Math.min(left, x);
          right = Math.max(right, x);
          if (++run > longest) [longest, row, from] = [run, y, x - run + 1];
        }
      }
      return { first, last, left, right, count, height, x: from + longest / 2, y: row + 0.5 };
    }, png.toString('base64'));
    const scale = box.height / red.height;
    return {
      top: box.y + red.first * scale,
      bottom: box.y + (red.last + 1) * scale,
      left: box.x + red.left * scale,
      right: box.x + (red.right + 1) * scale,
      count: red.count,
      at: [Math.round(box.x + red.x * scale), Math.round(box.y + red.y * scale)],
    };
  } finally {
    await decoder.close();
  }
}

export async function shot(page: Page, info: TestInfo, landing: string, state: string): Promise<void> {
  if (!process.env.SHOTS) return;
  const phone = info.project.name === 'phone';
  if (!phone) await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: `docs/launch/shots/${landing}/${state}-${phone ? 'phone' : 'desktop'}.png` });
}
