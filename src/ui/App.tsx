// Tokens and base first, ahead of the steps' own styles (imported by their components): the cascade's order.
import './styles/tokens.css';
import './styles/base.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Controller } from '../app/controller';
import { describeError } from '../app/errors';
import { createStore, hasList, type AppState } from '../app/store';
import { flowView, reconcile, slotBoard } from '../app/flow';
import { sizeAsked } from '../app/sizeRule';
import { boardMemo } from '../app/board';
import { feedbackContext } from '../app/feedback';
import { download } from '../app/download';
import { exampleOf, sideOutlines } from '../app/side';
import { pickedSuggestion } from '../app/layoutPick';
import { requestSampleShapes } from '../app/sample';
import { guidedDrawer, guidedFlags, setGuidedFlags, watchGuided } from '../app/guided';
import { G_CLOSE } from '../app/copy/guided';
import { VIEW_RELOAD, VIEWER_FAILED } from '../app/strings';
import { selectedSide } from '../app/side';
import { Guided, GuidedSteps } from './Guided';
import { pointerVerb } from '../app/copy/pointer';
import { contactTriangles, supportPlane, triNormal } from '../geom/contact';
import { RpcClient } from '../rpc/client';
import { AppError, type GeomOps } from '../rpc/protocol';
import { Banner } from './Banner';
import { DropZone, openFilePicker } from './DropZone';
import { F3dPanel } from './F3dPanel';
import { Footer } from './Footer';
import { Header } from './Header';
import { PrivacyPopover } from './PrivacyPopover';
import { StatusStrip } from './StatusStrip';
// The later steps' styles come ahead of the drawers' own (ui/LaterSteps.tsx), and the paragraph about this device's
// between them: the cascade's order.
import { isLaterStep, laterSteps, laterStepsFailed, LaterStepsHost, requestLaterSteps, useLaterSteps } from './LaterSteps';
import './styles/deviceNote.css';
import { ModelStep } from './steps/ModelStep';
import { DeviceContext, DeviceNote } from './DeviceNote';
import { SideStep } from './steps/SideStep';
import { AskedAgain, PrimaryOverride } from './Panel';
import { usePointerVerb } from './usePointer';
import { ViewerHost, type ViewerState } from './ViewerHost';
import type { ViewerServices } from '../viewer/Viewer';
import './styles/app.css';
import './styles/frame.css';

// Every update passes flow.reconcile: an answer whose ground changed is dropped (app/flow.ts).
const store = createStore(undefined, reconcile);
// The worker is created on the controller's first use of it; `new Worker(new URL(…))` stays
// here, where Vite sees it.
const controller: Controller = new Controller(
  store,
  () => new RpcClient<GeomOps>(() => new Worker(new URL('../workers/geom.worker.ts', import.meta.url), { type: 'module' })),
  // The part's file saved: the After screen shows, naming the file as it was saved (B5).
  (blob, fileName) => {
    download(blob, fileName);
    controller.markDownloaded(fileName);
  },
);

// A return visit: the stored board, picked and marked Remembered (B1; app/settings.ts). Reads only.
controller.restoreBoard();
// A return visit: the stored Use answer (B3a; app/settings.ts). Reads only.
controller.restoreUse();
// A return visit: the stored fit of the board in use, pre-filled and marked Remembered (B4). Reads only.
controller.restoreFit();
const boardOfState = boardMemo();
// The download is the part as it lies in the user's file, its hooks at their set width: the slicer decides the rest.
controller.keepAsFiled();
/** B3b: the hooks placed by hand show a picked layout, ready to be edited: the view is the edit view. */
const editing = (state: AppState, shown: string): boolean =>
  shown === 'hooks' && state.phase === 'ready' && pickedSuggestion(state) !== null && guidedFlags().manual;
const load = (file: File): void => void controller.loadFile(file);

/** `r` overlaps `box` vertically and has a height. */
const across = (box: DOMRect, r: DOMRect | undefined): r is DOMRect => !!r && r.height > 0 && r.top < box.bottom && r.bottom > box.top;

/**
 * A phone's bottom sheet over the view: the drawer across its width with its top inside it. A full-height drawer hides
 * the view, framing nothing; a desktop drawer lies beside it.
 */
function sheetOver(view: HTMLElement, box: DOMRect): DOMRect | undefined {
  const sheet = view.closest('.workspace')?.querySelector('.step-panels')?.getBoundingClientRect();
  return across(box, sheet) && sheet.top > box.top + 1 && sheet.left <= box.left + 1 && sheet.right >= box.right - 1 ? sheet : undefined;
}

