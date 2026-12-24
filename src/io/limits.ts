// The hard limits of an import (DESIGN §4.5), decimal like the bundle budgets of §3.4. Constants
// only: the one io module the main thread may import.

/**
 * The memory a PLY or GLB may be estimated to need (io/memory.ts). Over `bytes` the load is refused; with `ask` it is
 * asked about instead, and with `ask` and `anyway` (the answer, for one load) it goes on.
 */
export interface MemoryRule {
  bytes: number;
  ask?: boolean;
  anyway?: boolean;
}

export interface Limits {
  maxFileBytes: number;
  maxTriangles: number;
  /** The inflated size of a 3MF's model parts together. */
  maxUnzippedBytes: number;
  /** PLY and GLB only; without it their readers take the floor and never ask. */
  memory?: MemoryRule;
}

export const LIMITS: Limits = { maxFileBytes: 400_000_000, maxTriangles: 5_000_000, maxUnzippedBytes: 1_000_000_000 };
