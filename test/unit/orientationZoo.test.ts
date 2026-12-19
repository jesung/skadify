// The orientation zoo (DESIGN §6.6, §11.2): what analyze.back and analyze.up give for each part in each file pose,
// against the side and the up a person would choose. One letter per pose, in POSES' order (as modelled, on its back
// both ways, upside-down, on its side, one seeded rigid motion):
//   R  the first row is suggested and right        r  suggested, the mirror reading of a two-leg part
//   X  suggested and wrong                         ?  nothing suggested, a right reading among the first two rows
//   !  nothing suggested, and none among the first two rows
// Since owner decision 40 the first row is always suggested ("if we're wrong, that's an extra click"), so `?` and `!`
// no longer occur: each former ask reads R, r or X by its first row.
// A retune that moves a case fails here and has to edit the table.
import { describe, expect, it } from 'vitest';
import { suggestedSide } from '../../src/app/side';
import type { BackCandidate, Vec3 } from '../../src/geom/types';
import type { OpContext } from '../../src/rpc/server';
import { createSession } from '../../src/workers/session';
import { binaryStl } from '../fixtures/gen';
import { holdOutParts, outcomeOf, posed, POSES, zooParts, type ZooPart } from '../fixtures/zoo';

const ctx = (): OpContext => ({ progress: () => {}, yield: async () => {}, check: () => {} });

/** Whether the first row is a suggestion: Side's own rule (the seat's answer for a part with an opening, §6.6). */
const suggests = (rows: readonly BackCandidate[]): boolean => suggestedSide(rows) >= 0;

/** A part's six letters, through a session as a dropped binary STL. */
async function lettersOf(part: ZooPart): Promise<string> {
  let out = '';
  for (const pose of POSES) {
    const session = createSession();
    await session.load({ file: binaryStl(posed(part.mesh, pose.R, pose.t)).slice().buffer, name: 'zoo.stl' }, ctx());
    const { candidates } = await session.back({}, ctx());
    const rows: { n: Vec3; u: Vec3 }[] = [];
    for (const { plane } of candidates.slice(0, 2)) rows.push({ n: plane.n, u: (await session.up({ plane }, ctx())).candidates[0]?.u ?? [0, 0, 0] });
    out += outcomeOf(part, pose.R, suggests(candidates), rows);
  }
  return out;
}

const count = (table: Record<string, string>, letters: string): number => [...Object.values(table).join('')].filter((c) => letters.includes(c)).length;

/**
 * In-sample: the constants of §6.6 were set on these 19 parts. S_back alone, with Side's largest-area rule, gave 33
 * right and 68 wrong of the 114.
 */
const ZOO: Record<string, string> = {
  tray200x150x30: 'RRRRRR',
  tray300x200x20: 'RRRRRR',
  tray100x100x15: 'RRRRRR',
  // Standing on a wall in the file a narrow tray, a deep bin and a cup are each a deep box lying down: the cubby rule's
  // first reading, opening up, is suggested and right.
  tray120x40x25: 'RRRRRR',
  deepBin60x60x80: 'RRRRRR',
  sampleBin: 'RRRRRR',
  binOnPlate: 'RRRRRR',
  cupR35h90: 'RRRRRR',
  // §6.6's known limit: printed on its back the cubby's opening is the file's +Z, the same solid as a bin; and in every
  // pose the bin reading (a wall, opening up) is the first row, so it is suggested and wrong (owner decision 40).
  cubbyOpenFront: 'XXXXXX',
  Lbracket: 'rrXrXr',
  shelfLip: 'RRRRRR',
  // No opening: the up is the file's.
  pegPlate: 'RRXXXX',
  toolHolder: 'RRRRXX',
  phoneWedge: 'RRXXXX',
  solidBox80x50x30: 'RRRRRR',
  // In the seeded pose its two large faces differ by float noise: still suggested, with the file's up, 12° off its axis.
  slab100x20x60: 'RRRRRX',
  trayDivider200x150x30: 'RRRRRR',
  scoopBin: 'RRRRRR',
  gussetShelf: 'Rrrrrr',
};

