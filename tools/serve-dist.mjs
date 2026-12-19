// Static server for dist/ that applies dist/_headers as Cloudflare Pages and Netlify do,
// so tests exercise the deploy artefact (DESIGN §2.4). Node http only.
// Usage: node tools/serve-dist.mjs [--port <n>] [--no-headers] [--access-log <file>]
//   --port 0            picks a free port; "listening on <port>" is printed either way
//   --no-headers        ignores _headers (a meta-only host such as GitHub Pages)
//   --access-log <file> starts <file> empty, then appends "<method> <path> <Sec-Fetch-Dest>"
//                       per request received
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { headersFor, parseHeaders } from './headers.ts';

const { values: opts } = parseArgs({
  options: {
    port: { type: 'string', default: '4173' },
    'no-headers': { type: 'boolean', default: false },
    'access-log': { type: 'string' },
  },
});
const port = Number(opts.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`invalid --port ${opts.port}`);
const accessLog = opts['access-log'];
if (accessLog) {
  // Playwright empties test-results/ before it starts this server, so the directory may be gone.
  mkdirSync(dirname(accessLog), { recursive: true });
  writeFileSync(accessLog, '');
}

const root = fileURLToPath(new URL('../dist', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};

const rules = opts['no-headers'] ? [] : parseHeaders(readFileSync(join(root, '_headers'), 'utf8'));

/** The file under dist/ a path names (a directory means its index.html), or null. */
function fileFor(pathname) {
  try {
    let file = resolve(root, `.${decodeURIComponent(pathname)}`);
    if (file !== root && !file.startsWith(root + sep)) return null;
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    return statSync(file).isFile() ? file : null;
  } catch {
    return null; // missing file, malformed escape or NUL byte
  }
}

const server = createServer((req, res) => {
  const method = req.method ?? '';
  if (accessLog) appendFileSync(accessLog, `${method} ${req.url} ${req.headers['sec-fetch-dest'] ?? '-'}\n`);
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let pathname;
  try {
    ({ pathname } = new URL(req.url ?? '/', 'http://localhost'));
  } catch {
    res.writeHead(400).end(); // a target Node's parser accepts but URL does not, e.g. "http://["
    return;
  }
  const file = fileFor(pathname);
  // The build makes no 404 page (DESIGN §12.1): a missing file is a plain-text 404.
  const body = file ? readFileSync(file) : Buffer.from('Not found\n');
  const type = file ? (TYPES[extname(file)] ?? 'application/octet-stream') : TYPES['.txt'];
  res.writeHead(file ? 200 : 404, { ...headersFor(rules, pathname), 'Content-Type': type, 'Content-Length': body.length });
  res.end(method === 'HEAD' ? undefined : body);
});

server.listen(port, 'localhost', () => {
  console.log(`listening on ${server.address().port}`);
});