/** What the 3D view takes from outside its chunk (§3.4): the contact rule, the controller's rays and the board. */
const viewerServices: ViewerServices = {
  contactTriangles,
  supportPlane,
  triNormal,
  ray: (o, d) => controller.ray(o, d),
  pickAt: (o, d) => void controller.pickSideAt(o, d),
  // With a model and no board picked yet (a file dropped on a first visit), none is drawn: nothing is picked for the user.
  boardOf: (state) => (state.model && controller.pickedBoard() === null ? null : boardOfState(state)),
  // The side is also picked on the seat card, once the user said it is not right.
  sidePicking: (state) => {
    const { shown } = flowView(state);
    return shown === 'side' || (shown === 'hangs' && guidedFlags().fixing);
  },
  // B2: the view draws Side and Hangs their own way, with what the controller keeps beside the store.
  // B1: Model's size question has its own view, and before Side is answered Board and Model show no side and no up.
  step: (state) => {
    const { shown } = flowView(state);
    // A selected side is shown as it hangs at once (the seat card confirms side and way up together).
    if (shown === 'side' && state.back !== null && selectedSide(state.back) !== null) return 'hangs';
    if (shown === 'side' || shown === 'hangs') return shown;
    // B3b: Hooks with a picked layout is the edit view.
    if (editing(state, shown)) return 'edit';
    // Use asks over the part as it hangs, seen from the front as on the card before it.
    if (shown === 'use') return 'start';
    if (shown !== 'board' && shown !== 'model') return 'other';
    if (shown === 'model' && sizeAsked(state)) return 'size';
    return state.flow.answered.side === true ? 'other' : 'start';
  },
  sides: (state) => sideOutlines(state.back, controller.sideFocus()),
  example: (state) => exampleOf(state, controller.example()),
  watch: (listener) => {
    const off = [controller.watchView(listener), watchGuided(listener)];
    return () => off.forEach((f) => f());
  },
  // The card lies over the foot of the view, so the part is framed smaller.
  // The bar is low: the camera stands a little back, for the heading at the top of the view.
  back: () => 1.22,
  quiet: () => true,
  // The side against the board is filled while the seat card shows it.
  fill: (state) => {
    if (state.back === null) return null;
    const { shown } = flowView(state);
    return shown === 'side' || shown === 'hangs' ? (selectedSide(state.back)?.plane ?? null) : null;
  },
  // The card's bar lies over the bottom of the view, or on a phone the hand-placement sheet (owner decision 60), the
  // higher of them: the seat card frames above it. A drawer counts only as that sheet, not beside the view (desktop) or
  // over all of it (a phone's other drawers).
  coveredBottom: (view) => {
    const box = view.getBoundingClientRect();
    if (box.height === 0) return 0;
    const bar = view.closest('.stage')?.querySelector('.g-bar')?.getBoundingClientRect();
    const over = [across(box, bar) ? bar : undefined, sheetOver(view, box)];
    const tops = over.filter((r): r is DOMRect => r !== undefined).map((r) => r.top);
    return tops.length === 0 ? 0 : Math.max(0, (box.bottom - Math.min(...tops)) / box.height);
  },
  sheetBottom: (view) => {
    const box = view.getBoundingClientRect();
    const sheet = box.height === 0 ? undefined : sheetOver(view, box);
    return sheet ? Math.max(0, (box.bottom - sheet.top) / box.height) : 0;
  },
  // B3b: the holes are marked, and a tap edits, only while the hooks placed by hand show a picked layout and nothing
  // else is in flight.
  // What to mark is worked out in the later steps' chunk, which is there long before a layout can be picked. On a
  // touch screen the marks' 44 px targets must not overlap: the view stands near enough (HoleMarks.targetPx).
  holes: (state) => {
    if (!state.mount || !editing(state, flowView(state).shown)) return null;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    return laterSteps()?.holeMarksOf(state, pointerVerb(coarse), coarse ? 44 : 0) ?? null;
  },
  // Hook editing loads with the later steps; the holes can only be shown once it has.
  tapHole: (site) => void controller.hookEditing()?.tapHole(site),
  hoverHook: (site) => controller.hookEditing()?.hoverHook(site),
};
const dismissError = (): void => controller.dismissError();

function useAppState(): AppState {
  const [state, setState] = useState(store.get());
  useEffect(() => store.subscribe(setState), []);
  return state;
}

/** Re-renders when what the controller keeps beside the store changes (B2: Hangs' example connectors). */
function useViewState(): void {
  const [, setTick] = useState(0);
  useEffect(() => controller.watchView(() => setTick((n) => n + 1)), []);
}

function whenIdle(task: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(task, { timeout: 2000 });
  else setTimeout(task, 0);
}

/**
 * The shown step changed: the page and the panel column go back to the top and the focus moves to the question
 * (change 4), without scrolling, so the question is the first thing read and seen.
 */
