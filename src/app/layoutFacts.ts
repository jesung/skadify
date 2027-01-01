// The layout comparison's facts (revamp review §2 changes 1 and 3; owner decision 5): five rows, in one order, computed
// from a built or suggested placement, never static per style. The comparison table and the summary after a pick both
// read layoutFacts, so they cannot disagree. Pure: no manifold, no search module, safe on the main thread.
import { filamentText, FILAMENT_SMALL } from '../build/filament';
import { siteAt } from '../systems/lattice';
import { systemOf } from '../systems/registry';
import type { ConnectorDef, Placement } from '../systems/types';

export type FactKey = 'lifts' | 'swings' | 'filament' | 'pieces' | 'fits';

export interface FactRow {
  key: FactKey;
  label: string;
  value: string;
  /** Small print under the value. */
  small?: string;
}

export const FACT_LABELS: Record<FactKey, string> = {
  lifts: 'Lifts off if pulled up?',
  swings: 'Swings or tips?',
  filament: 'Added filament',
  pieces: 'Pieces to print',
  fits: 'Fits your part?',
};
const ORDER: readonly FactKey[] = ['lifts', 'swings', 'filament', 'pieces', 'fits'];

export interface Steadiness {
  /** 3 the lower end is held (lower hooks, or three slots), 2 braced (tabs, two slots), 1 nothing. */
  level: 1 | 2 | 3;
  /** The layout is a single piece: one hook or one slot. */
  oneItem: boolean;
}

/** Slot boards (Multiboard, openGrid): every placement is a backing plate with its slots in one row. */
const isSlots = (placement: Placement): boolean => placement.attach === 'backer';

/**
 * A placement's steadiness from its items alone, so an edited layout reads true. Slots: the count (the one / two /
 * three patterns' own levels). Skadis: a primary in a row below the top primary row holds the lower end (3); else a
 * secondary braces it (2); else nothing (1). Equals the pattern's stability on every suggestion.
 */
export function steadinessOf(placement: Placement): Steadiness {
  const { items } = placement;
  const oneItem = items.length === 1;
  if (isSlots(placement)) return { level: Math.min(3, Math.max(1, items.length)) as 1 | 2 | 3, oneItem };
  const system = systemOf(placement.systemId);
  if (!system || system.lattice.kind !== 'points') throw new Error(`layoutFacts: unknown system ${placement.systemId}`);
  const L = system.lattice;
  const zs = items.filter((it) => it.role === 'primary').map((it) => siteAt(L, placement.t, it.site)[1]);
  const top = Math.max(...zs);
  if (zs.some((z) => z < top - 1e-6)) return { level: 3, oneItem };
  if (items.some((it) => it.role === 'secondary')) return { level: 2, oneItem };
  return { level: 1, oneItem };
}

/**
 * The most the hooks of one printed and tried part were apart, mm (DESIGN §13, "Beta tags"; owner, 2027-01-01): the
 * wall planter sample and the tray, each printed upright with "Top and bottom hooks" and hung on a board. The planter's
 * four hooks are 80 mm apart across and 100 mm down, the tray's 80 across and 20 down. One number an axis, so a print
 * that goes on raises its own (TODO.md, "Beta until the owner prints").
 */
export const PRINTED_ACROSS = 80;
export const PRINTED_DOWN = 100;

/**
 * A Skadis layout whose hooks or tabs are further apart than anything printed and tried (copy/beta.ts's `apart`):
 * over every item at its site on the board, hooks and tabs alike, the span across or the span down is more than was
 * printed. Each axis alone: a block of four, 80 mm across and 100 mm down, is not tagged though two of its hooks are
 * 116.6 mm apart (TODO.md, "Beta until the owner prints"). The sites are the board's, not the built ones: Fit's
 * Spacing does not change the answer, and `placement.params` is not read. False for a backing plate (`isSlots`: every
 * placement a slot board gets) and for a system without a point lattice. It does not throw, whatever the system and
 * however many items.
 * `across` and `down` are what was printed on each axis; they are arguments so that a test can hold which axis each
 * number governs while the two are equal. The app passes neither.
 */
