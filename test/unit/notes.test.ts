import { describe, expect, it, vi } from 'vitest';
import { passedExtension, sayNotes, sayRepairs, shownName, UnreadNames, type ImportNote } from '../../src/io/notes';

const N1 = ['A triangle with a corner that has no valid position was left out.', '6 triangles with a corner that has no valid position were left out.'];
const N2 = [
  'A face or strip in the file has fewer than 3 corners. It has no surface and was left out.',
  '7 faces or strips in the file have fewer than 3 corners. They have no surface and were left out.',
];
const N3 = [
  'skadify could not find a right way to cut a face with 4 or more corners into triangles. It was cut from its first corner, which may be wrong.',
  'skadify could not find a right way to cut 7 faces with 4 or more corners into triangles. They were cut from their first corner, which may be wrong.',
];
const N4 = (what: string): string => `This file also has ${what}, which have no surface. They were left out.`;
const N5 = 'This file has more than one scene. skadify read the one the file opens with; another scene has objects that were not read.';
const N6 = 'This file has a rig (a skeleton that poses the model). skadify does not apply it: the part is read as it was modelled, and its size or pose may differ from what other programs show.';
const N7 = 'This file has shape keys (morph targets) that are switched on. skadify does not apply them: the part is read in its base shape.';
const N8 = 'This file has animation for the part. The part is read as it stands before any animation plays.';
const N9 = (names: string): string => `This file uses glTF features skadify does not read: ${names}. The part may differ from what other programs show.`;
const BREAK = '\u200b';
const letters = (n: number): string => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-'.repeat(2).slice(0, n);

const R1 = ['A hole in the model’s surface was filled.', '3 holes in the model’s surface were filled.'];
const R2 = ['A triangle with no area, or repeated, was left out.', '10 triangles with no area, or repeated, were left out.'];

describe('io/notes: the repairs that change the shape (owner decision 83)', () => {
  const report = (over: Partial<{ holesFilled: number; degenerate: number; duplicate: number; flipped: number; welded: number }> = {}) => ({
    welded: 0,
    degenerate: 0,
    duplicate: 0,
    flipped: 0,
    holesFilled: 0,
    ...over,
  });

  it('says nothing for a repair that changed no shape: none, triangles only turned, corners only welded', () => {
    expect(sayRepairs(report())).toEqual([]);
    expect(sayRepairs(report({ flipped: 12 }))).toEqual([]);
    expect(sayRepairs(report({ welded: 49_998 }))).toEqual([]);
    expect(sayRepairs(report({ flipped: 2, welded: 127 }))).toEqual([]);
  });

  it('says the holes filled, one and many, letter for letter', () => {
    expect(sayRepairs(report({ holesFilled: 1 }))).toEqual([R1[0]]);
    expect(sayRepairs(report({ holesFilled: 3 }))).toEqual([R1[1]]);
  });

  it('says the triangles left out, with no area and repeated counted together', () => {
    expect(sayRepairs(report({ degenerate: 1 }))).toEqual([R2[0]]);
    expect(sayRepairs(report({ duplicate: 1 }))).toEqual([R2[0]]);
    expect(sayRepairs(report({ degenerate: 10 }))).toEqual([R2[1]]);
    expect(sayRepairs(report({ duplicate: 10 }))).toEqual([R2[1]]);
    expect(sayRepairs(report({ degenerate: 7, duplicate: 3 }))).toEqual([R2[1]]);
  });

  it('says both, the holes first; triangles turned beside them add no sentence', () => {
    expect(sayRepairs(report({ holesFilled: 1, degenerate: 1 }))).toEqual([R1[0], R2[0]]);
    expect(sayRepairs(report({ holesFilled: 3, degenerate: 4, duplicate: 6, flipped: 2, welded: 127 }))).toEqual([R1[1], R2[1]]);
  });
});

