// The sample models (owner, 2026-12-18; supersedes decision 7's bin): each is one closed solid that prints upright
// without supports, the shape that was checked as a draft, mounted by its back, the face at y = 0, with a card for each
// Skadis style that fits and two-slot cards on Multiboard and openGrid; built and loaded with no request.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_IDS, sampleFile, sampleName, type SampleId } from '../../src/app/sample';
import { PART_COLOR, sampleDrawing, sampleMesh, SHADES } from '../../src/app/sampleShapes';
import { sideChoice } from '../../src/app/side';
import type { BackState } from '../../src/app/store';
import { exportName } from '../../src/export/naming';
import type { Vec3 } from '../../src/geom/types';
import type { OpContext } from '../../src/rpc/server';
import { siteAt } from '../../src/systems/lattice';
import { SYSTEMS } from '../../src/systems/registry';
import { HOOK } from '../../src/systems/skadis';
import type { Suggestion } from '../../src/systems/types';
import { MODEL_COLOR } from '../../src/viewer/modelLayer';
import { createSession } from '../../src/workers/session';
import { solidOf } from '../fixtures/gen';

const ctx = (): OpContext => ({ progress: () => {}, yield: async () => {}, check: () => {} });

/** Each sample as its draft was checked (size X × Y × Z in mm, triangles), the Skadis styles it has no card for, and
 *  the faces its picture draws (measured: a change of shape or view updates them knowingly). */
const DRAFT: Record<SampleId, { size: Vec3; triangles: number; unfit: string[]; faces: number }> = {
  planter: { size: [104, 52.6, 124], triangles: 176, unfit: [], faces: 94 },
  'headphone-hanger': { size: [84, 65.5, 112], triangles: 188, unfit: [], faces: 142 },
  // The tray's back is 35 mm (owner, 2026-12-18: "try 35-45 mm"; the shortest there that keeps the 80 mm tray's side, rows
  // and cards, sampleShapes.ts says why): its rows of hooks reach no lower row.
  tray: { size: [104, 65.7, 35], triangles: 108, unfit: ['all-rows'], faces: 75 },
};

/**
 * The rows analyze.back returns for each sample (§6.6): the side's normal to three places, and whether it is a wall of
 * the opening. Each has an opening along +Z, so its back comes first as that opening's wall of the best fit, and the
 * up on it is the opening's. The hanger's cradle is a channel, which takes a wall of fit 2 or more only: its back.
 */
const ROWS: Record<SampleId, [n: Vec3, wall: boolean][]> = {
  planter: [[[0, -1, 0], true], [[0.983, 0.122, -0.139], true], [[-0.983, 0.122, -0.139], true], [[0, 0, -1], false]],
  'headphone-hanger': [[[0, -1, 0], true]],
  tray: [[[0, -1, 0], true], [[-1, 0, 0], true], [[1, 0, 0], true], [[0, 0, -1], false]],
};

/** A session holding the sample as loadFile hands it over, its back and up as analysed, and that frame set; built once
 *  per sample, the tests only read it. */
const sessions = new Map<SampleId, ReturnType<typeof load>>();
const loaded = (id: SampleId) => {
  let once = sessions.get(id);
  if (!once) sessions.set(id, (once = load(id)));
  return once;
};

async function load(id: SampleId) {
  const file = await sampleFile(id);
  const session = createSession();
  const model = await session.load({ file: await file.arrayBuffer(), name: file.name }, ctx());
  const back = await session.back({}, ctx());
  const plane = back.candidates[0]?.plane ?? { n: [0, 0, 0] as Vec3, d: 0 };
  const up = await session.up({ plane }, ctx());
  const frame = { plane, upM: up.candidates[0]?.u ?? ([0, 0, 0] as Vec3) };
  await session.setFrame({ ...frame, pad: null }, ctx());
  const cards = async (systemId: string, connectorId: string): Promise<Suggestion[]> =>
    (await session.suggest({ systemId, connectorId, attach: 'auto', params: {}, frame }, ctx())).suggestions;
  return { file, model, back, up, cards };
}

/** The distinct board x of a card's primaries, in mm. */
function columns(systemId: string, s: Suggestion): number[] {
  const lattice = SYSTEMS.find((sys) => sys.id === systemId)?.lattice as Parameters<typeof siteAt>[0];
  const at = s.placement.items.filter((it) => it.role === 'primary').map((it) => siteAt(lattice, s.placement.t, it.site));
  return [...new Set(at.map(([x]) => Math.round(x * 1e6)))];
}

