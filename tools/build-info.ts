// The footer's version line (src/app/strings.ts VERSION_LINE): package.json's version and the
// commit the build was made from, as Vite `define` constants. Cloudflare's build sets
// WORKERS_CI_COMMIT_SHA; elsewhere git answers, with '+dirty' when the tree has uncommitted
// changes; outside a checkout the commit reads 'unknown'.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function commitOf(): string {
  const ci = process.env.WORKERS_CI_COMMIT_SHA;
  if (ci && /^[0-9a-f]{7,40}$/.test(ci)) return ci.slice(0, 7);
  const git = (...args: string[]): string =>
    execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const sha = git('rev-parse', 'HEAD');
    if (!/^[0-9a-f]{40}$/.test(sha)) return 'unknown';
    return sha.slice(0, 7) + (git('status', '--porcelain') === '' ? '' : '+dirty');
  } catch {
    return 'unknown';
  }
}

export function buildInfo(): Record<'__APP_VERSION__' | '__APP_COMMIT__', string> {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return { __APP_VERSION__: JSON.stringify(pkg.version), __APP_COMMIT__: JSON.stringify(commitOf()) };
}
