// The guided flow's logic that only the later steps' cards read (ui/GuidedLater.tsx): in the `steps` chunk.
import { USE_SUGGESTS } from './copy/hooks';
import type { Use } from './store';
import { siteAt } from '../systems/lattice';
import { systemOf } from '../systems/registry';
import type { Suggestion } from '../systems/types';
import type { MountContext } from '../geom/types';
import type { BuildSummary } from '../build/apply';

/**
 * Why the picked layout is the one for the Use answer; null when it is not the suggested one, or when the reason names a
 * lock plug (`plug`) and the layout leaves no room for one (GF14).
 */
export function autoReason(s: Suggestion, use: Use | null): string | null {
  const wanted = use ? USE_SUGGESTS[use] : undefined;
  return wanted && s.style === wanted.style && (!wanted.plug || s.lockFree !== undefined) ? wanted.reason : null;
}

/** A layout as a small picture: the part's side against the board and where its hooks and feet go, in W's x and z. */
export interface LayoutThumb {
  rect: { x0: number; z0: number; x1: number; z1: number };
  marks: { x: number; z: number; foot: boolean }[];
}
export function layoutThumb(s: Suggestion, mount: MountContext): LayoutThumb | null {
  const system = systemOf(s.placement.systemId);
  if (!system || system.lattice.kind !== 'points') return null;
  const L = system.lattice;
  const marks = s.placement.items.map((it) => {
    const [x, z] = siteAt(L, s.placement.t, it.site);
    return { x, z, foot: it.role !== 'primary' };
  });
  return { rect: mount.contactRect, marks };
}

/**
 * The hooks' width while the shown build has them narrower than set, mm: as built (`width − widthMargin`) and as set;
 * null where they are built as set. The build's own numbers, whatever asked for the narrowing ("printed sideways with
 * supports", owner, 2027-01-01): the download card's line and the Fit drawer's read this.
 */
export function narrowedWidth(summary: { widthMargin: number; orientation: Pick<BuildSummary['orientation'], 'width'> }): { built: number; set: number } | null {
  const { width } = summary.orientation;
  return summary.widthMargin > 0 && width !== null ? { built: width - summary.widthMargin, set: width } : null;
}
