// The test-piece subset (DESIGN §7.7, owner decision 33): a user's Skadis download holds A to C only; the marks live in
// a data-only module that coupon.ts re-exports.
import { beforeAll, describe, expect, it } from 'vitest';
import * as coupon from '../../src/build/coupon';
import * as letters from '../../src/build/couponLetters';
import { liveHandles, manifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import type { ManifoldApi } from '../../src/systems/types';

let m: ManifoldApi;
beforeAll(async () => {
  m = await manifold();
});

const SKADIS: coupon.CouponRequest = { systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, fitXy: 0 };
const SLOT: coupon.CouponRequest = { systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'backer', params: {}, fitXy: 0 };

describe('couponLetters', () => {
  it('is what coupon.ts exports, and the user set is A to C', () => {
    expect(coupon.COUPON_LETTERS).toBe(letters.COUPON_LETTERS);
    expect(coupon.markLabel).toBe(letters.markLabel);
    expect(coupon.USER_SKADIS_PIECES).toBe(letters.USER_SKADIS_PIECES);
    expect(letters.USER_SKADIS_PIECES).toEqual(['A', 'B', 'C']);
    expect(letters.USER_SKADIS_PIECES).toEqual(letters.COUPON_LETTERS.skadisFit.map((k) => k.letter));
  });
});

describe('CouponRequest.pieces', () => {
  it('A to C: the full set’s first three parts, byte for byte, and nothing else', async () => {
    const all = await coupon.couponParts(m, SKADIS, NO_PACE);
    expect(all).toHaveLength(8);
    const user = await coupon.couponParts(m, { ...SKADIS, pieces: letters.USER_SKADIS_PIECES }, NO_PACE);
    expect(user.map((p) => p.name)).toEqual(all.slice(0, 3).map((p) => p.name));
    for (const [k, part] of user.entries()) {
      expect(part.mesh.positions).toEqual(all[k]?.mesh.positions);
      expect(part.mesh.indices).toEqual(all[k]?.mesh.indices);
    }
    expect(liveHandles()).toBe(0);
  });

  it('builds in the set’s order and keeps each piece’s full-set name', async () => {
    const parts = await coupon.couponParts(m, { ...SKADIS, pieces: ['G', 'C'] }, NO_PACE);
    expect(parts.map((p) => p.name)).toEqual([
      coupon.fitLabel(letters.COUPON_LETTERS.skadisFit[2], 4.5, 2),
      coupon.twoRowLabel(letters.COUPON_LETTERS.skadisTwoRows[0], 4.6),
    ]);
    const slot = await coupon.couponParts(m, { ...SLOT, pieces: ['B'] }, NO_PACE);
    expect(slot.map((p) => p.name)).toEqual([coupon.slotLabel(letters.COUPON_LETTERS.slotFit[1], 1)]);
    expect(liveHandles()).toBe(0);
  });

  it('refuses an empty subset and a letter the set does not have', async () => {
    await expect(coupon.couponParts(m, { ...SKADIS, pieces: [] }, NO_PACE)).rejects.toMatchObject({ code: 'internal' });
    await expect(coupon.couponParts(m, { ...SKADIS, pieces: ['A', 'Z'] }, NO_PACE)).rejects.toMatchObject({ code: 'internal' });
    await expect(coupon.couponParts(m, { ...SLOT, pieces: ['D'] }, NO_PACE)).rejects.toMatchObject({ code: 'internal' });
    expect(liveHandles()).toBe(0);
  });
});
