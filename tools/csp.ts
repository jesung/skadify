// The site's security policy, in one place (DESIGN §2.2, §12.2). The build writes
// CSP_META into every HTML entry and HEADERS_FILE to dist/_headers.

export const CSP_DIRECTIVES: ReadonlyArray<readonly [name: string, value: string]> = [
  ['default-src', "'none'"],
  ['script-src', "'self' 'wasm-unsafe-eval'"],
  ['worker-src', "'self'"],
  ['connect-src', "'none'"],
  ['img-src', "'self' data:"],
  ['style-src', "'self'"],
  ['font-src', "'none'"],
  ['media-src', "'none'"],
  ['object-src', "'none'"],
  ['manifest-src', "'none'"],
  ['base-uri', "'none'"],
  ['form-action', "'none'"],
  ['webrtc', "'block'"],
  ['frame-ancestors', "'none'"],
];

export const OTHER_HEADERS: ReadonlyArray<readonly [name: string, value: string]> = [
  ['Referrer-Policy', 'no-referrer'],
  ['X-DNS-Prefetch-Control', 'off'],
  ['X-Content-Type-Options', 'nosniff'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=(), payment=()'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
  ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload'],
  ['Cache-Control', 'no-cache'],
];

// A <meta> policy ignores frame-ancestors, so it is sent as a header only.
const HEADER_ONLY = 'frame-ancestors';

function policy(directives: typeof CSP_DIRECTIVES): string {
  return directives.map(([name, value]) => `${name} ${value}`).join('; ');
}

export const CSP_HEADER = policy(CSP_DIRECTIVES);
export const CSP_META = policy(CSP_DIRECTIVES.filter(([name]) => name !== HEADER_ONLY));

// Hashed assets never change, so they are cached for a year; everything else revalidates.
export const HEADERS_FILE = [
  '/*',
  `  Content-Security-Policy: ${CSP_HEADER}`,
  ...OTHER_HEADERS.map(([name, value]) => `  ${name}: ${value}`),
  '/assets/*',
  '  ! Cache-Control',
  '  Cache-Control: public, max-age=31536000, immutable',
  '',
].join('\n');
