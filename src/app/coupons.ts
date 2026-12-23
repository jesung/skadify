// The fit-test coupons download (DESIGN §7.7): built in the geometry worker from the registry's defaults, saved as one
// file. Reads no session state, so it goes straight to the worker, as the engine's smoke call does.
import type { CouponRequest } from '../build/coupon';
import { USER_SKADIS_PIECES } from '../build/couponLetters';
import { AppError, type GeomOps } from '../rpc/protocol';
import type { Params } from '../systems/types';
import type { RpcClient } from '../rpc/client';
import { download } from './download';

/**
 * The Skadis fit test a user downloads (owner decision 33): the three flat pieces of the fit question, A to C, at the
 * default fit. None of them has connectors that Spacing moves.
 */
export const SKADIS_HOOK_COUPONS: CouponRequest = { systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, fitXy: 0, pieces: USER_SKADIS_PIECES };

/**
 * The fit test of a board (§7.7): the Multiconnect slot's three pieces per slot board, else Skadis's A to C, built with
 * `params` (the board thickness the user set, L4c1).
 */
export function couponsFor(systemId: string, params: Params = {}): CouponRequest {
  if (systemId === 'multiboard' || systemId === 'opengrid') {
    return { systemId, connectorId: `${systemId}.slot`, attach: 'backer', params: {}, fitXy: 0 };
  }
  // Without params it is the shared default itself, as before the thickness could be set.
  return Object.keys(params).length > 0 ? { ...SKADIS_HOOK_COUPONS, params } : SKADIS_HOOK_COUPONS;
}

/**
 * Builds the coupons and saves them; resolves false, saving nothing, when the call was cancelled (a hard cancel of a
 * load replaces the worker under it). Any other failure rejects.
 */
export async function downloadCoupons(
  geom: Pick<RpcClient<GeomOps>, 'call'>,
  save: (blob: Blob, fileName: string) => void = download,
  req: CouponRequest = SKADIS_HOOK_COUPONS,
): Promise<boolean> {
  try {
    const { bytes, fileName, mime } = await geom.call('coupon.build', req);
    save(new Blob([bytes], { type: mime }), fileName);
    return true;
  } catch (e) {
    if (e instanceof AppError && e.code === 'cancelled') return false;
    throw e;
  }
}
