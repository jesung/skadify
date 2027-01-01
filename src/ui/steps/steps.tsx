// The `steps` chunk's entry (DESIGN §3.4): what no visitor reaches before a model is loaded and Side is answered (the
// guided cards of Use, Hooks, Download and after it, and the drawers of Hooks and Fit), with their copy, styles and
// step-only logic; and the card that removes the connectors a part already has, reached on Side and Hangs once the
// chunk is there. Nothing in the first load imports this file or what only it imports, except `ui/LaterSteps.tsx` by
// `import()`: tools/check-dist.mjs fails the build when the chunk is in a page's static graph. A later step's new
// component or logic is imported from a file that is already in here (its step's component), never from App, so it
// lands in this chunk too.
import { useMemo, useState } from 'preact/hooks';
import type { Controller } from '../../app/controller';
import { G_DONE } from '../../app/copy/guided';
import { editAddTip, holeName } from '../../app/copy/hooksEdit';
import type { PointerVerb } from '../../app/copy/pointer';
import { editSummary, editView, holeMarks, lockLineNow, pointedHook, type HoleMarks } from '../../app/hookEdit';
// The editing itself: this import brings it into the chunk, and it provides itself to the controller as it loads.
import { hookEditorOf } from '../../app/hookEditing';
import { fitTestFailed } from '../../app/copy/fitTestPieces';
import { couponsFor, downloadCoupons } from '../../app/coupons';
import type { FlowView } from '../../app/flow';
import { builtNarrower } from '../../app/printSupports';
import { returnsToReview } from '../../app/review';
import type { AppState } from '../../app/store';
import type { CouponState } from '../CouponButton';
import type { ReviewReturn } from '../Panel';
import { SpacingContext } from '../SpacingFit';
import { FitStep } from './FitStep';
import type { CompareSource } from './HooksCompare';
import { HooksEdit, type HookHistorySource } from './HooksEdit';
import { usePointerVerb } from '../usePointer';
import { HooksStep } from './HooksStep';

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The guided flow's cards of the later steps (ui/GuidedLater.tsx). */
export { GuidedLater } from '../GuidedLater';

/**
 * The removal of the connectors a part already has (§8.2, §8.4): the button, the wait for the scan (behind which the
 * card of a find is worked out) and the seat card's line after a removal, which the first load's cards draw through
 * `later`, and the card's logic for the view's click (App's `markAt`).
 */
export { OldMountButton, RemovedNote, ScanWait } from './OldMount';
export { oldMountOf } from '../../app/oldMount';

/** The page in the guided cards' place when the 3D view cannot start (owner decision 59): loaded only then. */
export { NoView } from '../NoView';

/**
 * B3b: the hole marks the view draws while Hooks shows a picked layout (app/hookEdit.ts); null before a pick and while
 * the comparison is open. `targetPx`: the side of a mark's touch target that must not overlap its neighbour's.
 */
export function holeMarksOf(state: AppState, verb: PointerVerb, targetPx: number): HoleMarks | null {
  const view = state.mount ? editView(state) : null;
  if (!view || !state.mount) return null;
  return { ...holeMarks(view, state.mount, holeName, editAddTip(verb, view.slots), targetPx), pointed: pointedHook(view, state.hookPointed) };
}

/**
 * A drawer opened from the download card (`changeFromReview`), nothing un-answered since: its primary reads Done and
 * leads back (Panel's ReviewReturn). Pressing it answers nothing by itself; the step's own primary does, where it can.
 */
export function reviewReturn(state: AppState, view: FlowView, back: () => void): ReviewReturn | null {
  const step = returnsToReview(state, view);
  return step ? { step, label: G_DONE, back } : null;
}

