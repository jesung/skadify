// Fails the build if dist/ could break the privacy promise or a size budget (DESIGN §2.2,
// §3.4), then writes dist/BUILD.txt: "<sha256>  /<path>" for every other file in dist/.
// Usage: node tools/check-dist.mjs
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { attr, entryScript, evaluationOrder, resolveIn, staticImports } from './dist-graph.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');

const BINARY = new Set(['.wasm', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.zip']);
const NO_STRING_SCAN = new Set(['_headers', 'BUILD.txt', 'THIRD_PARTY_LICENSES.txt']);
const FORBIDDEN = [
  'serviceWorker.register',
  'sendBeacon',
  'RTCPeerConnection',
  'webkitRTCPeerConnection',
  'RTCDataChannel',
  'dns-prefetch',
  'preconnect',
];
const DNS_META = '<meta http-equiv="x-dns-prefetch-control" content="off">';
const PREFETCH_REL = /dns-prefetch|preconnect|prefetch|prerender/i;
// gzip level 9, 1 KB = 1000 bytes; a file's size is its own gzip size.
// A page's size: its module script, every chunk that script imports statically (transitively) and its
// stylesheets. Every HTML file in dist/ needs an entry here (DESIGN §3.4).
// index.html: 75 (owner, 2026-12-23, with R1b2: 0.3 KB of room under 70 was bending plans; the rule that a later
// step's code lives in the steps chunk stays). Before it 70, since GF1 took the nine-step panels out of the first load
// (owner decision 44: 75 while they were in it).
const PAGE_BUDGET_KB = { 'index.html': 75, 'privacy/index.html': 30, 'help/index.html': 30, 'fit-test/index.html': 35 };
// viewer, steps: the chunk plus what it imports that index.html does not already load; geom.worker: its chunk.
const CHUNK_BUDGET_KB = { viewer: 250, steps: 40, 'geom.worker': 340, sampleShapes: 4 };
// The site's address: the pages' canonical links and the sitemap use it (each URL is also in tools/url-allowlist.txt).
const SITE = 'https://skadify.app/';
// Changing this list is a review decision: a new package in the bundle needs its licence read.
const BUNDLED_PACKAGES = ['fflate', 'manifold-3d', 'preact', 'three'];

const errors = [];
const fail = (file, message) => errors.push(`${file}: ${message}`);

/** Paths relative to dist/, with "/" separators. */
function walk(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`],
  );
}

const files = walk(dist)
  .filter((f) => f !== 'BUILD.txt')
  .sort((a, b) => (a < b ? -1 : 1));
const read = (f) => readFileSync(join(dist, f));
const isText = (f) => !BINARY.has(extname(f).toLowerCase());

const allowedUrls = new Set(
  readFileSync(join(root, 'tools/url-allowlist.txt'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#')),
);

const headerCsp = /^ {2}Content-Security-Policy: (.*)$/m.exec(read('_headers').toString())?.[1];
if (!headerCsp) fail('_headers', 'no Content-Security-Policy line');
const metaCsp = headerCsp
  ?.split('; ')
  .filter((d) => !d.startsWith('frame-ancestors '))
  .join('; ');

for (const f of files) {
  if (f.endsWith('.wasm') && !f.startsWith('third-party/')) fail(f, 'WASM outside third-party/ (a worker fell back to URL loading)');
  if (!isText(f)) continue;
  const text = read(f).toString('utf8');

  // Schemes are case-insensitive, and a slash may be escaped ("https:\/\/" in JSON or JS).
  for (const [url] of text.matchAll(/https?:(?:\\*\/){2}(?:[^\s"'`<>()\\]|\\+\/)*/gi)) {
    const normalised = url
      .replace(/\\+\//g, '/')
      .replace(/^https?/i, (scheme) => scheme.toLowerCase())
      .replace(/[.,;:]+$/, '');
    if (!allowedUrls.has(normalised)) fail(f, `URL not in tools/url-allowlist.txt: ${normalised}`);
  }

  if (f.endsWith('.html')) checkHtml(f, text);
  if (NO_STRING_SCAN.has(f)) continue;
  const scanned = f.endsWith('.html') ? text.split(DNS_META).join('') : text;
  for (const s of FORBIDDEN) if (scanned.includes(s)) fail(f, `forbidden string "${s}"`);
}

