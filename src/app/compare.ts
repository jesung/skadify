// The layout comparison's columns (combined spec §7a; fable-review changes 1, 2, 3 and 8): one per layout the engine
// returned, the suggested one first, then the styles with no layout on this part, greyed. Every cell is layoutFacts' or
// styleFacts' output; nothing here is copy per style but the plain names. Pure: safe on the main thread and in tests.
import type { Frame, TriMesh } from '../geom/types';
import { siteAt } from '../systems/lattice';
import { connectorOf, systemOf } from '../systems/registry';
import type { Placement, SuggestResult, Suggestion } from '../systems/types';
import { addedVolume } from '../build/filament';
import { LAYOUT_NAME, NARROW_TOP, SLOTS_NAME, UNFIT_REASON } from './copy/hooks';
import { spreadWarningText } from './copy/spacing';
import { autoReason } from './guidedLater';
import { beyondPrinted, layoutFacts, lockRoomLine, styleFacts, type FactRow } from './layoutFacts';
import { spreadWarning, withSpacing } from './spacing';
import type { PlaceState, Use } from './store';
import { kindOf, layoutName } from './layoutPick';

// Kept in app/layoutPick.ts, which the first load reads; here for the comparison's own users.
export { kindOf, layoutName, pickedSuggestion, SLOTS_KIND, volumeBehind } from './layoutPick';

/** A drawn layout of the comparison: build.preview's mesh, the volume its connectors add (mm³), the Spacing drawn at. */
export interface ComparePreview {
  mesh: TriMesh;
  addedMm3: number;
  spacing: number;
}

/**
 * The wide-spacing warning (owner decision 19) of `placement` built at Spacing `pct` and narrowing `margin`, in words;
 * null for none. layoutFacts shows it as the "Fits your part?" row's small print, in the comparison and the summary.
 */
export function spreadOf(placement: Placement, pct: number, margin = 0): string | null {
  const w = spreadWarning(withSpacing(placement, pct), margin);
  return w ? spreadWarningText(w) : null;
}

export interface CompareColumn {
  /** Stable within a result: the suggestion's id, or `style:<id>` for a style with no layout. */
  id: string;
  /** The suggestion's index in the engine's list; null for a style with no layout. */
  index: number | null;
  /** The layout kind (`kindOf`): the style id, or `slots`. */
  kind: string;
  name: string;
  /** The five rows, from layoutFacts or styleFacts. */
  rows: FactRow[];
  /** Why it is not built; null when it fits. */
  unfit: string | null;
  /** The Suggested mark's reason; null without the mark. At most one column has it. */
  suggested: string | null;
  /** The room for a lock plug above each top hook, as a line (`lockRoomLine`); null when the top hooks leave none. */
  lockLine: string | null;
  /** The narrow-top line; null when it does not apply. */
  note: string | null;
  /** The codes of the engine's warnings for this layout; `warningWords` gives their words. */
  warnings: string[];
  /** The layout's hooks or tabs are further apart than was printed (`beyondPrinted`): its Beta tag. False when not built. */
  beta: boolean;
}

export interface Comparison {
  /** The board's connectors are slots: one column. */
  slots: boolean;
  /** The table's columns: those that fit, then (when more than one fits) the greyed ones. */
  columns: CompareColumn[];
  /** Exactly one layout fits: the styles not built, listed under the single column. */
  others: CompareColumn[];
}

/** Said by the "Swings or tips?" row already ("Swings: one hook"). */
const IN_THE_ROWS: readonly string[] = ['single-pivot'];

/**
 * A layout's warnings in plain words: every code the search gave that has words in `words` (strings.ts's
 * WARNING_TEXT), but those in `elsewhere` (NOT_ON_CARDS: said once at Print) and the one its rows already say. The
 * tables are passed in, so this module stays free of strings.ts and loads outside the app's build.
 */
export function warningWords(codes: readonly string[], words: Readonly<Record<string, string>>, elsewhere: readonly string[]): string[] {
  return codes
    .filter((code) => !elsewhere.includes(code) && !IN_THE_ROWS.includes(code))
    .map((code) => words[code])
    .filter((t): t is string => t !== undefined);
}

