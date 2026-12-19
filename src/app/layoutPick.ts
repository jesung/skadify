// What the flow and the controller read of a layout pick, apart from the comparison (compare.ts) so that the comparison
// loads with the later steps (DESIGN §3.4): the kind of a layout, the picked one, its plain name, and the connectors'
// volume of a drawn layout. Pure: safe on the main thread and in tests.
import type { Frame, TriMesh } from '../geom/types';
import { connectorOf, systemOf } from '../systems/registry';
import type { SuggestResult, Suggestion } from '../systems/types';
import { LAYOUT_NAME, SLOTS_NAME } from './copy/hooks';
import type { AppState } from './store';

/** The one kind of a slot board's layouts: its comparison is a single column, whichever layout the engine puts first. */
export const SLOTS_KIND = 'slots';

/**
 * The layout kind of a suggestion: its style; `slots` on a slot board; its structural key where a connector has neither.
 * A kind outlives a change of board (change 9 keeps the layout kind): Multiboard's pick stands on openGrid.
 */
export const kindOf = (s: Suggestion): string => s.style ?? (s.placement.attach === 'backer' ? SLOTS_KIND : s.key);

/** The suggestion the user picked: the engine's chosen one, while it is of the picked kind and nothing is compared. */
export function pickedSuggestion(s: Pick<AppState, 'place' | 'layoutKind' | 'comparePreview'>): Suggestion | null {
  const chosen = s.place?.result.suggestions[s.place.selected];
  return chosen && s.layoutKind !== null && s.comparePreview === null && kindOf(chosen) === s.layoutKind ? chosen : null;
}

/**
 * The plain name of suggestion `s` of `result`: a slot board's one column; a style's name, or the registry's label for
 * a style without one here; the engine's own label where the connector has no styles.
 */
export function layoutName(result: SuggestResult, systemId: string, s: Suggestion): string {
  if (result.attach === 'backer') return SLOTS_NAME;
  if (s.style === undefined) return s.label;
  const system = systemOf(systemId);
  const def = system && connectorOf(system, result.connectorId);
  return LAYOUT_NAME[s.style] ?? def?.styles?.find((st) => st.id === s.style)?.label ?? s.label;
}

/**
 * The volume (mm³) of `mesh`'s part behind the back plane (y_W ≥ 0): build/preview's connectorVolume for pieces that
 * do not overlap, without the engine. The mesh is closed pieces in M; each triangle is moved to W, clipped to y ≥ 0 and
 * summed as a signed tetrahedron from W's origin, which lies in the plane, so the cut's caps add nothing.
 */
export function volumeBehind(mesh: TriMesh, frame: Pick<Frame, 'T_WM'>): number {
  const { positions, indices } = mesh;
  const m = frame.T_WM as ArrayLike<number> as number[];
  type P = [number, number, number];
  /** Corner `k` of the triangle at `t`, in W. */
  const at = (t: number, k: number): P => {
    const v = 3 * (indices[t + (k % 3)] as number);
    const [x, y, z] = [positions[v] as number, positions[v + 1] as number, positions[v + 2] as number];
    return [0, 1, 2].map((r) => (m[r] as number) * x + (m[r + 4] as number) * y + (m[r + 8] as number) * z + (m[r + 12] as number)) as P;
  };
  const six = (a: P, b: P, c: P): number => a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  let sum = 0;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    // Sutherland–Hodgman against y ≥ 0.
    const poly: P[] = [];
    for (let k = 0; k < 3; k++) {
      const a = at(t, k);
      const b = at(t, k + 1);
      if (a[1] >= 0) poly.push(a);
      if (a[1] >= 0 !== b[1] >= 0) {
        const f = a[1] / (a[1] - b[1]);
        poly.push([a[0] + f * (b[0] - a[0]), 0, a[2] + f * (b[2] - a[2])]);
      }
    }
    for (let k = 1; k + 1 < poly.length; k++) sum += six(poly[0] as P, poly[k] as P, poly[k + 1] as P);
  }
  return Math.abs(sum) / 6;
}
