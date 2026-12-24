import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCK_PLUG_URL } from '../../src/app/copy/hooks';
import { DEVICE_FILE, DEVICE_NOT_REMEMBERED, DEVICE_WILL_REMEMBER, deviceRemembered, FORGET_AFTER, FORGET_BUTTON, REMEMBER_HREF, REMEMBER_OFF_LINE, STORED_WORD } from '../../src/app/copy/remember';

const allowlist = readFileSync(new URL('../../tools/url-allowlist.txt', import.meta.url), 'utf8').split('\n').map((l) => l.trim());

describe('remembering copy (owner decision 28)', () => {
  it('keeps the agreed words and a same-origin link', () => {
    // One paragraph about this device (owner, 2026-12-17 evening): the file sentence, then one of three.
    expect(DEVICE_FILE).toBe('Your file stays on this device and nothing is uploaded.');
    expect(deviceRemembered(['board', 'tips'].map((k) => STORED_WORD[k] ?? k))).toBe('Your choices are remembered here too (board, tips hidden).');
    expect(deviceRemembered(['board', 'fit', 'use'].map((k) => STORED_WORD[k] ?? k))).toBe('Your choices are remembered here too (board, fit, use).');
    // L4c2: the stored board thickness is named in the paragraph's words.
    expect(deviceRemembered(['board', 'fit', 'thickness'].map((k) => STORED_WORD[k] ?? k))).toBe('Your choices are remembered here too (board, fit, board thickness).');
    // L4c2b: and its "Don't ask me again on this device".
    expect(deviceRemembered(['board', 'fit', 'thickness', 'thicknessAsk'].map((k) => STORED_WORD[k] ?? k))).toBe(
      'Your choices are remembered here too (board, fit, board thickness, thickness question off).',
    );
    expect(DEVICE_WILL_REMEMBER).toBe('Your choices will be remembered here.');
    expect(DEVICE_NOT_REMEMBERED).toBe('Your choices are not remembered.');
    expect(REMEMBER_OFF_LINE).toBe('Not remembered on this device.');
    expect(`${FORGET_BUTTON}. ${FORGET_AFTER}`).toBe('Forget now. Later choices are remembered unless you switch remembering off.');
    expect(REMEMBER_HREF).toMatch(/^\.\/privacy\/#saved$/);
  });
});

describe('tools/url-allowlist.txt', () => {
  it('cites only source files that exist', () => {
    const cited = allowlist.filter((l) => l.startsWith('#')).flatMap((l) => l.match(/\bsrc\/[\w/.-]+\.tsx?\b/g) ?? []);
    expect(cited.length).toBeGreaterThan(0);
    for (const path of cited) expect(existsSync(new URL(`../../${path}`, import.meta.url)), path).toBe(true);
  });

  it('holds the lock plug of owner decision 3, an https page', () => {
    expect(LOCK_PLUG_URL).toMatch(/^https:\/\//);
    expect(allowlist).toContain(LOCK_PLUG_URL);
  });
});
