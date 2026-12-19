// tools/verify-live.mjs's checks (DESIGN §12.3), without a network or a build.
import { describe, expect, it } from 'vitest';
import { HEADERS_FILE } from '../../tools/csp.ts';
import { headersFor, parseHeaders } from '../../tools/headers.ts';
import { checkBuildFile, checkFile, parseBuild, sha256, urlPathOf, type Answer } from '../../tools/live-check.ts';

const rules = parseHeaders(HEADERS_FILE);
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/** An answer the way the host would give it: the headers serve-dist applies to `path`, plus `extra`. */
function answer(path: string, body: Uint8Array, type: string, extra: Record<string, string | null> = {}, status = 200): Answer {
  const map = new Map<string, string>(Object.entries(headersFor(rules, path)).map(([k, v]) => [k.toLowerCase(), v]));
  map.set('content-type', type);
  for (const [k, v] of Object.entries(extra)) {
    if (v === null) map.delete(k.toLowerCase());
    else map.set(k.toLowerCase(), v);
  }
  return { status, body, headers: { get: (name) => map.get(name.toLowerCase()) ?? null } };
}

const PAGE = bytes('<!doctype html><title>skadify</title>');
const WORKER = bytes('self.onmessage = () => {};');

describe('tools/verify-live', () => {
  it('reads BUILD.txt and requests a page at its directory', () => {
    expect(parseBuild(`${'a'.repeat(64)}  /index.html\n${'b'.repeat(64)}  /assets/x-1.js\n`)).toEqual([
      ['/index.html', 'a'.repeat(64)],
      ['/assets/x-1.js', 'b'.repeat(64)],
    ]);
    expect(() => parseBuild('nonsense\n')).toThrow(/unreadable/);
    expect(urlPathOf('/index.html')).toBe('/');
    expect(urlPathOf('/privacy/index.html')).toBe('/privacy/');
    expect(urlPathOf('/assets/geom.worker-1.js')).toBe('/assets/geom.worker-1.js');
  });

  it('passes a page and the worker chunk served as built, with the CSP, the security headers and their caching', () => {
    expect(checkFile('/privacy/index.html', sha256(PAGE), rules, answer('/privacy/', PAGE, 'text/html; charset=utf-8'))).toEqual([]);
    const worker = answer('/assets/geom.worker-1.js', WORKER, 'application/javascript');
    expect(worker.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(worker.headers.get('Content-Security-Policy')).toContain("connect-src 'none'");
    expect(checkFile('/assets/geom.worker-1.js', sha256(WORKER), rules, worker)).toEqual([]);
  });

  it('names a changed body, a missing, changed or doubled header, a wrong type, a redirect and /cdn-cgi/', () => {
    expect(checkFile('/index.html', sha256(PAGE), rules, answer('/', bytes('<!doctype html>changed'), 'text/html'))).toEqual([
      expect.stringMatching(/^\/: sha256 .* BUILD.txt has /),
    ]);
    expect(checkFile('/index.html', sha256(PAGE), rules, answer('/', PAGE, 'text/html', { 'Content-Security-Policy': null }))).toEqual([
      expect.stringMatching(/^\/: no Content-Security-Policy header/),
    ]);
    const csp = headersFor(rules, '/')['Content-Security-Policy'] ?? '';
    expect(checkFile('/index.html', sha256(PAGE), rules, answer('/', PAGE, 'text/html', { 'Content-Security-Policy': `${csp}, ${csp}` }))).toHaveLength(1);
    expect(checkFile('/assets/x-1.js', sha256(WORKER), rules, answer('/assets/x-1.js', WORKER, 'text/javascript', { 'Cache-Control': 'no-cache' }))).toEqual([
      '/assets/x-1.js: Cache-Control is "no-cache", expected "public, max-age=31536000, immutable"',
    ]);
    expect(checkFile('/assets/x-1.js', sha256(WORKER), rules, answer('/assets/x-1.js', WORKER, 'text/plain'))).toEqual([
      '/assets/x-1.js: Content-Type "text/plain" for a .js file',
    ]);
    expect(checkFile('/help/index.html', sha256(PAGE), rules, answer('/help/', PAGE, 'text/html', { Location: '/help' }, 307))).toEqual([
      '/help/: status 307 (Location: /help), expected 200',
    ]);
    const injected = bytes('<script src="/cdn-cgi/scripts/x.js"></script>');
    expect(checkFile('/index.html', sha256(injected), rules, answer('/', injected, 'text/html'))).toEqual([
      '/: contains "/cdn-cgi/" (a host feature injects into the site)',
    ]);
  });

  it('requires the served BUILD.txt to be the local one', () => {
    const local = bytes(`${'a'.repeat(64)}  /index.html\n`);
    expect(checkBuildFile(local, answer('/BUILD.txt', local, 'text/plain'))).toEqual([]);
    expect(checkBuildFile(local, answer('/BUILD.txt', bytes('other'), 'text/plain'))).toHaveLength(1);
  });
});
