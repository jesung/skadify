// export/changes (DESIGN §8.3, §10.2; owner decision 20): what a 3MF object's name says about a body whose old
// connectors were cut off, once, ahead of the Spacing suffix.
import { describe, expect, it } from 'vitest';
import { namedForRemoval, REMOVED_SUFFIX } from '../../src/export/changes';
import { namedForSpacing } from '../../src/systems/spacing';

const p = (name: string) => ({ name, mesh: null });

describe('export/changes: namedForRemoval', () => {
  it('names the cut bodies only, by their index', () => {
    expect(REMOVED_SUFFIX).toBe(' · old connectors removed');
    const parts = [p('Slab'), p('Box'), p('Lid')];
    const named = namedForRemoval(parts, [0, 2]);
    expect(named.map((x) => x.name)).toEqual(['Slab · old connectors removed', 'Box', 'Lid · old connectors removed']);
    // A body that was not cut is the same object; the input is not changed.
    expect(named[1]).toBe(parts[1]);
    expect(parts.map((x) => x.name)).toEqual(['Slab', 'Box', 'Lid']);
    expect(named[0]).toEqual({ name: 'Slab · old connectors removed', mesh: null });
    // No removal: every part as it was.
    namedForRemoval(parts, []).forEach((x, k) => expect(x).toBe(parts[k]));
  });

  it('a name that already has the suffix keeps one', () => {
    const once = namedForRemoval([p('Slab')], [0]);
    expect(namedForRemoval(once, [0])[0]).toBe(once[0]);
    expect(namedForRemoval([p('Slab · old connectors removed')], [0]).map((x) => x.name)).toEqual(['Slab · old connectors removed']);
  });

  it('goes ahead of the Spacing suffix, which stays last', () => {
    // A file skadify spread before, loaded back: the removal is named before the old Spacing, which the build then replaces.
    expect(namedForRemoval([p('Slab · Spacing +0.3%')], [0]).map((x) => x.name)).toEqual(['Slab · old connectors removed · Spacing +0.3%']);
    expect(namedForRemoval([p('Slab · old connectors removed · Spacing −0.5%')], [0]).map((x) => x.name)).toEqual(['Slab · old connectors removed · Spacing −0.5%']);
    const spread = (name: string, suffix: string): string[] => namedForSpacing(namedForRemoval([p(name)], [0]), suffix).map((x) => x.name);
    expect(spread('Slab', ' · Spacing +1.5%')).toEqual(['Slab · old connectors removed · Spacing +1.5%']);
    expect(spread('Slab · Spacing +0.3%', ' · Spacing +1.5%')).toEqual(['Slab · old connectors removed · Spacing +1.5%']);
    expect(spread('Slab · old connectors removed · Spacing +0.3%', '')).toEqual(['Slab · old connectors removed']);
  });

  it('a body with no name is named by its place', () => {
    expect(namedForRemoval([p('A'), p('')], [1]).map((x) => x.name)).toEqual(['A', 'Body 2 · old connectors removed']);
    expect(namedForRemoval([p(' · Spacing +0.3%')], [0]).map((x) => x.name)).toEqual(['Body 1 · old connectors removed · Spacing +0.3%']);
  });
});
