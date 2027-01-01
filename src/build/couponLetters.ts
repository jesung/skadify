// The fit-test pieces' marks (DESIGN §7.7): data only, no manifold, so a screen can name the pieces without loading
// the geometry. `coupon.ts` builds from it and re-exports it.
import type { Letter } from './letters';

/** One plate of a set: its raised letter, its notches (the backup mark if the letter prints badly) and its value. */
export interface CouponMark {
  letter: Letter;
  notches: number;
  value: number;
}

/**
 * The marks on each plate → the setting it tests (§7.7; owner, 2026-12-16: "Raised letters"; the design review kept
 * the notches beside them), every set ordered tight → loose. The sets are built from it; the UI names each fit choice
 * by both marks ("A · 1 notch").
 */
export const COUPON_LETTERS = {
  /** Skadis, on the bed: `fit.xy` offsets from the set's fit, mm (hooks 4.65 / 4.60 / 4.50 at the defaults). */
  skadisFit: [
    { letter: 'A', notches: 1, value: -0.025 },
    { letter: 'B', notches: 2, value: 0 },
    { letter: 'C', notches: 3, value: 0.05 },
  ],
  /** Skadis, on supports: `printMargin`, mm narrower than set (hooks 4.60 / 4.50 / 4.40 at the defaults). */
  skadisSupported: [
    { letter: 'D', notches: 1, value: 0 },
    { letter: 'E', notches: 2, value: 0.1 },
    { letter: 'F', notches: 3, value: 0.2 },
  ],
  /** Skadis, two hooks 40 mm apart: an offset from the set's fit (none); no notch. */
  skadisTwoRows: [{ letter: 'G', notches: 0, value: 0 }],
  /** Skadis, two hooks 160 mm apart in one row, printed standing (owner decisions 19, 31): an offset from the set's fit (none); no notch. */
  skadisWide: [{ letter: 'H', notches: 0, value: 0 }],
  /** Multiboard and openGrid: Slot fit, percent. */
  slotFit: [
    { letter: 'A', notches: 1, value: -1 },
    { letter: 'B', notches: 2, value: 0 },
    { letter: 'C', notches: 3, value: 1 },
  ],
} as const satisfies Record<string, readonly CouponMark[]>;

/** A plate's two marks, as the screen names them: "A · 1 notch", "G · no notch". */
export const markLabel = ({ letter, notches: k }: Pick<CouponMark, 'letter' | 'notches'>): string =>
  `${letter} · ${k === 0 ? 'no' : k} notch${k > 1 ? 'es' : ''}`;

/**
 * The Skadis test pieces a user downloads (owner decision 33): the flat fit set A to C. D to F (on supports), G (two
 * rows) and H (wide, standing) stay in the full set, the owner's own fit test.
 */
export const USER_SKADIS_PIECES = ['A', 'B', 'C'] as const satisfies readonly Letter[];
