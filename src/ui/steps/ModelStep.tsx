import { useRef, useState } from 'preact/hooks';
import { hasList, modelBanners, type ModelBanner } from '../../app/store';
import {
  BODIES_LEGEND,
  BODY_NOT_SOLID,
  count,
  FORMAT_LABEL,
  LAST_BODY_NOTE,
  MESH_LABEL,
  meshState,
  modelSize,
  PROXY_ACTION,
  proxyMessage,
  triangleCount,
  UNIT_LABEL,
  STAGE_LABEL,
  unitChoices,
  UNITS_LEGEND,
  unitSource,
} from '../../app/strings';
import type { ModelData, Unit } from '../../geom/types';
import type { StageName } from '../../rpc/protocol';
import { checkSize } from '../../app/sizeRule';
import { CHANGES_TITLE, changeTurned } from '../../app/copy/spacing';
import { Banner } from '../Banner';
import { Segmented } from '../controls/Segmented';
import { Mark } from '../Mark';
import { Panel } from '../Panel';
import {
  MODEL_CONTINUE,
  notSolidText,
  MODEL_QUESTION,
  MODEL_DETAILS,
  MODEL_STAGES_LABEL,
  READING_STAGES,
  SIZE_HELP,
  SIZE_KEEP,
  SIZE_QUESTION,
  sizeInches,
  sizeInchesReason,
  sizeLine,
  sizeWords,
  stageLine,
  unitChanged,
} from '../../app/copy/model';
import '../styles/steps/model.css';

/**
 * The stages of reading a file, in the panel, where the user is looking (combined spec §1 Progress): those passed and
 * the one running, from the existing stage labels.
 */
