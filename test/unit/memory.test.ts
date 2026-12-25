import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ERROR_TEXT } from '../../src/app/errors';
import type { MemoryRule } from '../../src/io/limits';
import { estimateBytes, MEMORY, memoryBudget, refuseOverMemory } from '../../src/io/memory';
import { AppError } from '../../src/rpc/protocol';

interface Row {
  case: string;
  build: string;
  runs: number;
  bytes: number;
  triangles: number;
  vertices: number;
  peak: { median: number; min: number; max: number };
}

/** perf-budget.json's recorded loads: what the estimate's constants rest on. */
const ROWS = (
  JSON.parse(readFileSync(new URL('../../perf-budget.json', import.meta.url), 'utf8')) as {
    recorded: { memoryEstimate: { rows: Row[] } };
  }
).recorded.memoryEstimate.rows;
const row = (name: string): Row => {
  const found = ROWS.find((r) => r.case === name);
  if (!found) throw new Error(`no row ${name}`);
  return found;
};

const REFUSAL = (need: string, limit: string): string =>
  `This model needs about ${need} GB of memory to open, and skadify can only count on about ${limit} GB here.`;
const QUESTION = (need: string): string =>
  `This model may need about ${need} GB of memory to open, and skadify cannot tell whether this device has that much to spare.`;
const SECOND_LINE =
  'If it has not, the browser may close this tab without a message, and skadify will not be able to tell you why. Open it anyway?';

/** The error `refuseOverMemory` throws, or null when the load goes on. */
function outcome(rule: MemoryRule, fileBytes: number, triangles: number, vertices: number): AppError | null {
  try {
    refuseOverMemory(rule, fileBytes, triangles, vertices);
    return null;
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    return e;
  }
}
const ofRow = (rule: MemoryRule, r: Row): AppError | null => outcome(rule, r.bytes, r.triangles, r.vertices);

describe('io/memory: the estimate against the recorded loads', () => {
  it('has the 27 loads of 2026-12-24', () => {
    expect(ROWS.filter((r) => r.build === 'stock')).toHaveLength(6);
    expect(ROWS.filter((r) => r.build === 'nocap')).toHaveLength(21);
    for (const r of ROWS) {
      if (r.build !== 'l6b1') expect(r.runs, r.case).toBeGreaterThanOrEqual(2);
      expect(r.peak.min <= r.peak.median && r.peak.median <= r.peak.max, r.case).toBe(true);
    }
  });

  it('has the six loads recorded by hand on the landing, each with its time, browser and reported device memory', () => {
    const hand = ROWS.filter((r) => r.build === 'l6b1') as (Row & { ms?: number; chromium?: string; deviceMemory?: number; asked?: boolean; deviceMemoryRead?: number })[];
    expect(hand.map((r) => r.case)).toEqual(['ply-ascii-30Mv-1t', 'glb-30Mv-5Mt-short-l6b1', 'glb-133Mv-1t-ubyte-i2', 'glb-133Mv-1t-ubyte-i3', 'glb-sparse-200Mv-1t', 'glb-133Mv-1t-ubyte-i4-asked']);
    for (const r of hand) {
      expect(r.ms, r.case).toBeGreaterThan(0);
      expect(r.chromium, r.case).toMatch(/^\d+\./);
      expect(r.deviceMemory, r.case).toBe(16);
      // Each opens unasked where 16 is reported, but the one that was asked about and opened anyway.
      expect(ofRow(memoryBudget(16), r) === null, r.case).toBe(r.asked !== true);
    }
    const asked = hand.at(-1);
    expect(asked).toMatchObject({ asked: true, deviceMemoryRead: 32 });
    if (asked) expect(ofRow(memoryBudget(32), asked)?.message).toBe(QUESTION('9.2'));
  });

  it('has the load recorded by hand on L6b1p: nearly the most polygons the triangle limit allows, opened unasked', () => {
    const quads = row('ply-2.5Mq') as Row & { ms?: number; chromium?: string; deviceMemory?: number };
    expect(ROWS.filter((r) => r.build === 'l6b1p')).toEqual([quads]);
    expect(quads).toMatchObject({ runs: 2, triangles: 4_992_300, vertices: 2_496_152, deviceMemory: 16 });
    // 12 B a vertex and 17 B a quad, after the header.
    expect(quads.bytes - 12 * quads.vertices - 17 * (quads.triangles / 2)).toBeLessThan(300);
    expect(quads.ms).toBeGreaterThan(0);
    expect(quads.chromium).toMatch(/^\d+\./);
    expect(ofRow(memoryBudget(16), quads)).toBeNull();
  });

  it.each(ROWS.map((r) => [r.case, r] as const))('%s: within −6 % and +14 % of the median peak, and with the buffer over every run', (_, r) => {
    const estimate = estimateBytes(r.bytes, r.triangles, r.vertices);
    expect(estimate).toBeGreaterThanOrEqual(r.peak.median * 0.94);
    expect(estimate).toBeLessThanOrEqual(r.peak.median * 1.14);
    expect(estimate * (100 + MEMORY.bufferPercent)).toBeGreaterThanOrEqual(r.peak.max * 100);
  });

  it('is the fixed part, the file, 520 B a triangle and 16 B an output vertex', () => {
    expect(estimateBytes(0, 0, 0)).toBe(200_000_000);
    expect(estimateBytes(160e6, 0, 312.5e6)).toBe(5_360_000_000);
    expect(estimateBytes(400e6, 5e6, 15e6)).toBe(3_440_000_000);
  });

  it('puts the largest file the fixed limits accept under the floor, buffer included', () => {
    expect(estimateBytes(400e6, 5e6, 15e6) * 110).toBeLessThanOrEqual(MEMORY.floorBytes * 100);
    expect(outcome({ bytes: MEMORY.floorBytes }, 400e6, 5e6, 15e6)).toBeNull();
  });
});