describe('io/notes', () => {
  it('says nothing for a load with nothing to say', () => {
    expect(sayNotes(0, [])).toEqual([]);
    expect(sayNotes(0, [{ kind: 'short-faces', count: 0 }, { kind: 'fans', count: 0 }, { kind: 'lines', lines: false, points: false }])).toEqual([]);
  });

  it('says the triangles dropped for a corner with no valid position, one and many', () => {
    expect(sayNotes(1, [])).toEqual([N1[0]]);
    expect(sayNotes(6, [])).toEqual([N1[1]]);
  });

  it('says each kind letter for letter, one and many', () => {
    expect(sayNotes(0, [{ kind: 'short-faces', count: 1 }])).toEqual([N2[0]]);
    expect(sayNotes(0, [{ kind: 'short-faces', count: 7 }])).toEqual([N2[1]]);
    expect(sayNotes(0, [{ kind: 'fans', count: 1 }])).toEqual([N3[0]]);
    expect(sayNotes(0, [{ kind: 'fans', count: 7 }])).toEqual([N3[1]]);
    expect(sayNotes(0, [{ kind: 'lines', lines: true, points: false }])).toEqual([N4('lines')]);
    expect(sayNotes(0, [{ kind: 'lines', lines: false, points: true }])).toEqual([N4('points')]);
    expect(sayNotes(0, [{ kind: 'lines', lines: true, points: true }])).toEqual([N4('lines and points')]);
  });

  it('writes a count as String() does, with no separator', () => {
    expect(sayNotes(1234567, [])).toEqual(['1234567 triangles with a corner that has no valid position were left out.']);
  });

  it('orders the sentences as the table, whatever order the reader gave, and says one of a kind', () => {
    const notes: ImportNote[] = [
      { kind: 'lines', lines: true, points: true },
      { kind: 'fans', count: 7 },
      { kind: 'short-faces', count: 7 },
      { kind: 'fans', count: 1 },
    ];
    const said = sayNotes(6, notes);
    expect(said).toEqual([N1[1], N2[1], N3[1], N4('lines and points')]);
    expect(new Set(said).size).toBe(said.length);
    // The singular forms are four different sentences too.
    const single = sayNotes(1, [{ kind: 'short-faces', count: 1 }, { kind: 'fans', count: 1 }, { kind: 'lines', lines: true, points: false }]);
    expect(single).toEqual([N1[0], N2[0], N3[0], N4('lines')]);
    expect(new Set(single).size).toBe(4);
  });

  it('says each GLB kind letter for letter', () => {
    expect(sayNotes(0, [{ kind: 'scenes' }])).toEqual([N5]);
    expect(sayNotes(0, [{ kind: 'rig' }])).toEqual([N6]);
    expect(sayNotes(0, [{ kind: 'shape-keys' }])).toEqual([N7]);
    expect(sayNotes(0, [{ kind: 'animation' }])).toEqual([N8]);
  });

  it('names the extensions not read: one, three, and three with more', () => {
    expect(sayNotes(0, [{ kind: 'extensions', names: ['EXT_unknown'], more: false }])).toEqual([
      'This file uses glTF features skadify does not read: “EXT_unknown”. The part may differ from what other programs show.',
    ]);
    expect(sayNotes(0, [{ kind: 'extensions', names: ['A', 'B'], more: false }])).toEqual([N9('“A”, “B”')]);
    expect(sayNotes(0, [{ kind: 'extensions', names: ['A', 'B', 'C'], more: false }])).toEqual([N9('“A”, “B”, “C”')]);
    expect(sayNotes(0, [{ kind: 'extensions', names: ['A', 'B', 'C'], more: true }])).toEqual([
      'This file uses glTF features skadify does not read: “A”, “B”, “C” and others. The part may differ from what other programs show.',
    ]);
    expect(sayNotes(0, [{ kind: 'extensions', names: ['A'], more: true }])).toEqual([N9('“A” and others')]);
    expect(sayNotes(0, [{ kind: 'extensions', names: [], more: false }])).toEqual([]);
    expect(sayNotes(0, [{ kind: 'extensions', names: [], more: true }])).toEqual([]);
  });

  it('orders all eight kinds as the table after the dropped triangles, and says the first of a kind', () => {
    const notes: ImportNote[] = [
      { kind: 'extensions', names: ['A'], more: false },
      { kind: 'animation' },
      { kind: 'shape-keys' },
      { kind: 'rig' },
      { kind: 'scenes' },
      { kind: 'lines', lines: true, points: false },
      { kind: 'fans', count: 7 },
      { kind: 'short-faces', count: 7 },
      { kind: 'extensions', names: ['B'], more: true },
      { kind: 'rig' },
      { kind: 'scenes' },
      { kind: 'shape-keys' },
      { kind: 'animation' },
    ];
    const said = sayNotes(6, notes);
    expect(said).toEqual([N1[1], N2[1], N3[1], N4('lines'), N5, N6, N7, N8, N9('“A”')]);
    expect(new Set(said).size).toBe(9);
  });

  describe('shownName', () => {
    it('shows a short name as written, and "?" for every character outside letters, digits, _ . and -', () => {
      expect(shownName('EXT_unknown')).toBe('EXT_unknown');
      expect(shownName('KHR_a.b-c_9')).toBe('KHR_a.b-c_9');
      expect(shownName('a<b>"c d')).toBe('a?b??c?d');
      expect(shownName('é\u200b\n\u{1f600}”')).toBe('??????');
      expect(shownName('')).toBe('');
    });

    it('gives a name of more than 24 units a place to break after every 12th, where more follows', () => {
      expect(shownName(letters(24))).toBe(letters(24));
      const long = letters(100);
      expect(shownName(long.slice(0, 25))).toBe(`${long.slice(0, 12)}${BREAK}${long.slice(12, 24)}${BREAK}${long.slice(24, 25)}`);
      expect(shownName(long.slice(0, 36))).toBe(`${long.slice(0, 12)}${BREAK}${long.slice(12, 24)}${BREAK}${long.slice(24, 36)}`);
      expect(shownName(long.slice(0, 37))).toBe(`${long.slice(0, 12)}${BREAK}${long.slice(12, 24)}${BREAK}${long.slice(24, 36)}${BREAK}${long.slice(36, 37)}`);
      expect(shownName(long.slice(0, 40))).toBe(`${long.slice(0, 12)}${BREAK}${long.slice(12, 24)}${BREAK}${long.slice(24, 36)}${BREAK}${long.slice(36, 40)}`);
    });

    it('cuts a name of more than 40 units to its first 40 and marks the cut', () => {
      const long = letters(100);
      const cut = `${long.slice(0, 12)}${BREAK}${long.slice(12, 24)}${BREAK}${long.slice(24, 36)}${BREAK}${long.slice(36, 40)}…`;
      expect(shownName(long)).toBe(cut);
      expect(shownName(long.slice(0, 41))).toBe(cut);
      expect(shownName(`${long.slice(0, 39)}<<`)).toBe(`${long.slice(0, 12)}${BREAK}${long.slice(12, 24)}${BREAK}${long.slice(24, 36)}${BREAK}${long.slice(36, 39)}?…`);
    });

    it('does constant work on a name of any length', () => {
      const huge = 'W'.repeat(1_000_000);
      const started = performance.now();
      let shown = '';
      for (let i = 0; i < 1000; i++) shown = shownName(huge);
      // A pass over the whole name a call would be 10⁹ units.
      expect(performance.now() - started).toBeLessThan(1000);
      expect(shown.length).toBe(44);
    });
  });

  describe('UnreadNames', () => {
    const READ = ['KHR_mesh_quantization', 'EXT_mesh_gpu_instancing'];
    /** The note of a list, taken `step` entries at a time. */
    const noteOf = (list: readonly unknown[], step = list.length): ReturnType<UnreadNames['note']> => {
      const unread = new UnreadNames(READ);
      for (let from = 0; from < list.length; from += step) {
        if (unread.take(list, from, Math.min(list.length, from + step))) break;
      }
      return unread.note();
    };
    /** The same by the rule as written: a shown name a name, the first three and whether there is a fourth. */
    const plainly = (list: readonly unknown[]): ReturnType<UnreadNames['note']> => {
      const shown = new Set<string>();
      for (const name of list) {
        if (typeof name === 'string' && name !== '' && !READ.includes(name) && !passedExtension(name)) shown.add(shownName(name));
      }
      const names = [...shown];
      return names.length > 0 ? { kind: 'extensions', names: names.slice(0, 3), more: names.length > 3 } : null;
    };

    it('keeps the first three shown names that are neither read nor passed, and says when there is a fourth', () => {
      expect(noteOf([])).toBeNull();
      expect(noteOf([7, null, '', ['EXT_a'], ...READ, 'KHR_materials_unlit', 'KHR_xmp'])).toBeNull();
      expect(noteOf(['EXT_b', 'KHR_xmp', 'EXT_a', 'EXT_b'])).toEqual({ kind: 'extensions', names: ['EXT_b', 'EXT_a'], more: false });
      expect(noteOf(['1', '2', '3', '1', '3'])).toEqual({ kind: 'extensions', names: ['1', '2', '3'], more: false });
      expect(noteOf(['1', '2', '3', '1', '4', '5'])).toEqual({ kind: 'extensions', names: ['1', '2', '3'], more: true });
      // A read name is the whole name; a passed one is its start. In their case.
      expect(noteOf(['KHR_mesh_quantizationX', 'KHR_mesh_quantizatio', 'khr_xmp'])?.names).toEqual(['KHR_mesh_quantizationX', 'KHR_mesh_quantizatio', 'khr_xmp']);
      expect(noteOf(['KHR_xmpX', 'KHR_materials_', 'EXT_lights_\n<'])).toBeNull();
      expect(noteOf(['KHR_xm', 'KHR_materials', 'XKHR_xmp'])?.names).toEqual(['KHR_xm', 'KHR_materials', 'XKHR_xmp']);
    });

    it('counts two names with one shown name as one, and no others', () => {
      // Every unit shown as "?" is one unit; a pair of surrogates is two.
      expect(noteOf(['a<b', 'a>b', 'a b', 'a\nb', 'a?b', 'aéb', 'a\u200bb', 'a\ud83db'])).toEqual({ kind: 'extensions', names: ['a?b'], more: false });
      expect(noteOf(['\u{1f600}', '<>', '<'])?.names).toEqual(['??', '?']);
      // A unit shown as written is itself: "." is no wildcard, and no character of a pattern means anything.
      expect(noteOf(['a.b', 'aXb', 'a-b', 'a_b'])).toEqual({ kind: 'extensions', names: ['a.b', 'aXb', 'a-b'], more: true });
      expect(noteOf(['.', 'a', '$'])?.names).toEqual(['.', 'a', '?']);
      for (const odd of ['$', '^', '(', ')', '[', ']', '{', '}', '|', '*', '+', '?', '\\', '/', '(?:', '[^]', '\\w', 'a|b', '.*']) {
        expect(noteOf([odd, 'EXT_a', odd, 'EXT_a']), odd).toEqual({ kind: 'extensions', names: [shownName(odd), 'EXT_a'], more: false });
      }
      // The shortest names are told apart as longer ones are: by every unit, whatever its code, and by their length.
      expect(noteOf(['i', 'é', '\u0169', 'I', 'i', 'é'])).toEqual({ kind: 'extensions', names: ['i', '?', 'I'], more: false });
      expect(noteOf(['-y', '-<', '-y', '->', 'z', '<'])?.names).toEqual(['-y', '-?', 'z']);
      expect(noteOf(['-', '--', '---', '-'])?.names).toEqual(['-', '--', '---']);
      expect(noteOf(['<', '<<', '<<<', '>>', '>', '>>>'])?.names).toEqual(['?', '??', '???']);
      for (const units of [3, 4, 5, 6, 7]) {
        const rest = letters(units - 1);
        expect(noteOf([`-${rest}`, `E${rest}`, `e${rest}`, `-${rest}`]), String(units)).toEqual({ kind: 'extensions', names: [`-${rest}`, `E${rest}`, `e${rest}`], more: false });
      }
      // A longer name is not the shorter one, nor the other way.
      expect(noteOf(['ab', 'a', 'abc', 'ab', 'a'])).toEqual({ kind: 'extensions', names: ['ab', 'a', 'abc'], more: false });
      // 40 units are a name; 41 and more are its first 40 and a cut, whatever follows.
      const forty = letters(40);
      expect(noteOf([forty, `${forty}x`, `${forty}y`, `${forty}xyz<`, forty])).toEqual({ kind: 'extensions', names: [shownName(forty), shownName(`${forty}x`)], more: false });
      expect(noteOf([`${letters(39)}<x`, `${letters(39)}>y`, `${letters(39)}?`])?.names).toEqual([shownName(`${letters(39)}?x`), shownName(`${letters(39)}?`)]);
    });

    it('gives what the rule as written gives, for lists of names made at random and taken in pieces', () => {
      let seed = 20261225;
      const random = (below: number): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return Math.floor((seed / 2 ** 32) * below);
      };
      const units = ['a', 'b', 'W', '9', '_', '.', '-', '<', '>', ' ', '?', '$', '^', '\\', '(', '|', '\n', 'é', '\ud83d', '\ude00', '\u200b'];
      const starts = ['', '', '', 'KHR_', 'KHR_xmp', 'KHR_xm', 'KHR_materials_', 'EXT_lights_', 'EXT_texture', 'KHR_mesh_quantization', 'EXT_mesh_gpu_instancing', letters(38), letters(40)];
      const name = (): string => {
        let out = starts[random(starts.length)] ?? '';
        for (let n = random(4); n > 0; n--) out += units[random(units.length)] ?? '';
        return out;
      };
      for (let round = 0; round < 3000; round++) {
        // A few names, each met many times: most rounds keep three or fewer.
        const pool = Array.from({ length: 1 + random(8) }, name);
        const list: unknown[] = Array.from({ length: random(40) }, () => (random(12) === 0 ? random(3) : pool[random(pool.length)]));
        const expected = plainly(list);
        expect(noteOf(list), JSON.stringify(list)).toEqual(expected);
        expect(noteOf(list, 1 + random(5)), JSON.stringify(list)).toEqual(expected);
      }
    });

    it('stops at the fourth name', () => {
      const unread = new UnreadNames(READ);
      const list = ['EXT_1', 'EXT_2', 'KHR_xmp', 'EXT_3', 'EXT_1', 'EXT_4', 'EXT_5'];
      expect(unread.take(list, 0, 5)).toBe(false);
      expect(unread.note()).toEqual({ kind: 'extensions', names: ['EXT_1', 'EXT_2', 'EXT_3'], more: false });
      expect(unread.take(list, 5, 7)).toBe(true);
      expect(unread.note()).toEqual({ kind: 'extensions', names: ['EXT_1', 'EXT_2', 'EXT_3'], more: true });
    });

    it('makes no string for a name that adds nothing, however many there are', () => {
      // The names of a long list: shown as a kept one, read, passed, or kept before. None the one before it.
      const again = ['a<b', 'a>b', 'EXT_x', 'KHR_xmp_json_ld', 'a b', READ[0], `${letters(40)}x`, `${letters(40)}y`];
      const calls = (entries: number): number => {
        const list = Array.from({ length: entries }, (_, i) => again[i % again.length]);
        const spies = (['slice', 'replace', 'split', 'substring', 'concat'] as const).map((method) => vi.spyOn(String.prototype, method));
        const made = vi.spyOn(globalThis, 'RegExp');
        try {
          expect(new UnreadNames(READ).take(list, 0, list.length)).toBe(false);
          return spies.reduce((sum, spy) => sum + spy.mock.calls.length, made.mock.calls.length);
        } finally {
          vi.restoreAllMocks();
        }
      };
      const few = calls(again.length);
      expect(few).toBeGreaterThan(0);
      expect(calls(30_000)).toBe(few);
    });
  });

  it('passes the registry\'s material, texture, light and metadata extensions, by the start of the name', () => {
    const materials = ['anisotropy', 'clearcoat', 'dispersion', 'emissive_strength', 'ior', 'iridescence', 'retroreflection', 'sheen', 'specular', 'transmission', 'unlit', 'variants', 'volume', 'pbrSpecularGlossiness'];
    const passed = [
      ...materials.map((name) => `KHR_materials_${name}`),
      'KHR_texture_basisu', 'KHR_texture_transform', 'EXT_texture_webp', 'KHR_lights_punctual', 'EXT_lights_ies', 'EXT_lights_image_based', 'KHR_xmp', 'KHR_xmp_json_ld',
    ];
    expect(passed.length).toBe(22);
    for (const name of passed) expect(passedExtension(name), name).toBe(true);
    const named = ['KHR_mesh_quantization', 'EXT_mesh_gpu_instancing', 'KHR_animation_pointer', 'KHR_node_visibility', 'MSFT_texture_dds', 'EXT_mesh_manifold', 'khr_materials_unlit', ''];
    for (const name of named) expect(passedExtension(name), name).toBe(false);
  });
});
