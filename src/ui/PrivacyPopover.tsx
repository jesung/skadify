import type { TargetedToggleEvent } from 'preact';
import { useState } from 'preact/hooks';
import { runSelfTest, type SelfTestRow } from '../app/selftest';
import { BadgeText } from './Header';

const POPOVER_ID = 'privacy-popover';

/** Opens the popover under the header as it is laid out: a narrow window wraps it taller than --header-h. */
function placeUnderHeader(event: TargetedToggleEvent<HTMLDivElement>): void {
  if (event.newState !== 'open') return;
  const popover = event.currentTarget;
  const bottom = popover.closest('header')?.getBoundingClientRect().bottom ?? 0;
  popover.style.top = `${Math.max(bottom, 0) + 4}px`;
}

/** The header badge and the popover it opens (DESIGN §2.5). */
export function PrivacyPopover({ probeWorker }: { probeWorker: () => Promise<{ fetchBlocked: boolean }> }) {
  const [rows, setRows] = useState<SelfTestRow[] | null>(null);
  const [running, setRunning] = useState(false);

  const run = async (): Promise<void> => {
    setRunning(true);
    try {
      setRows(await runSelfTest(probeWorker));
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <button type="button" class="badge" popovertarget={POPOVER_ID} data-testid="privacy-badge">
        <BadgeText />
      </button>
      <div
        id={POPOVER_ID}
        popover="auto"
        class="popover"
        aria-labelledby={`${POPOVER_ID}-title`}
        onBeforeToggle={placeUnderHeader}
      >
        <h2 id={`${POPOVER_ID}-title`} class="popover-title">
          How your model stays here
        </h2>
        <p>
          This page is served with a rule (<code>connect-src 'none'</code>) that makes your browser block every
          connection the page or its code tries to open to send or fetch data. The site’s own files, and links you
          click, still load. WebRTC is blocked the same way where your browser supports it, and switched off in our
          code everywhere.
        </p>
        <p>
          Open DevTools &gt; Network, drop a file, and watch: nothing is sent. Or switch to flight mode a few seconds
          after the page loads.
        </p>
        <button type="button" class="button" data-testid="selftest-run" disabled={running} onClick={run}>
          {running ? 'Running the self-test…' : 'Run self-test'}
        </button>
        {rows && (
          <ul class="selftest">
            {rows.map((row) => (
              <li key={row.label} class="selftest-row" data-testid="selftest-row" data-verdict={row.verdict}>
                <span>{row.label}</span>
                <span class="selftest-result">{row.text}</span>
              </li>
            ))}
          </ul>
        )}
        <a href="./privacy/">What this cannot protect against</a>
      </div>
    </>
  );
}