function showStep(column: HTMLElement | null, step: string): void {
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  column?.scrollTo({ top: 0, behavior: 'auto' });
  document.getElementById(`q-${step}`)?.focus({ preventScroll: true });
}

export function App() {
  const state = useAppState();
  useViewState();
  const { phase, busy, error, model, fileName, dismissed, back, choice } = state;
  const view = flowView(state);
  const { shown } = view;
  const verb = usePointerVerb();
  const stage = busy?.stage ?? null;
  const column = useRef<HTMLDivElement>(null);
  // The after card takes the download card's place once the part is downloaded (B5): a screen of its own to the frame.
  const after = state.downloaded;
  const screen = after && shown === 'review' ? 'after' : shown;
  // Every change of the shown screen, not the first paint: the old panel is hidden, so the focus has to move anyway. A
  // layout effect, in the task that shows the panel: run after paint, it took the focus back from a control the user
  // (or a test) had already focused in the new panel.
  const last = useRef(screen);
  // The later steps' chunk (ui/LaterSteps.tsx). When it arrives while one of its steps is the shown one, that step's
  // panel takes the place of the working line's: the question is new, so the focus and the scroll move as on a change.
  const later = useLaterSteps();
  const arrived = later !== null;
  const lastArrived = useRef(arrived);
  useLayoutEffect(() => {
    const came = arrived && !lastArrived.current && isLaterStep(shown);
    lastArrived.current = arrived;
    if (last.current === screen && !came) return;
    last.current = screen;
    showStep(column.current, shown);
  }, [screen, arrived]);
  // The privacy page's switch or Forget in another tab, or this page shown again from the back-forward cache (owner
  // decision 28): the saved line and the Remembered marks follow what is stored now.
  useEffect(() => {
    const onStorage = (): void => controller.settingsChanged();
    const onShow = (e: PageTransitionEvent): void => {
      if (e.persisted) controller.settingsChanged();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);
  // Asked again where an earlier request failed: when a model starts loading, and when the shown step changes.
  useEffect(() => {
    if (phase === 'loading' || isLaterStep(shown)) requestLaterSteps();
  }, [phase === 'loading', shown]);
  // A drawer opened from the download card (Fit's), nothing un-answered since: its primary reads Done and leads back
  // (Panel's ReviewReturn). Only the download card opens one, so it waits for nothing that the chunk's absence could
  // hide.
  const returning = later?.reviewReturn(state, view, () => controller.closeStep()) ?? null;
  const [, flagTick] = useState(0);
  useEffect(() => watchGuided(() => flagTick((n) => n + 1)), []);
  const drawer = guidedDrawer(state, view);
  // The engine's state, as an attribute only (owner, 2026-12-16: the line was diagnostics); a failure is a banner.
  const [engine, setEngine] = useState<'starting' | 'ready' | 'failed'>('starting');
  // A 3D view that cannot start puts its page in the cards' place (owner decision 59).
  const [noView, setNoView] = useState<'unavailable' | 'failed' | null>(null);
  const onViewState = (s: ViewerState): void => {
    if (s === 'unavailable' || s === 'failed') setNoView(s);
  };
  // Its page comes with the later steps' chunk, outside the first load; if that cannot load, one line and a reload.
  useEffect(() => {
    if (noView !== null) requestLaterSteps();
  }, [noView !== null]);

  // Effects run after the first paint; the worker waits until the page is idle as well.
  useEffect(() => {
    // The 10 mm test cube's volume proves the engine computes, not only that it loaded. A `cancelled` (a worker
    // replaced under the call) says nothing about the engine: asked once more.
    const smoke = (again: boolean): void =>
      void controller
        .geom()
        .call('smoke.manifold', {})
        .then(
          ({ volume }) => setEngine(Math.round(volume) === 1000 ? 'ready' : 'failed'),
          (e: unknown) => (again && e instanceof AppError && e.code === 'cancelled' ? smoke(false) : setEngine('failed')),
        );
    whenIdle(() => {
      // The later steps' chunk first: in flight while the visitor picks a board and a file (§3.4), like the 3D view's.
      requestLaterSteps();
      // The sample shapes' chunk, so a sample click makes no request and works in flight mode (app/sample.ts).
      void requestSampleShapes();
      smoke(true);
    });
  }, []);

  // A Fusion archive gets its own panel in place of the banner (§1.3).
  const feedback = feedbackContext(state);
  const f3d = phase === 'error' && error?.code === 'f3d-archive';
  const header = (
    <Header
      current="app"
      badge={<PrivacyPopover probeWorker={() => controller.geom().call('probe.network', {})} />}
      feedback={feedback}
      fileName={fileName}
    />
  );
  // No 3D view: its page alone under the header; no card, drawer or drop target goes on without the view.
  if (noView !== null) {
    const Page = later?.NoView ?? null;
    return (
      <>
        {header}
        {Page ? (
          <Page kind={noView} />
        ) : (
          <main class="no-view" data-testid="no-view" data-kind={noView}>
            {laterStepsFailed() && (
              <>
                <p>{VIEWER_FAILED}</p>
                <button type="button" class="button button-primary" data-testid="no-view-reload" onClick={() => location.reload()}>
                  {VIEW_RELOAD}
                </button>
              </>
            )}
          </main>
        )}
      </>
    );
  }
  return (
    <>
      {header}
      <GuidedSteps view={view} hasModel={model !== null} onOpen={(id) => (id === 'hangs' && model && hasList(model) ? controller.openStep('model', id) : controller.openStep(id))} />
      <main class="workspace guided" data-shown={shown} data-model={model ? '1' : '0'} data-drawer={drawer ?? undefined}>
        <section class="stage" data-testid="stage" aria-label="3D view">
          <ViewerHost
            store={store}
            services={viewerServices}
            model={model}
            fileName={fileName}
            views={back?.confirmed === true && phase !== 'loading' && shown !== 'side' && shown !== 'hangs' && shown !== 'use' && !editing(state, shown)}
            onState={onViewState}
          />
          {!f3d && (
            <DeviceContext.Provider value={{ saved: controller.savedKeys(), onForget: () => controller.forgetSettings() }}>
              <Guided state={state} view={view} controller={controller} later={later} laterFailed={laterStepsFailed()} onFile={load} />
            </DeviceContext.Provider>
          )}
          {phase === 'error' && error && !f3d && (
            <div class="stage-banners">
              <Banner
                tone="danger"
                {...describeError(error)}
                testId="load-error"
                {...(error.detail?.yes
                  ? {
                      actions: [
                        { label: `${error.detail.yes}`, testId: 'load-anyway', onClick: () => controller.openAnyway() },
                        { label: `${error.detail.no}`, testId: 'load-not', onClick: dismissError },
                      ],
                    }
                  : { onDismiss: dismissError })}
              />
            </div>
          )}
          {engine === 'failed' && (
            <div class="stage-banners">
              <Banner tone="danger" {...describeError({ code: 'wasm-init-failed', message: '', recoverable: false })} testId="engine-error" />
            </div>
          )}
          {f3d && error && <F3dPanel error={error} onDismiss={dismissError} />}
          <StatusStrip phase={phase} busy={busy} error={error} onCancel={() => controller.cancel()} />
        </section>
        <div class="step-panels" ref={column} data-testid="sidebar" data-engine={engine}>
          {(drawer === 'hooks' || drawer === 'fit' || (drawer === 'side' && guidedFlags().list === true)) && (
            <button
              type="button"
              class="button g-drawer-close"
              data-testid="g-drawer-close"
              onClick={() => {
                if (drawer === 'hooks') return setGuidedFlags({ manual: false });
                setGuidedFlags({ list: false });
                controller.closeStep();
              }}
            >
              {G_CLOSE}
            </button>
          )}
          <DeviceContext.Provider value={{ saved: controller.savedKeys(), onForget: () => controller.forgetSettings() }}>
          <AskedAgain.Provider value={view.steps}>
          <PrimaryOverride.Provider value={returning}>
          <ModelStep
            shown={shown === 'model'}
            model={model}
            fileName={fileName}
            dismissed={dismissed}
            system={choice.system}
            locked={phase !== 'ready'}
            updating={stage === 'update'}
            loading={phase === 'loading'}
            stage={stage}
            onPrimary={() => controller.confirmModel()}
            onReplace={() => openFilePicker(load)}
            onUnit={(unit) => void controller.setUnit(unit)}
            onBody={(index, included) => void controller.setBodyIncluded(index, included)}
            onDismiss={(banner) => controller.dismissBanner(banner)}
          />
          <SideStep
            shown={shown === 'side'}
            back={back}
            slots={slotBoard(choice.system)}
            stage={stage}
            verb={verb}
            onSelect={(index) => void controller.answerSide(index)}
            onFocus={(index) => controller.focusSide(index)}
            onReplace={() => openFilePicker(load)}
            onPrimary={() => controller.confirmSide()}
          />
          <LaterStepsHost later={later} state={state} view={view} controller={controller} />
          </PrimaryOverride.Provider>
          </AskedAgain.Provider>
          {/* The board and use cards and Fit hold the paragraph about this device beside their controls; elsewhere
              it is here, while something is stored. */}
          {shown !== 'board' && shown !== 'use' && shown !== 'fit' && <DeviceNote foot />}
          </DeviceContext.Provider>
          <Footer />
        </div>
      </main>
      <DropZone onFile={load} />
    </>
  );
}
