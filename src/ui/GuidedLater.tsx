// The guided cards of the later steps (Use, Hooks, Download and after it): in the `steps` chunk (DESIGN §3.4), imported
// only from ui/steps/steps.tsx. See ui/Guided.tsx for the cards of the first load.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Controller } from '../app/controller';
import type { FlowView } from '../app/flow';
import { setBoardT } from '../app/boardThickness';
import { boardTBuilt } from '../app/copy/boardThickness';
import { autoPick, setGuidedFlags, type GuidedScreen } from '../app/guided';
import { autoReason, layoutThumb, narrowedWidth, type LayoutThumb } from '../app/guidedLater';
import { apartNow, editView, lockLineNow } from '../app/hookEdit';
import { hookAttention } from '../app/hookGround';
import { layoutName, pickedSuggestion } from '../app/layoutPick';
import type { AppState, Use } from '../app/store';
import { BUILD_FAILURE, EXPORT_FAILED_SHORT, EXPORT_FORMAT_LABEL, NO_LAYOUT, WEIGHT_UNTESTED } from '../app/strings';
import { USE_ANSWER, USE_QUESTION } from '../app/copy/use';
import * as G from '../app/copy/guidedLater';
import { mm } from '../app/copy/fitWords';
import { SIDEWAYS, sidewaysBuilt } from '../app/copy/sideways';
import { BetaTag } from './Beta';
import { BoardThicknessAgain } from './BoardThicknessAgain';
import { DeviceNote } from './DeviceNote';
import { Card, Decline, Go, Key, Link, Stopped } from './GuidedParts';
import { GuidedTips } from './GuidedTips';
import { LockNotes } from './steps/LockNotes';
import './styles/guidedLater.css';

/**
 * A screen too short for the download card's heading to hold the sideways button and its line above the bar (a phone on
 * its side; a small phone with the browser's bars showing): there they stay in the bar. Measured from 320 px wide: at
 * 560 px high both are whole above the bar at every width (owner decision 90).
 */
