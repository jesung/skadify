import {
  NO_VIEW_BROWSERS,
  NO_VIEW_LEAD,
  NO_VIEW_STEPS,
  NO_VIEW_STILL,
  NO_VIEW_TITLE,
  VIEW_FAILED_LEAD,
  VIEW_FAILED_RELOAD,
  VIEW_FAILED_TITLE,
} from '../app/copy/noView';

/**
 * The page in the guided cards' place when the 3D view cannot start (owner decision 59): no WebGL 2 says how to turn
 * 3D graphics on; a view that failed to load offers a reload. Nothing else on the page goes on without the view.
 */
export function NoView({ kind }: { kind: 'unavailable' | 'failed' }) {
  return (
    <main class="no-view" data-testid="no-view" data-kind={kind}>
      <h2 class="no-view-title" tabIndex={-1}>
        {kind === 'unavailable' ? NO_VIEW_TITLE : VIEW_FAILED_TITLE}
      </h2>
      {kind === 'unavailable' ? (
        <>
          <p>{NO_VIEW_LEAD}</p>
          <p>{NO_VIEW_STEPS}</p>
          <ul class="no-view-browsers">
            {NO_VIEW_BROWSERS.map((b) => (
              <li key={b.name}>
                <strong>{b.name}:</strong> {b.how}
              </li>
            ))}
          </ul>
          <p>{NO_VIEW_STILL}</p>
        </>
      ) : (
        <>
          <p>{VIEW_FAILED_LEAD}</p>
          <button type="button" class="button button-primary" data-testid="no-view-reload" onClick={() => location.reload()}>
            {VIEW_FAILED_RELOAD}
          </button>
        </>
      )}
    </main>
  );
}
