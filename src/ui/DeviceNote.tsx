import { createContext } from 'preact';
import { useContext, useState } from 'preact/hooks';
import { SAVED } from '../app/copy/board';
import { DEVICE_FILE, DEVICE_NOT_REMEMBERED, DEVICE_WILL_REMEMBER, deviceRemembered, REMEMBER_CHANGE, REMEMBER_HREF, STORED_WORD } from '../app/copy/remember';
import { rememberState } from '../app/settings';

/** What the paragraph reads of the app; App provides it, so a step mounts `<DeviceNote />` with no props. */
export interface Device {
  /** What is stored on this device, by settings.ts's key names, read from storage (`controller.savedKeys()`). */
  saved: readonly string[];
  /** Forget, after its confirmation. */
  onForget: () => void;
}
export const DeviceContext = createContext<Device>({ saved: [], onForget: () => {} });

/**
 * One paragraph about this device (owner, 2026-12-17: "Why are there three lines that say overlapping things?
 * Consolidate into one continuous paragraph"), in one place per screen. It stands for the three lines it replaces: the
 * file stays here and nothing is uploaded; whether choices are remembered, and which are stored now, in plain words;
 * `Change`, to the switch on /privacy/ (a plain same-origin anchor in a new tab, so the model stays in this one); and
 * `Forget now` while something is stored, with its one confirmation, which says that remembering stays on.
 *
 * Owner decision 28: it sits beside the remembered controls from the start, in the Board, Use and Fit panels, and
 * `Change` is the simple means of objecting. On the other screens App shows it at the foot of the column (`foot`),
 * only while something is stored, as the saved line was. It is drawn from what is in storage at each render: App draws
 * again on a storage event and on a return from the back-forward cache (`controller.settingsChanged`).
 */
export function DeviceNote({ foot = false }: { foot?: boolean }) {
  const { saved, onForget } = useContext(DeviceContext);
  const [confirming, setConfirming] = useState(false);
  const on = rememberState() === 'on';
  const stored = on && saved.length > 0;
  if (foot && !stored) return null;
  const kind = foot ? 'saved-line device-note' : 'step-note device-note';
  if (confirming && stored) {
    return (
      <div class={`${kind} saved-confirm`} role="group" aria-label={SAVED.confirm} data-testid="saved-confirm">
        <p>
          {SAVED.confirm} {SAVED.after}
        </p>
        <div class="saved-actions">
          <button
            type="button"
            class="button"
            data-testid="saved-forget-yes"
            onClick={() => {
              setConfirming(false);
              onForget();
            }}
          >
            {SAVED.yes}
          </button>
          <button type="button" class="button" data-testid="saved-forget-no" onClick={() => setConfirming(false)}>
            {SAVED.no}
          </button>
        </div>
      </div>
    );
  }
  return (
    <p class={kind} data-testid="device-note" data-state={on ? 'on' : 'off'} data-saved={stored ? saved.join(' ') : ''}>
      {DEVICE_FILE} {stored ? deviceRemembered(saved.map((key) => STORED_WORD[key] ?? key)) : on ? DEVICE_WILL_REMEMBER : DEVICE_NOT_REMEMBERED}{' '}
      <a class="remember-change" href={REMEMBER_HREF} target="_blank" rel="noreferrer noopener" data-testid="remember-change">
        {REMEMBER_CHANGE}
      </a>
      {stored && (
        <>
          <span aria-hidden="true"> · </span>
          <button type="button" class="link-button saved-forget" data-testid="saved-forget" onClick={() => setConfirming(true)}>
            {SAVED.forget}
          </button>
        </>
      )}
    </p>
  );
}
