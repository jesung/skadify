import { describe, expect, it } from 'vitest';
import { CSP_HEADER, CSP_META, HEADERS_FILE } from '../../tools/csp.ts';

// DESIGN §12.2, verbatim: a change to the deployed policy must be made in both places.
const DESIGN_HEADERS = `/*
  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'none'; img-src 'self' data:; style-src 'self'; font-src 'none'; media-src 'none'; object-src 'none'; manifest-src 'none'; base-uri 'none'; form-action 'none'; webrtc 'block'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
  X-DNS-Prefetch-Control: off
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=(), payment=()
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-origin
  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
  Cache-Control: no-cache
/assets/*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
`;

describe('tools/csp', () => {
  it('derives the meta and header policies from one source, differing only by frame-ancestors', () => {
    expect(CSP_HEADER).toBe(`${CSP_META}; frame-ancestors 'none'`);
    expect(CSP_META).not.toContain('frame-ancestors');
    expect(HEADERS_FILE).toContain(`\n  Content-Security-Policy: ${CSP_HEADER}\n`);
  });

  it('writes the _headers file of DESIGN §12.2', () => {
    expect(HEADERS_FILE).toBe(DESIGN_HEADERS);
  });
});
