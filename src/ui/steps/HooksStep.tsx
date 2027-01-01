import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { BackState, PlaceState, Use } from '../../app/store';
import { failureLine, NO_LAYOUT, PLACE_FINDING, PLACE_RETRY, PLACE_STOPPED, PREVIEW_RETRY, PREVIEW_STOPPED, tryLine } from '../../app/strings';
import type { MountContext } from '../../geom/types';
import { connectorOf, systemOf } from '../../systems/registry';
import { comparison, kindOf, layoutName, pickedFacts, pickedSuggestion } from '../../app/compare';
import { COMPARE_AGAIN, compareHelp, HOOKS_QUESTION, HOOKS_WAITING, hooksPrimary } from '../../app/copy/hooks';
import type { FactRow } from '../../app/layoutFacts';
import { BetaTag } from '../Beta';
import { Mark } from '../Mark';
import { Panel } from '../Panel';
import { FactsList, HooksCompare, LayoutWarnings, SpacingNote, useComparePreviews, type CompareSource } from './HooksCompare';
import { LockNotes } from './LockNotes';
import '../styles/steps/hooks.css';

const nameOf = (systemId: string, connectorId: string): string => {
  const system = systemOf(systemId);
  return (system && connectorOf(system, connectorId)?.name) ?? connectorId;
};

/**
 * Hooks (step 6; "Slots" on slot boards). Two views in one panel:
 * - compare (B3a, `HooksCompare`): every layout the engine returned as a column, nothing preselected, no primary:
 *   the only way on is a column's "Pick this one";
 * - picked: the picked layout's name with `You chose`, its five rows, "Compare the options again", and the primary
 *   that confirms it once its connectors are drawn. `edit` is the seam for B3b's hand editing (`HooksEdit`).
 * While the layouts are found, a line saying so; after a cancel or a failure, that it stopped, with Find layouts; with
 * none, why and what to try.
 */
