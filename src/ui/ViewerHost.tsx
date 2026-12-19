import { useEffect, useRef, useState } from 'preact/hooks';
import type { Store } from '../app/store';
import { VIEW_SIDE, VIEWER_EMPTY, VIEWER_FAILED, VIEWER_LOADING, VIEWER_UNAVAILABLE, viewerLabel } from '../app/strings';
import type { ModelData } from '../geom/types';
import type { Viewer, ViewerServices } from '../viewer/Viewer';

export type ViewerState = 'loading' | 'ready' | 'unavailable' | 'failed';

/**
 * Mounts the 3D view (DESIGN §3.4: the `viewer` chunk loads at first paint, async). The chunk is
 * in flight while the user picks a file, so a drop never triggers a chunk request. Everything
 * else on the page keeps working in every state.
 */
export function ViewerHost({
  store,
  services,
  model,
  fileName,
  views,
  onState,
}: {
  store: Store;
  /** Read once, when the view is created. */
  services: ViewerServices;
  model: ModelData | null;
  fileName: string | null;
  /** Told each state the view reaches (App puts the no-view page in the cards' place: owner decision 59). */
  onState?: (state: ViewerState) => void;
  /** Step 4 is open: the Back view / Front view toggle shows over the view (§9.2 F). */
  views: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ViewerState>('loading');
  useEffect(() => onState?.(state), [state]);
  const viewer = useRef<Viewer | null>(null);
  const [front, setFront] = useState(false);
  // Step 4 closing sets the view back to behind, here and in the viewer, so the pressed button names the side shown
  // when it opens again (a load started and cancelled closes it without a new mount).
  useEffect(() => {
    if (views || !front) return;
    setFront(false);
    viewer.current?.setFront(false);
  }, [views]);

  useEffect(() => {
    let live = true;
    let created: Viewer | null = null;
    import('../viewer/Viewer').then(
      ({ createViewer, WebGLUnavailable }) => {
        // Both come from the lazy chunk, never from a static import.
        if (!live || !host.current) return;
        try {
          created = createViewer(host.current, store, services);
          viewer.current = created;
          setState('ready');
        } catch (e) {
          setState(e instanceof WebGLUnavailable ? 'unavailable' : 'failed');
        }
      },
      () => {
        if (live) setState('failed'); // the chunk did not load
      },
    );
    return () => {
      live = false;
      created?.dispose();
      viewer.current = null;
    };
  }, []);

  const message =
    state === 'unavailable'
      ? VIEWER_UNAVAILABLE
      : state === 'failed'
        ? VIEWER_FAILED
        : state === 'loading' && model
          ? VIEWER_LOADING
          : null;
  const ready = state === 'ready';
  const label = model && fileName !== null ? viewerLabel(fileName, model) : VIEWER_EMPTY;
  return (
    <>
      {/* Preact renders no children into the host, so the viewer's canvas survives re-renders. */}
      <div
        class="viewer"
        data-testid="viewer"
        data-state={state}
        ref={host}
        role={ready ? 'img' : undefined}
        aria-label={ready ? label : undefined}
        aria-hidden={ready ? undefined : 'true'}
      />
      {ready && views && (
        <div class="view-side" role="group" aria-label={VIEW_SIDE.label} data-testid="view-side">
          {([false, true] as const).map((f) => (
            // Buttons, not radios: a click on the side shown still fires, and brings the view back after an orbit.
            <button
              key={String(f)}
              type="button"
              class="button"
              aria-pressed={front === f}
              data-testid={f ? 'view-front' : 'view-back'}
              onClick={() => {
                setFront(f);
                viewer.current?.setFront(f);
              }}
            >
              {f ? VIEW_SIDE.front : VIEW_SIDE.back}
            </button>
          ))}
        </div>
      )}
      {message && (
        <p class="viewer-message" data-testid="viewer-message">
          {message}
        </p>
      )}
    </>
  );
}
