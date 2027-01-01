// Shared by the specs; not a spec itself.
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { binaryStl, glbFile, inches } from '../test/fixtures/gen.ts';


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

/**
 * Counts, from now on, how often the status line leaves READY: every search for layouts and every build passes
 * through it. Returns the reader of that count.
 */
export async function layoutRuns(page: Page): Promise<() => Promise<number>> {
  await expect(page.getByTestId('status-text')).toHaveText('READY');
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="status-text"]');
    if (!el) throw new Error('no status line');
    const w = window as unknown as { boardTRuns: number };
    w.boardTRuns = 0;
    new MutationObserver(() => {
      if (el.textContent !== 'READY') w.boardTRuns++;
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { boardTRuns: number }).boardTRuns);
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

export type SampleId = 'planter' | 'headphone-hanger' | 'tray';

/**
 * To the seat card: a sample's button on the drop card, or a file dropped on the page (a drop is taken wherever the
 * page is), and the seat card ready to confirm what it shows. Board is answered first (pickBoardCard): before it, a
 * drop answers nothing. A file whose size is asked or that has a notice stops at Model's drawer instead
 * (openModelDrawer), one with no flat side at Side's.
 */
export async function dropTo(page: Page, what: SampleId | { name: string; bytes: Uint8Array }): Promise<void> {
  if (typeof what === 'string') {
    await expect(page.getByTestId('g-drop')).toBeVisible();
    await page.getByTestId(`g-sample-${what}`).click();
  } else await dropFile(page, what.name, what.bytes);
  await seated(page);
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
 * On to the download card, as a user who takes what is offered: the seat card's Looks good!, Use answered "Not sure"
 * (skadify then picks the engine's first layout), the hooks card's Looks good!, until the part is built. A drawer, a
 * stopped card or the after card is not answered here: it throws.
 */
export async function toDownload(page: Page): Promise<void> {
  const guided = page.getByTestId('guided');
  for (let guard = 0; guard < 12; guard++) {
    const screen = await guided.getAttribute('data-screen');
    if (screen === 'download') return built(page);
    if (screen === 'seat') await looksGood(page);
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

/**
 * A drag of 40 × 20 px on the 3D view, from three tenths into it (left of a drawer, above a sheet): by touch events
 * where the page has touch (the phone project), by the mouse otherwise. An orbit: `data-camera-from` tells.
 */
export async function dragView(page: Page, touch: boolean): Promise<void> {
  const box = await page.getByTestId('viewer-canvas').boundingBox();
  if (!box) throw new Error('the 3D view is not laid out');
  const [x, y] = [box.x + box.width * 0.3, box.y + box.height * 0.3];
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 5 * k, y: y + 2.5 * k }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 20, { steps: 8 });
    await page.mouse.up();
  }
}

/** Of 19 × 19 points spread over the 3D view, how many are the view itself: nothing of the page lies over them. */
export function reach(page: Page): Promise<number> {
  return page.getByTestId('viewer-canvas').evaluate((canvas) => {
    const r = canvas.getBoundingClientRect();
    let n = 0;
    for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) if (document.elementFromPoint(r.left + (r.width * i) / 20, r.top + (r.height * j) / 20) === canvas) n++;
    return n;
  });
}

/** Nothing in flight, and the 3D view drawn again since: its test hooks (`data-fits` and the others) are the frame's. */
export async function viewSettled(page: Page): Promise<void> {
  await expect(page.getByTestId('status-text')).toHaveText('READY', { timeout: 30_000 });
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 100)))));
}

/** The element is the topmost one at its own centre: a pointer there presses it. */
export function topmost(target: Locator): Promise<boolean> {
  return target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return at !== null && el.contains(at);
  });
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
 * spawned while answers are held. It takes effect at the page's next navigation.
 */
export async function holdableWorker(
  page: Page,
): Promise<{ hold: () => Promise<void>; release: () => Promise<void>; answers: () => Promise<number>; pass: () => Promise<void> }> {
  await page.addInitScript(() => {
    const Native = window.Worker;
    let held: Array<() => void> | null = null;
    let answers = 0;
    Object.assign(window, {
      holdAnswers: () => {
        held = [];
        answers = 0;
      },
      heldAnswers: () => answers,
      releaseAnswers: () => {
        const answers = held ?? [];
        held = null;
        for (const answer of answers) answer();
      },
    });
    window.Worker = class extends Native {
      set onmessage(handler: ((event: MessageEvent) => void) | null) {
        super.onmessage =
          handler &&
          ((event) => {
            if (!held) return handler(event);
            // An answer carries `ok`; a progress report does not.
            if ('ok' in Object(event.data)) answers++;
            held.push(() => handler(event));
          });
      }
      get onmessage(): ((event: MessageEvent) => void) | null {
        return super.onmessage;
      }
    };
  });
  type Holding = { holdAnswers: () => void; releaseAnswers: () => void; heldAnswers: () => number };
  return {
    hold: () => page.evaluate(() => (window as unknown as Holding).holdAnswers()),
    release: () => page.evaluate(() => (window as unknown as Holding).releaseAnswers()),
    /** How many answers (not progress reports) are held since hold(). */
    answers: () => page.evaluate(() => (window as unknown as Holding).heldAnswers()),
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
export async function shot(page: Page, info: TestInfo, landing: string, state: string): Promise<void> {
  if (!process.env.SHOTS) return;
  const phone = info.project.name === 'phone';
  if (!phone) await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: `docs/launch/shots/${landing}/${state}-${phone ? 'phone' : 'desktop'}.png` });
}

