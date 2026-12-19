// The coupons download on the main thread (DESIGN §7.7): one request, one file saved; a cancel saves nothing quietly.
import { describe, expect, it, vi } from 'vitest';
import { downloadCoupons, SKADIS_HOOK_COUPONS } from '../../src/app/coupons';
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

  it('a cancelled call saves nothing and resolves false; another failure rejects', async () => {
    const save = vi.fn();
    const cancelled = { call: async () => Promise.reject(new AppError('cancelled', 'Cancelled.')) };
    expect(await downloadCoupons(cancelled as never, save)).toBe(false);
    const failed = { call: async () => Promise.reject(new AppError('internal', 'boom')) };
    await expect(downloadCoupons(failed as never, save)).rejects.toMatchObject({ code: 'internal' });
    expect(save).not.toHaveBeenCalled();
  });
});
