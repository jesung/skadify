// Both finds of §8.1 from one pass over a part (DESIGN §8.1): the wall its own Skadis-style connectors stand on and
// the wall its own Multiconnect slots are cut into, each or neither. The mesh's `triData` and the included triangles'
// `wallLevels` are built once and read by both; nothing is kept after the answer but what the session's cache of fits
// takes (§8.3: the levels, the basis and the fits of the walls found). Pure and paced, no manifold-3d and nothing of
// src/build, so it may run unasked on a part of any size and stop softly at any pace point (§4.4).
import type { Pace } from '../geom/pace';
import { triData } from '../geom/triData';
import type { TriMesh } from '../geom/types';
import type { FoundExisting } from '../rpc/protocol';
import type { Points } from '../systems/lattice';
import { counting, detectMounts, SCAN_SHARE, visited } from './detectMount';
import { detectRecesses, type CutBasis, type SlotTemplate } from './recess';
import { cacheFor, wallLevels, type SurfaceCache } from './surface';

type Soup = Pick<TriMesh, 'positions' | 'indices' | 'bodyOfTri'>;

/**
 * How far the two finds are, as the shares of their time: what both read (`triData` and `wallLevels`), the recess
 * find given it (its own passes), and the scan for what stands out given it (its own passes and the fit of its wall).
 * The weights are a timing in Node of `bigWithPegs(1_000_000)`, found on four pegs, the median of five runs, taken
 * twice: 252 and 217 ms, 133 and 200, 624 and 827. The median of each run's own shares of the three together is
 * 0.23, 0.14, 0.62 and 0.20, 0.16, 0.64 (the shares of the median times are 0.25, 0.13, 0.62 and 0.17, 0.16, 0.66).
 * On `big(1_000_000)`, with no find, the scan ends after its passes: 236, 167 and 277 ms.
 */
export const EXISTING_SHARE = { basis: 0.19, recess: 0.17, mounts: 0.64 } as const;

/**
 * `detectRecesses`' answer and `detectMounts`' for the included triangles `tris`, in that order, from one `triData`
 * and one `wallLevels`. An error of either find fails the call. `cut`, when given, is `detectRecesses`' `opts.cut`: the
 * model's volume and bodies, with which the recess find also answers its `standsOn`.
 *
 * `progress`, when given, is told how far the call is at its pace points, by EXISTING_SHARE: a fraction in [0, 1) that
 * starts at 0 and never goes back. The basis by the triangles visited; the recess find by its three passes (it says
 * nothing while slots are tried and its wall is fitted, and while the surface behind is looked for); the scan by its
 * own fraction, from where that starts when the basis is given. It jumps forward where a find ends early. The answer
 * is the same with and without.
 */
export async function detectExisting(mesh: Soup, tris: Uint32Array, lattice: Points, template: SlotTemplate, pace: Pace, progress?: (frac: number) => void, cut?: CutBasis, fits?: SurfaceCache): Promise<FoundExisting> {
  const [all, own] = [mesh.indices.length / 3, tris.length];
  const shared = (before: number, length: number, passes = 1): Pace =>
    progress ? counting(pace, (calls) => progress((EXISTING_SHARE.basis * (before + visited(calls, length, passes))) / (all + 2 * own))) : pace;
  const N = await triData(mesh, shared(0, all));
  const basis = { N, levels: await wallLevels(mesh, tris, N, shared(all, own, 2)), fits };
  // The card's list reads the same levels (§8.3): kept for it, so the list does not level the part again.
  if (fits) cacheFor(fits, mesh, tris).levels ??= { levels: basis.levels.levels.map((level) => ({ ...level, normal: [level.normal[0], level.normal[1], level.normal[2]] })), total: basis.levels.total };
  const recess = await detectRecesses(mesh, tris, template, pace, { progress: progress && ((g) => progress(EXISTING_SHARE.basis + EXISTING_SHARE.recess * g)), basis, cut });
  // Where the scan's fraction starts when it builds no basis: its passes' share of the triangles the basis visited.
  const f0 = (SCAN_SHARE.passes * (all + 2 * own)) / (all + 4 * own);
  const mount = await detectMounts(mesh, tris, lattice, pace, progress && ((f) => progress(EXISTING_SHARE.basis + EXISTING_SHARE.recess + (EXISTING_SHARE.mounts * (f - f0)) / (1 - f0))), basis);
  return { mount, recess };
}
