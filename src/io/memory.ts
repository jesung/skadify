// The memory rule of a PLY or GLB import (DESIGN §4.5): an estimate of the load's peak, the most a
// device can be counted on for, and the refusal or the question when the first is over the second.
// The words shown for either are written here and reach the page in the error (`message`,
// `detail.say`, `detail.yes`, `detail.no`): the first load carries none of them.
import { AppError } from '../rpc/protocol';
import type { MemoryRule } from './limits';

export const MEMORY = {
  /** The estimate: a fixed part, the file once, and what each triangle and each output vertex costs. */
  baseBytes: 200_000_000,
  perTriangle: 520,
  perVertex: 16,
  /** Over the figure when estimate × (100 + bufferPercent) > budget × 100: twice the largest measured under-estimate. */
  bufferPercent: 10,
  /** A device that reports d has at least 0.75 × d GiB. */
  worstShare: 0.75,
  /** Left for the system and the browser's other processes. */
  reservedBytes: 2_000_000_000,
  /** The largest file the fixed limits accept (400 MB, 5 M triangles, 15 M vertices) with the buffer, rounded up. */
  floorBytes: 3_800_000_000,
  /** The most a reported figure counts: no load over it has been measured. */
  maxDeviceGb: 16,
  /** The most a browser reports; from here a load over the figure is asked about, not refused. */
  askFromGb: 32,
  /** Indices are 32-bit. */
  maxVertices: 4_294_967_295,
} as const;

const SAY = 'Export it with less detail.';
const ASK = 'If it has not, the browser may close this tab without a message, and skadify will not be able to tell you why. Open it anyway?';
const YES = 'Open anyway';
const NO = 'Don’t open';

/** The peak of a load, in bytes; `vertices` are those written out, every copy counted. */
export function estimateBytes(fileBytes: number, triangles: number, vertices: number): number {
  return MEMORY.baseBytes + fileBytes + MEMORY.perTriangle * triangles + MEMORY.perVertex * vertices;
}

/**
 * The rule for a device by what its browser reports as its memory in GB (2, 4, 8, 16 or 32; Chromium only). Anything
 * that is not a number is "not reported": the floor, asking. 32 or more asks too, at the figure of 16.
 */
export function memoryBudget(deviceGb: unknown): MemoryRule {
  if (typeof deviceGb !== 'number' || Number.isNaN(deviceGb)) return { bytes: MEMORY.floorBytes, ask: true };
  const counted = Math.min(deviceGb, MEMORY.maxDeviceGb) * 1e9 * MEMORY.worstShare - MEMORY.reservedBytes;
  const bytes = Math.max(MEMORY.floorBytes, counted);
  return deviceGb >= MEMORY.askFromGb ? { bytes, ask: true } : { bytes };
}

/** GB (10⁹ B) with one decimal, rounded up or down. */
const gb = (bytes: number, round: (x: number) => number): string => (round(bytes / 1e8) / 10).toFixed(1);

/**
 * Returns when the load may go on. Over the rule's figure it throws `too-large` whose `message` is the sentence to
 * show: the refusal, or, for a rule that asks and has no answer yet, the question. More vertices than 32-bit indices
 * can name is refused whatever the rule says.
 */
export function refuseOverMemory(rule: MemoryRule, fileBytes: number, triangles: number, vertices: number): void {
  const memory = estimateBytes(fileBytes, triangles, vertices);
  const named = vertices <= MEMORY.maxVertices;
  if (named && memory * (100 + MEMORY.bufferPercent) <= rule.bytes * 100) return;
  const limit = Math.floor((rule.bytes * 100) / (100 + MEMORY.bufferPercent));
  const detail = { memory, limit, triangles, vertices };
  const need = gb(memory, Math.ceil);
  if (rule.ask && named) {
    if (rule.anyway) return;
    throw new AppError(
      'too-large',
      `This model may need about ${need} GB of memory to open, and skadify cannot tell whether this device has that much to spare.`,
      { detail: { ...detail, say: ASK, yes: YES, no: NO } },
    );
  }
  throw new AppError(
    'too-large',
    `This model needs about ${need} GB of memory to open, and skadify can only count on about ${gb(limit, Math.floor)} GB here.`,
    { detail: { ...detail, say: SAY } },
  );
}