describe('io/memory: the budget by what the device reports', () => {
  it.each([undefined, null, '8', Number.NaN, {}])('%s is not reported: the floor, asking', (figure) => {
    expect(memoryBudget(figure)).toEqual({ bytes: 3_800_000_000, ask: true });
  });

  it.each([0, -1, 0.25, 2, 4])('%s gets the floor and does not ask', (figure) => {
    expect(memoryBudget(figure)).toEqual({ bytes: 3_800_000_000 });
  });

  it('8 and 16 get their own figure, and 24 the figure of 16; none asks', () => {
    expect(memoryBudget(8)).toEqual({ bytes: 4_000_000_000 });
    expect(memoryBudget(16)).toEqual({ bytes: 10_000_000_000 });
    expect(memoryBudget(24)).toEqual({ bytes: 10_000_000_000 });
  });

  it.each([32, 64, Number.POSITIVE_INFINITY])('%s gets the figure of 16 and asks', (figure) => {
    expect(memoryBudget(figure)).toEqual({ bytes: 10_000_000_000, ask: true });
  });

  it('never accepts more vertices than 32-bit indices name three times over', () => {
    const limit = Math.floor((memoryBudget(16).bytes * 100) / 110);
    const most = Math.floor((limit - MEMORY.baseBytes) / MEMORY.perVertex);
    expect(outcome(memoryBudget(16), 0, 0, most)).toBeNull();
    expect(outcome(memoryBudget(16), 0, 0, most + 1)).not.toBeNull();
    expect(3 * most).toBeLessThan(MEMORY.maxVertices);
  });
});

