// Print-orientation advice (DESIGN §6.12): how well a connector prints with the part as the file stands, what to
// recommend, and what export orientation 'auto' resolves to. Branches on the connector's print rule and profile
// normal, never on its id.
import type { Orientation } from '../export/orient';
import { BACK_UPRIGHT, BED_DEG, BELOW_BODY, HANGS, PRINTABLE, WIDTH_FACE_VERTICAL } from '../geom/tolerances';
import type { Frame } from '../geom/types';
import type { ConnectorDef, Role } from '../systems/types';

export type Recommended = 'on-side' | 'as-hung';

/**
 * Printed as it stands (upright, the rated case: owner decision 21), the layer line at risk is the lip root behind
 * the board, not the neck (docs/research/hook-strength-upright-2026-12-17.md §2). Only the Skadis hook is
 * `profile-flat` today; a later profile-flat connector brings its own reason. The app's copy reuses this
 * (`app/copy/printadvice.ts`): build may not import app.
 */
export const ON_SIDE_REASON = 'Print it on its side: printed as it stands, a layer line crosses the hook where its lip meets the neck, behind the board.';

const REASON: Record<Recommended, string> = {
  'on-side': ON_SIDE_REASON,
  'as-hung': 'Print it as it hangs: the plugs bend within their layers.',
};
export const BELOW_REASON = 'The hooks reach below the part, so it would print standing on their tips.';

/** The W axis normal to the connector's profile plane, in M: T_MW's column for x or z. */
function profileAxisM(def: ConnectorDef, frame: Frame): [number, number, number] {
  const c = def.profileNormal === 'z' ? 2 : 0;
  const m = frame.T_MW;
  return [m[4 * c] ?? 0, m[4 * c + 1] ?? 0, m[4 * c + 2] ?? 0];
}

/** 0..1: 1 when the profile plane lies parallel to the bed as the file stands. */
export function printability(def: ConnectorDef, frame: Frame): number {
  if (def.printRule === 'any') return 1;
  return Math.min(1, Math.abs(profileAxisM(def, frame)[2]));
}

/** null when the part prints well as it stands; otherwise the orientation to print in, with the reason. */
export function recommendOrientation(def: ConnectorDef, frame: Frame): { option: Recommended; reason: string } | null {
  if (printability(def, frame) >= PRINTABLE) return null;
  const option: Recommended = def.profileNormal === 'z' ? 'as-hung' : 'on-side';
  return { option, reason: REASON[option] };
}

/**
 * What 'auto' resolves to (§5, §6.12; owner, 2026-12-16, "Print as in the file"): the file's own orientation, unless
 * the fused solids reach more than BELOW_BODY below the part (`belowBy`, measured by applyBuild), so the slicer would
 * drop the part onto the connector tips: then on-side, `why: 'below'`. The print advice never turns the part: a
 * print-in-place part cannot be turned. The fused clip's as-hung is L5b's.
 */
export function defaultOrientation(belowBy: number): { option: 'original' | 'on-side'; reason: string | null; why: 'below' | null } {
  return belowBy > BELOW_BODY ? { option: 'on-side', reason: BELOW_REASON, why: 'below' } : { option: 'original', reason: null, why: null };
}

/**
 * How the connectors print in an orientation (P2, owner, 2026-12-16: "Just leave it as supports for now"). Every fused
 * piece stands out of the part's back, so it needs supports under it whichever way it prints, unless it rests on the
 * bed. `flat`: the profile plane lies flat (the strong way), supports under each piece; `hung`: the part prints as it
 * hangs, supports under the lips and the secondaries; `standing`: the profile plane stands some other way (tilted,
 * upside down). The `-plate` forms: supports from the build plate alone reach every piece. null for `printRule: 'any'`.
 */
export type Supports = 'flat' | 'flat-plate' | 'hung' | 'hung-plate' | 'standing';

/** Up on the bed in W for orientation `o` (§5): the file's +Z_M, W's +Z as hung, or ∓X_W on its side. */
function upW(frame: Frame, o: Orientation): [number, number, number] {
  if (o === 'as-hung') return [0, 0, 1];
  if (o === 'on-side') return [1, 0, 0];
  const m = frame.T_MW;
  return [m[2] ?? 0, m[6] ?? 0, m[10] ?? 0];
}

/**
 * Whether supports from the bed alone would reach every piece, per up axis (`applyBuild`): nothing of the model lies
 * more than BEHIND_BACK behind the back plane, and `layoutClear` along that axis.
 */
export interface Clear {
  /** Up along Z_W (the part as it hangs). */
  z: boolean;
  /** Up along ±X_W (the part on its side). */
  x: boolean;
}

