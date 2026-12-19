// The self-test's test for a refused network attempt (DESIGN §2.5), shared by the page and
// the geometry worker. The evidence is the browser's violation report, never the attempt's
// outcome: a refused beacon still returns true, and a fetch or a socket fails offline, or
// to a host that cannot exist, whether or not it was refused.

/** The site's own icon, so an attempt that is not refused asks for nothing new. */
export const PROBE_URL = '/favicon.svg';
// How long to wait for the browser's report of a refused attempt.
const REPORT_TIMEOUT_MS = 1000;
// A refused attempt is reported once per policy (header and meta), all at about the same
// time; waiting this long keeps a duplicate report from counting for the next probe.
const REPORT_DRAIN_MS = 50;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts `attempt` and waits for an enforced connect-src violation reported on `scope`: the
 * document, or a worker's global scope (a worker reports its own).
 */
export async function refused(scope: EventTarget, attempt: () => void): Promise<boolean> {
  const listening = new AbortController();
  const report = new Promise<boolean>((resolve) => {
    scope.addEventListener(
      'securitypolicyviolation',
      (event) => {
        const { effectiveDirective, disposition } = event as SecurityPolicyViolationEvent;
        if (effectiveDirective === 'connect-src' && disposition === 'enforce') resolve(true);
      },
      { signal: listening.signal },
    );
    setTimeout(() => resolve(false), REPORT_TIMEOUT_MS);
  });
  try {
    attempt();
  } catch {
    // A browser that refuses synchronously reports the violation as well.
  }
  const blocked = await report;
  await sleep(REPORT_DRAIN_MS);
  listening.abort();
  return blocked;
}
