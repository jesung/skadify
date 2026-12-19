import type { ComponentChildren, JSX } from 'preact';
import type { FeedbackContext } from '../app/feedback';
import { SOURCE_URL } from '../app/site';
import { BADGE, BADGE_SHORT, SOURCE_LINK, VERSION_LINE, VERSION_SHORT } from '../app/strings';
import { Feedback } from './Feedback';
import { GithubMark } from './githubMark';

export type PageId = 'app' | 'privacy' | 'help' | 'fit-test';

// §9.1's order.
const LINKS: ReadonlyArray<{ page: Exclude<PageId, 'app'>; text: string }> = [
  { page: 'fit-test', text: 'Fit test' },
  { page: 'help', text: 'Help' },
  { page: 'privacy', text: 'Privacy' },
];

/**
 * The privacy badge's words: in full, or short where the header's first row is a phone's (base.css; owner decision 46).
 * The one not shown is `display: none`, so the badge's accessible name is the words on screen.
 */
export function BadgeText(): JSX.Element {
  return (
    <>
      <span class="badge-long">{BADGE}</span>
      <span class="badge-short">{BADGE_SHORT}</span>
    </>
  );
}

/**
 * The header of the app and of every page (DESIGN §9.1): the wordmark and the version beside it, the privacy badge,
 * the pages, Feedback (§9.11), and the GitHub mark linking to the source (owner decision 42). The share button and
 * theme toggle are L9's.
 */
export function Header({
  current,
  badge,
  feedback = {},
  fileName = null,
}: {
  current: PageId;
  badge: ComponentChildren;
  /** The names Feedback offers to fill in (the pages have none). */
  feedback?: FeedbackContext;
  fileName?: string | null;
}): JSX.Element {
  const toRoot = current === 'app' ? './' : '../';
  return (
    <header class="header" data-testid="header">
      <div class="brand">
        {current === 'app' ? (
          <h1 class="wordmark" data-testid="wordmark">
            skadify
          </h1>
        ) : (
          <a class="wordmark" href="../" data-testid="wordmark">
            skadify
          </a>
        )}
        <span class="header-version" data-testid="header-version" title={VERSION_LINE}>
          {VERSION_SHORT}
        </span>
      </div>
      {badge}
      <nav class="nav" aria-label="Pages">
        {LINKS.map(({ page, text }) => (
          <a
            key={page}
            href={`${toRoot}${page}/`}
            data-testid={`nav-${page}`}
            aria-current={page === current ? 'page' : undefined}
          >
            {text}
          </a>
        ))}
      </nav>
      <Feedback context={feedback} fileName={fileName} testId="header-feedback" class="button" />
      <a class="header-source" href={SOURCE_URL} target="_blank" rel="noopener noreferrer" aria-label={SOURCE_LINK} title={SOURCE_LINK} data-testid="header-source">
        <GithubMark />
      </a>
    </header>
  );
}
