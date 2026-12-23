// The coupons download on the main thread (DESIGN §7.7): one request, one file saved; a cancel saves nothing quietly.
import { describe, expect, it, vi } from 'vitest';
import { couponsFor, downloadCoupons, SKADIS_HOOK_COUPONS } from '../../src/app/coupons';
import { AppError } from '../../src/rpc/protocol';

describe('app/coupons', () => {
  it('asks the worker for the Skadis hook set at the default fit and saves its one file', async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 3, 4]);
    const call = vi.fn(async () => ({ bytes, fileName: 'skadify-fit-test-skadis.3mf', mime: 'model/3mf' }));
    const save = vi.fn();
    expect(await downloadCoupons({ call } as never, save)).toBe(true);
    expect(call).toHaveBeenCalledWith('coupon.build', SKADIS_HOOK_COUPONS);
    // Owner decision 33: a user's download is the fit question's own three pieces.
    expect(SKADIS_HOOK_COUPONS).toEqual({ systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, fitXy: 0, pieces: ['A', 'B', 'C'] });
    expect(save).toHaveBeenCalledTimes(1);
    const [blob, name] = save.mock.calls[0] as [Blob, string];
    expect(name).toBe('skadify-fit-test-skadis.3mf');
    expect(blob.type).toBe('model/3mf');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });

  it('the fit test of a board carries the board thickness the user set, on Skadis only (L4c1)', async () => {
    // The no-argument form is the shared default itself, as before.
    expect(couponsFor('skadis')).toBe(SKADIS_HOOK_COUPONS);
    expect(couponsFor('skadis', {})).toBe(SKADIS_HOOK_COUPONS);
    expect(couponsFor('skadis', { boardT: 4 })).toEqual({ ...SKADIS_HOOK_COUPONS, params: { boardT: 4 } });
    // The shared default request is not written to.
    expect(SKADIS_HOOK_COUPONS.params).toEqual({});
    for (const board of ['multiboard', 'opengrid']) {
      const none = { systemId: board, connectorId: `${board}.slot`, attach: 'backer', params: {}, fitXy: 0 };
      expect(couponsFor(board)).toEqual(none);
      expect(couponsFor(board, { boardT: 4 })).toEqual(none);
    }
    // The request reaches the worker as given.
    const call = vi.fn(async () => ({ bytes: new Uint8Array(4), fileName: 'skadify-fit-test-skadis.3mf', mime: 'model/3mf' }));
    await downloadCoupons({ call } as never, vi.fn(), couponsFor('skadis', { boardT: 4 }));
    expect(call).toHaveBeenCalledWith('coupon.build', { ...SKADIS_HOOK_COUPONS, params: { boardT: 4 } });
  });

  it('a cancelled call saves nothing and resolves false; another failure rejects', async () => {
    const save = vi.fn();
    const cancelled = { call: async () => Promise.reject(new AppError('cancelled', 'Cancelled.')) };
    expect(await downloadCoupons(cancelled as never, save)).toBe(false);
    const failed = { call: async () => Promise.reject(new AppError('internal', 'boom')) };
    await expect(downloadCoupons(failed as never, save)).rejects.toMatchObject({ code: 'internal' });
    expect(save).not.toHaveBeenCalled();
  });
});