function checkHtml(f, html) {
  const csp = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(html);
  if (!csp) fail(f, 'no CSP meta');
  else if (attr(csp[0], 'content') !== metaCsp) fail(f, `CSP meta differs from _headers: ${csp[0]}`);
  const firstLoad = html.search(/<(script|link|style)\b/i);
  if (csp && firstLoad !== -1 && firstLoad < csp.index) fail(f, 'a <script>, <link> or <style> precedes the CSP meta');
  if (!html.includes(DNS_META)) fail(f, 'no x-dns-prefetch-control meta');
  // style-src 'self' and script-src 'self' (DESIGN §2.2): no inline style or script in any page, the content the build
  // renders into Help and Privacy (tools/prerender.ts) and the home page's <noscript> summary included.
  if (/<[a-z][^>]*\sstyle\s*=/i.test(html)) fail(f, 'an inline style= attribute (CSP style-src)');
  if (/<style\b/i.test(html)) fail(f, 'a <style> element (CSP style-src)');
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) if (attr(tag, 'src') === undefined) fail(f, `an inline script: ${tag}`);
  const charset = /<meta charset="?utf-8"?>/i.exec(html);
  if (!charset || Buffer.byteLength(html.slice(0, charset.index + charset[0].length)) > 1024) {
    fail(f, '<meta charset> missing or not within the first 1024 bytes');
  }
  for (const [tag] of html.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const url = attr(tag, 'src') ?? attr(tag, 'href');
    // A canonical link is the one absolute address allowed: no browser requests it, and the page loop checks its value.
    const canonical = /^<link\b/i.test(tag) && attr(tag, 'rel')?.toLowerCase() === 'canonical';
    if (url !== undefined && !canonical && (url.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(url))) fail(f, `non-relative URL in ${tag}`);
    const rel = attr(tag, 'rel');
    if (rel !== undefined && PREFETCH_REL.test(rel)) fail(f, `resource hint ${tag}`);
  }
}

const licences = files.includes('THIRD_PARTY_LICENSES.txt') ? read('THIRD_PARTY_LICENSES.txt').toString() : '';
const listed = [...licences.matchAll(/^==== (\S+) \S+ ====$/gm)].map((m) => m[1]).sort();
if (listed.join() !== BUNDLED_PACKAGES.join()) {
  fail('THIRD_PARTY_LICENSES.txt', `lists [${listed.join(', ')}], expected [${BUNDLED_PACKAGES.join(', ')}]`);
}

const kb = (bytes) => (bytes / 1000).toFixed(1);
const textOf = (f) => read(f).toString('utf8');

/** Prints the gzip size of a set of files and fails over budget. */
function checkBudget(label, budget, set) {
  const gz = set.reduce((sum, f) => sum + gzipSync(read(f), { level: 9 }).length, 0);
  console.log(`${label}: ${kb(gz)} KB gzip (budget ${budget} KB) ${set.join(' ')}`);
  if (gz > budget * 1000) fail(label, `${kb(gz)} KB gzip exceeds the ${budget} KB budget`);
}

/** The one chunk of a chunk group or worker entry, so a rename fails rather than skipping a check. */
function chunkFile(name) {
  const pattern = new RegExp(`^assets/${name.replace(/[.]/g, '\\.')}-[\\w-]+\\.js$`);
  const matches = files.filter((f) => pattern.test(f));
  if (matches.length !== 1) fail(`assets/${name}-*.js`, `expected exactly one chunk, found ${matches.length}`);
  return matches.length === 1 ? matches[0] : null;
}

const lockdownChunk = chunkFile('lockdown');
const viewerChunk = chunkFile('viewer');
const stepsChunk = chunkFile('steps');
const workerChunk = chunkFile('geom.worker');
// The sample models' shapes (app/sampleShapes.ts): fetched by `import()` alone, on idle, beside the steps chunk.
const samplesChunk = chunkFile('sampleShapes');

if (lockdownChunk) {
  const specifiers = staticImports(textOf(lockdownChunk));
  if (specifiers.length > 0) fail(lockdownChunk, `the lockdown chunk imports ${specifiers.join(', ')}`);
}

// Each page's one script and its static graph as the browser evaluates it: lockdown must run before any
// other module (§2.2).
for (const f of files) if (f.endsWith('.html') && !(f in PAGE_BUDGET_KB)) fail(f, 'no size budget');
let indexFiles = [];
for (const [page, budget] of Object.entries(PAGE_BUDGET_KB)) {
  if (!files.includes(page)) {
    fail(page, 'missing page');
    continue;
  }
  const html = textOf(page);
  const entry = entryScript(html);
  if ('problem' in entry) {
    fail(page, entry.problem);
    continue;
  }
  const inDist = (f, verb) => {
    if (!files.includes(f)) fail(page, `${verb} ${f}, which is not in dist/`);
    return files.includes(f);
  };
  const order = evaluationOrder(resolveIn(page, entry.src), (f) => (inDist(f, 'imports') ? textOf(f) : ''));
  if (lockdownChunk && order[0] !== lockdownChunk) fail(page, `${order[0]} evaluates before the lockdown chunk`);
  if (viewerChunk && order.includes(viewerChunk)) fail(page, 'loads the viewer chunk statically');
  if (stepsChunk && order.includes(stepsChunk)) fail(page, 'loads the steps chunk statically');
  if (samplesChunk && order.includes(samplesChunk)) fail(page, 'loads the sample shapes chunk statically');
  const stylesheets = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => attr(tag, 'rel')?.split(/\s+/).includes('stylesheet') && attr(tag, 'href') !== undefined)
    .map((tag) => resolveIn(page, attr(tag, 'href')))
    .filter((f) => inDist(f, 'links'));
  const set = [...order.filter((f) => files.includes(f)), ...stylesheets];
  if (page === 'index.html') indexFiles = set;
  checkBudget(page, budget, set);
}

