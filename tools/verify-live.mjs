// Checks that a host serves exactly this build with its headers (DESIGN §12.3): every file of dist/BUILD.txt is
// fetched and its sha256 compared (pages included, byte for byte: an injected script or a rewritten address changes
// the hash), every response must carry the headers dist/_headers gives its path with exactly those values (pages and
// the worker chunk the CSP and the security headers, /assets/* the immutable Cache-Control), and no HTML or JS may
// contain "/cdn-cgi/". /BUILD.txt itself must match the local one.
// A deploy tool run on a developer's machine; it is not part of the site and nothing under src/ imports it.
// Usage: node tools/verify-live.mjs [base-url] [--dist <dir>]
//   base-url  default http://localhost:4173 (tools/serve-dist.mjs's default port, `npm run preview`)
//   --dist    the build to compare with, default dist/ (its BUILD.txt and _headers)
// Exit 0 when everything matches, 1 with a list of problems, 2 on bad arguments or a missing BUILD.txt.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseHeaders } from './headers.ts';
import { checkBuildFile, checkFile, NOT_SERVED, parseBuild, urlPathOf } from './live-check.ts';

const usage = (message) => {
  console.error(`verify-live: ${message}\nusage: node tools/verify-live.mjs [base-url] [--dist <dir>]`);
  process.exit(2);
};

let parsed;
try {
  parsed = parseArgs({ allowPositionals: true, options: { dist: { type: 'string' } } });
} catch (e) {
  usage(e.message);
}
if (parsed.positionals.length > 1) usage('one base URL at most');
let base;
try {
  base = new URL(parsed.positionals[0] ?? 'http://localhost:4173');
} catch {
  usage(`not a URL: ${parsed.positionals[0]}`);
}
if (base.protocol !== 'http:' && base.protocol !== 'https:') usage(`not an http(s) URL: ${base}`);
const dist = parsed.values.dist ? resolve(parsed.values.dist) : fileURLToPath(new URL('../dist', import.meta.url));
const buildPath = join(dist, 'BUILD.txt');
if (!existsSync(buildPath)) usage(`no ${buildPath}: run npm run build first`);
if (!existsSync(join(dist, '_headers'))) usage(`no ${join(dist, '_headers')}: run npm run build first`);

const buildBytes = readFileSync(buildPath);
const files = parseBuild(buildBytes.toString('utf8'));
const rules = parseHeaders(readFileSync(join(dist, '_headers'), 'utf8'));

async function get(path) {
  const url = new URL(path.slice(1), base.href.endsWith('/') ? base : new URL(`${base.href}/`));
  const response = await fetch(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(60_000) });
  return { status: response.status, headers: response.headers, body: new Uint8Array(await response.arrayBuffer()) };
}

const problems = [];
let checked = 0;
console.log(`verify-live: ${base.href} against ${buildPath} (${files.filter(([f]) => !NOT_SERVED.has(f)).length} files to fetch)`);
for (const [file, sha] of files) {
  if (NOT_SERVED.has(file)) continue;
  const path = urlPathOf(file);
  try {
    const found = checkFile(file, sha, rules, await get(path));
    problems.push(...found);
    console.log(`${found.length === 0 ? 'ok  ' : 'FAIL'} ${path}`);
  } catch (e) {
    problems.push(`${path}: ${e.cause?.message ?? e.message}`);
    console.log(`FAIL ${path}`);
  }
  checked += 1;
}
try {
  const found = checkBuildFile(buildBytes, await get('/BUILD.txt'));
  problems.push(...found);
  console.log(`${found.length === 0 ? 'ok  ' : 'FAIL'} /BUILD.txt`);
} catch (e) {
  problems.push(`/BUILD.txt: ${e.cause?.message ?? e.message}`);
  console.log('FAIL /BUILD.txt');
}

if (problems.length === 0) {
  console.log(`verify-live: ok, ${checked} files and /BUILD.txt match this build, with their headers`);
} else {
  console.log(`\nverify-live: ${problems.length} problem(s):`);
  for (const p of problems) console.log(`  ${p}`);
  process.exitCode = 1;
}
