// What the opening tests of §6.6 share (cavity, seat): the analysis run as the session runs it, on a bare mesh, and
// seeded rigid motions that carry the axes along.
import { backFaces, MODEL_AXES, type BackAxes, type Found } from '../../src/analysis/backFace';
import { cavityOf, type Cavity } from '../../src/analysis/cavity';
import { seating, type SeatKept } from '../../src/analysis/seat';
import { upCandidates, UP_AXES, type UpAxes } from '../../src/analysis/up';
import { buildBvh } from '../../src/geom/bvh';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE, type Pace } from '../../src/geom/pace';
import type { BackCandidate, Body, TriMesh, Vec3 } from '../../src/geom/types';
import type { BackResult, UpResult } from '../../src/rpc/protocol';
import { mulberry32 } from '../fixtures/gen';
import { moved, rigid, rot, type M3 } from './rigid';

export type Soup = Pick<TriMesh, 'positions' | 'indices'>;
export const all = (m: Pick<TriMesh, 'indices'>): Uint32Array => Uint32Array.from({ length: m.indices.length / 3 }, (_, i) => i);

/** The volume centroid of a closed mesh. */
export async function comOf(mesh: Soup): Promise<Vec3> {
  const body = { triStart: 0, triCount: mesh.indices.length / 3, solid: true } as Body;
  return (await bodyProps(mesh as TriMesh, body, NO_PACE)).com ?? [0, 0, 0];
}

export interface Opened {
  /** analyze.back's answer with the opening analysis. */
  back: BackResult;
  /** The S_back ranking alone: `backFaces` without it. */
  today: BackResult;
  cavity: Cavity;
  /** What the seat keeps for analyze.up; `openings` is empty for a part with no opening. */
  kept: SeatKept;
  found: Found;
  comM: Vec3;
}

/** §6.6 on `mesh` as workers/session.ts wires it: the hull planes, their measures, the cavity over them, the seat. */
export async function opened(mesh: Soup, back: BackAxes = MODEL_AXES, up: UpAxes = UP_AXES, pace: Pace = NO_PACE): Promise<Opened> {
  const tris = all(mesh);
  const comM = await comOf(mesh);
  const out: Partial<Opened> = { comM };
  const provider = seating(async (normals, data) => (out.cavity = await cavityOf(mesh, tris, await buildBvh(mesh, pace, tris), normals, data, pace)), up, (k) => (out.kept = k));
  out.back = await backFaces(mesh, tris, comM, pace, back, undefined, async (found, today) => {
    out.found = found;
    return provider(found, today);
  });
  out.today = await backFaces(mesh, tris, comM, NO_PACE, back);
  return out as Opened;
}

/** analyze.up for a row of `o.back`, as the session answers it: the row's own opening, when it has one. */
export function upOf(mesh: Soup, o: Opened, row: BackCandidate | undefined, up: UpAxes = UP_AXES): Promise<UpResult> {
  if (!row) throw new Error('no such row');
  const open = row.seat ? { opening: row.seat.opening, openAt: o.cavity.openAt } : undefined;
  return upCandidates(mesh, all(mesh), row.plane, o.comM, NO_PACE, up, open);
}

export interface Motion {
  mesh: Soup;
  R: M3;
  back: BackAxes;
  up: UpAxes;
}

/** `mesh` under rigid motion k of mulberry32(`seed`), k < count, with the axes the analysis reads moved along. */
export function motions(mesh: Soup, count = 20, seed = 1): Motion[] {
  const r = mulberry32(seed);
  return Array.from({ length: count }, () => {
    const { R, t } = rigid(r);
    return { mesh: placed(mesh, R, t), R, back: { preference: MODEL_AXES.preference.map((a) => rot(R, a)), down: rot(R, MODEL_AXES.down) }, up: { z: rot(R, UP_AXES.z), y: rot(R, UP_AXES.y), preference: UP_AXES.preference.map((a) => rot(R, a)) } };
  });
}

/** `mesh` moved by R, then t (float32, as a file holds it). */
export function placed(mesh: Soup, R: M3, t: Vec3 = [0, 0, 0]): Soup {
  const positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i += 3) positions.set(moved(R, t, [mesh.positions[i] ?? 0, mesh.positions[i + 1] ?? 0, mesh.positions[i + 2] ?? 0]), i);
  return { positions, indices: mesh.indices };
}

/** The rotation by `deg` about X, then by `degZ` about Z. */
export function turned(deg: number, degZ = 0): M3 {
  const [a, b] = [(deg * Math.PI) / 180, (degZ * Math.PI) / 180];
  const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
  // Rz(b) · Rx(a)
  return [
    [cb, -sb * ca, sb * sa],
    [sb, cb * ca, -cb * sa],
    [0, sa, ca],
  ];
}

export const tidy = (v: Vec3 | undefined): number[] => (v ?? [NaN, NaN, NaN]).map((x) => Math.round(x * 1e6) / 1e6 + 0);
