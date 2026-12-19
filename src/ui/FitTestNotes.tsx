import { fitTestTip } from '../app/copy/fitTestApp';

/** The tip for the loaded part (ui/FitTest.tsx's `tip`): how many connectors it has; nothing with no model. */
export function FitTestTip({ connectors, slots }: { connectors: number | null; slots: boolean }) {
  return connectors !== null && connectors > 0 ? (
    <p class="fit-note" data-testid="fit-test-tip">
      {fitTestTip(connectors, slots)}
    </p>
  ) : null;
}