// Search (DESIGN §12.6): each page names its own address as canonical and carries a description, and sitemap.xml lists
// exactly those addresses.
const canonicals = [];
for (const page of Object.keys(PAGE_BUDGET_KB)) {
  if (!files.includes(page)) continue;
  const html = textOf(page);
  const expected = `${SITE}${page.slice(0, -'index.html'.length)}`;
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag).filter((tag) => attr(tag, 'rel')?.toLowerCase() === 'canonical');
  const found = links.map((tag) => attr(tag, 'href'));
  if (found.length !== 1 || found[0] !== expected) fail(page, `canonical link must be ${expected} once; found [${found.join(', ')}]`);
  canonicals.push(expected);
  const description = [...html.matchAll(/<meta\b[^>]*>/gi)].find(([tag]) => attr(tag, 'name') === 'description');
  if (!description || !attr(description[0], 'content')) fail(page, 'no meta description');
}
// The link-preview picture is the size the pages' og:image tags give.
if (!files.includes('preview.png')) fail('preview.png', 'missing');
else {
  const png = read('preview.png');
  const isPng = png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && png.toString('latin1', 12, 16) === 'IHDR';
  if (!isPng || png.readUInt32BE(16) !== 1200 || png.readUInt32BE(20) !== 630) fail('preview.png', 'must be a PNG of 1200 × 630, as og:image:width and og:image:height say');
  for (const page of Object.keys(PAGE_BUDGET_KB)) {
    if (!files.includes(page)) continue;
    const metas = [...textOf(page).matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => tag);
    const size = (p) => attr(metas.find((tag) => attr(tag, 'property') === p) ?? '', 'content');
    if (size('og:image:width') !== '1200' || size('og:image:height') !== '630') fail(page, 'og:image:width and og:image:height must be 1200 and 630');
  }
}
if (!files.includes('sitemap.xml')) fail('sitemap.xml', 'missing');
else {
  const listed = [...textOf('sitemap.xml').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  if ([...listed].sort().join('\n') !== [...canonicals].sort().join('\n')) {
    fail('sitemap.xml', `lists [${listed.join(', ')}], expected the pages' canonical addresses [${canonicals.join(', ')}]`);
  }
}

for (const [name, chunk] of [['viewer', viewerChunk], ['steps', stepsChunk]]) {
  if (!chunk) continue;
  const set = evaluationOrder(chunk, (f) => (files.includes(f) ? textOf(f) : '')).filter(
    (f) => files.includes(f) && !indexFiles.includes(f),
  );
  checkBudget(name, CHUNK_BUDGET_KB[name], set);
}

// The sample shapes import only types: a chunk of nothing but themselves.
if (samplesChunk) {
  const specifiers = staticImports(textOf(samplesChunk));
  if (specifiers.length > 0) fail(samplesChunk, `the sample shapes chunk imports ${specifiers.join(', ')}`);
  checkBudget('sampleShapes', CHUNK_BUDGET_KB.sampleShapes, [samplesChunk]);
}

// A worker's imports are not covered by the page walk, so its chunk must have none.
if (workerChunk) {
  const specifiers = staticImports(textOf(workerChunk));
  if (specifiers.length > 0) fail(workerChunk, `the worker chunk imports ${specifiers.join(', ')}`);
  checkBudget('geom.worker', CHUNK_BUDGET_KB['geom.worker'], [workerChunk]);
}

if (errors.length > 0) {
  console.error(`check-dist: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
  process.exit(1);
}

const sha256 = (f) => createHash('sha256').update(read(f)).digest('hex');
writeFileSync(join(dist, 'BUILD.txt'), files.map((f) => `${sha256(f)}  /${f}\n`).join(''));
console.log(`check-dist: ok, ${files.length} files recorded in dist/BUILD.txt`);
