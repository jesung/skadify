// The fit-test page (B4; fable-review change 5): the lettered fit test for a board, with no model and outside the
// app. The geometry worker starts only when the test pieces are asked for; the result is saved per board through
// app/settings.ts, where the app finds it as Remembered.
import { useMemo, useState } from 'preact/hooks';
import { BOARD_NAME } from '../app/copy/boardName';
import { FIT_WORD, testedReason } from '../app/copy/fitWords';
import { FIT_PAGE_BOARD, FIT_PAGE_REMEMBERED, FIT_PAGE_TITLE, fitTestFailed, fitTestFor, fitTestWhat } from '../app/copy/fitTestPieces';
import { couponsFor, downloadCoupons } from '../app/coupons';
import { dayText, fitLetters, fitOfValue, normalValue, saveFit, slotFitBoard, wordOfValue } from '../app/fit';
import { BOARD_IDS, createSettingsStore, today, type BoardId } from '../app/settings';
import type { RpcClient } from '../rpc/client';
import type { GeomOps, Req, Res } from '../rpc/protocol';
import type { CouponState } from '../ui/CouponButton';
import { FitAdjustAlone } from '../ui/FitAdjust';
import { FitTestAlone } from '../ui/FitTest';
import { usePointerVerb } from '../ui/usePointer';
// The page's own copy of the fit test's styles (as ui/PageShell.tsx takes tokens and base).
import '../ui/styles/fitTest.css?page';
import '../ui/styles/fitAdjust.css?page';

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

type Call = Pick<RpcClient<GeomOps>, 'call'>['call'];
/**
 * The geometry worker for one call: started for it and ended with its answer. The page makes one call per download
 * and holds no session, so it needs none of the app's client (cancel, respawn, replay), and stays small (§3.4).
 */
const callOnce = ((op: string, args: unknown) =>
  new Promise<unknown>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/geom.worker.ts', import.meta.url), { type: 'module' });
    const end = (settle: () => void): void => {
      worker.terminate();
      settle();
    };
    worker.onmessage = ({ data }: MessageEvent<Res>) => {
      if ('progress' in data) return;
      end(() => (data.ok ? resolve(data.result) : reject(new Error(data.error.message))));
    };
    worker.onerror = () => end(() => reject(new Error('The worker stopped unexpectedly.')));
    worker.postMessage({ id: 1, op, args } satisfies Req);
  })) as unknown as Call;

export function FitTestPage() {
  const settings = useMemo(() => createSettingsStore(), []);
  const [board, setBoard] = useState<BoardId>(settings.settings.board ?? BOARD_IDS[0]);
  const [, setSaves] = useState(0);
  const [coupons, setCoupons] = useState<CouponState>({ busy: false, error: null });
  const verb = usePointerVerb();
  // Only what is in storage is called Remembered: a fit answered while remembering is off (owner decision 28) is not.
  // And only this board's own record: another board's stored fit says nothing of this one.
  const stored = settings.storedFit(board);
  const download = (): void => {
    setCoupons({ busy: true, error: null });
    downloadCoupons({ call: callOnce }, undefined, couponsFor(board)).then(
      () => setCoupons({ busy: false, error: null }),
      (e: unknown) => setCoupons({ busy: false, error: fitTestFailed(messageOf(e)) }),
    );
  };
  const save = (value: number, testedOn: string | null): boolean => {
    const saved = saveFit(settings, board, fitOfValue(board, value, testedOn)) === 'saved';
    setSaves((n) => n + 1);
    return saved;
  };
  return (
    <>
      <h1 data-testid="page-title">{FIT_PAGE_TITLE}</h1>
      <p data-testid="fit-test-what">{fitTestWhat(slotFitBoard(board))}</p>
      <fieldset class="fit-boards" data-testid="fit-page-boards">
        <legend>{FIT_PAGE_BOARD}</legend>
        {BOARD_IDS.map((id) => (
          <label key={id} class="fit-board">
            <input type="radio" name="fit-board" value={id} checked={id === board} autocomplete="off" data-testid={`fit-page-board-${id}`} onChange={() => setBoard(id)} />
            <span>{BOARD_NAME[id]}</span>
          </label>
        ))}
      </fieldset>
      <h2 data-testid="fit-page-heading">{fitTestFor(board)}</h2>
      {stored && stored.testedOn !== null && (
        <p class="fit-remembered" data-testid="fit-page-remembered">
          {`${FIT_WORD[wordOfValue(board, stored.value)]} · ${FIT_PAGE_REMEMBERED}: ${testedReason(dayText(stored.testedOn), board)}`}
        </p>
      )}
      <FitTestAlone
        board={board}
        verb={verb}
        coupons={coupons}
        // The sentence on what a fit test is stands over the board choice, above.
        what={false}
        // None of them fit: the slider, from this board's fit in use or its Normal; the value is saved untested. The
        // fit in use is the settings' own copy, which holds a value that could not be saved too (remembering off, or
        // no storage): the slider goes on from where the user left it.
        adjust={(fresh) => (
          <FitAdjustAlone key={`${board} ${fresh}`} board={board} value={settings.settings.fit?.[board]?.value ?? normalValue(board)} onValue={(value) => save(value, null)} />
        )}
        onDownload={download}
        onLetter={(letter) => {
          const piece = fitLetters(board).find((l) => l.letter === letter);
          return piece ? save(piece.value, today()) : null;
        }}
      />
    </>
  );
}