/**
 * Makes the geometry worker read `figure` as its `navigator.deviceMemory` (undefined: not reported, as Firefox and
 * Safari), whatever the machine has: the memory rule (io/memory.ts) goes by it. The worker reads its own navigator,
 * which an init script does not reach, so the built chunk is answered with one line in front of it, its own headers
 * kept; the request is the page's own GET of its own file. To be called before the page is opened.
 */
export async function workerReports(page: Page, figure: number | undefined): Promise<void> {
  await page.route('**/assets/geom.worker-*.js', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `Object.defineProperty(navigator,'deviceMemory',{get:()=>${figure}});${await response.text()}` });
  });
}

/** What the geometry worker reads as its device memory. */
export async function workerMemory(page: Page): Promise<unknown> {
  const worker = page.workers().find((w) => /geom\.worker/.test(w.url()));
  if (!worker) throw new Error('no geometry worker');
  return worker.evaluate(() => (navigator as { deviceMemory?: unknown }).deviceMemory);
}

/**
 * Records, from now on, every request the page makes, as "METHOD origin": the memory rule's refusal and question send
 * nothing, and a file opened anyway is read again from the user's own disk.
 */
export function requestsOf(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(`${r.method()} ${new URL(r.url()).origin}`));
  return requests;
}

/**
 * A GLB of one node with `EXT_mesh_gpu_instancing`: `copies` of its mesh, `step` metres apart along x. `mesh` is in
 * glTF's frame (metres, Y up); with `vertices` it is one triangle on that many normalized-byte positions instead, a
 * small file that asks for a great deal: 20,000 copies of 100,000 vertices are 2 × 10⁹ of them.
 */
export function instancedGlb(copies: number, step: number, mesh: { positions: Float32Array; indices: Uint32Array } | { vertices: number }): Uint8Array {
  const quantized = 'vertices' in mesh;
  const positions = quantized ? new Int8Array(3 * mesh.vertices) : mesh.positions;
  if (quantized) positions.set([0, 0, 0, 127, 0, 0, 0, 127, 0]);
  const indices = quantized ? Uint32Array.of(0, 1, 2) : mesh.indices;
  const translations = new Float32Array(3 * copies);
  for (let i = 0; i < copies; i++) translations[3 * i] = i * step;
  const parts = [positions, indices, translations].map((part) => new Uint8Array(part.buffer, part.byteOffset, part.byteLength));
  const offsets: number[] = [];
  let length = 0;
  for (const part of parts) {
    offsets.push(length);
    length += 4 * Math.ceil(part.length / 4);
  }
  const bin = new Uint8Array(length);
  parts.forEach((part, i) => bin.set(part, offsets[i]));
  return glbFile(
    {
      asset: { version: '2.0' },
      extensionsUsed: ['EXT_mesh_gpu_instancing', ...(quantized ? ['KHR_mesh_quantization'] : [])],
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 2 } } } }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      accessors: [
        { bufferView: 0, componentType: quantized ? 5120 : 5126, normalized: quantized, count: positions.length / 3, type: 'VEC3' },
        { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' },
        { bufferView: 2, componentType: 5126, count: copies, type: 'VEC3' },
      ],
      bufferViews: parts.map((part, i) => ({ buffer: 0, byteOffset: offsets[i], byteLength: part.length })),
      buffers: [{ byteLength: bin.length }],
    },
    bin,
  );
}

/**
 * A GLB of one indexed triangle on a sparse POSITION with no bufferView, declaring `vertices` of them: only its two
 * entries are in the file, under 2 KB, and every other vertex is zero.
 */
export function sparseGlb(vertices: number): Uint8Array {
  const bin = new Uint8Array(44);
  const data = new DataView(bin.buffer);
  [0, 1, 2].forEach((v, i) => data.setUint32(4 * i, v, true));
  [1, 2].forEach((v, i) => data.setUint32(12 + 4 * i, v, true));
  [0.1, 0, 0, 0, 0.1, 0].forEach((v, i) => data.setFloat32(20 + 4 * i, v, true));
  return glbFile(
    {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      accessors: [
        { componentType: 5126, count: vertices, type: 'VEC3', sparse: { count: 2, indices: { bufferView: 1, componentType: 5125 }, values: { bufferView: 2 } } },
        { bufferView: 0, componentType: 5125, count: 3, type: 'SCALAR' },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 12 },
        { buffer: 0, byteOffset: 12, byteLength: 8 },
        { buffer: 0, byteOffset: 20, byteLength: 24 },
      ],
      buffers: [{ byteLength: 44 }],
    },
    bin,
  );
}
