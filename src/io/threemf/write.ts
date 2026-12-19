// The 3MF writer (DESIGN §10.1, §10.3): one object per part, transforms baked into the vertices, the metadata
// `Application` only, zipped with fixed entry times so that equal input gives equal bytes. The content-type and
// relationship strings are those of the 3MF core specification's OPC parts, as test/fixtures/static/tiny.3mf has them.
import { zipSync } from 'fflate';
import { PACE_EVERY, type Pace } from '../../geom/pace';
import type { Mat4, TriMesh } from '../../geom/types';

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>
`;
const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;
const MODEL_OPEN = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Application">skadify</metadata>
  <resources>
`;

/** 1980-01-01 00:00 local: the DOS date 0x0021 and time 0 in every time zone (fflate writes local fields). */
const MTIME = new Date(1980, 0, 1);

/** Up to 5 decimals, trailing zeros and a bare point dropped, and no negative zero (§10.1). */
export function fmt(v: number): string {
  const s = v.toFixed(5).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}

/** Text for an attribute: the five XML escapes, and every character XML 1.0 forbids as a space. */
export function xmlText(s: string): string {
  const allowed = (c: number): boolean =>
    c === 0x9 || c === 0xa || c === 0xd || (c >= 0x20 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd) || (c >= 0x10000 && c <= 0x10ffff);
  return Array.from(s, (ch) => (allowed(ch.codePointAt(0) ?? 0) ? ch : ' '))
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** The 3MF of `objects`, each vertex moved by T (column-major, §5) in float64. */
export async function write3mf(objects: readonly { name: string; mesh: TriMesh }[], T: Mat4, pace: Pace): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [encoder.encode(MODEL_OPEN)];
  let text: string[] = [];
  const flush = async (): Promise<void> => {
    chunks.push(encoder.encode(text.join('')));
    text = [];
    await pace();
  };
  const row = (r: number) => [T[r] ?? 0, T[4 + r] ?? 0, T[8 + r] ?? 0, T[12 + r] ?? 0] as const;
  const [rx, ry, rz] = [row(0), row(1), row(2)];
  for (const [k, { name, mesh }] of objects.entries()) {
    const id = k + 1;
    text.push(`    <object id="${id}" type="model" name="${xmlText(name).trim() === '' ? `Body ${id}` : xmlText(name)}">\n      <mesh>\n        <vertices>\n`);
    const P = mesh.positions;
    for (let v = 0; v < P.length / 3; v++) {
      const [x, y, z] = [P[3 * v] ?? 0, P[3 * v + 1] ?? 0, P[3 * v + 2] ?? 0];
      const X = rx[0] * x + rx[1] * y + rx[2] * z + rx[3];
      const Y = ry[0] * x + ry[1] * y + ry[2] * z + ry[3];
      const Z = rz[0] * x + rz[1] * y + rz[2] * z + rz[3];
      text.push(`          <vertex x="${fmt(X)}" y="${fmt(Y)}" z="${fmt(Z)}"/>\n`);
      if (text.length >= PACE_EVERY) await flush();
    }
    text.push('        </vertices>\n        <triangles>\n');
    const I = mesh.indices;
    for (let t = 0; t < I.length; t += 3) {
      text.push(`          <triangle v1="${I[t] ?? 0}" v2="${I[t + 1] ?? 0}" v3="${I[t + 2] ?? 0}"/>\n`);
      if (text.length >= PACE_EVERY) await flush();
    }
    text.push('        </triangles>\n      </mesh>\n    </object>\n');
  }
  text.push('  </resources>\n  <build>\n');
  for (let k = 1; k <= objects.length; k++) text.push(`    <item objectid="${k}"/>\n`);
  text.push('  </build>\n</model>\n');
  await flush();

  const model = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    model.set(c, at);
    at += c.length;
  }
  const entry = (data: Uint8Array): [Uint8Array, { level: 6; mtime: Date }] => [data, { level: 6, mtime: MTIME }];
  // One unpaced call: a cancel during it is the hard cancel (§4.4).
  return zipSync({
    '[Content_Types].xml': entry(encoder.encode(CONTENT_TYPES)),
    '_rels/.rels': entry(encoder.encode(RELS)),
    '3D/3dmodel.model': entry(model),
  });
}
