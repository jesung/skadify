import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCK_PLUG_URL } from '../../src/app/copy/hooks';
import { STORED_WORD } from '../../src/app/copy/remember';
import { HOOK_CODE_URL, TIP_FIT_TEST_HREF, TIP_PRIVACY_HREF, TIPS_NEVER, TIPS_NOT_REMEMBERED, TIPS_NOT_SAVED, tipsFor, type Tip } from '../../src/app/copy/tips';
import { SOURCE_URL } from '../../src/app/site';

const allowlist = readFileSync(new URL('../../tools/url-allowlist.txt', import.meta.url), 'utf8').split('\n').map((l) => l.trim());
/** What a tip says: its title, its words and its link. A source's label names a study, with its year. */
const words = (tip: Tip): string => `${tip.title} ${tip.text} ${tip.link?.label ?? ''}`;
const ids = (tips: readonly Tip[]): string[] => tips.map((t) => t.id);
/** Every tip there is: the lock plug's room and the Skadis hook both. */
const ALL = tipsFor(true, true);
const PRINT = ['heat', 'holes-print-small', 'elephant-foot', 'shrinkage', 'creep'];
const ABOUT = ['private', 'open'];

describe('Did you know? (owner decisions 29, 58 and 72)', () => {
  it('orders the tips for each (plug, hook): the lock plug, the hook, printing, then skadify', () => {
    expect(ids(tipsFor(false, false))).toEqual([...PRINT, ...ABOUT]);
    expect(ids(tipsFor(false, true))).toEqual(['hook-upright', 'hook-fit', ...PRINT, ...ABOUT]);
    expect(ids(tipsFor(true, true))).toEqual(['lock-plug', 'hook-upright', 'hook-fit', ...PRINT, ...ABOUT]);
    expect(ids(tipsFor(true, false))).toEqual(['lock-plug', ...PRINT, ...ABOUT]);
    expect(new Set(ids(ALL)).size).toBe(ALL.length);
    for (const tip of ALL) expect(tip.title.length).toBeGreaterThan(0);
  });

  it('gives no number, weight, load or strength (DESIGN §1.2), and no print position but the upright hook’s (decision 37)', () => {
    for (const tip of ALL) {
      expect(words(tip), tip.id).not.toMatch(/\d|kg|\blb|newton|safe|rated|strong|strength|load-bearing|holds? up to/i);
      // The hook tip names what the hook was made for, not how to lay the part: its title and its one word, by id.
      const position = /on its side|lying|upright|standing|flat on|on its back|face ?down|face ?up|orient/i;
      const text = tip.id === 'hook-upright' ? words(tip).replace('Built to print standing up', '').replace('printing upright', '') : words(tip);
      expect(text, tip.id).not.toMatch(position);
    }
  });

  it('says "hook" only in the lock-plug tip and the two hook tips: a slot board’s after card names none', () => {
    for (const [plug, hook] of [[false, false], [true, false], [false, true], [true, true]] as const) {
      const named = tipsFor(plug, hook).filter((t) => /hook/i.test(words(t)));
      expect(ids(named)).toEqual([...(plug ? ['lock-plug'] : []), ...(hook ? ['hook-upright', 'hook-fit'] : [])]);
    }
  });

  it('every printing tip and both hook tips cite an https source in the allowlist, whose tips block holds no other', () => {
    const cited = ALL.filter((t) => t.source);
    expect(ids(cited)).toEqual(['hook-upright', 'hook-fit', ...PRINT]);
    const sources = cited.map((t) => t.source!.href);
    for (const href of sources) {
      expect(href).toMatch(/^https:\/\//);
      expect(allowlist).toContain(href);
    }
    // The hook tips cite skadify's own hook code: the research notes are private (decision 51).
    expect(cited.filter((t) => t.id.startsWith('hook-')).map((t) => t.source)).toEqual([
      { label: 'skadify’s hook code (GitHub)', href: HOOK_CODE_URL },
      { label: 'skadify’s hook code (GitHub)', href: HOOK_CODE_URL },
    ]);
    expect(HOOK_CODE_URL).toBe('https://github.com/jesung/skadify/blob/main/src/systems/skadis.ts');
    const listed = allowlist.slice(allowlist.findIndex((l) => l.startsWith('# Did you know?'))).filter((l) => l.startsWith('https://'));
    expect([...listed].sort()).toEqual([...new Set(sources)].sort());
  });

  it('links the lock plugs of owner decision 3, the site’s own fit test and privacy pages, and skadify’s source', () => {
    const links = Object.fromEntries(ALL.flatMap((t) => (t.link ? [[t.id, t.link]] : [])));
    expect(links).toEqual({
      'lock-plug': { label: 'Lock plugs to try (MakerWorld, untested by us)', href: LOCK_PLUG_URL },
      'holes-print-small': { label: 'Fit test page', href: TIP_FIT_TEST_HREF },
      private: { label: 'Privacy page', href: TIP_PRIVACY_HREF },
      open: { label: 'Source code (GitHub)', href: SOURCE_URL },
    });
    expect([TIP_FIT_TEST_HREF, TIP_PRIVACY_HREF]).toEqual(['./fit-test/', './privacy/']);
    for (const href of [LOCK_PLUG_URL, SOURCE_URL]) expect(allowlist).toContain(href);
    // The tips about skadify cite nothing: what they say is the site itself.
    expect(ALL.filter((t) => ABOUT.includes(t.id)).some((t) => t.source)).toBe(false);
  });

  it('keeps the approved words of Don’t show tips again and its two lines (owner decision 72)', () => {
    expect(TIPS_NEVER).toBe('Don’t show tips again');
    expect(TIPS_NOT_REMEMBERED).toBe('Tips hidden for this visit. Your choices are not remembered, so they’ll be back next time.');
    expect(TIPS_NOT_SAVED).toBe('Tips hidden for this visit. This browser couldn’t save that, so they’ll be back next time.');
    expect(STORED_WORD.tips).toBe('tips hidden');
  });
});