/**
 * Held out: no constant was set on these. Recorded as they came; a change here is a change in behaviour, not a target.
 * The magazine file and the hand-slot tray are variants of shapes seen while prototyping (test/fixtures/zoo.ts): weaker
 * evidence than the samples and the pen cup.
 */
const HOLD_OUT: Record<string, string> = {
  'sample:planter': 'RRRRRR',
  // Its cradle is a channel, so only a side of fit 2 or more is a wall: the back, the one row. Three directions see out
  // within OPEN_TIE, 7° off +Z and the two diagonals over the prongs; out of its modelled pose a diagonal sorts first,
  // and that first row, with an up 45° off, is suggested and wrong.
  'sample:headphone-hanger': 'RXXXXX',
  'sample:tray': 'RRRRRR',
  // A 10 mm wall has a flat rim: the base and the rim are the first two rows of a dish whose walls take no connector,
  // and the first is suggested and wrong.
  penCupThick: 'XXXXXX',
  magazineFile: 'RRRRRR',
  trayHandle: 'RRRRRR',
};

describe('the orientation zoo (§6.6): 19 parts × 6 file poses, in-sample', async () => {
  const parts = await zooParts();
  const got = new Map<string, Promise<string>>(parts.map((p) => [p.name, lettersOf(p)]));

  it('names the parts of the table', () => {
    expect(parts.map((p) => p.name)).toEqual(Object.keys(ZOO));
    expect(POSES.map((p) => p.name)).toEqual(['natural', 'onBack(up+Y)', 'onBack(up-Y)', 'upsideDown', 'onSide(up+X)', 'arbitrary']);
  });

  it.each(Object.entries(ZOO))('%s: %s', async (name, letters) => {
    expect(await got.get(name)).toBe(letters);
  });

  it('totals: 95 right, 19 wrong, no asks; as modelled 18 of 19 right and the cubby wrong', () => {
    // Before owner decision 40: 80 right, 14 wrong, 20 asks. Of the 20 asks, 15 are now right and 5 wrong.
    expect([count(ZOO, 'Rr'), count(ZOO, 'X'), count(ZOO, '?!')]).toEqual([95, 19, 0]);
    const asModelled = Object.fromEntries(Object.entries(ZOO).map(([k, v]) => [k, v.charAt(0)]));
    expect([count(asModelled, 'Rr'), count(asModelled, 'X')]).toEqual([18, 1]);
    // The wrong suggestions on a part with an opening: the cubby's six.
    expect(count({ cubbyOpenFront: ZOO.cubbyOpenFront ?? '' }, 'X')).toBe(6);
    expect(count(ZOO, 'X') - 6).toBe(count(Object.fromEntries(['Lbracket', 'pegPlate', 'toolHolder', 'phoneWedge', 'slab100x20x60'].map((k) => [k, ZOO[k] ?? ''])), 'X'));
  });
});

describe('the orientation zoo (§6.6): the hold-out set, 6 parts × 6 file poses', async () => {
  const parts = await holdOutParts();
  const got = new Map<string, Promise<string>>(parts.map((p) => [p.name, lettersOf(p)]));

  it.each(Object.entries(HOLD_OUT))('%s: %s', async (name, letters) => {
    expect(parts.map((p) => p.name)).toContain(name);
    expect(await got.get(name)).toBe(letters);
  });

  it('totals: 25 right, 11 wrong, no asks (before owner decision 40: 11 asks, none with a right reading in the first two rows)', () => {
    expect(parts).toHaveLength(Object.keys(HOLD_OUT).length);
    expect([count(HOLD_OUT, 'Rr'), count(HOLD_OUT, 'X'), count(HOLD_OUT, '?!')]).toEqual([25, 11, 0]);
  });
});
