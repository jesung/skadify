import { describeError } from '../app/errors';
import type { AppState } from '../app/store';
import { STAGE_LABEL, STATUS_READY, statusError, statusWorking } from '../app/strings';

/**
 * The strip at the bottom-left of the stage (DESIGN §9.1). It follows `busy`, not `phase`:
 * from L3 on, analysis runs while the phase is `ready` (§4.7, §9.3).
 */
export function StatusStrip({
  phase,
  busy,
  error,
  onCancel,
}: Pick<AppState, 'phase' | 'busy' | 'error'> & { onCancel: () => void }) {
  const text = busy
    ? statusWorking(busy.stage)
    : phase === 'error' && error
      ? statusError(describeError(error).message)
      : STATUS_READY;
  return (
    <div class="status" data-testid="status" data-phase={phase}>
      <span class="status-text" role="status" data-testid="status-text">
        {text}
      </span>
      {busy && (
        <>
          <progress
            class="status-progress"
            data-testid="status-progress"
            max={1}
            value={busy.frac ?? undefined}
            aria-label={STAGE_LABEL[busy.stage]}
          />
          <button type="button" class="button" data-testid="cancel" onClick={onCancel}>
            Cancel
          </button>
        </>
      )}
    </div>
  );
}
