// Constants of the site itself (DESIGN §9.11). Every URL here is also in tools/url-allowlist.txt, which is how
// tools/check-dist.mjs accepts it in dist/.

/** Where Feedback opens a new issue: a link the user follows in a new tab, never a request the page makes (§2.2). */
export const ISSUES_URL = 'https://github.com/jesung/skadify/issues/new';

/** The source code (owner decision 42: the header's GitHub mark): a link the user follows in a new tab, never a request. */
export const SOURCE_URL = 'https://github.com/jesung/skadify';

/** The licence (owner decision 69): the Privacy page's licence section links it; a link, never a request. */
export const LICENSE_URL = 'https://github.com/jesung/skadify/blob/main/LICENSE';

/** Other terms on request (`COMMERCIAL.md`, owner decision 69): linked from the same section; never a request. */
export const COMMERCIAL_URL = 'https://github.com/jesung/skadify/blob/main/COMMERCIAL.md';