function Stages({ stage }: { stage: StageName | null }) {
  const seen = useRef<StageName[]>([]);
  if (stage && READING_STAGES.includes(stage) && seen.current[seen.current.length - 1] !== stage) {
    // A new read starts at `read` again.
    seen.current = stage === 'read' ? ['read'] : [...seen.current.filter((s) => s !== stage), stage];
  }
  const list: readonly StageName[] = seen.current.length > 0 ? seen.current : ['read'];
  return (
    <div role="status" data-testid="model-stages">
      <ol class="stages" aria-label={MODEL_STAGES_LABEL}>
        {list.map((s, i) => (
          <li key={s} class={i === list.length - 1 ? 'stage-now' : 'stage-done'} aria-current={i === list.length - 1 ? 'step' : undefined}>
            {stageLine(STAGE_LABEL[s])}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** [label, test id, value] (§9.2 C). */
function infoRows(model: ModelData, fileName: string): ReadonlyArray<readonly [string, string, string]> {
  return [
    ['File', 'model-file', fileName],
    ['Type', 'model-type', FORMAT_LABEL[model.format]],
    ['Size', 'model-size', modelSize(model.bbox)],
    ['Triangles', 'model-triangles', count(model.mesh.indices.length / 3)],
    ['Bodies', 'model-bodies', count(model.bodies.length)],
    [MESH_LABEL, 'model-mesh', meshState(model)],
  ];
}

/** What the user asked for while a model update runs: shown until the update settles (§9.3). */
interface Requested {
  unit: Unit | null;
  flags: readonly boolean[] | null;
}
const NONE: Requested = { unit: null, flags: null };

/**
 * Model (step 2; B1, combined spec §3), the guided flow's drawer for a file whose size is asked or that has a notice,
 * and for a file with a list when "Your part" in the step names opens it again (owner decision 84; before a file the
 * drop card asks for one, and the drawer never opens): one size line, and Continue, which the step
 * waits for (owner decision 17); while a file is read, its stages. A size that cannot be right (app/sizeRule.ts,
 * measured against the chosen board) is asked about in place of the step's question and holds Continue until it is
 * answered. Under the line: the model's table, the Units control, the body list and Replace model (DESIGN §9.2 C), then
 * the notices, below every control so that none moves under the pointer as a notice goes. While an update runs the
 * inputs show what was asked for, so a later click is read against it and none is lost. The component never answers
 * the step: only its primary does.
 */
export function ModelStep({
  shown,
  model,
  fileName,
  dismissed,
  system,
  locked,
  updating,
  loading,
  stage,
  onPrimary,
  onReplace,
  onUnit,
  onBody,
  onDismiss,
}: {
  model: ModelData | null;
  fileName: string | null;
  dismissed: readonly ModelBanner[];
  /** The chosen board: the size is measured against it. */
  system: string;
  /** Outside `ready`: the controls take no clicks. A model update does not lock them (§9.3). */
  locked: boolean;
  /** A model update is running (`busy.stage === 'update'`). */
  updating: boolean;
  shown: boolean;
  /** A file is being read, and the stage it is in. */
  loading: boolean;
  stage: StageName | null;
  /** Continue: answers the step and returns to the active step. */
  onPrimary: () => void;
  onReplace: () => void;
  onUnit: (unit: Unit) => void;
  onBody: (index: number, included: boolean) => void;
  onDismiss: (banner: ModelBanner) => void;
}) {
  const [requested, setRequested] = useState<Requested>(NONE);
  const units = useRef<HTMLFieldSetElement>(null);
  const replace = useRef<HTMLButtonElement>(null);
  if (!model) return null;
  const { unit, bodies } = model;
  // A request counts only while an update runs: one left over from an earlier update is never shown.
  const asked = updating ? requested : NONE;
  const shownUnit = asked.unit ?? unit.applied;
  const shownFlags = asked.flags ?? bodies.map((b) => b.included);
  const shownCount = shownFlags.filter(Boolean).length;
  const banners = modelBanners(model, dismissed);
  // The size, measured against the board; `ask`: it cannot be right, and the step asks before anything else.
  const size = checkSize(model, system, dismissed.includes('unit'));
  const ask = size?.ask ?? null;
  const notSolid = notSolidText(bodies);
  const proxy = banners.includes('proxy') ? model.proxy : null;
  // What skadify changed in the part, away from the file (owner decision 20): said here, where it applies. The unit
  // line, the worker's sentences (the repairs that change the shape, then the reader's notes), the triangles turned.
  // Shown by `hasList`, which holds the same three conditions.
  const changes = [...(unit.applied === (unit.declared ?? 'mm') ? [] : [unitChanged(unit.applied, unit.declared)]), ...model.notes, ...changeTurned(model.report.flipped)];

  /**
   * A banner button hands focus on before its banner can go (§9.8): to the unit's radio, or outside
   * `ready`, where the radios are disabled and cannot take focus, to Replace model.
   */
  const focusUnit = (u: Unit): void => {
    if (locked) replace.current?.focus();
    else units.current?.querySelector<HTMLInputElement>(`input[value="${u}"]`)?.focus();
  };
  const chooseUnit = (u: Unit): void => {
    setRequested({ ...asked, unit: u });
    onUnit(u);
  };
  // Read against what is shown, so a second click on a body undoes the first even before an answer.
  const toggleBody = (i: number): void => {
    const included = !shownFlags[i];
    setRequested({ ...asked, flags: shownFlags.map((f, k) => (k === i ? included : f)) });
    onBody(i, included);
  };

  return (
    <Panel
      step="model"
      shown={shown}
      question={ask ? SIZE_QUESTION : MODEL_QUESTION}
      help={ask ? SIZE_HELP : null}
      testId="model-step"
      busy={loading}
      primary={{ label: MODEL_CONTINUE, onClick: onPrimary, disabled: loading || ask !== null, testId: 'model-primary' }}
    >
      {loading && <Stages stage={stage} />}
      <p class="model-size-line" data-testid="model-size-line">
        {size ? sizeLine(size.size, size.holes) : sizeWords([model.bbox.max[0] - model.bbox.min[0], model.bbox.max[1] - model.bbox.min[1], model.bbox.max[2] - model.bbox.min[2]])}
      </p>
      {ask && (
        // The blocking question's two answers (the Units control below is the same answer by another way). Politely
        // announced; they sit above the table, so what takes their place under the pointer is never a control.
        <div class="size-question" role="status" data-testid="unit-banner">
          <button
            type="button"
            class="button size-answer"
            data-testid="unit-banner-use"
            disabled={locked}
            onClick={() => {
              chooseUnit('inch');
              focusUnit('inch');
            }}
          >
            <span class="size-answer-label">{sizeInches(ask.inches)}</span>
            <Mark mark="suggested" reason={sizeInchesReason(ask.holes)} testId="size-suggested" />
          </button>
          <button
            type="button"
            class="button size-answer"
            data-testid="unit-banner-keep"
            // In ready, a change to mm: it supersedes a pending inches answer. Outside ready none is pending.
            onClick={() => {
              focusUnit('mm');
              if (locked) onDismiss('unit');
              else chooseUnit('mm');
            }}
          >
            <span class="size-answer-label">{SIZE_KEEP}</span>
          </button>
        </div>
      )}
      {hasList(model) && (
        <div class="model-changes" data-testid="model-changes">
          <p class="field-label">{CHANGES_TITLE}</p>
          <ul class="step-note">
            {changes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      <details class="mount-details model-details" data-testid="model-details">
        <summary>{MODEL_DETAILS}</summary>
      <table class="info">
        <tbody>
          {infoRows(model, fileName ?? '').map(([label, testId, value]) => (
            <tr key={testId}>
              <th scope="row" class="label">
                {label}
              </th>
              <td class="num" data-testid={testId}>
                {value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </details>
      <Segmented
        legend={UNITS_LEGEND}
        name="unit"
        testId="model-units"
        options={unitChoices(unit).map((u) => ({ value: u, label: UNIT_LABEL[u] }))}
        value={shownUnit}
        disabled={locked}
        describedBy="model-units-source"
        fieldsetRef={units}
        onChange={chooseUnit}
      />
      <p class="step-note" id="model-units-source" data-testid="model-units-source">
        {unitSource(unit)}
      </p>
      {bodies.length > 1 && (
        <fieldset class="bodies" data-testid="model-body-list" disabled={locked}>
          <legend>{BODIES_LEGEND}</legend>
          {bodies.map((b, i) => {
            // The last included body cannot be left out (§9.2 E: the reason is shown with it).
            const last = shownFlags[i] === true && shownCount === 1;
            return (
              <label key={i} class="body-row">
                <input
                  type="checkbox"
                  data-testid={`body-${i}`}
                  checked={shownFlags[i]}
                  disabled={last}
                  autocomplete="off"
                  aria-describedby={last ? 'model-body-note' : undefined}
                  onChange={() => toggleBody(i)}
                />
                <span class="body-name" data-testid={`body-${i}-name`}>
                  {b.name}
                </span>
                <span class="num">{triangleCount(b.triCount)}</span>
                {!b.solid && <span class="body-flag">{BODY_NOT_SOLID}</span>}
              </label>
            );
          })}
          {shownCount === 1 && (
            <p class="step-note" id="model-body-note" data-testid="model-body-note">
              {LAST_BODY_NOTE}
            </p>
          )}
        </fieldset>
      )}
      <button type="button" class="button" data-testid="replace-model" ref={replace} onClick={onReplace}>
        Replace model
      </button>
      {notSolid !== null && <Banner tone="warn" testId="not-solid-banner" message={notSolid} />}
      {proxy && (
        <Banner
          tone="warn"
          testId="proxy-banner"
          message={proxyMessage(proxy.indices.length / 3, model.mesh.indices.length / 3)}
          action={PROXY_ACTION}
          onDismiss={() => {
            focusUnit(shownUnit);
            onDismiss('proxy');
          }}
        />
      )}
    </Panel>
  );
}
