// Writes Help's and Privacy's content into their built HTML (owner decisions 52 and 54), so a reader that runs no
// script, a search engine's or a visitor's with JavaScript off, reads the page. Run by `npm run build` after
// `vite build` and before check-dist. The tree is the one the browser renders (`pageTree` in ui/PageShell.tsx),
// loaded through Vite with the project's own config, so `define` (the version line) and every import resolve as in
// the bundle. In the browser `mountPage` renders over it (ui/PageShell.tsx).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const PAGES = [
  { id: 'help', module: '/src/pages/help.tsx', component: 'HelpPage' },
  { id: 'privacy', module: '/src/pages/privacy.tsx', component: 'PrivacyPage' },
] as const;
const SLOT = '<div id="app"></div>';

// What only the browser knows is left out (`pageTree`'s `inBuild`: the privacy page's switch and what is saved). Anything
// else that reads storage reads a first visit's empty one, and the build fails if rendering writes to it. Node's own
// `localStorage` is unusable without a file, and a reader would take it for a browser that refuses storage.
const empty = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    get length() {
      return empty.size;
    },
    key: (i: number) => [...empty.keys()][i] ?? null,
    getItem: (k: string) => empty.get(k) ?? null,
    setItem: (k: string, v: string) => void empty.set(k, String(v)),
    removeItem: (k: string) => void empty.delete(k),
    clear: () => empty.clear(),
  },
});

// A loader only: no HMR WebSocket (it would listen on a port), no file watcher, no dependency discovery.
const server = await createServer({
  root,
  configFile: `${root}vite.config.ts`,
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error',
});
try {
  const { renderToString } = (await server.ssrLoadModule('preact-render-to-string')) as typeof import('preact-render-to-string');
  const { pageTree } = (await server.ssrLoadModule('/src/ui/PageShell.tsx')) as typeof import('../src/ui/PageShell');
  for (const page of PAGES) {
    const mod = (await server.ssrLoadModule(page.module)) as Record<string, import('preact').FunctionComponent>;
    const Content = mod[page.component];
    if (!Content) throw new Error(`${page.module} exports no ${page.component}`);
    const file = `${root}dist/${page.id}/index.html`;
    const html = readFileSync(file, 'utf8');
    const at = html.indexOf(SLOT);
    if (at < 0 || html.indexOf(SLOT, at + 1) >= 0) throw new Error(`${file}: ${SLOT} must occur exactly once`);
    const body = renderToString(pageTree(page.id, Content, true));
    if (empty.size > 0) throw new Error(`${page.id}: rendering wrote to storage`);
    writeFileSync(file, html.slice(0, at) + `<div id="app">${body}</div>` + html.slice(at + SLOT.length));
    console.log(`prerender: dist/${page.id}/index.html, ${body.length} characters of content`);
  }
} finally {
  await server.close();
}