/**
 * The supports the connectors need printed in `o`. With the back plane vertical (up leaning at most BACK_UPRIGHT
 * toward it) a line down from any point behind the back plane (y_W > 0) stays behind it, where the part has none of
 * its material (`clear` checks that), so only another piece can stand between the bed and a piece; the search keeps
 * every connector above the bed (P1).
 */
export function supportsIn(def: ConnectorDef, frame: Frame, o: Orientation, clear: Clear): Supports | null {
  if (def.printRule === 'any') return null;
  const u = upW(frame, o);
  const upright = u[1] <= BACK_UPRIGHT;
  if (Math.abs(def.profileNormal === 'z' ? u[2] : u[0]) >= PRINTABLE) {
    return def.profileNormal !== 'z' && Math.abs(u[0]) >= HANGS && upright && clear.x ? 'flat-plate' : 'flat';
  }
  if (u[2] < HANGS) return 'standing';
  return upright && clear.z ? 'hung-plate' : 'hung';
}

/**
 * Whether supports can widen the connectors printed in `o` (§6.12; owner, 2026-12-16, "warn … and suggest to
 * decrease"): their width faces (normal to the profile-normal axis) do not stand upright within 1°, so a support
 * touches one: on its side, a file that lies on its side, a tilt past 1° (deliberately on the safe side). false when
 * they stand (as hung, an upright file, upside down) and for `printRule: 'any'`.
 */
export function supportsWiden(def: ConnectorDef, frame: Frame, o: Orientation): boolean {
  if (def.printRule === 'any') return false;
  const u = upW(frame, o);
  return Math.abs(def.profileNormal === 'z' ? u[2] : u[0]) > WIDTH_FACE_VERTICAL;
}

/** A piece of a layout in W: its role and the x and z its material spans. */
export interface LaidPiece {
  role: Role;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/**
 * True when no piece stands over another along the up axis `axis`, except, as hung ('z'), a primary over a
 * secondary: the Skadis tab ends inside the board's thickness and the hook's lip starts behind it (G > boardT − 0.5;
 * printOrient.test), so a line down from the lip misses the tab, and the hook's neck over it is a bridge. A layout
 * with one row of primaries over secondaries is clear as hung; one with a hook over a hook in its column (Balanced,
 * All rows, §6.8 step 3) is not: the upper lip's supports would stand on the lower hook. A diagonal lower row (20 mm
 * across) is clear. On its side ('x'), pieces in one row stand over each other.
 */
export function layoutClear(pieces: readonly LaidPiece[], axis: 'x' | 'z'): boolean {
  for (const a of pieces) {
    for (const b of pieces) {
      if (a === b) continue;
      if (axis === 'x') {
        if (a.z0 < b.z1 && b.z0 < a.z1) return false;
        continue;
      }
      if (a.x1 <= b.x0 || b.x1 <= a.x0 || a.z0 < b.z0) continue;
      // a over b, or level with it.
      if (a.z0 === b.z0 || a.role !== 'primary' || b.role !== 'secondary') return false;
    }
  }
  return true;
}

/**
 * How a backer plate (§7.3) prints in `o` (finding of the plan check, 2026-12-16; release review, 2026-12-16):
 * `under` — the bed-face back's file, whose plate covers the back, prints standing on it as it stood on the bed;
 * `standing` — up within 1° of Z_W, the upright plate's 45° lower edge needs no supports; `on-front` — the back faces
 * up (+Y_W within BED_DEG of up), so the plate lies flat on top of the part, its slots open upward, and its chamfer
 * and 45° dovetail walls are self-supporting; `supports` — any other way (on its side, upside down, tilted), some of
 * its edges overhang and need supports. The bed-face plate has no chamfer (it is the contact, flush with the back),
 * so turned off the bed it is always `supports`.
 */
export type PlateSupports = 'under' | 'standing' | 'on-front' | 'supports';

// The same 5° as a bed-face back (BED_DEG), not `standing`'s 1°: lying on its front the plate's 45° walls are at
// worst 50° from the bed, still self-supporting, whereas 1° is what keeps the upright plate's width faces upright.
const FACE_UP = Math.cos((BED_DEG * Math.PI) / 180);

export function plateSupports(frame: Frame, o: Orientation, bedFace: boolean): PlateSupports {
  if (bedFace) return o === 'original' ? 'under' : 'supports';
  const u = upW(frame, o);
  if (u[2] >= HANGS) return 'standing';
  return u[1] >= FACE_UP ? 'on-front' : 'supports';
}
