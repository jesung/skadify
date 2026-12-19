import { FOOTER, VERSION_LINE } from '../app/strings';

/** The footer's link to the Privacy page's licence section (owner decision 69). */
export const LICENCE_LINK = 'Licence';

/**
 * The line at the foot of every page (DESIGN §2.5), the licence link (owner decision 69: the AGPL's notices are one
 * click away, on the Privacy page) and the build's version. `root`: the way to the site's root from this page.
 */
export function Footer({ root = './' }: { root?: './' | '../' }) {
  return (
    <footer class="footer" data-testid="footer">
      <p class="footer-line" data-testid="footer-text">{FOOTER}</p>
      <p>
        <a class="footer-licence" href={`${root}privacy/#licence`} data-testid="footer-licence">
          {LICENCE_LINK}
        </a>
      </p>
      <p data-testid="version">
        {VERSION_LINE}
      </p>
    </footer>
  );
}
