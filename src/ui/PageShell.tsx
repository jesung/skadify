import { render, type FunctionComponent } from 'preact';
import { Footer } from './Footer';
import { BadgeText, Header, type PageId } from './Header';
import { StaticRender } from './staticRender';
// `?page`: the same files as the app's, as modules of the pages' own. Shared with the app as modules, their stylesheet
// would ride on the code chunk every page shares, and a chunk that carries a stylesheet makes the bundler put its
// loader ahead of the app's imports where the app loads a chunk on demand (DESIGN §3.4).
import './styles/tokens.css?page';
import './styles/base.css?page';
import './styles/page.css';

/**
 * A secondary page's tree: the shared header and footer around its content. The pages start no worker and carry no
 * popover, so their badge links to /privacy/. The build renders the same tree into the page's HTML
 * (`tools/prerender.ts`, owner decisions 52 and 54), so a reader that runs no script reads the page; `inBuild` leaves
 * out what only the browser knows (`StaticRender`).
 */
export function pageTree(current: Exclude<PageId, 'app'>, Content: FunctionComponent, inBuild = false) {
  const badge = (
    <a class="badge" href="../privacy/" data-testid="privacy-badge">
      <BadgeText />
    </a>
  );
  return (
    <StaticRender.Provider value={inBuild}>
      <Header current={current} badge={badge} />
      <main class="page">
        <Content />
      </main>
      <Footer root="../" />
    </StaticRender.Provider>
  );
}

/**
 * Renders a secondary page into #app. `render`, not `hydrate`: it diffs against the markup the build wrote and replaces
 * what differs, and adds the remembered-choices switch, which the build leaves out.
 */
export function mountPage(current: Exclude<PageId, 'app'>, Content: FunctionComponent): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('the page has no #app element');
  render(pageTree(current, Content), root);
}
