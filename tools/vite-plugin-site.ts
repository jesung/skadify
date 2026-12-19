// The site's non-code build output (DESIGN §2.2, §12.1): the CSP and DNS-prefetch metas
// in every HTML entry, dist/_headers, and THIRD_PARTY_LICENSES.txt; and the checks that let
// check-dist trust its reading of the built import graph. Build only: the dev server needs a
// websocket for HMR, which the policy forbids.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin, Rolldown } from 'vite';
import { CSP_META, HEADERS_FILE } from './csp.ts';
import { resolveIn, staticImports } from './dist-graph.ts';

// The path of the npm package a module id belongs to, or null for our own code.
function packageDir(id: string): string | null {
  const match = /^(?:\0[^:]*:)?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id);
  return match?.[1] ?? null;
}

function licenceSection(dir: string): { name: string; text: string } {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string };
  const files = readdirSync(dir).filter((f) => /^(licen[cs]e|notice)(\.(md|txt))?$/i.test(f)).sort();
  if (!files.some((f) => /^licen/i.test(f))) throw new Error(`${pkg.name} ${pkg.version} is bundled but ships no LICENSE file`);
  const parts = files.map((f) => `---- ${f} ----\n\n${readFileSync(join(dir, f), 'utf8').trim()}`);
  return { name: pkg.name, text: [`==== ${pkg.name} ${pkg.version} ====`, ...parts].join('\n\n') };
}

/**
 * Files copied into the source from outside npm, with the licence each came with: not found by the package walk, so
 * listed by hand. Each names the source file that holds it.
 */
const VENDORED: readonly { name: string; text: string }[] = [
  {
    name: 'Primer Octicons, mark-github-16.svg (src/ui/githubMark.tsx; https://github.com/primer/octicons)',
    text: `MIT License

Copyright (c) 2026 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
  },
];

function licencesFile(dirs: Iterable<string>): string {
  const sections = [...dirs].map(licenceSection).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const intro = 'Third-party code bundled in this build of skadify, with the licence of each package.';
  const vendored = VENDORED.map((v) => `==== ${v.name} ====\n\n${v.text}`);
  return [intro, ...sections.map((s) => s.text), ...vendored].join('\n\n\n') + '\n';
}

const LOCKDOWN_MODULES = ['src/lockdown.ts', 'src/names.ts'];

/**
 * Why the final bundle cannot be trusted to run lockdown first, or null: the lockdown chunk
 * must hold exactly lockdown.ts and names.ts, and check-dist's reading of every chunk's import
 * declarations must equal the bundler's own list.
 */
function graphProblem(chunks: Rolldown.OutputChunk[], root: string): string | null {
  const moduleIds = (chunk: Rolldown.OutputChunk): string[] =>
    chunk.moduleIds.map((id) => relative(root, id).split(sep).join('/')).sort();
  const lockdown = chunks.filter((chunk) => chunk.name === 'lockdown');
  const only = lockdown.length === 1 ? lockdown[0] : undefined;
  if (!only || moduleIds(only).join() !== LOCKDOWN_MODULES.join() || only.imports.length > 0) {
    const found = lockdown.map((c) => `${c.fileName} [${moduleIds(c).join(', ')}] importing [${c.imports.join(', ')}]`);
    return `the lockdown chunk must hold exactly ${LOCKDOWN_MODULES.join(' and ')} and import nothing; found ${found.join('; ') || 'no chunk named lockdown'}`;
  }
  for (const chunk of chunks) {
    const parsed = staticImports(chunk.code).map((s) => resolveIn(chunk.fileName, s));
    if (parsed.join('\n') !== chunk.imports.join('\n')) {
      return `${chunk.fileName}: its import declarations [${parsed.join(', ')}] differ from the bundler's [${chunk.imports.join(', ')}]`;
    }
  }
  return null;
}

/**
 * `main` goes in `plugins` and `worker` in `worker.plugins`. Worker bundles are separate
 * builds, and the packages only they contain (manifold-3d, fflate) must be listed too;
 * they are built before the main bundle is generated, so `main` sees every package.
 */
export function site(): { main: Plugin; worker: Plugin } {
  const packageDirs = new Set<string>();
  const collect = (bundle: Rolldown.OutputBundle): void => {
    for (const output of Object.values(bundle)) {
      if (output.type !== 'chunk') continue;
      for (const id of output.moduleIds) {
        const dir = packageDir(id);
        if (dir) packageDirs.add(dir);
      }
    }
  };
  let root = '';
  return {
    main: {
      name: 'skadify-site',
      apply: 'build',
      configResolved(config) {
        root = config.root;
      },
      // A meta policy governs only what follows it, so it goes first in <head>.
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP_META }, injectTo: 'head-prepend' },
        { tag: 'meta', attrs: { 'http-equiv': 'x-dns-prefetch-control', content: 'off' }, injectTo: 'head-prepend' },
      ],
      generateBundle(_options, bundle) {
        collect(bundle);
        this.emitFile({ type: 'asset', fileName: '_headers', source: HEADERS_FILE });
        this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_LICENSES.txt', source: licencesFile(packageDirs) });
      },
      // The code is final here, after every plugin's generateBundle.
      writeBundle(_options, bundle) {
        const chunks = Object.values(bundle).filter((o): o is Rolldown.OutputChunk => o.type === 'chunk');
        const problem = graphProblem(chunks, root);
        if (problem) this.error(problem);
      },
    },
    worker: {
      name: 'skadify-site-worker-packages',
      generateBundle(_options, bundle) {
        collect(bundle);
      },
    },
  };
}
