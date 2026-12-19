import { COUPONS, couponText } from '../app/copy/fittest';

/** The coupon download's state, shared by every place that offers it: idle, building, or the last failure's text. */
export type CouponState = { busy: boolean; error: string | null };

/**
 * The fit-test coupons' button (§7.7) and its failure line. Offered in step 1, before any model (the owner prints
 * coupons first), and in step 5 beside the download; `testId` names each place's button, `systemId` the set (§7.7).
 */
export function CouponButton({ state, testId, onClick, systemId = null }: { state: CouponState; testId: string; onClick: () => void; systemId?: string | null }) {
  return (
    <>
      <button type="button" class="button" data-testid={testId} disabled={state.busy} onClick={onClick}>
        {state.busy ? COUPONS.working : couponText(systemId).button}
      </button>
      {state.error && (
        <p class="coupon-error" role="alert" data-testid={`${testId}-error`}>
          {state.error}
        </p>
      )}
    </>
  );
}