const SHORT = '(max-height: 559.98px)';
function useShort(): boolean {
  const media = typeof matchMedia === 'function' ? matchMedia(SHORT) : null;
  const [short, setShort] = useState(media?.matches ?? false);
  useEffect(() => {
    if (!media) return;
    const update = (): void => setShort(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return short;
}

/** A layout's small picture: the side against the board, with its hooks (and feet, paler). */
function Thumb({ thumb }: { thumb: LayoutThumb }) {
  const { rect, marks } = thumb;
  const pad = 14;
  const xs = [rect.x0, rect.x1, ...marks.map((m) => m.x)];
  const zs = [rect.z0, rect.z1, ...marks.map((m) => m.z)];
  const [x0, x1, z0, z1] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad];
  return (
    <svg class="g-thumb" viewBox={`${x0} ${-z1} ${x1 - x0} ${z1 - z0}`} aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <rect x={x0} y={-z1} width={x1 - x0} height={z1 - z0} class="g-board-bg" />
      <rect x={rect.x0} y={-rect.z1} width={rect.x1 - rect.x0} height={rect.z1 - rect.z0} class="g-thumb-part" />
      {marks.map((m) => (
        <rect x={m.x - 4} y={-m.z - 9} width="8" height={m.foot ? 11 : 18} rx="2.5" class={m.foot ? 'g-thumb-foot' : 'g-thumb-hook'} />
      ))}
    </svg>
  );
}

// Light to heavy, from left to right (owner decision 56: "Usually things go from little to more, light to heavy").
const USES: readonly Exclude<Use, 'unsure'>[] = ['light', 'rarely', 'often'];

export function GuidedLater({
  state,
  view,
  controller,
  screen,
  alts,
  setAlts,
}: {
  state: AppState;
  view: FlowView;
  controller: Controller;
  screen: GuidedScreen;
  alts: boolean;
  setAlts: (on: boolean) => void;
}) {
  const short = useShort();
  const { slots } = view;
  const { mount, place, busy, use } = state;
  // Owner decision 20: a board thickness that is not the usual is named where the hooks are judged and where the file
  // is offered, as a warning (L4c2; owner, 2026-12-24). Skadis only: on a slot board a set thickness waits unnamed.
  const thick = setBoardT(state.choice.system, state.boardT);
  const thickLine =
    thick === null ? null : (
      <p class="card-warning" role="note" data-testid="g-board-t">
        {boardTBuilt(thick)}
      </p>
    );
  // Whether the card shown was given the line: the return visit's pop-up opens over such a card only (L4c2b).
  let named = false;
  const thickNote = (): typeof thickLine => {
    named = true;
    return thickLine;
  };
  let body: ComponentChildren = null;
  if (screen === 'use') {
    const pick = (answer: Use): void => {
      // Another answer than the one the hooks were picked for: they are picked again for it.
      // Whether Hooks was answered or its card still waits: a pick made for the old answer does not stand.
      // `layoutKind`, not the picked layout: while the layouts are found again there is none, and the kind would come back.
      const changed = answer !== use && (state.flow.answered.hooks === true || state.layoutKind !== null);
      const answeredHooks = state.flow.answered.hooks === true;
      controller.answerUse(answer);
      if (changed) {
        controller.forgetPick();
        // Hooks asks again, so the layout for the new answer is shown for its own press.
        if (answeredHooks) controller.compareAgain();
      }
    };
    body = (
      <Card title={USE_QUESTION} help={G.G_USE_HELP} testId="g-use" back={() => controller.openStep('hangs')} legend={<DeviceNote />}>
        <div class="g-answers">
          {USES.map((u) => (
            <button key={u} type="button" class={`g-answer${use === u ? ' g-answer-lit' : ''}`} data-testid={`g-use-${u}`} onClick={() => pick(u)}>
              {USE_ANSWER[u]}
            </button>
          ))}
        </div>
        <Link label={G.G_USE_SKIP} testId="g-use-unsure" onClick={() => pick('unsure')} />
      </Card>
    );
  } else if (screen === 'hooks') {
    const picked = pickedSuggestion(state);
    const attention = hookAttention(state);
    if (place !== null && place.result.suggestions.length === 0 && busy === null) {
      body = (
        <Card
          title={NO_LAYOUT}
          testId="g-hooks-none"
          primary={
            <button
              type="button"
              class="button button-primary"
              data-testid="g-other-side"
              onClick={() => {
                controller.openStep('hangs');
                setGuidedFlags({ fixing: true });
              }}
            >
              {G.G_OTHER_SIDE}
            </button>
          }
        />
      );
    } else if (!place && busy === null && state.phase !== 'loading') {
      // The search was stopped or failed: nothing is under way.
      body = <Stopped onRetry={() => void controller.retry()} />;
    } else if (!place || !picked || !mount) {
      body = (
        <Card title={G.G_HOOKS_FINDING} testId="g-wait">
          <span class="g-spinner" aria-hidden="true" />
        </Card>
      );
    } else if (alts && place.result.attach !== 'backer') {
      // skadify's pick is `autoLayout`'s, whether or not its reason applies (GF14).
      const ours = autoPick(place.result, use);
      body = (
        <Card
          title={G.G_ALTS_TITLE}
          help={G.G_ALTS_HELP}
          notes={thickNote()}
          testId="g-alts"
          back={() => setAlts(false)}
          primary={<Go testId="g-hooks-good" disabled={attention !== null} onClick={() => controller.confirmHooks()} />}
        >
          <div class="g-thumbs">
            {place.result.suggestions.map((s, i) => {
              const thumb = layoutThumb(s, mount);
              return (
                <button key={s.id} type="button" class={`g-alt${s === picked ? ' g-alt-lit' : ''}`} aria-pressed={s === picked} data-testid={`g-alt-${i}`} onClick={() => void controller.pickLayout(i)}>
                  {thumb && <Thumb thumb={thumb} />}
                  <span class="g-alt-name">{layoutName(place.result, state.choice.system, s)}</span>
                  {s === ours && use !== null && use !== 'unsure' && <span class="g-alt-note">{G.G_ALTS_OURS}</span>}
                </button>
              );
            })}
          </div>
          <Link label={G.manualLink(slots)} testId="g-manual" onClick={() => setGuidedFlags({ manual: true })} />
        </Card>
      );
    } else {
      // After "I pull things out of it often", the lock-plug notes of the layout as it stands, while it has room (GF14).
      // The drawer's summary reads the same (ui/steps/steps.tsx), so the two cannot differ.
      const lockLine = use === 'often' ? lockLineNow(state, state.phase === 'ready' ? editView(state) : null) : null;
      const thickHere = thickNote();
      const line = G.hooksLine(layoutName(place.result, state.choice.system, picked), autoReason(picked, use));
      // Beta (copy/beta.ts): the pill of a Skadis layout, as it stands, whose hooks or tabs are further apart than was
      // printed, after the help line's last word with a written space between. Nothing on a slot board: its board card
      // carries the tag. The drawer's summary reads the same `apartNow`.
      const tagged = !slots && apartNow(state);
      body = (
        <Card
          title={G.hooksTitle(slots)}
          help={
            attention ??
            (tagged ? (
              <>
                {line} <BetaTag id="apart" />
              </>
            ) : (
              line
            ))
          }
          attention={attention !== null}
          notes={
            (lockLine !== null || thickHere !== null) && (
              <>
                {lockLine !== null && <LockNotes line={lockLine} testId="g-hooks-lock" />}
                {thickHere}
              </>
            )
          }
          testId="g-hooks"
          back={() => controller.openStep(slots ? 'hangs' : 'use')}
          legend={<Key testId="g-key" items={[{ mark: 'hook', name: G.keyHooks(slots) }]} />}
          primary={<Go testId="g-hooks-good" disabled={attention !== null} onClick={() => controller.confirmHooks()} />}
        >
          <Decline
            label={G.G_NOT_RIGHT}
            testId="g-hooks-no"
            onClick={() => (place.result.attach === 'backer' || place.result.suggestions.length < 2 ? setGuidedFlags({ manual: true }) : setAlts(true))}
          />
        </Card>
      );
    }
  } else if (screen === 'download') {
    const build = place?.build ?? null;
    const format = EXPORT_FORMAT_LABEL[state.exportFormat];
    const other = state.exportFormat === 'stl' ? '3mf-merged' : 'stl';
    if (build && !build.ok) {
      body = (
        <Card
          title={BUILD_FAILURE[build.error.code] ?? EXPORT_FAILED_SHORT}
          testId="g-build-failed"
          back={() => controller.openStep('hooks')}
          primary={
            build.error.code === 'not-solid' ? (
              // No arrangement helps a part with gaps: another file does.
              <button type="button" class="button button-primary" data-testid="g-other-file" onClick={() => controller.openStep('model')}>
                {G.G_OTHER_FILE}
              </button>
            ) : (
              <button
                type="button"
                class="button button-primary"
                data-testid="g-try-another"
                onClick={() => {
                  controller.openStep('hooks');
                  setAlts(true);
                }}
              >
                {G.G_TRY_ANOTHER}
              </button>
            )
          }
        />
      );
    } else if (build === null && busy === null && state.phase !== 'loading') {
      // The build was stopped: nothing is under way.
      body = <Stopped onRetry={() => void controller.retry()} />;
    } else {
      const summary = build?.ok ? build.summary : null;
      // Owner, 2027-01-01: "Have a button that says my model will be printed sideways with supports". Skadis only. The
      // line under it is the shown build's own: what it was built at, never the button's state.
      const narrow = summary ? narrowedWidth(summary) : null;
      // Where the two stand (owner decision 90): in the card's heading, under the help line, so they fold with Minimize;
      // on a short screen (`useShort`) in the bar, before the links. The card lets the pointer through to the 3D view, so
      // in the heading the button takes it back, with room for its lit ring: by `style`, which Preact sets through the
      // CSSOM (DESIGN §2.2), since a rule in a stylesheet would be paid from the first load.
      const side = !slots && (
        <>
          <button
            type="button"
            class={`g-answer${controller.sideways ? ' g-answer-lit' : ''}`}
            style={short ? undefined : { pointerEvents: 'auto', margin: '6px 0' }}
            data-testid="g-sideways"
            aria-pressed={controller.sideways}
            aria-disabled={!summary || busy !== null}
            onClick={() => summary && busy === null && controller.setSideways(!controller.sideways)}
          >
            {SIDEWAYS}
          </button>
          <div class="card-warning" role="status" data-testid="g-sideways-line" hidden={!narrow}>
            {narrow && sidewaysBuilt(mm(narrow.built), mm(narrow.set - narrow.built))}
          </div>
        </>
      );
      body = (
        <Card
          title={summary ? G.G_READY : G.G_JOINING}
          help={`${G.G_AS_FILED} ${WEIGHT_UNTESTED}`}
          notes={
            <>
              {!short && side}
              {thickNote()}
            </>
          }
          testId="g-download"
          back={() => controller.openStep('hooks')}
          primary={
            <Go
              testId="g-download-go"
              label={G.downloadLabel(format)}
              disabled={!summary || busy !== null}
              onClick={() => void controller.exportFile()}
              icon={
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3v12m-5-5l5 5 5-5M4 20h16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              }
            />
          }
        >
          {short && side}
          <p class="g-links">
            <span>{G.G_ADJUST}</span>
            <Link label={G.fitLink(slots)} testId="g-fit" onClick={() => controller.changeFromReview('fit')} />
            <Link label={G.formatLink(EXPORT_FORMAT_LABEL[other])} testId="g-format" onClick={() => controller.setExportFormat(other)} />
          </p>
        </Card>
      );
    }
  } else if (screen === 'after') {
    body = (
      <Card
        title={G.savedTitle(controller.downloadedName() ?? '')}
        help={G.G_AFTER_HELP}
        testId="g-after"
        back={() => controller.backToReview()}
        backId="g-after-back"
        above={<GuidedTips state={state} controller={controller} />}
        primary={
          <button type="button" class="button button-primary" data-testid="g-another" onClick={() => controller.hangAnother()}>
            {G.G_ANOTHER}
          </button>
        }
      />
    );
  }
  return (
    <>
      {body}
      <BoardThicknessAgain controller={controller} thick={thick} named={named} />
    </>
  );
}
