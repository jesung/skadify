// The checks of tools/verify-live.mjs (DESIGN §12.3), pure so test/unit/verify-live.test.ts runs them without a
// network: that a host serves exactly this build (every file's sha256 against dist/BUILD.txt) with the headers of
// dist/_headers. A developer tool: nothing under src/ imports it.
import { createHash } from 'node:crypto';
import { headersFor, type HeaderRule } from './headers.ts';

/** What one GET answered; `headers` as fetch's Headers.get gives them (repeats joined with ", "). */
export interface Answer {
  status: number;
  headers: { get(name: string): string | null };
  body: Uint8Array;
}

/** "<sha256>  /<path>" lines → [path, sha256]. */
export function parseBuild(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const m = /^([0-9a-f]{64}) {2}(\/\S+)$/.exec(line);
    if (!m) throw new Error(`BUILD.txt: unreadable line: ${line}`);
    out.push([m[2] as string, m[1] as string]);
  }
  return out;
}

/**
 * The URL path a file is requested at: a page at its directory (`/index.html` → `/`, `/x/index.html` → `/x/`),
 * since Cloudflare's default HTML handling redirects the `index.html` form; every other file at its own path.
 */
export function urlPathOf(file: string): string {
  return file.endsWith('/index.html') ? file.slice(0, -'index.html'.length) : file;
}

/** Files of BUILD.txt that a host consumes rather than serves. */
export const NOT_SERVED = new Set(['/_headers']);

const TYPE_OF: Record<string, RegExp> = {
  '.html': /^text\/html\b/i,
  '.js': /^(text|application)\/javascript\b/i,
  '.css': /^text\/css\b/i,
};

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The problems with one file's answer, each a line naming the URL path; none means it is this build's file. */
export function checkFile(file: string, expectedSha: string, rules: readonly HeaderRule[], answer: Answer): string[] {
  const path = urlPathOf(file);
  const problems: string[] = [];
  if (answer.status !== 200) {
    const where = answer.headers.get('location');
    return [`${path}: status ${answer.status}${where ? ` (Location: ${where})` : ''}, expected 200`];
  }
  const got = sha256(answer.body);
  if (got !== expectedSha) problems.push(`${path}: sha256 ${got.slice(0, 12)}…, BUILD.txt has ${expectedSha.slice(0, 12)}…`);
  for (const [name, value] of Object.entries(headersFor(rules, path))) {
    const actual = answer.headers.get(name);
    if (actual === null) problems.push(`${path}: no ${name} header, expected "${value}"`);
    else if (actual !== value) problems.push(`${path}: ${name} is "${actual}", expected "${value}"`);
  }
  const ext = /\.[a-z]+$/i.exec(file)?.[0].toLowerCase() ?? '';
  const type = TYPE_OF[ext];
  const contentType = answer.headers.get('content-type') ?? '';
  if (type && !type.test(contentType)) problems.push(`${path}: Content-Type "${contentType}" for a ${ext} file`);
  if ((ext === '.html' || ext === '.js') && Buffer.from(answer.body).includes('/cdn-cgi/')) {
    problems.push(`${path}: contains "/cdn-cgi/" (a host feature injects into the site)`);
  }
  return problems;
}

/** /BUILD.txt as served: the same bytes as the local one. */
export function checkBuildFile(local: Uint8Array, answer: Answer): string[] {
  if (answer.status !== 200) return [`/BUILD.txt: status ${answer.status}, expected 200`];
  return Buffer.from(answer.body).equals(Buffer.from(local)) ? [] : ['/BUILD.txt: differs from the local dist/BUILD.txt (another build is deployed)'];
}
