import { useEffect, useRef, useState } from 'preact/hooks';
import { buildFeedback, type FeedbackContext } from '../app/feedback';
import {
  FEEDBACK_BUTTON,
  FEEDBACK_CANCEL,
  FEEDBACK_COMMENT_HINT,
  FEEDBACK_COMMENT_LABEL,
  FEEDBACK_CUT,
  FEEDBACK_FILE_NAME_LABEL,
  FEEDBACK_NEVER,
  FEEDBACK_OPEN,
  FEEDBACK_PLAIN,
  FEEDBACK_PREVIEW_LABEL,
  FEEDBACK_TITLE,
  FEEDBACK_WHAT_IS_SENT,
  VERSION_LINE,
} from '../app/strings';

/** What the dialog knows of the app: the names of the user's choices, and the file's name (offered, never added by itself). */
export interface FeedbackProps {
  context: FeedbackContext;
  fileName?: string | null;
  testId: string;
  class?: string;
}

/**
 * The Feedback button and its dialog (DESIGN §9.11). The dialog shows the exact text a new GitHub issue is filled in
 * with, read-only, beside an editable comment; "Open GitHub" is a plain anchor the user follows in a new tab (the page
 * makes no request, §2.2). A native modal dialog gives the focus trap, Esc, and the return of focus to the button.
 */
export function Feedback({ context, fileName, testId, class: className }: FeedbackProps) {
  const titleId = `${testId}-title`;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [withFile, setWithFile] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const onClose = (): void => setOpen(false);
    el.addEventListener('close', onClose);
    return () => el.removeEventListener('close', onClose);
  }, []);

  const show = (): void => {
    setOpen(true);
    dialog.current?.showModal();
  };
  // The browser's modal dialog keeps focus off the page but lets Tab reach its own chrome: wrap at the ends.
  const trapTab = (e: KeyboardEvent): void => {
    if (e.key !== 'Tab') return;
    const items = [...(dialog.current?.querySelectorAll<HTMLElement>('textarea, input, a[href], button') ?? [])];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const at = document.activeElement;
    if (e.shiftKey && at === first) (e.preventDefault(), last.focus());
    else if (!e.shiftKey && at === last) (e.preventDefault(), first.focus());
  };
  useEffect(() => {
    if (open) dialog.current?.querySelector<HTMLElement>('[data-testid="feedback-comment"]')?.focus();
  }, [open]);
  const close = (): void => dialog.current?.close();
  const feedback = open
    ? buildFeedback({
        version: VERSION_LINE,
        ...context,
        fileName: withFile && fileName ? fileName : undefined,
        comment,
      })
    : null;

  return (
    <>
      <button type="button" class={className ?? 'button'} data-testid={testId} onClick={show}>
        {FEEDBACK_BUTTON}
      </button>
      <dialog ref={dialog} class="feedback" aria-labelledby={titleId} data-testid={`${testId}-dialog`} onKeyDown={trapTab}>
        {feedback && (
          <>
            <h2 id={titleId} class="feedback-title">
              {FEEDBACK_TITLE}
            </h2>
            <p data-testid="feedback-plain">{FEEDBACK_PLAIN}</p>
            <p data-testid="feedback-sent">{FEEDBACK_WHAT_IS_SENT}</p>
            <label class="feedback-field">
              {FEEDBACK_COMMENT_LABEL}
              <textarea
                class="feedback-comment"
                data-testid="feedback-comment"
                rows={4}
                value={comment}
                aria-describedby={`${testId}-hint`}
                onInput={(e) => setComment(e.currentTarget.value)}
              />
            </label>
            <p class="feedback-note" id={`${testId}-hint`}>
              {FEEDBACK_COMMENT_HINT}
            </p>
            {fileName && (
              <label class="feedback-check">
                <input type="checkbox" data-testid="feedback-file" checked={withFile} onChange={(e) => setWithFile(e.currentTarget.checked)} />{' '}
                {FEEDBACK_FILE_NAME_LABEL}
              </label>
            )}
            <label class="feedback-field">
              {FEEDBACK_PREVIEW_LABEL}
              <textarea
                class="feedback-preview"
                data-testid="feedback-preview"
                readOnly
                rows={9}
                value={`Title: ${feedback.title}\n\n${feedback.body}`}
              />
            </label>
            {feedback.cut && (
              <p class="feedback-note" data-testid="feedback-cut">
                {FEEDBACK_CUT}
              </p>
            )}
            <p class="feedback-note">{FEEDBACK_NEVER}</p>
            <div class="feedback-actions">
              <a
                class="button feedback-primary"
                data-testid="feedback-open"
                href={feedback.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => queueMicrotask(close)}
              >
                {FEEDBACK_OPEN}
              </a>
              <button type="button" class="button" data-testid="feedback-cancel" onClick={close}>
                {FEEDBACK_CANCEL}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
