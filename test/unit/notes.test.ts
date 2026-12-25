import { describe, expect, it } from 'vitest';
import { sayNotes, type ImportNote } from '../../src/io/notes';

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
});