/** One hook in the top row and two in a lower row (the triangle), read from the items, never from a pattern id. */
export function narrowTop(placement: Placement): boolean {
  const system = systemOf(placement.systemId);
  if (!system || system.lattice.kind !== 'points' || placement.attach === 'backer') return false;
  const L = system.lattice;
  const rows = new Map<number, number>();
  for (const it of placement.items) {
    if (it.role !== 'primary') continue;
    const z = Math.round(siteAt(L, placement.t, it.site)[1] * 1000);
    rows.set(z, (rows.get(z) ?? 0) + 1);
  }
  if (rows.size < 2) return false;
  const top = Math.max(...rows.keys());
  return rows.get(top) === 1 && [...rows].some(([z, n]) => z < top && n === 2);
}

/**
 * The comparison of `result`. `volumeOf`: the connectors' volume of a suggestion by id, undefined until its preview
 * has arrived (the filament cell then reads the facts module's unknown). `spacing`: Fit's Spacing, percent, which the
 * layouts are drawn and would be built with.
 */
export function comparison(result: SuggestResult, systemId: string, use: Use | null, volumeOf: (id: string) => number | undefined, spacing = 0): Comparison {
  const system = systemOf(systemId);
  const def = system && connectorOf(system, result.connectorId);
  const slots = result.attach === 'backer';
  const styles = def?.styles ?? [];
  const fitting = (slots ? result.suggestions.slice(0, 1) : result.suggestions).map((s, index): CompareColumn => {
    const kind = kindOf(s);
    return {
      id: s.id,
      index,
      kind,
      name: layoutName(result, systemId, s),
      rows: layoutFacts({ placement: s.placement, addedMm3: volumeOf(s.id) ?? null, spread: spreadOf(s.placement, spacing) }),
      unfit: null,
      // The mark follows the hooks card's reason (`autoReason`): none where the reason would not hold.
      suggested: slots ? null : autoReason(s, use),
      lockLine: s.lockFree === undefined ? null : lockRoomLine(s.lockFree),
      note: narrowTop(s.placement) ? NARROW_TOP : null,
      warnings: s.warnings.map((w) => w.code),
      beta: beyondPrinted(s.placement),
    };
  });
  // The suggested column first; the rest keep the engine's order.
  const first = fitting.findIndex((c) => c.suggested !== null);
  const ordered = first > 0 ? [fitting[first] as CompareColumn, ...fitting.filter((_, i) => i !== first)] : fitting;
  // A second layout of the suggested style (none today) keeps the mark off: one mark at most.
  ordered.forEach((c, i) => {
    if (i > 0) c.suggested = null;
  });
  const built = new Set(result.suggestions.map((s) => s.style));
  const greyed =
    slots || !def
      ? []
      : styles
          .filter((st) => !built.has(st.id))
          .map(
            (st): CompareColumn => ({
              id: `style:${st.id}`,
              index: null,
              kind: st.id,
              name: LAYOUT_NAME[st.id] ?? st.label,
              rows: styleFacts(def, st.id, UNFIT_REASON),
              unfit: UNFIT_REASON,
              suggested: null,
              lockLine: null,
              note: null,
              warnings: [],
              beta: false,
            }),
          );
  const single = ordered.length === 1;
  return { slots, columns: single ? ordered : [...ordered, ...greyed], others: single ? greyed : [] };
}

/**
 * The picked layout's five rows (the summary after a pick): the build's added volume once it has answered, and the
 * wide-spacing warning for the layout as built (the build's Spacing; before it answers, Spacing as set), at the set hook
 * width whether or not the build is narrowed (the lead's default under decision 85).
 */
export function pickedFacts(place: PlaceState, s: Suggestion, preview: ComparePreview | undefined, spacing = 0): FactRow[] {
  const built = place.build?.ok === true ? place.build.summary : null;
  const spread = spreadOf(s.placement, built ? (built.spread?.pct ?? 0) : spacing);
  return layoutFacts({ placement: s.placement, addedMm3: (built && addedVolume(built)) ?? preview?.addedMm3 ?? null, spread });
}
