// The guided flow's cards (app/guided.ts; storyboard in docs/launch/design/storyboard): one card over the 3D view per
// decision. skadify chooses, shows the choice on the part, and asks for one press ("Looks good!"); "No, this isn't
// right" opens the way to change it. Everything is the controller's: this file holds no answer of its own.
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Controller } from '../app/controller';
import { slotBoard, type FlowView } from '../app/flow';
import { autoStep, guidedFlags, guidedScreen, scanHeld, setGuidedFlags, watchGuided } from '../app/guided';
import { requestSampleShapes, SAMPLE_IDS, type SampleShapes } from '../app/sample';
import { exampleOf, noHookFits, seatIsOwn, sideReason } from '../app/side';
import type { AppState, StepId } from '../app/store';
import { BOARD_BETA, BOARD_CARDS, BOARD_QUESTION } from '../app/copy/board';
import { MODEL_FORMATS } from '../app/copy/model';
import * as G from '../app/copy/guided';
import { stepName } from '../app/copy/frame';
import { RELOAD_ACTION } from '../app/errors';
import { VIEW_RELOAD } from '../app/strings';
import type { BoardId } from '../app/settings';
import { DeviceNote } from './DeviceNote';
import { openFilePicker } from './DropZone';
import { Footer } from './Footer';
import { Card, Decline, Go, Key, Link, Stopped, useSecondPress } from './GuidedParts';
import type { Later } from './LaterSteps';
import './styles/guided.css';

/** The three boards, drawn: a patch of each one's holes. */
function BoardPicture({ id }: { id: BoardId }) {
  const holes: ComponentChildren[] = [];
  if (id === 'skadis') {
    for (let k = -4; k <= 4; k++) for (let j = -2; j <= 2; j++) {
      const x = 100 + (j * 40 + (k & 1 ? 20 : 0)) * 1.25;
      const y = 100 - k * 20 * 1.25;
      holes.push(<rect x={x - 3.2} y={y - 9.5} width="6.4" height="19" rx="3.2" />);
    }
  } else if (id === 'multiboard') {
    const r = 13;
    const c = r * 0.414;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const x = 20 + i * 40;
      const y = 20 + j * 40;
      holes.push(<polygon points={[[-c, -r], [c, -r], [r, -c], [r, c], [c, r], [-c, r], [-r, c], [-r, -c]].map(([a, b]) => `${x + (a ?? 0)},${y + (b ?? 0)}`).join(' ')} />);
      if (i < 4 && j < 4) holes.push(<circle cx={x + 20} cy={y + 20} r="4" />);
    }
  } else {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) holes.push(<rect x={11 + i * 46} y={11 + j * 46} width="40" height="40" rx="6" />);
  }
  return (
    <svg class="g-board-pic" viewBox="0 0 200 200" aria-hidden="true">
      <rect width="200" height="200" class="g-board-bg" />
      <g class="g-board-holes">{holes}</g>
    </svg>
  );
}