describe.each(SAMPLE_IDS.map((id) => [id]))('app/sample: %s', (id) => {
  const draft = DRAFT[id];

  it('is the checked draft: its size and triangle count', () => {
    const { positions, indices } = sampleMesh(id);
    expect(indices.length / 3).toBe(draft.triangles);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    positions.forEach((v, i) => {
      min[i % 3] = Math.min(min[i % 3] ?? 0, v);
      max[i % 3] = Math.max(max[i % 3] ?? 0, v);
    });
    // The back on y = 0, standing on z = 0, centred on x = 0.
    expect(min[1]).toBe(0);
    expect(min[2]).toBe(0);
    expect((min[0] ?? 0) + (max[0] ?? 0)).toBeCloseTo(0, 6);
    for (let a = 0; a < 3; a++) expect(Math.abs((max[a] ?? 0) - (min[a] ?? 0) - draft.size[a]!)).toBeLessThan(0.1);
  });

  it('draws its picture on the drop card: its faces, each a shade of the part’s grey, inside the box, drawn once', () => {
    const picture = sampleDrawing(id);
    expect(picture.viewBox).toBe('0 0 64 64');
    expect(picture.faces.length).toBe(draft.faces);
    expect(sampleDrawing(id)).toBe(picture);
    for (const face of picture.faces) {
      expect(SHADES).toContain(face.fill);
      expect(face.d).toMatch(/^M[\d. ]+L[\d. ]+L[\d. ]+Z$/);
      for (const n of face.d.match(/\d+(\.\d+)?/g) ?? []) expect(Number(n)).toBeLessThanOrEqual(64);
    }
  });

  it('is one closed solid', async () => {
    const solid = await solidOf(sampleMesh(id));
    expect(solid).toMatchObject({ status: 'NoError', components: 1 });
    expect(solid.volume).toBeGreaterThan(0);
  });

  it('prints upright without supports: no underside above the bed is more than 45° from vertical', () => {
    const { positions: P, indices: I } = sampleMesh(id);
    const at = (i: number, d: number): number => P[3 * (I[i] ?? 0) + d] ?? 0;
    let worst = 0;
    for (let t = 0; t < I.length; t += 3) {
      if ([0, 1, 2].every((c) => at(t + c, 2) < 0.01)) continue; // on the bed
      const u = [0, 1, 2].map((d) => at(t + 1, d) - at(t, d));
      const w = [0, 1, 2].map((d) => at(t + 2, d) - at(t, d));
      const [u0 = 0, u1 = 0, u2 = 0] = u;
      const [w0 = 0, w1 = 0, w2 = 0] = w;
      const n = [u1 * w2 - u2 * w1, u2 * w0 - u0 * w2, u0 * w1 - u1 * w0];
      const nz = (n[2] ?? 0) / Math.hypot(...n);
      if (nz < 0) worst = Math.max(worst, (Math.asin(-nz) * 180) / Math.PI);
    }
    expect(worst).toBeLessThanOrEqual(45.5);
  });

  it(`arrives as a dropped binary STL named sample-${id}, and loads as one solid body with nothing repaired`, async () => {
    const { file, model } = await loaded(id);
    expect(file.name).toBe(sampleName(id));
    expect(file.name).toBe(`sample-${id}`);
    expect(exportName(file.name, 'skadis', 'skadis.hook', '3mf')).toBe(`sample-${id}-skadis-hook.3mf`);
    expect(model.format).toBe('stl');
    expect(model.bodies).toEqual([expect.objectContaining({ solid: true, included: true })]);
    // A binary STL is a soup: welding is expected, every other repair is not.
    expect({ ...model.report, welded: 0 }).toEqual({ welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped: 0 });
    expect(model.unit.suggestion).toBeNull();
  });

  // Not the selector's confidence value: a scoring change that still suggests the back passes; one that stops
  // suggesting a shipped sample's back fails here.
  it('is mounted by its back, the −Y face at y = 0, which Side suggests and selects; up is +Z', async () => {
    const { back, up } = await loaded(id);
    // The planter's back is built from sines and cosines: its normal is −Y to within rounding.
    const plane = back.candidates[0]?.plane;
    expect(plane?.n.map((x) => Math.round(x * 1e9) / 1e9 + 0)).toEqual([0, -1, 0]);
    expect(Math.abs(plane?.d ?? 1)).toBeLessThan(1e-9);
    const state: BackState = { candidates: back.candidates, confidence: back.confidence, chosen: 0, picked: null, confirmed: false };
    expect(sideChoice(state)).toEqual({ suggested: 0, selected: 0 });
    expect(up.candidates[0]?.u.map((x) => Math.round(x * 1e9) / 1e9 + 0)).toEqual([0, 0, 1]);
  });

  it('opens along +Z: its rows are the walls of that opening, then the bottom; it is sure, and up is the opening’s', async () => {
    const { back, up } = await loaded(id);
    expect(back.candidates.map((c) => [c.plane.n.map((x) => Math.round(x * 1e3) / 1e3 + 0), c.seat?.wall])).toEqual(ROWS[id]);
    expect(back.candidates.every((c) => c.seat?.sure === true)).toBe(true);
    expect(back.confidence).toBe(1);
    // The hanger's opening is the hull's own plane over its prongs, 7° off +Z; its projection on the back is +Z.
    for (const c of back.candidates) expect(c.seat?.opening[2]).toBeGreaterThan(0.99);
    expect(up).toMatchObject({ confidence: 1, opening: true });
    // open(+Z): 1 for the planter and the tray; 0.32 for the hanger, whose cradle sees out sideways as well.
    expect(up.candidates[0]?.terms.gOpen).toBeGreaterThan(0.3);
  });

  it(`gets a card for every Skadis style${draft.unfit.length ? ` but ${draft.unfit.join(', ')}` : ''}`, async () => {
    const { cards } = await loaded(id);
    const styles = new Set((await cards('skadis', 'skadis.hook')).map((s) => s.style));
    const all = HOOK.styles?.map((s) => s.id) ?? [];
    // Four since GF14 (owner decision 57): no Lock-plug ready.
    expect(all.length).toBe(4);
    expect(styles).toEqual(new Set(all.filter((s) => !draft.unfit.includes(s))));
  });

  it.each(['multiboard', 'opengrid'])('gets a card of two slots or more on %s', async (systemId) => {
    const { cards } = await loaded(id);
    const slots = await cards(systemId, 'auto');
    expect(slots.some((s) => columns(systemId, s).length >= 2)).toBe(true);
  });
});

