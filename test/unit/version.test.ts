// The version is one number written in three files (DESIGN §13: a release, and the patch bump that follows a feature
// verified live, change all of them together; docs/HOSTING.md). The header shows package.json's (tools/build-info.ts),
// and e2e/shell.spec.ts holds the built page's header to that number.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

describe('the version', () => {
  it('is the same in package.json, in both places of package-lock.json and in the newest heading of RELEASE-NOTES.md', () => {
    const { version } = JSON.parse(read('package.json')) as { version: string };
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    const lock = JSON.parse(read('package-lock.json')) as { version: string; packages: Record<string, { version: string }> };
    expect(lock.version).toBe(version);
    expect(lock.packages['']?.version).toBe(version);
    // The first second-level heading is the newest release, and it is out: nothing "not released yet" above it.
    const heading = /^## (.*)$/m.exec(read('RELEASE-NOTES.md'))?.[1];
    expect(heading).toBe(version);
  });

  it('is 1.1.0 or later: finding and removing a part’s own connectors are in it', () => {
    const [major = 0, minor = 0] = (JSON.parse(read('package.json')) as { version: string }).version.split('.').map(Number);
    expect(major > 1 || (major === 1 && minor >= 1)).toBe(true);
    expect(read('RELEASE-NOTES.md')).toMatch(/^## 1\.1\.0$/m);
  });
});