/** The step names across the top: done ones open again. */
export function GuidedSteps({ view, onOpen, hasModel }: { view: FlowView; onOpen: (id: StepId) => void; hasModel: boolean }) {
  const status = (id: StepId): string => view.steps.find((s) => s.id === id)?.status ?? 'none';
  const { shown, slots } = view;
  const items: { key: string; name: string; now: boolean; done: boolean; open: StepId }[] = [
    { key: 'board', name: G.G_STEPS.board, now: shown === 'board', done: status('board') === 'done', open: 'board' },
    { key: 'part', name: G.G_STEPS.part, now: shown === 'model' || shown === 'side' || shown === 'hangs', done: status('hangs') === 'done', open: 'hangs' },
    ...(slots ? [] : [{ key: 'use', name: G.G_STEPS.use, now: shown === 'use', done: status('use') === 'done', open: 'use' as StepId }]),
    { key: 'hooks', name: slots ? G.G_STEPS.slots : G.G_STEPS.hooks, now: shown === 'hooks', done: status('hooks') === 'done', open: 'hooks' },
    { key: 'download', name: G.G_STEPS.download, now: shown === 'fit' || shown === 'print' || shown === 'review', done: false, open: 'review' },
  ];
  return (
    <nav class="g-steps" aria-label={G.G_STEPS_LABEL} data-testid="g-steps">
      <ol>
        {items.map((it, i) => (
          <li key={it.key} class={it.now ? 'g-step-now' : it.done ? 'g-step-done' : ''}>
            <button type="button" disabled={!it.done || it.now} aria-current={it.now ? 'step' : undefined} data-testid={`g-step-${it.key}`} onClick={() => onOpen(it.open)}>
              <span class="g-step-num" aria-hidden="true">
                {it.done && !it.now ? '✓' : i + 1}
              </span>
              <span class="g-step-name">{it.name}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function useFlags() {
  const [, tick] = useState(0);
  useEffect(() => watchGuided(() => tick((n) => n + 1)), []);
  return guidedFlags();
}

/**
 * The drop card's three samples (owner, 2026-12-18), each with a small picture of its model above its name once the
 * shapes chunk is here: App asks for it when idle, and this card, shown only after a board is picked, asks for the same
 * request. Until then, or if it fails, the names stand alone; a click then shows the error as before.
 */
function SampleButtons({ controller }: { controller: Controller }) {
  const [shapes, setShapes] = useState<SampleShapes | null>(null);
  // A failed request leaves the names alone. A state set after the card has gone is ignored.
  useEffect(() => void requestSampleShapes().then(setShapes, () => {}), []);
  return (
    <div class="g-row g-samples" role="group" aria-labelledby="g-samples-label" data-testid="g-samples">
      {SAMPLE_IDS.map((id) => {
        const picture = shapes?.sampleDrawing(id);
        return (
          <button key={id} type="button" class="button g-sample" data-testid={`g-sample-${id}`} onClick={() => void controller.loadSample(id)}>
            {picture && (
              <svg class="g-sample-pic" viewBox={picture.viewBox} aria-hidden="true" focusable="false">
                {picture.faces.map((f, i) => (
                  <path key={i} d={f.d} fill={f.fill} stroke={f.fill} />
                ))}
              </svg>
            )}
            <span>{G.G_SAMPLE_LABEL[id]}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Guided({
  state,
  view,
  controller,
  later,
  laterFailed,
  onFile,
}: {
  state: AppState;
  view: FlowView;
  controller: Controller;
  /** The later steps' chunk, once it has loaded: its cards are drawn from it. */
  later: Later | null;
  /** The chunk could not be loaded (`laterStepsFailed`): its cards say to reload. */
  laterFailed: boolean;
  onFile: (file: File) => void;
}) {
  const flags = useFlags();
  // Just after "Remove them" or "Keep them" was pressed (§8.2, §8.4): what stands where they stood, Cancel on the
  // waiting card or the seat card's "Looks good!" and "No, this isn't right" (its button to the card holds itself), is
  // disabled for as long as the press could be followed by a double click's second.
  const second = useSecondPress();
  const [alts, setAlts] = useState(false);
  const screen = guidedScreen(state, view, flags);
  const { shown, slots } = view;
  const { back, mount, busy, phase } = state;

  // One step per state, answered by skadify itself (app/guided.ts). After the paint: the state it answers is on screen.
  const auto = autoStep(state, view, flags);
  useEffect(() => {
    if (!auto) return;
    if (auto.do === 'model') controller.autoAnswerModel();
    else if (auto.do === 'side') controller.confirmSide();
    else if (auto.do === 'fit') controller.confirmFit();
    else if (auto.do === 'print') controller.confirmPrint();
    else if (auto.do === 'pick') void controller.pickLayout(auto.index);
  });
  // The seat card's example: the pose shown has none yet, so it is asked for once Hangs is shown, and again after every
  // turn. Looks good! waits for it (`canConfirmHangs`).
  const wanted = shown === 'hangs' && phase === 'ready' && mount !== null && back !== null && back.confirmed !== true && exampleOf(state, controller.example()) === null;
  useEffect(() => {
    if (wanted) void controller.exampleFor();
  }, [wanted, mount]);
  // The after card ends once the download card is not the step shown (another step, another file); `/` is mounted for
  // the page's life, so it sees every change. A no-op unless the part was downloaded.
  useEffect(() => {
    if (shown !== 'review') controller.backToReview();
  }, [shown, state.downloaded]);
  // The flags belong to their cards: leaving the seat card ends fixing; leaving Hooks ends hand placing and the list.
  const seat = shown === 'hangs' || shown === 'side';
  useEffect(() => {
    if (!seat && flags.fixing) setGuidedFlags({ fixing: false });
    if (shown !== 'side' && flags.list) setGuidedFlags({ list: false });
    if (shown !== 'hooks' && (flags.manual || alts)) {
      setGuidedFlags({ manual: false });
      setAlts(false);
    }
  }, [seat, shown]);
  // A new card: the focus moves to its title, so it is read first.
  const card = useRef<HTMLDivElement>(null);
  const last = useRef(screen);
  useLayoutEffect(() => {
    if (last.current === screen) return;
    last.current = screen;
    card.current?.querySelector<HTMLElement>('#g-title')?.focus({ preventScroll: true });
  }, [screen]);
  // The wait card's Cancel goes away with `busy`, and the card may stay (the analysis ended, the scan for old connectors
  // is still out; §8.4). When Cancel had the focus, it goes to the card's title, not to the page. A focus the user took
  // off Cancel while it was there (a click on the page, which gives it to nothing) is left where it is.
  const cancel = useRef<HTMLButtonElement>(null);
  const onCancel = useRef(false);
  useEffect(() => {
    const onFocus = (e: FocusEvent): void => {
      onCancel.current = cancel.current !== null && e.target === cancel.current;
    };
    const onBlur = (e: FocusEvent): void => {
      if (e.target === cancel.current && cancel.current?.isConnected) onCancel.current = false;
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onBlur);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onBlur);
    };
  }, []);
  const idle = busy === null;
  useLayoutEffect(() => {
    if (!idle || !onCancel.current) return;
    onCancel.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) card.current?.querySelector<HTMLElement>('#g-title')?.focus({ preventScroll: true });
  }, [idle]);
  // The wait card that holds the seat card for the scan of the part shown (app/guided.ts's `scanHeld`), told from any
  // other wait by the same rule.
  const held = screen === 'wait' && seat && back !== null && scanHeld(state, flags);

  let body: ComponentChildren = null;
  if (screen === 'board') {
    const lit = controller.pickedBoard();
    body = (
      <div class="g-full" data-testid="g-board">
        <h2 id="g-title" class="g-title g-title-big" tabIndex={-1}>
          {BOARD_QUESTION}
        </h2>
        <p class="g-help">{G.G_BOARD_HELP}</p>
        <div class="g-boards">
          {BOARD_CARDS.map((b) => (
            <button key={b.id} type="button" class={`g-board${lit === b.id ? ' g-board-lit' : ''}`} data-testid={`g-board-${b.id}`} onClick={() => void controller.answerBoard(b.id)}>
              <BoardPicture id={b.id} />
              <span class="g-board-name">
                {b.title}
                {b.beta && <span class="g-beta">{BOARD_BETA}</span>}
              </span>
              <span class="g-board-line">{lit === b.id && state.remembered.board ? G.G_BOARD_LAST : b.line}</span>
            </button>
          ))}
        </div>
        {/* Owner decision 28: the paragraph about this device sits beside the control whose choice is stored. */}
        <div class="g-device">
          <DeviceNote />
        </div>
        <Footer />
      </div>
    );
  } else if (screen === 'drop') {
    body = (
      <div class="g-drop" data-testid="g-drop">
        <h2 id="g-title" class="g-title g-title-big" tabIndex={-1}>
          {G.G_DROP_TITLE}
        </h2>
        <p class="g-help">
          {MODEL_FORMATS} {G.G_DROP_HELP}
        </p>
        <div class="g-row">
          <button type="button" class="button button-primary" data-testid="g-choose" onClick={() => openFilePicker(onFile)}>
            {G.G_DROP_CHOOSE}
          </button>
        </div>
        {/* Owner, 2026-12-18: the three samples, named, below Choose a file. */}
        <p id="g-samples-label" class="g-samples-label">
          {G.G_DROP_SAMPLES}
        </p>
        <SampleButtons controller={controller} />
        {state.model !== null && <Link label={G.G_DROP_KEEP} testId="g-keep" onClick={() => controller.closeStep()} />}
      </div>
    );
  } else if (screen === 'stopped') {
    // The analysis was stopped or failed: nothing is under way, and nothing else on screen starts it again.
    body = <Stopped onRetry={() => void controller.retry()} />;
  } else if (screen === 'reading' || screen === 'wait') {
    // The work can be cancelled while it is under way (`busy`), as the status strip's Cancel does, which the bar
    // covers. While the seat card is held for the scan the chunk draws the wait in the spinner's place: the scan is the
    // chunk's, and so are its clock, its sentence and its bar. The card stays this one from the analysis to the scan's
    // answer, so the focus on its title is kept. Before the chunk has arrived the wait is plain.
    body = (
      <Card
        title={screen === 'reading' ? G.G_READING : G.G_WORKING}
        testId="g-wait"
        primary={
          busy !== null && (
            <button type="button" class="button" data-testid="g-cancel" ref={cancel} disabled={second} onClick={() => controller.cancel()}>
              {G.G_CANCEL}
            </button>
          )
        }
      >
        {held && later ? <later.ScanWait state={state} controller={controller} /> : <span class="g-spinner" aria-hidden="true" />}
      </Card>
    );
  } else if (screen === 'pick-side') {
    body = (
      <Card title={G.G_FIX_TITLE} help={G.G_PICK_SIDE_HELP} testId="g-pick-side" back={() => controller.openStep('model')}>
        <Link label={G.G_SIDE_LIST} testId="g-side-list" onClick={() => setGuidedFlags({ list: true })} />
        {later && <later.OldMountButton state={state} controller={controller} />}
      </Card>
    );
  } else if (screen === 'seat') {
    const none = noHookFits(state, controller.example());
    // In the ready phase this card comes only with the scan for old connectors ended for the part shown, and with a
    // find of it answered or kept (the wait card holds it until then, `scanHeld`), so no side is accepted before the
    // question was asked; the test of `found` here says the first half once more. A chunk that failed to load is not waited for: no scan will come.
    const can = shown === 'hangs' && phase === 'ready' && busy === null && controller.canConfirmHangs() && (later ? state.found?.model === state.model : laterFailed);
    const fixing = flags.fixing || none;
    const suggested = back !== null && seatIsOwn(back, state.up);
    body = (
      <Card
        title={fixing ? G.G_FIX_TITLE : G.G_SEAT_TITLE}
        // A side that is first because old connectors were cut off it is claimed as a side only: its way up may be the
        // removed lips' (§6.7), which the card does not say.
        help={none ? G.G_SEAT_NO_HOOKS : fixing ? G.G_FIX_HELP : !suggested ? G.G_SEAT_CHOSEN : back.candidates[0]?.cut !== undefined ? G.G_SEAT_CUT : G.seatHelp(sideReason(back.candidates, slotBoard(state.choice.system)))}
        testId="g-seat"
        // The chunk's line (§8.4): what skadify took off the part, said where the part is shown again (owner decision
        // 20), with the way back. Nothing is said here of what the scan found: a find is shown and asked about on a
        // card of its own before this one, and the bar's button opens that card again.
        notes={later && state.model?.removed && <later.RemovedNote state={state} controller={controller} />}
        attention={none}
        // Back leaves the detour first; from the card itself it is the file.
        back={() => (flags.fixing ? setGuidedFlags({ fixing: false }) : controller.openStep('model'))}
        legend={
          <Key
            testId="g-key"
            items={[
              { mark: 'side', name: G.G_KEY_SIDE },
              { mark: 'up', name: G.G_KEY_UP },
              ...(none ? [] : [{ mark: 'example' as const, name: G.keyExample(slots) }]),
            ]}
          />
        }
        primary={<Go testId="g-seat-good" disabled={!can || none || second} onClick={() => void controller.confirmHangs()} />}
      >
        {/* Held, as "Looks good!" and the button are, while a press could be the second of a double click on "Keep
            them" or "Remove them" (GuidedParts' `useSecondPress`). And, as they are, disabled outside the ready phase:
            under an error banner a find of this part has not been asked about yet (the wait and its card come once the
            banner is dismissed), and the detour would lead past the question. */}
        {!fixing && <Decline label={G.G_NOT_RIGHT} testId="g-seat-no" disabled={second || phase !== 'ready'} onClick={() => setGuidedFlags({ fixing: true })} />}
        {fixing && mount !== null && (
          <div class="g-rotate" role="group" aria-label={G.G_ROTATE_LABEL} data-testid="g-rotate">
            <button type="button" class="button" title={G.G_ROTATE_CCW} aria-label={G.G_ROTATE_CCW} data-testid="g-rotate-ccw" disabled={busy !== null} onClick={() => void controller.turnHangs(90)}>
              {G.G_ROTATE_CCW_SHORT}
            </button>
            <button type="button" class="button" title={G.G_ROTATE_CW} aria-label={G.G_ROTATE_CW} data-testid="g-rotate-cw" disabled={busy !== null} onClick={() => void controller.turnHangs(-90)}>
              {G.G_ROTATE_CW_SHORT}
            </button>
            <button type="button" class="button" title={G.G_FLIP} aria-label={G.G_FLIP} data-testid="g-flip" disabled={busy !== null} onClick={() => void controller.turnHangs(180)}>
              {G.G_FLIP_SHORT}
            </button>
          </div>
        )}
        {fixing && (
          <Link
            label={G.G_SIDE_LIST}
            testId="g-side-list"
            onClick={() => {
              controller.openStep('side');
              setGuidedFlags({ list: true });
            }}
          />
        )}
        {/* The button that opens the card that removes old connectors: on every state of this card (the plain card, the
            detour, the card that asks for another side), last in the bar's middle. The chunk's; not drawn without it. */}
        {later && <later.OldMountButton state={state} controller={controller} />}
      </Card>
    );
  } else if (screen === 'use' || screen === 'hooks' || screen === 'download' || screen === 'after' || screen === 'old-mount') {
    // These cards load with the later steps (DESIGN §3.4): in flight since the page was idle.
    // If it could not be loaded, a reload is what helps (Chromium keeps a failed module for the page's life), and the
    // earlier cards still work; the card is named as the old waiting panel was, by its step.
    body = later ? (
      <later.GuidedLater state={state} view={view} controller={controller} screen={screen} alts={alts} setAlts={setAlts} />
    ) : laterFailed ? (
      <Card
        title={stepName(view.shown, view.slots)}
        testId="g-later-failed"
        primary={
          <button type="button" class="button button-primary" data-testid="g-reload" onClick={() => location.reload()}>
            {VIEW_RELOAD}
          </button>
        }
      >
        <p role="alert">{RELOAD_ACTION}</p>
      </Card>
    ) : (
      <Card title={G.G_WORKING} testId="g-wait">
        <span class="g-spinner" aria-hidden="true" />
      </Card>
    );
  }
  return (
    <div class="guided" data-screen={screen} data-testid="guided" ref={card}>
      {body}
    </div>
  );
}
