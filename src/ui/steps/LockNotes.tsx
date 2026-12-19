// The lock-plug notes (fable-review change 2; GF14): under each layout of the comparison with room for a lock plug, in
// the picked layout's summary, and on the guided hooks card after "I pull things out of it often". In the `steps`
// chunk: HooksCompare, HooksStep and ui/GuidedLater.tsx import it.
import { LOCK_PLUG_LINK, LOCK_PLUG_UNTESTED, LOCK_PLUG_URL } from '../../app/copy/hooks';

/**
 * The room line (`lockRoomLine`), a plain link to plugs that fit, and that they are not test-printed. The link opens
 * another site in a new tab; the app never fetches it.
 */
export function LockNotes({ line, testId }: { line: string; testId?: string }) {
  return (
    <div class="lock-notes" data-testid={testId}>
      <p data-lock="height">{line}</p>
      <p>
        <a href={LOCK_PLUG_URL} target="_blank" rel="noreferrer noopener" data-lock="link">
          {LOCK_PLUG_LINK}
        </a>
      </p>
      <p data-lock="untested">{LOCK_PLUG_UNTESTED}</p>
    </div>
  );
}
