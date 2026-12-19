// The hard limits of an import (DESIGN §4.5), decimal like the bundle budgets of §3.4. Constants
// only: the one io module the main thread may import.

export interface Limits {
  maxFileBytes: number;
  maxTriangles: number;
  /** The inflated size of a 3MF's model parts together. */
  maxUnzippedBytes: number;
}

export const LIMITS: Limits = { maxFileBytes: 400_000_000, maxTriangles: 5_000_000, maxUnzippedBytes: 1_000_000_000 };