describe('the sample pictures', () => {
  it('are drawn in the 3D view’s grey for the part, in six shades from dark to lit', () => {
    expect(PART_COLOR).toBe(MODEL_COLOR);
    // and the stylesheet's --part, one value in both schemes.
    const tokens = readFileSync(fileURLToPath(new URL('../../src/ui/styles/tokens.css', import.meta.url)), 'utf8');
    expect([...tokens.matchAll(/--part:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1])).toEqual([`#${PART_COLOR.toString(16)}`]);
    expect(SHADES).toHaveLength(6);
    expect(SHADES[5]).toBe('#b0b6bd'); // 95 % of #b9c0c7
    expect(new Set(SHADES).size).toBe(6);
  });
});

describe('the samples make no request', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('build and load with every request API made to throw', async () => {
    const refuse = () => {
      throw new Error('the sample made a request');
    };
    const stubs = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts'].map((name) => {
      const stub = vi.fn(refuse);
      vi.stubGlobal(name, stub);
      return stub;
    });
    const sendBeacon = vi.fn(refuse);
    vi.stubGlobal('navigator', { sendBeacon });
    for (const id of SAMPLE_IDS) {
      const file = await sampleFile(id);
      const model = await createSession().load({ file: await file.arrayBuffer(), name: file.name }, ctx());
      expect(model.bodies[0]?.solid).toBe(true);
    }
    for (const stub of [...stubs, sendBeacon]) expect(stub).not.toHaveBeenCalled();
  });

  // The one `import()` is the shapes' own chunk, a static file of the site that App asks for when idle (DESIGN §3.4).
  it('has no fetch, URL or request API on its import path, and one import(): the shapes chunk, which imports only types', () => {
    const src = fileURLToPath(new URL('../../src/', import.meta.url));
    const seen = new Set<string>();
    const walk = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      const shapesCall = /\bimport\s*\(\s*'\.\/sampleShapes'\s*\)/g;
      const lazy = file.endsWith('app/sample.ts') ? (code.match(shapesCall) ?? []).length : 0;
      if (file.endsWith('app/sample.ts')) expect(lazy, 'app/sample.ts asks for the shapes chunk once').toBe(1);
      expect(code.replace(shapesCall, ''), file).not.toMatch(/\bfetch\s*\(|\bimport\s*\(|\bnew\s+URL\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|new\s+(Shared)?Worker\b/);
      for (const [, spec = ''] of code.matchAll(/\bfrom\s+['"]([^'"]+)['"]|\bimport\s+['"]([^'"]+)['"]/g)) {
        expect(spec, `${file} imports a package or an asset`).toMatch(/^\.{1,2}\/[^?]*$/);
        walk(resolve(dirname(file), `${spec}.ts`));
      }
      if (lazy) walk(resolve(dirname(file), 'sampleShapes.ts'));
    };
    walk(resolve(src, 'app/sample.ts'));
    expect([...seen].map((f) => f.slice(src.length)).sort()).toEqual(['app/sample.ts', 'app/sampleShapes.ts', 'export/stl.ts', 'geom/mat4.ts', 'geom/pace.ts', 'geom/types.ts', 'geom/vec.ts']);
    // The shapes chunk carries nothing but itself: its only imports are types.
    const shapes = readFileSync(resolve(src, 'app/sampleShapes.ts'), 'utf8');
    for (const [line = ''] of shapes.matchAll(/^import\b.*$/gm)) expect(line).toMatch(/^import type /);
  });
});
