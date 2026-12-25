import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 2,
  retries: 0,
  use: { baseURL: 'http://localhost:4173', trace: 'off' },
  projects: [
    {
      name: 'chromium',
      // PW_CHROMIUM points at a preinstalled browser, e.g. /opt/pw-browsers/chromium.
      use: { ...devices['Desktop Chrome'], launchOptions: { executablePath: process.env.PW_CHROMIUM } },
    },
    {
      // A phone (fable-review change 4, decision 8): 390 × 844 with touch, so `(pointer: coarse)` holds. It runs the @phone
      // tests of the guided page at `/` (GF1): its cards and step strip (guided), the four drawers it opens, Model (B1),
      // Side's list (B2), Fit (B4) and the hooks placed by hand with their comparison (B3a, B3b), kept answers (B6), the
      // sweep's tap sizes (B7), the header's two rows (owner decision 46), the card that removes old connectors (R1a2), and
      // Flow A on the headers host only: Flow A' and Flow D share port 4174's whole access log with the desktop project's
      // run, and must not overlap (see the servers below).
      name: 'phone',
      testMatch: ['privacy.spec.ts', 'model.spec.ts', 'side.spec.ts', 'hooks-compare.spec.ts', 'fit.spec.ts', 'hooks-edit.spec.ts', 'kept.spec.ts', 'sweep.spec.ts', 'guided.spec.ts', 'shell.spec.ts', 'existing-mount.spec.ts'],
      grep: /@phone/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
        launchOptions: { executablePath: process.env.PW_CHROMIUM },
      },
    },
  ],
  webServer: [
    // The privacy spec must run against the deploy artefact: dist/ with its _headers applied.
    // Flow B reads the access log to show that no probe reached the server.
    {
      command: 'node tools/serve-dist.mjs --port 4173 --access-log test-results/access.log',
      url: 'http://localhost:4173/',
      reuseExistingServer: false,
    },
    // The same dist/ without _headers: the worker runs under no CSP, so anything it tried to
    // send would go out, and Flow A's request and access logs would show it. Flow A' asserts on
    // this server's whole log from the test's start: a spec file that also uses port 4174 must
    // not run in parallel with it, or gets its own server.
    {
      command: 'node tools/serve-dist.mjs --port 4174 --no-headers --access-log test-results/access-meta-only.log',
      url: 'http://localhost:4174/',
      reuseExistingServer: false,
    },
  ],
});
