import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../../src/', import.meta.url));

// DESIGN §4.1: these run identically in the worker and in Node.
const PURE_DIRS = ['geom', 'analysis', 'systems', 'placement', 'build', 'io', 'export'];
const UI_PACKAGES = ['three', 'preact'];
const UI_DIRS = ['ui', 'viewer', 'app'];
const DOM_GLOBALS = /\b(window|document|navigator|localStorage|sessionStorage|HTMLElement|requestAnimationFrame)\b/;

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const withoutComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

/** Module specifiers in source order: imports, re-exports and dynamic import(). */
function importsOf(file: string): string[] {
  const code = withoutComments(readFileSync(file, 'utf8'));
  const pattern = /\b(?:import|export)\s+(?:[\w*{}\s,]+?\s+from\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
  return [...code.matchAll(pattern)].map((m) => m[1] ?? m[2] ?? '');
}

/** "pkg:<name>" for a package, or the path under src/ that a relative specifier names. */
function target(file: string, specifier: string): string {
  if (!specifier.startsWith('.')) {
    const [first = '', second = ''] = specifier.split('/');
    return `pkg:${first.startsWith('@') ? `${first}/${second}` : first}`;
  }
  return relative(src, resolve(dirname(file), specifier)).split('\\').join('/');
}

const srcPath = (path: string): string => join(src, path);

describe('architecture (DESIGN §4.1)', () => {
  const pureDirs = PURE_DIRS.filter((dir) => existsSync(srcPath(dir)));

  it('finds the pure-geometry directories that exist so far', () => {
    expect(pureDirs).toContain('geom');
  });

  it.each(pureDirs)('src/%s imports no UI package, no ui/viewer/app module and no DOM API', (dir) => {
    for (const file of filesUnder(srcPath(dir))) {
      const name = relative(src, file);
      for (const specifier of importsOf(file)) {
        const to = target(file, specifier);
        expect(UI_PACKAGES.map((p) => `pkg:${p}`), `${name} imports ${specifier}`).not.toContain(to);
        expect(UI_DIRS, `${name} imports ${specifier}`).not.toContain(to.split('/')[0]);
      }
      expect(withoutComments(readFileSync(file, 'utf8')), `${name} uses a DOM API`).not.toMatch(DOM_GLOBALS);
    }
  });
});

describe('the parsers stay out of the main chunk (DESIGN §4.2)', () => {
  const mainFiles = [
    'main.ts',
    ...['app', 'ui', 'pages', 'viewer'].flatMap((dir) => filesUnder(srcPath(dir))).map((f) => relative(src, f)),
  ];

  it('covers the page and viewer modules', () => {
    expect(mainFiles).toEqual(expect.arrayContaining(['pages/privacy.tsx', 'viewer/Viewer.ts']));
  });

  it.each(mainFiles)('%s imports nothing from src/io but io/limits', (name) => {
    const file = srcPath(name);
    const fromIo = importsOf(file)
      .map((s) => target(file, s).replace(/\.tsx?$/, ''))
      .filter((to) => to === 'io' || to.startsWith('io/'));
    expect(fromIo.filter((to) => to !== 'io/limits')).toEqual([]);
  });
});

describe('lockdown runs first (DESIGN §2.2)', () => {
  const workers = readdirSync(srcPath('workers')).filter((f) => /\.worker\.tsx?$/.test(f));
  const pages = readdirSync(srcPath('pages')).filter((f) => /\.entry\.tsx?$/.test(f));
  const entries = ['main.ts', ...pages.map((f) => `pages/${f}`), ...workers.map((f) => `workers/${f}`)];

  it('covers the app entry, the page entries and the geometry worker', () => {
    expect(entries).toEqual(
      expect.arrayContaining([
        'main.ts',
        'pages/privacy.entry.ts',
        'pages/help.entry.ts',
        'pages/fitTest.entry.ts',
        'workers/geom.worker.ts',
      ]),
    );
    expect(existsSync(srcPath('main.tsx'))).toBe(false);
  });

  it.each(entries)('%s is JSX-free and imports lockdown first', (entry) => {
    // A .ts file cannot contain JSX, so no JSX-runtime import can be injected ahead of lockdown.
    expect(entry).toMatch(/\.ts$/);
    const file = srcPath(entry);
    expect(target(file, importsOf(file)[0] ?? '')).toBe('lockdown');
  });

  it('main.ts imports the UI second', () => {
    const file = srcPath('main.ts');
    expect(importsOf(file).slice(0, 2).map((s) => target(file, s))).toEqual(['lockdown', 'ui/App']);
  });

  it.each(pages)('pages/%s imports lockdown, the page shell and its content, and nothing else', (entry) => {
    const file = srcPath(`pages/${entry}`);
    const name = entry.replace(/\.entry\.tsx?$/, '');
    expect(importsOf(file).map((s) => target(file, s))).toEqual(['lockdown', 'ui/PageShell', `pages/${name}`]);
  });

  it('lockdown depends on nothing but names.ts, which depends on nothing', () => {
    expect(importsOf(srcPath('lockdown.ts')).map((s) => target(srcPath('lockdown.ts'), s))).toEqual(['names']);
    expect(importsOf(srcPath('names.ts'))).toEqual([]);
  });
});

describe('three stays in the lazily loaded viewer chunk (DESIGN §3.4)', () => {
  const all = filesUnder(src).map((f) => relative(src, f).split('\\').join('/'));
  const inViewer = (name: string): boolean => name.startsWith('viewer/');

  it('finds the viewer modules', () => {
    expect(all.filter(inViewer)).toEqual(expect.arrayContaining(['viewer/Viewer.ts', 'viewer/modelLayer.ts']));
  });

  it.each(all.filter((name) => !inViewer(name)))('%s imports no three module', (name) => {
    const file = srcPath(name);
    expect(importsOf(file).filter((s) => target(file, s) === 'pkg:three')).toEqual([]);
  });

  it.each(all.filter((name) => !inViewer(name)))('%s imports src/viewer only through import() or import type', (name) => {
    const code = withoutComments(readFileSync(srcPath(name), 'utf8'));
    expect(code).not.toMatch(/^\s*import\s+(?!type\b)(?:[^;]*?from\s+)?['"][^'"]*\/viewer\//m);
  });

  it.each(all.filter(inViewer))('%s imports at run time only three and src/viewer modules', (name) => {
    const file = srcPath(name);
    const code = withoutComments(readFileSync(file, 'utf8'));
    const valueImports = [
      ...code.matchAll(/\b(?:import|export)\s+(?!type\b)(?:[\w$*{}\s,]+?\s+from\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g),
    ].map((m) => target(file, m[1] ?? m[2] ?? ''));
    expect(valueImports.filter((to) => to !== 'pkg:three' && !inViewer(to))).toEqual([]);
  });
});

describe('the registry and the search stay independent (DESIGN §7.1, §11.2)', () => {
  it('src/systems imports manifold-3d and the bridge for types only, so main can import the registry', () => {
    for (const file of filesUnder(srcPath('systems'))) {
      const code = withoutComments(readFileSync(file, 'utf8'));
      const values = [...code.matchAll(/\b(?:import|export)\s+(?!type\b)(?:[\w$*{}\s,]+?\s+from\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) =>
        target(file, m[1] ?? m[2] ?? ''),
      );
      expect(values.filter((to) => to === 'pkg:manifold-3d' || to.startsWith('geom/manifoldBridge')), relative(src, file)).toEqual([]);
    }
  });

  it('placement/search.ts names no system and neither rails nor backers', () => {
    const code = withoutComments(readFileSync(srcPath('placement/search.ts'), 'utf8')).toLowerCase();
    for (const word of ['skadis', 'multiconnect', 'pegboard', 'cleat', 'rail', 'backer']) expect(code, word).not.toContain(word);
  });
});

describe('the writers and fflate (DESIGN §10.1, §2.2)', () => {
  const valueImports = (file: string): string[] =>
    [...withoutComments(readFileSync(file, 'utf8')).matchAll(/\b(?:import|export)\s+(?!type\b)(?:[\w$*{}\s,]+?\s+from\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map(
      (m) => target(file, m[1] ?? m[2] ?? ''),
    );

  it('src/export and the 3MF writer work on meshes: no manifold-3d, no bridge', () => {
    const files = [...filesUnder(srcPath('export')), srcPath('io/threemf/write.ts')];
    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      expect(valueImports(file).filter((to) => to === 'pkg:manifold-3d' || to.startsWith('geom/manifoldBridge')), relative(src, file)).toEqual([]);
    }
  });

  it("no module imports fflate's asynchronous functions, which start blob workers that worker-src 'self' refuses", () => {
    const ASYNC = ['zip', 'unzip', 'deflate', 'inflate', 'gzip', 'gunzip', 'zlib', 'unzlib', 'compress', 'decompress'];
    for (const file of filesUnder(src)) {
      const code = withoutComments(readFileSync(file, 'utf8'));
      for (const m of code.matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]fflate['"]/g)) {
        const names = (m[1] ?? '').split(',').map((n) => n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0] ?? '');
        expect(names.filter((n) => ASYNC.includes(n)), relative(src, file)).toEqual([]);
      }
      expect(code, relative(src, file)).not.toMatch(/import\s+\*\s+as\s+\w+\s+from\s+['"]fflate['"]|import\(\s*['"]fflate['"]\s*\)/);
    }
  });
});