export function HooksStep({
  shown,
  back,
  mount,
  place,
  systemId,
  slots,
  stage,
  use,
  layoutKind,
  comparePreview,
  spacing,
  mesh,
  compare,
  edit,
  edited,
  lockLine,
  apart,
  onRetry,
  onFill,
  onPreview,
  onPick,
  onCompareAgain,
  onNewModel,
  onPrimary,
}: {
  shown: boolean;
  back: BackState | null;
  /** The chosen wall system, for the connector's name. */
  systemId: string;
  /** The board's connectors are slots (change 8). */
  slots: boolean;
  mount: MountContext | null;
  place: PlaceState | null;
  stage: string | null;
  /** The Use answer: it sets the one Suggested mark. */
  use: Use | null;
  layoutKind: string | null;
  comparePreview: number | null;
  /** Fit's Spacing, percent (owner decision 19): the layouts are drawn with it, and the warning reads it. */
  spacing: number;
  /** The model's mesh, as an identity: a pick belongs to its model. */
  mesh: object | null;
  compare: CompareSource;
  /** B3b: the edit view of the picked layout, shown under its summary. */
  edit?: ComponentChildren;
  /**
   * B3b: the picked layout was edited by hand, or its edit view holds the primary. The summary shows `name` and the rows
   * of the layout as it stands (from the drawn connectors' volume, when known); the primary reads `primary` in place of
   * its own label and is disabled while `blocked`.
   */
  edited?: { name: string | null; rows: ((previewMm3: number | undefined) => FactRow[]) | null; primary: string | null; blocked: boolean };
  /** The picked layout's lock-plug line as it stands (`lockLineNow`, as the guided hooks card reads it); null for none. */
  lockLine: string | null;
  /** The picked layout as it stands has hooks or tabs further apart than was printed (`apartNow`, as the guided hooks card reads it). */
  apart: boolean;
  onRetry: () => void;
  /** Draws the comparison's layouts not drawn yet, in the background. */
  onFill: () => void;
  /** `seen`: only from the comparison's own drawing of its first column (the controller's previewLayout). */
  onPreview: (index: number, seen?: number) => void;
  onPick: (index: number) => void;
  onCompareAgain: () => void;
  onNewModel: () => void;
  onPrimary: () => void;
}) {
  const previews = useComparePreviews(compare);
  const placing = stage === 'place' || stage === 'connectors';
  const result = place?.result ?? null;
  const picked = pickedSuggestion({ place, layoutKind, comparePreview });
  const comparing = result !== null && result.suggestions.length > 0 && picked === null;
  const view = result && comparing ? comparison(result, systemId, use, (id) => previews.get(id)?.addedMm3, spacing) : null;
  const first = view?.columns.find((c) => c.index !== null)?.index ?? null;

  // A pick belongs to its model: a new mesh starts with nothing picked.
  const lastMesh = useRef(mesh);
  useEffect(() => {
    if (lastMesh.current === mesh) return;
    lastMesh.current = mesh;
    onNewModel();
  }, [mesh]);
  // The comparison's layouts are drawn in the background as soon as there are any, shown or not (the user may still be
  // at Use), so the table's filament cells and previews are ready early.
  useEffect(() => {
    if (comparing) onFill();
  }, [result, comparing, spacing]);
  // The comparison is shown, or its first column changed (new layouts, a new Use answer): the first column is the one
  // on the model, unless the user comes back to a pick (Compare the options again), which stays drawn. The effect runs
  // after the paint: a column the user points at in between stays drawn (`pointed`, read at render).
  const pointed = compare.pointed();
  const compared = comparePreview === null ? undefined : result?.suggestions[comparePreview];
  const again = layoutKind !== null && compared !== undefined && kindOf(compared) === layoutKind;
  // `opening`: this render is the one that effect follows, so the first column is the one about to be drawn. The
  // phone's cards open on the drawn layout's card; while opening, that is the first card, not the layout still on the
  // model from before (an answer clicked at Use shows the comparison in the same render that re-orders its columns).
  const opened = useRef<readonly unknown[]>([]);
  const opens: readonly unknown[] = [result, comparing, shown, first];
  const opening = shown && comparing && first !== null && !again && opens.some((d, i) => d !== opened.current[i]);
  useEffect(() => {
    opened.current = opens;
    if (!shown || !comparing || first === null) return;
    if (!again) onPreview(first, pointed);
  }, [result, comparing, shown, first]);

  const panel = (body: ComponentChildren, primary: boolean, help: string | null = null) => (
    <Panel
      step="hooks"
      shown={shown}
      question={HOOKS_QUESTION}
      help={help}
      testId="placement-step"
      busy={placing}
      stale={placing && place !== null}
      primary={
        primary
          ? { label: edited?.primary ?? hooksPrimary(slots), onClick: onPrimary, disabled: placing || !picked || place?.preview === null || edited?.blocked === true, testId: 'hooks-primary' }
          : null
      }
    >
      {body}
    </Panel>
  );
  if (!back?.confirmed || !mount) return panel(<p class="step-note">{HOOKS_WAITING}</p>, false);
  if (!place || !result) {
    const status = placing || stage !== null ? PLACE_FINDING : PLACE_STOPPED;
    return panel(
      <>
        <p class="step-note" id="placement-status" data-testid="placement-status">
          {status}
        </p>
        {stage === null && (
          <button
            type="button"
            class="button"
            data-testid="placement-retry"
            aria-describedby="placement-status"
            onClick={() => {
              // The button goes once the search starts: focus moves to the question first (§9.8).
              document.getElementById('q-hooks')?.focus();
              onRetry();
            }}
          >
            {PLACE_RETRY}
          </button>
        )}
      </>,
      false,
    );
  }
  if (result.suggestions.length === 0) {
    return panel(
      <>
        <p class="placement-count" data-testid="placement-count" aria-live="polite">
          {NO_LAYOUT}
        </p>
        {result.failure && (
          <>
            <p data-testid="placement-failure">{failureLine(result.failure, nameOf(systemId, result.connectorId))}</p>
            <p class="step-note" data-testid="placement-try">
              {tryLine(result.failure, (id) => nameOf(systemId, id))}
            </p>
          </>
        )}
      </>,
      false,
    );
  }
  if (view) {
    return panel(
      // Keyed by its layouts: new layouts start a new list (the phone's cards scroll back to the first).
      <HooksCompare key={view.columns.map((c) => c.id).join('|')} view={view} drawn={(opening && first !== null ? result?.suggestions[first]?.id : place.preview?.id) ?? null} picked={layoutKind} spacing={spacing} onPreview={onPreview} onPick={onPick} />,
      false,
      compareHelp(view.slots),
    );
  }
  if (!picked) return panel(null, false);
  // ── The picked layout. B3b's edit view (`edit`) goes under the summary. ──
  return panel(
    <div class="hooks-picked" data-testid="hooks-picked" data-kind={layoutKind} data-id={picked.id}>
      <h3 class="hooks-picked-name">
        <span data-testid="hooks-picked-name">{edited?.name ?? layoutName(result, systemId, picked)}</span>
        {/* Beta (copy/beta.ts): outside the name, a written space before it, so the name reads as it did. */}
        {apart && <> <BetaTag id="apart" /></>} · <Mark mark="you-chose" testId="hooks-picked-mark" />
      </h3>
      <FactsList rows={edited?.rows ? edited.rows(previews.get(picked.id)?.addedMm3) : pickedFacts(place, picked, previews.get(picked.id), spacing)} testId="hooks-picked-facts" />
      {lockLine !== null && <LockNotes line={lockLine} testId="hooks-picked-lock" />}
      <LayoutWarnings warnings={picked.warnings.map((w) => w.code)} testId="hooks-picked-warnings" />
      <SpacingNote spacing={spacing} />
      {edit}
      {place.preview === null && stage === null && (
        <>
          <p class="step-note" id="preview-status" data-testid="preview-status">
            {PREVIEW_STOPPED}
          </p>
          <button type="button" class="button" data-testid="preview-retry" aria-describedby="preview-status" onClick={onRetry}>
            {PREVIEW_RETRY}
          </button>
        </>
      )}
      <p class="hooks-again">
        <button
          type="button"
          class="button"
          data-testid="compare-again"
          onClick={() => {
            // The summary goes with the comparison: the focus moves to the question first (§9.8).
            document.getElementById('q-hooks')?.focus();
            onCompareAgain();
          }}
        >
          {COMPARE_AGAIN}
        </button>
      </p>
    </div>,
    true,
  );
}
