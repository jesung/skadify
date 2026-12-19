// The 3MF writer (DESIGN §10.1, §10.3): read back by our reader as written, the OPC strings, one metadata, number and
// name formatting, fixed entry times, equal bytes twice.
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { identity, translate } from '../../src/geom/mat4';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import type { Body } from '../../src/geom/types';
import { LIMITS } from '../../src/io/limits';
import { parse3mf } from '../../src/io/threemf/read';
import { fmt, write3mf, xmlText } from '../../src/io/threemf/write';
import { box, boundsOf, slab, sphere } from '../fixtures/gen';

const parts = async () => [
  { name: 'Slab', mesh: await slab() },
  { name: 'Ball', mesh: await sphere() },
  { name: 'Box', mesh: await box(20, 10, 5) },
];

/** The local file headers' DOS time and date, per entry, in archive order. */
function entryTimes(zip: Uint8Array): { name: string; time: number; date: number }[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const out: { name: string; time: number; date: number }[] = [];
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    out.push({ name: strFromU8(zip.subarray(at + 30, at + 30 + nameLength)), time: view.getUint16(at + 10, true), date: view.getUint16(at + 12, true) });
    at += 30 + nameLength + extra + size;
  }
  return out;
}

describe('io/threemf/write (§10.1)', () => {
  it('reads back as written: bodies, names, triangles, bbox and volume', async () => {
    const input = await parts();
    const bytes = await write3mf(input, translate(10, 0, 0), NO_PACE);
    const read = await parse3mf(bytes, LIMITS, NO_PACE);
    expect(read.bodies.map((b) => [b.name, b.triCount])).toEqual(input.map((p) => [p.name, p.mesh.indices.length / 3]));
    for (const [i, body] of read.bodies.entries()) {
      const own = input[i]?.mesh;
      if (!own) throw new Error('missing');
      const mesh = { positions: read.mesh.positions, indices: read.mesh.indices.slice(3 * body.triStart, 3 * (body.triStart + body.triCount)) };
      const used = { positions: own.positions, indices: own.indices };
      const [a, b] = [boundsOf({ positions: new Float32Array([...mesh.indices].flatMap((v) => [...read.mesh.positions.subarray(3 * v, 3 * v + 3)])), indices: new Uint32Array() }), boundsOf(used)];
      a.min.forEach((v, k) => expect(v).toBeCloseTo((b.min[k] ?? NaN) + (k === 0 ? 10 : 0), 4));
      a.max.forEach((v, k) => expect(v).toBeCloseTo((b.max[k] ?? NaN) + (k === 0 ? 10 : 0), 4));
      const whole: Body = { name: '', triStart: 0, triCount: own.indices.length / 3, solid: true, included: true };
      const back = await bodyProps(mesh, { ...whole, triCount: body.triCount }, NO_PACE);
      const was = await bodyProps(own, whole, NO_PACE);
      expect(Math.abs((back.volume ?? NaN) / (was.volume ?? NaN) - 1)).toBeLessThan(1e-5);
    }
  });

  it('writes the three OPC parts in order with the core strings and only the Application metadata', async () => {
    const bytes = await write3mf(await parts(), identity(), NO_PACE);
    expect(entryTimes(bytes).map((e) => e.name)).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model']);
    const files = unzipSync(bytes);
    const types = strFromU8(files['[Content_Types].xml'] as Uint8Array);
    expect(types).toContain('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">');
    expect(types).toContain('<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>');
    expect(types).toContain('<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>');
    const rels = strFromU8(files['_rels/.rels'] as Uint8Array);
    expect(rels).toContain('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">');
    expect(rels).toContain('<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>');
    const model = strFromU8(files['3D/3dmodel.model'] as Uint8Array);
    expect(model).toContain('<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">');
    expect(model.match(/<metadata /g)).toHaveLength(1);
    expect(model).toContain('<metadata name="Application">skadify</metadata>');
    expect(model.match(/<item objectid="\d+"\/>/g)).toHaveLength(3);
    expect(model).not.toContain('transform=');
  });

  it('formats numbers with up to 5 decimals, no trailing zeros and no negative zero', () => {
    expect([1.5, 2, -0, 1e-6, -2.000004, 123.456789, -1e-6, 100, 0.1].map(fmt)).toEqual(['1.5', '2', '0', '0', '-2', '123.45679', '0', '100', '0.1']);
  });

  it('escapes names, replaces characters XML forbids, and names an empty one', async () => {
    expect(xmlText(`a<b&"c'>`)).toBe('a&lt;b&amp;&quot;c&apos;&gt;');
    expect(xmlText('x\u0001y\uFFFEz\uD800')).toBe('x y z ');
    expect(xmlText('tab\there 😀')).toBe('tab\there 😀');
    const mesh = await box(1, 1, 1);
    const read = await parse3mf(await write3mf([{ name: `a<b&"c'`, mesh }, { name: 'x\u0001y', mesh }, { name: ' ', mesh }, { name: '\u0001', mesh }], identity(), NO_PACE), LIMITS, NO_PACE);
    expect(read.bodies.map((b) => b.name)).toEqual([`a<b&"c'`, 'x y', 'Body 3', 'Body 4']);
  });

  it('fixes every entry time at 1980-01-01 00:00 and gives the same bytes twice', async () => {
    const [a, b] = [await write3mf(await parts(), identity(), NO_PACE), await write3mf(await parts(), identity(), NO_PACE)];
    for (const entry of entryTimes(a)) expect([entry.date, entry.time]).toEqual([0x0021, 0x0000]);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });
});
