// What a download's object names say skadify changed in the part itself (owner decision 20; DESIGN §8.3, §10.2). Pure:
// the worker names the file's objects, main may word the same change.
import { SPACING_SUFFIX } from '../systems/spacing';

/** What the name of a body gains in a 3MF once its old connectors were cut off; an STL has no names. */
export const REMOVED_SUFFIX = ' · old connectors removed';

/**
 * The 3MF's object names after a removal (§8.3): each part whose index is in `bodies` (ModelData.removed) ends with
 * REMOVED_SUFFIX, ahead of a Spacing suffix it already carries (namedForSpacing then replaces that one). A name that
 * has the suffix (a file skadify cut before, loaded back and cut again) keeps one; an empty name becomes `Body k`.
 * The other parts are returned as they are.
 */
export function namedForRemoval<T extends { name: string }>(parts: readonly T[], bodies: readonly number[]): T[] {
  return parts.map((p, k) => {
    if (!bodies.includes(k)) return p;
    const spacing = SPACING_SUFFIX.exec(p.name)?.[0] ?? '';
    const base = p.name.slice(0, p.name.length - spacing.length);
    if (base.endsWith(REMOVED_SUFFIX)) return p;
    return { ...p, name: `${base.trim() || `Body ${k + 1}`}${REMOVED_SUFFIX}${spacing}` };
  });
}
