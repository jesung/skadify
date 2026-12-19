import { describeError } from '../app/errors';
import { F3D_FIGURE_ALT } from '../app/strings';
import type { AppErrorJSON } from '../rpc/protocol';
import F3D_SVG from './img/f3d-export.svg?raw';

// Built into this chunk and shown from a data: URL (img-src allows it), so a dropped Fusion
// file makes no request: the host never learns what kind of file was dropped.
const F3D_FIGURE_SRC = `data:image/svg+xml,${encodeURIComponent(F3D_SVG)}`;

/** The Fusion panel of DESIGN §1.3, in place of the error banner. */
export function F3dPanel({ error, onDismiss }: { error: AppErrorJSON; onDismiss: () => void }) {
  const { message, action } = describeError(error);
  return (
    <section class="panel f3d-panel" data-testid="f3d-panel" aria-labelledby="f3d-panel-message">
      {/* Announced as the banner's message and action are; the figure and Dismiss are not. */}
      <div role="alert">
        <h2 id="f3d-panel-message" class="panel-message" data-testid="load-error-message">
          {message}
        </h2>
        <p class="panel-action" data-testid="load-error-action">
          {action}
        </p>
      </div>
      <div class="f3d-figure-frame">
        <img
          class="f3d-figure"
          src={F3D_FIGURE_SRC}
          width="720"
          height="240"
          alt={F3D_FIGURE_ALT}
          data-testid="f3d-figure"
        />
      </div>
      <button type="button" class="button" data-testid="f3d-dismiss" onClick={onDismiss}>
        Dismiss
      </button>
    </section>
  );
}
