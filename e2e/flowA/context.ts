// Flow A's shared context (fable-review §3 L1): one file per step under e2e/flowA/, each exporting `pass(a)`, which
// does what that step's guided card, or the panel the guided flow opens as a drawer, offers at `/` on this visit
// (`a.visit`; app/guided.ts, ui/Guided.tsx); journey.ts calls them in the order a user would. A new user action goes in
// its step's file, on the visit it belongs to (or a new visit added to journey.ts), so privacy.spec.ts's request
// accounting covers it. Nothing here sends a request: every action is a store change, a worker round trip or a blob
// download.
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { expect, type Download, type Locator, type Page } from '@playwright/test';

/**
 * Where the journey is:
 * - `skadis`: Skadis before any model, the sample, the sentinel model, then binOnPlate through every card to its
 *   downloads;
 * - `slots`: Multiboard or openGrid (`a.system`) chosen, laid out and downloaded; `slot-coupons`: its fit test;
 * - `skadis-again`: back to Skadis;
 * - `old-connectors`: a part with connectors of its own dropped, and they removed, put back and removed again (R1a2);
 * - `tiny`: tiny.3mf dropped, turned on the board and confirmed; `f3d`: a Fusion archive.
 */
export type Visit = 'skadis' | 'slots' | 'slot-coupons' | 'skadis-again' | 'old-connectors' | 'tiny' | 'f3d';

export interface FlowA {
  readonly page: Page;
  visit: Visit;
  system: 'skadis' | 'multiboard' | 'opengrid';
  /** The number of requests the page has made so far. */
  requests(): number;
  /** Values one pass leaves for a later one (a download's model to compare against). */
  memo: Record<string, string>;
  /** Request counts taken at named points of the journey (`beforeDrop`: just before the first model is dropped). */
  marks: Record<string, number>;
}

export type Pass = (a: FlowA) => Promise<void>;

// The guided flow's waits, shared with the other specs (e2e/helpers.ts).
export { built, inDrawer, relaid, seated, workspace } from '../helpers.ts';

/** Clicks `testId` and returns the download it starts, checked to have succeeded. */
export async function download(page: Page, testId: string): Promise<Download> {
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testId).click()]);
  expect(await saved.failure()).toBeNull();
  return saved;
}

/**
 * The fit test's pop-up, opened by the one button under `scope` (a test id; the whole page when null), as a user
 * opens it: a modal dialog with its title, the focus inside it. Opening it is a UI change that asks nothing of the
 * network. `via`: the test id of another button that opens it by one press (the Fit step's own fit-test button).
 * Returns the dialog.
 */
export async function openFitDetails(a: FlowA, scope: string | null = null, via: string | null = null): Promise<Locator> {
  const { page } = a;
  const before = a.requests();
  const root = scope === null ? page : page.getByTestId(scope);
  await (via === null ? root.getByTestId('fit-test-get') : page.getByTestId(via)).click();
  const details = page.getByTestId('fit-details');
  await expect(details).toBeVisible();
  await expect(details).toHaveJSProperty('open', true);
  expect(await details.evaluate((el) => el.matches(':modal'))).toBe(true);
  await expect(details.getByTestId('fit-details-title')).toHaveText('The fit test pieces');
  expect(await details.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  expect(a.requests(), 'opening the fit test’s pop-up makes no request').toBe(before);
  return details;
}

/**
 * The fit test downloaded from its pop-up (bytes the geometry worker made, saved through a blob URL, §2.2: no
 * request), and the pop-up closed again, which gives the focus to the button under `scope` that opens it. `during`
 * runs with the pop-up open, before the download. `via`: as openFitDetails's.
 */
export async function fitTestDownload(
  a: FlowA,
  scope: string | null = null,
  during: (details: Locator) => Promise<void> = async () => {},
  via: string | null = null,
): Promise<Download> {
  const { page } = a;
  const details = await openFitDetails(a, scope, via);
  await during(details);
  const before = a.requests();
  const [saved] = await Promise.all([page.waitForEvent('download'), details.getByTestId('fit-test-download').click()]);
  expect(await saved.failure()).toBeNull();
  await expect(details.getByTestId('fit-test-download')).toBeEnabled();
  expect(a.requests(), 'the download from the fit test’s pop-up makes no request').toBe(before);
  await details.getByTestId('fit-details-close').click();
  await expect(details).toHaveCount(0);
  await expect((scope === null ? page : page.getByTestId(scope)).getByTestId('fit-test-get')).toBeFocused();
  return saved;
}

/** The model part of a downloaded 3MF. */
export async function modelOf(d: Download): Promise<string> {
  return strFromU8(unzipSync(new Uint8Array(readFileSync(await d.path())))['3D/3dmodel.model'] ?? new Uint8Array());
}

/** The names of a 3MF model's objects. */
export const objectNames = (model: string): string[] =>
  [...model.matchAll(/<object id="\d+" type="model" name="([^"]*)">/g)].map((m) => m[1] ?? '');

/** A point of the canvas over the part, found by hovering a grid until the hover tint shows (MVP2). */
export async function pointOnPart(page: Page): Promise<[number, number]> {
  const canvas = page.getByTestId('viewer-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas box');
  for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
      const point: [number, number] = [box.x + fx * box.width, box.y + fy * box.height];
      await page.mouse.move(...point);
      try {
        await expect(canvas).not.toHaveAttribute('data-hover-tint', '0', { timeout: 300 });
        return point;
      } catch {
        // a miss: the next point
      }
    }
  }
  throw new Error('no point of the canvas is over the part');
}