describe('io/memory: the refusal and the question', () => {
  it('accepts an estimate exactly at the figure and refuses one vertex over', () => {
    const rule = { bytes: 1_100_000_000 };
    expect(estimateBytes(0, 0, 50e6) * 110).toBe(rule.bytes * 100);
    expect(outcome(rule, 0, 0, 50e6)).toBeNull();
    const over = outcome(rule, 0, 0, 50e6 + 1);
    expect(over?.code).toBe('too-large');
    expect(over?.recoverable).toBe(true);
    expect(over?.detail).toEqual({
      memory: 1_000_000_016,
      limit: Math.floor((rule.bytes * 100) / 110),
      triangles: 0,
      vertices: 50e6 + 1,
      say: 'Export it with less detail.',
    });
    expect(over?.detail?.limit).toBe(1_000_000_000);
  });

  it('refuses in the words of the plan, the need rounded up and the limit down', () => {
    const refusal = outcome({ bytes: MEMORY.floorBytes }, 160e6, 0, 312.5e6);
    expect(refusal?.message).toBe(REFUSAL('5.4', '3.4'));
    expect(refusal?.detail).toMatchObject({ memory: 5_360_000_000, limit: 3_454_545_454, say: ERROR_TEXT['too-large'].action });
    expect(refusal?.detail?.say).toBe('Export it with less detail.');
    expect(refusal?.detail).not.toHaveProperty('yes');
    expect(refusal?.detail).not.toHaveProperty('no');

    expect(estimateBytes(800e6, 0, 500e6)).toBe(9_000_000_000);
    const whole = outcome({ bytes: 9_899_999_999 }, 800e6, 0, 500e6);
    expect(whole?.detail?.limit).toBe(8_999_999_999);
    expect(whole?.message).toBe(REFUSAL('9.0', '8.9'));
  });

  it('asks where the rule asks, goes on with the answer, and refuses an answer nobody was asked for', () => {
    const question = outcome({ bytes: MEMORY.floorBytes, ask: true }, 160e6, 0, 312.5e6);
    expect(question?.code).toBe('too-large');
    expect(question?.message).toBe(QUESTION('5.4'));
    expect(question?.detail).toEqual({
      memory: 5_360_000_000,
      limit: 3_454_545_454,
      triangles: 0,
      vertices: 312.5e6,
      say: SECOND_LINE,
      yes: 'Open anyway',
      no: 'Don’t open',
    });
    expect(outcome({ bytes: MEMORY.floorBytes, ask: true, anyway: true }, 160e6, 0, 312.5e6)).toBeNull();
    const unasked = outcome({ bytes: MEMORY.floorBytes, anyway: true }, 160e6, 0, 312.5e6);
    expect(unasked?.message).toBe(REFUSAL('5.4', '3.4'));
    expect(unasked?.detail).not.toHaveProperty('yes');
    // Under the figure nothing is asked.
    expect(outcome({ bytes: MEMORY.floorBytes, ask: true }, 400e6, 5e6, 15e6)).toBeNull();
  });

  it('refuses more vertices than 32-bit indices can name, asked or answered', () => {
    for (const rule of [memoryBudget(32), { ...memoryBudget(32), anyway: true }, memoryBudget(undefined), memoryBudget(16)]) {
      const refusal = outcome(rule, 1000, 1, 4_294_967_296);
      expect(refusal?.code).toBe('too-large');
      expect(refusal?.message).toMatch(/^This model needs about 69\.0 GB of memory to open, and skadify can only count on about /);
      expect(refusal?.detail).not.toHaveProperty('yes');
    }
    expect(outcome(memoryBudget(32), 1000, 1, 4_294_967_295)?.detail?.yes).toBe('Open anyway');
    expect(outcome({ ...memoryBudget(32), anyway: true }, 1000, 1, 4_294_967_295)).toBeNull();
  });

  it('opens the two-copy 133 M row at 16 and not at 8; the four-copy row only where it is asked and answered', () => {
    const two = row('glb-133Mv-1t-ubyte-x2');
    expect(ofRow(memoryBudget(16), two)).toBeNull();
    expect(ofRow(memoryBudget(8), two)?.detail).not.toHaveProperty('yes');
    expect(ofRow(memoryBudget(8), two)?.message).toBe(REFUSAL('4.9', '3.6'));

    const four = row('glb-133Mv-1t-ubyte-x4');
    expect(ofRow(memoryBudget(16), four)?.message).toBe(REFUSAL('9.2', '9.0'));
    expect(ofRow(memoryBudget(16), four)?.detail).not.toHaveProperty('yes');
    for (const asking of [memoryBudget(32), memoryBudget(undefined)]) {
      expect(ofRow(asking, four)?.message).toBe(QUESTION('9.2'));
      expect(ofRow(asking, four)?.detail?.yes).toBe('Open anyway');
      expect(ofRow({ ...asking, anyway: true }, four)).toBeNull();
    }
  });
});