export function beyondPrinted(placement: Placement, across = PRINTED_ACROSS, down = PRINTED_DOWN): boolean {
  if (isSlots(placement)) return false;
  const L = systemOf(placement.systemId)?.lattice;
  if (!L || L.kind !== 'points') return false;
  // A loop, not `Math.max(...)`: no limit on the number of items.
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const it of placement.items) {
    const [x, z] = siteAt(L, placement.t, it.site);
    [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
  }
  return x1 - x0 > across + 1e-6 || z1 - z0 > down + 1e-6;
}

/** The free length above each top hook, rounded down to 0.5 mm (the masks' cells are at least 0.25). */
export const lockFreeHeight = (mm: number): number => Math.floor(mm * 2 + 1e-9) / 2;
/**
 * The line of a layout whose top hooks leave room for a lock plug (review §2 change 2; GF14, owner decision 68): the
 * layout name "Room for a lock plug" joined to the free height, under its column, in the picked summary and on the
 * hooks card after "I pull things out of it often".
 */
export const lockRoomLine = (mm: number): string => `Room for a lock plug: about ${lockFreeHeight(mm).toFixed(1)} mm is free above each top hook.`;

/** `reason`: the row's small print; null where the screen says why in another line of its own. */
export type Fits = { ok: true } | { ok: false; reason: string | null };

export interface FactsInput {
  placement: Placement;
  /** The connectors' added volume, mm³: build/filament's connectorVolume before a build, addedVolume after; null unknown. */
  addedMm3: number | null;
  fits?: Fits;
  /**
   * The wide-spread warning's text for this layout as built (owner decision 19; app/spacing.ts's spreadWarning, worded
   * by copy/spacing.ts), shown as the "Fits your part?" row's small print; absent or null when there is none.
   */
  spread?: string | null;
}

interface Core {
  slots: boolean;
  steadiness: Steadiness;
  addedMm3: number | null;
  fits: Fits;
  spread?: string | null;
}

const SLOT_PIECES = '1, plus Multiconnect snaps for your board (skadify does not make them)';

function rowsOf(c: Core): FactRow[] {
  const v: Record<FactKey, Omit<FactRow, 'key' | 'label'>> = {
    // The layout as built (GF14, owner decision 68's option A): a lock plug is the user's own addition, said under the
    // layout with room for one (`lockRoomLine`), never in these rows.
    lifts: { value: c.slots ? 'Yes: it slides up off the snaps' : 'Yes' },
    swings: {
      value: c.slots
        ? c.steadiness.level === 1 ? 'Can turn on one snap' : 'Steady'
        : c.steadiness.oneItem ? 'Swings: one hook'
        : c.steadiness.level === 3 ? 'Steady'
        : c.steadiness.level === 2 ? 'Does not swing'
        : 'Can swing',
    },
    filament: c.addedMm3 === null ? { value: '—' } : { value: filamentText(c.addedMm3), small: FILAMENT_SMALL },
    // Every attach skadify builds (fused, backer) joins every item, lower-row hooks included, to the part: one piece.
    // Loose pieces (the insert attach, which placedSolids refuses today) would be counted here from the items.
    pieces: { value: c.slots ? SLOT_PIECES : '1' },
    fits: c.fits.ok ? { value: 'Yes', ...(c.spread ? { small: c.spread } : {}) } : { value: 'No', ...(c.fits.reason ? { small: c.fits.reason } : {}) },
  };
  return ORDER.map((key) => ({ key, label: FACT_LABELS[key], ...v[key] }));
}

/** The five rows for a built, suggested or edited placement. */
export function layoutFacts({ placement, addedMm3, fits = { ok: true }, spread = null }: FactsInput): FactRow[] {
  return rowsOf({ slots: isSlots(placement), steadiness: steadinessOf(placement), addedMm3, fits, spread });
}

/**
 * The column of a style with no layout on this part ("Not built"): its promise from its steadiest pattern, no
 * filament, and why it does not fit.
 */
export function styleFacts(def: ConnectorDef, styleId: string, reason: string): FactRow[] {
  const patterns = def.patterns.filter((p) => p.style === styleId);
  const best = [...patterns].sort((a, b) => b.stability - a.stability || b.primary + b.secondary - (a.primary + a.secondary))[0];
  if (!best) throw new Error(`layoutFacts: ${def.id} has no style ${styleId}`);
  const slots = def.attach.includes('backer');
  const oneItem = best.primary + best.secondary === 1 && best.below === undefined;
  return rowsOf({
    slots,
    steadiness: { level: best.stability, oneItem },
    addedMm3: null,
    fits: { ok: false, reason },
  });
}
