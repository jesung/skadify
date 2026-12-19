// The privacy self-test (DESIGN §2.5): tries each way the page or a worker could send data
// and reports whether the browser refused it. A refused attempt never leaves the machine.
import { RTC_GLOBALS, SEND_BEACON } from '../names';
import { PROBE_URL, refused } from '../probe';

export type Verdict = 'blocked' | 'switched-off' | 'not-blocked' | 'failed';

export interface SelfTestRow {
  label: string;
  verdict: Verdict;
  text: string;
}

// A host that cannot exist.
const SOCKET_URL = 'wss://example.invalid';

const TEXT: Record<Verdict, string> = {
  blocked: 'Blocked by the browser',
  'switched-off': 'Switched off by this page',
  'not-blocked': 'Not blocked',
  failed: 'The test could not run',
};

const PAGE_PROBES: ReadonlyArray<readonly [label: string, attempt: () => void]> = [
  ['Fetch', () => void fetch(PROBE_URL, { cache: 'no-store' }).catch(() => {})],
  [
    'XHR',
    () => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', PROBE_URL);
      xhr.send();
    },
  ],
  ['WebSocket', () => void new WebSocket(SOCKET_URL)],
  [
    'Beacon',
    () => {
      const beacon = Reflect.get(navigator, SEND_BEACON) as (url: string, data: string) => boolean;
      beacon.call(navigator, PROBE_URL, '');
    },
  ],
];

const row = (label: string, verdict: Verdict, text = TEXT[verdict]): SelfTestRow => ({ label, verdict, text });

export async function runSelfTest(probeWorker: () => Promise<{ fetchBlocked: boolean }>): Promise<SelfTestRow[]> {
  const rows: SelfTestRow[] = [];
  // One at a time, so each report belongs to the attempt that caused it.
  for (const [label, attempt] of PAGE_PROBES) {
    rows.push(row(label, (await refused(document, attempt)) ? 'blocked' : 'not-blocked'));
  }
  const rtcGone = RTC_GLOBALS.every((name) => Reflect.get(globalThis, name) === undefined);
  rows.push(row('WebRTC', rtcGone ? 'switched-off' : 'not-blocked'));
  try {
    const { fetchBlocked } = await probeWorker();
    const hostNote = 'Not blocked: workers take the rule from the host’s response headers, and this host does not send them';
    rows.push(fetchBlocked ? row('Worker fetch', 'blocked') : row('Worker fetch', 'not-blocked', hostNote));
  } catch (e) {
    rows.push(row('Worker fetch', 'failed', `${TEXT.failed}: ${e instanceof Error ? e.message : String(e)}`));
  }
  return rows;
}
