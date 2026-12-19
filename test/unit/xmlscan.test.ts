import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { MAX_ATTRIBUTES, scanXml } from '../../src/io/threemf/xmlscan';

/** Every reported tag in order, as "open name {attrs asked for}" or "close name". */
async function scan(xml: string | Uint8Array, names: string[], keys: string[] = []): Promise<string[]> {
  const events: string[] = [];
  await scanXml(typeof xml === 'string' ? strToU8(xml) : xml, new Set(names), {
    open: (name, attrs) => {
      const found = keys.flatMap((key) => {
        const value = attrs.get(key);
        return value === undefined ? [] : [`${key}=${value}`];
      });
      events.push(`open ${name}${found.length > 0 ? ` ${found.join(' ')}` : ''}`);
    },
    close: (name) => events.push(`close ${name}`),
  });
  return events;
}

describe('io/threemf/xmlscan', () => {
  it('reports wanted start, self-closing and end tags in document order, and nothing else', async () => {
    const xml = '<model a="1"><resources><object id="7"><mesh/></object></resources><build><item objectid="7" /></build></model>';
    expect(await scan(xml, ['model', 'object', 'mesh', 'item'], ['a', 'id', 'objectid'])).toEqual([
      'open model a=1',
      'open object id=7',
      'open mesh',
      'close mesh',
      'close object',
      'open item objectid=7',
      'close item',
      'close model',
    ]);
  });

  it('reads both quote styles, entities, character references and UTF-8', async () => {
    const xml = `<item a='single "quoted"' b="&amp;&lt;&#65;&#x42;&gt;&quot;&apos;&unknown;" name="Bügel"/>`;
    expect(await scan(xml, ['item'], ['a', 'b', 'name'])).toEqual([
      `open item a=single "quoted" b=&<AB>"'&unknown; name=Bügel`,
      'close item',
    ]);
  });

  it('finds a prefixed attribute by its full name', async () => {
    expect(await scan('<component p:path="/3D/other.model" objectid="1"/>', ['component'], ['p:path', 'path'])).toEqual([
      'open component p:path=/3D/other.model',
      'close component',
    ]);
  });

  it('skips a BOM, declarations, comments, CDATA, DOCTYPE and text, and unwanted tags with ">" in a value', async () => {
    const xml = [
      '﻿<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE model [ <!ENTITY e "<item>"> ]>',
      '<!-- a > b <item a="no"/> -->',
      '<model><![CDATA[ <item a="no"/> ]]>text > more',
      '<other note="a > b <item>"/><item a="yes"/></model>',
    ].join('\n');
    expect(await scan(xml, ['item'], ['a'])).toEqual(['open item a=yes', 'close item']);
  });

  it.each([
    ['a tag', '<model><item a="1"'],
    ['an unwanted tag', '<model><other a="1"'],
    ['a comment', '<model><!-- no end'],
    ['a processing instruction', '<?xml version="1.0"'],
    ['CDATA', '<model><![CDATA[ no end'],
    ['a DOCTYPE', '<!DOCTYPE model ['],
    ['a quoted value', '<model><item a="1/>'],
  ])('fails with an offset at EOF inside %s', async (_, xml) => {
    await expect(scan(xml, ['model', 'item'])).rejects.toMatchObject({ code: 'parse-failed', detail: { offset: xml.length } });
  });

  it('fails on an attribute without ="…"', async () => {
    await expect(scan('<item a b="1"/>', ['item'])).rejects.toMatchObject({ code: 'parse-failed', detail: { offset: 8 } });
    await expect(scan('<item a=1/>', ['item'])).rejects.toMatchObject({ code: 'parse-failed', detail: { offset: 8 } });
  });

  it('reads 65,536 attributes on a reported tag and fails at the name of the 65,537th', async () => {
    const tag = (n: number): string => `<x${' a=""'.repeat(n)}/>`;
    expect(MAX_ATTRIBUTES).toBe(65_536);
    expect(await scan(tag(MAX_ATTRIBUTES), ['x'])).toEqual(['open x', 'close x']);
    await expect(scan(tag(MAX_ATTRIBUTES + 1), ['x'])).rejects.toMatchObject({ code: 'parse-failed', detail: { offset: 3 + 5 * MAX_ATTRIBUTES } });
    // An unwanted tag's attributes are skipped, not counted.
    expect(await scan(`<r>${tag(MAX_ATTRIBUTES + 1)}</r>`, ['r'])).toEqual(['open r', 'close r']);
  });

  it('forEach reports every attribute of the tag, decoded', async () => {
    const seen: [string, string][] = [];
    await scanXml(strToU8('<m a="1" xmlns:q="u&amp;v"/>'), new Set(['m']), {
      open: (_, attrs) => attrs.forEach((name, value) => seen.push([name, value()])),
      close: () => {},
    });
    expect(seen).toEqual([
      ['a', '1'],
      ['xmlns:q', 'u&v'],
    ]);
  });

  it('awaits pace before every 4096th construct, reported or not', async () => {
    // 8,193 constructs, none reported: paces before the 1st, the 4,097th and the 8,193rd.
    let paces = 0;
    const handler = { open: () => {}, close: () => {} };
    await scanXml(strToU8(`<r>${'<x/>'.repeat(8191)}</r>`), new Set(), handler, async () => {
      paces++;
    });
    expect(paces).toBe(3);
  });

  it('counts the attributes of a reported tag toward the pace', async () => {
    // One construct and 8,192 attributes: paces before the construct and the 4,096th and 8,192nd attributes.
    let paces = 0;
    const attributes = Array.from({ length: 8192 }, (_, k) => `a${k}=""`).join(' ');
    let read = 0;
    const handler = {
      open: (_: string, attrs: { forEach: (visit: () => void) => void }) => attrs.forEach(() => read++),
      close: () => {},
    };
    await scanXml(strToU8(`<x ${attributes}/>`), new Set(['x']), handler, async () => {
      paces++;
    });
    expect(read).toBe(8192);
    expect(paces).toBe(3);
  });
});