/** The panels of Hooks and Fit, which the guided flow shows as drawers, in the flow's order. */
export function LaterSteps({
  state,
  view,
  controller,
}: {
  state: AppState;
  view: FlowView;
  controller: Controller;
}) {
  const { busy, model, back, mount, choice, place, orientation } = state;
  const { shown, slots } = view;
  const stage = busy?.stage ?? null;
  /** The comparison's drawn layouts (B3a), for HooksStep. */
  const compare = useMemo<CompareSource>(
    () => ({
      previews: () => controller.comparePreviews(),
      subscribe: (listener) => controller.onCompare(listener),
      pointed: () => controller.comparePointed(),
    }),
    [controller],
  );
  /** The hook history's Undo and Redo labels and the status line's notice (B3b), for HooksEdit. */
  const hookHistory = useMemo<HookHistorySource>(
    () => ({
      labels: () => hookEditorOf(controller).hookHistoryLabels(),
      notice: () => hookEditorOf(controller).hookNotice(),
      subscribe: (listener) => hookEditorOf(controller).onHookHistory(listener),
    }),
    [controller],
  );
  const verb = usePointerVerb();
  // B3b: the picked layout's edit view; null before a pick and while the comparison is open.
  const hooksEdit = state.phase === 'ready' ? editView(state) : null;
  const [coupons, setCoupons] = useState<CouponState>({ busy: false, error: null });
  // The fit test's download: the fit question's own test pieces for the board (owner decision 33).
  const saveCoupons = (): void => {
    setCoupons({ busy: true, error: null });
    downloadCoupons(controller.geom(), undefined, couponsFor(choice.system)).then(
      () => setCoupons({ busy: false, error: null }),
      (e: unknown) => setCoupons({ busy: false, error: fitTestFailed(messageOf(e)) }),
    );
  };
  return (
    <SpacingContext.Provider value={{ spacing: state.spacing, onSpacing: (pct) => void controller.setSpacing(pct) }}>
      <HooksStep
        shown={shown === 'hooks'}
        back={back}
        mount={mount}
        place={place}
        systemId={choice.system}
        slots={slots}
        stage={stage}
        use={state.use}
        layoutKind={state.layoutKind}
        comparePreview={state.comparePreview}
        spacing={state.spacing}
        mesh={model?.mesh ?? null}
        compare={compare}
        edit={
          hooksEdit && (
            <HooksEdit
              view={hooksEdit}
              verb={verb}
              history={hookHistory}
              onAdd={(site) => void hookEditorOf(controller).addHook(site)}
              onMove={(from, to) => void hookEditorOf(controller).moveHook(from, to)}
              onRemove={(site) => void hookEditorOf(controller).removeHook(site)}
              onRemoveAll={() => void hookEditorOf(controller).removeAllHooks()}
              onFix={(site) => void hookEditorOf(controller).fixHook(site)}
              onSelect={(site, moving) => hookEditorOf(controller).selectHook(site, moving)}
              onPoint={(site) => hookEditorOf(controller).pointHook(site)}
              hovered={state.hookHovered ?? null}
              onUndo={() => void hookEditorOf(controller).undoHooks()}
              onRedo={() => void hookEditorOf(controller).redoHooks()}
            />
          )
        }
        edited={hooksEdit ? editSummary(state, hooksEdit) : undefined}
        lockLine={lockLineNow(state, hooksEdit)}
        onRetry={() => void controller.retry()}
        onFill={() => void controller.fillCompare()}
        onPreview={(i, seen) => controller.previewLayout(i, seen)}
        onPick={(i) => void controller.pickLayout(i)}
        onCompareAgain={() => controller.compareAgain()}
        onNewModel={() => controller.forgetPick()}
        onPrimary={() => controller.confirmHooks()}
      />
      <FitStep
        shown={shown === 'fit'}
        board={choice.system}
        slots={slots}
        fit={state.fit}
        remembered={state.remembered.fit}
        answered={state.flow.answered.fit === true}
        narrowed={place?.build?.ok ? builtNarrower(place.build.summary, orientation) : null}
        spacing={state.spacing}
        place={place}
        coupons={coupons}
        onCoupons={saveCoupons}
        onValue={(value) => void controller.setFitValue(value)}
        onLetter={(letter) => controller.answerFitLetter(letter)}
        onNoBoard={() => controller.keepNormalNoBoard()}
        onPrimary={() => controller.confirmFit()}
      />
    </SpacingContext.Provider>
  );
}
