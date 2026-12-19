// Vertex weld (DESIGN §6.2 step 1) and the seam pass that follows it. Positions are quantised
// to cells of q from `min`; a cell is an exact key of two uint32 words, so a hash collision costs a
// probe and never a merge.
import { OPEN } from './adjacency';
import { PACE_EVERY, type Pace } from './pace';
import type { Body, TriMesh, Vec3 } from './types';

export interface Welded {
  positions: Float32Array;
  indices: Uint32Array;
  /** referenced input vertices − output vertices */
  merged: number;
}

export function mix32(lo: number, hi: number): number {
  let h = Math.imul(lo ^ Math.imul(hi, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// q ≥ 2e-6·diag gives at most 500 001 cells per axis, under 2²⁰: 20 bits each, packed exactly.
const cell = (positions: Float32Array, v: number, min: Vec3, q: number, k: 0 | 1 | 2): number =>
  Math.round(((positions[3 * v + k] ?? 0) - min[k]) / q);
const keyLo = (cx: number, cy: number): number => (cx | ((cy & 0xfff) << 20)) >>> 0;
const keyHi = (cy: number, cz: number): number => ((cy >>> 12) | (cz << 8)) >>> 0;

/** Open addressing with linear probing over exact two-word keys. The caller grows it once `crowded`. */
class CellTable {
  vals: Int32Array;
  private keys: Uint32Array;
  private size = 0;
  private readonly hash: (lo: number, hi: number) => number;

  constructor(capacity: number, hash: (lo: number, hi: number) => number) {
    let cap = 16;
    while (cap < capacity) cap *= 2;
    this.vals = new Int32Array(cap).fill(-1);
    this.keys = new Uint32Array(2 * cap);
    this.hash = hash;
  }

  /** The slot holding (lo, hi), or the empty slot where it would go (vals[slot] < 0). */
  slot(lo: number, hi: number): number {
    const mask = this.vals.length - 1;
    let s = this.hash(lo, hi) & mask;
    while ((this.vals[s] ?? -1) >= 0 && (this.keys[2 * s] !== lo || this.keys[2 * s + 1] !== hi)) s = (s + 1) & mask;
    return s;
  }

  /** Stores `value` under (lo, hi) at the empty slot slot() returned for it. */
  insert(s: number, lo: number, hi: number, value: number): void {
    this.keys[2 * s] = lo;
    this.keys[2 * s + 1] = hi;
    this.vals[s] = value;
    this.size++;
  }

  /** More than half full. */
  get crowded(): boolean {
    return this.size > this.vals.length / 2;
  }

  /** Doubles the capacity; the rehash is a loop over every slot, so it paces. */
  async grow(pace: Pace): Promise<void> {
    const { keys, vals } = this;
    this.vals = new Int32Array(2 * vals.length).fill(-1);
    this.keys = new Uint32Array(2 * keys.length);
    for (let s = 0; s < vals.length; s++) {
      if ((s & (PACE_EVERY - 1)) === 0) await pace();
      const value = vals[s] ?? -1;
      if (value < 0) continue;
      const lo = keys[2 * s] ?? 0;
      const hi = keys[2 * s + 1] ?? 0;
      const to = this.slot(lo, hi);
      this.keys[2 * to] = lo;
      this.keys[2 * to + 1] = hi;
      this.vals[to] = value;
    }
  }
}

/** Grid weld: cell = round((p − min) / q) per axis. First occurrence in input vertex order wins and keeps its
 *  coordinates; output vertices are numbered in that order; triangle order is unchanged. Unreferenced input
 *  vertices are dropped. `hash` is a parameter for the collision test. */
export async function weld(
  { positions, indices }: Pick<TriMesh, 'positions' | 'indices'>,
  min: Vec3,
  q: number,
  pace: Pace,
  hash: (lo: number, hi: number) => number = mix32,
): Promise<Welded> {
  const vertexCount = positions.length / 3;
  const remap = new Int32Array(vertexCount).fill(-1);
  let used = 0;
  for (let i = 0; i < indices.length; i++) {
    if ((i & (PACE_EVERY - 1)) === 0) await pace();
    const v = indices[i] ?? 0;
    if (remap[v] === -1) {
      remap[v] = -2;
      used++;
    }
  }
  const table = new CellTable(Math.max(1024, used / 2), hash);
  const out = new Float32Array(3 * used);
  let size = 0;
  for (let v = 0; v < vertexCount; v++) {
    if ((v & (PACE_EVERY - 1)) === 0) await pace();
    if (remap[v] === -1) continue;
    const cy = cell(positions, v, min, q, 1);
    const lo = keyLo(cell(positions, v, min, q, 0), cy);
    const hi = keyHi(cy, cell(positions, v, min, q, 2));
    const s = table.slot(lo, hi);
    const found = table.vals[s] ?? -1;
    if (found >= 0) {
      remap[v] = found;
      continue;
    }
    out.set(positions.subarray(3 * v, 3 * v + 3), 3 * size);
    remap[v] = size;
    table.insert(s, lo, hi, size++);
    if (table.crowded) await table.grow(pace);
  }
  const welded = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    if ((i & (PACE_EVERY - 1)) === 0) await pace();
    welded[i] = remap[indices[i] ?? 0] ?? 0;
  }
  return { positions: out.slice(0, 3 * size), indices: welded, merged: used - size };
}

/** Seam pass: a vertex on an open edge of a body, within q (Chebyshev) of another such vertex of the same body,
 *  is merged with it (union-find; the smaller index wins). Searches the 27 neighbouring cells of a hash of the
 *  open-edge vertices only. Remaps only that body's triangles, in place. Returns the number of merges.
 *  A grid weld cannot join two copies of a vertex that float noise puts on opposite sides of a cell boundary. */
export async function seam(
  positions: Float32Array,
  indices: Uint32Array,
  neighbors: Int32Array,
  bodies: readonly Pick<Body, 'triStart' | 'triCount'>[],
  min: Vec3,
  q: number,
  pace: Pace,
): Promise<number> {
  // parent[v] is −1 unless v is an open-edge vertex of the body at hand; next chains a cell's vertices.
  const parent = new Int32Array(positions.length / 3).fill(-1);
  const next = new Int32Array(positions.length / 3);
  const find = (v: number): number => {
    for (let p = parent[v] ?? v; p !== v; p = parent[v] ?? v) {
      parent[v] = parent[p] ?? p; // path halving
      v = parent[v] ?? v;
    }
    return v;
  };
  const near = (u: number, v: number): boolean =>
    [0, 1, 2].every((k) => Math.abs((positions[3 * u + k] ?? 0) - (positions[3 * v + k] ?? 0)) <= q);
  let merges = 0;
  for (const { triStart, triCount } of bodies) {
    const seamVertices: number[] = [];
    for (let h = 3 * triStart; h < 3 * (triStart + triCount); h++) {
      if ((h & (PACE_EVERY - 1)) === 0) await pace();
      if (neighbors[h] !== OPEN) continue;
      for (const v of [indices[h] ?? 0, indices[h % 3 === 2 ? h - 2 : h + 1] ?? 0]) {
        if (parent[v] !== -1) continue;
        parent[v] = v;
        seamVertices.push(v);
      }
    }
    if (seamVertices.length === 0) continue;
    // Never crowded: it holds at most one entry per seam vertex.
    const table = new CellTable(2 * seamVertices.length, mix32);
    const cells = (v: number): Vec3 => [cell(positions, v, min, q, 0), cell(positions, v, min, q, 1), cell(positions, v, min, q, 2)];
    for (let i = 0; i < seamVertices.length; i++) {
      if ((i & (PACE_EVERY - 1)) === 0) await pace();
      const v = seamVertices[i] ?? 0;
      const [cx, cy, cz] = cells(v);
      const s = table.slot(keyLo(cx, cy), keyHi(cy, cz));
      next[v] = table.vals[s] ?? -1;
      if (next[v] === -1) table.insert(s, keyLo(cx, cy), keyHi(cy, cz), v);
      else table.vals[s] = v;
    }
    let bodyMerges = 0;
    for (let i = 0; i < seamVertices.length; i++) {
      // Each vertex probes 27 cells, so this loop paces 32 times as often (an await in the inner loop slows it).
      if ((i & (PACE_EVERY / 32 - 1)) === 0) await pace();
      const v = seamVertices[i] ?? 0;
      const [cx, cy, cz] = cells(v);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            if (cx + dx < 0 || cy + dy < 0 || cz + dz < 0) continue;
            const s = table.slot(keyLo(cx + dx, cy + dy), keyHi(cy + dy, cz + dz));
            for (let u = table.vals[s] ?? -1; u >= 0; u = next[u] ?? -1) {
              if (u <= v || !near(u, v)) continue;
              const a = find(u);
              const b = find(v);
              if (a === b) continue;
              parent[Math.max(a, b)] = Math.min(a, b);
              bodyMerges++;
            }
          }
        }
      }
    }
    if (bodyMerges > 0) {
      for (let h = 3 * triStart; h < 3 * (triStart + triCount); h++) {
        if ((h & (PACE_EVERY - 1)) === 0) await pace();
        const v = indices[h] ?? 0;
        if (parent[v] !== -1) indices[h] = find(v);
      }
    }
    for (let i = 0; i < seamVertices.length; i++) {
      if ((i & (PACE_EVERY - 1)) === 0) await pace();
      parent[seamVertices[i] ?? 0] = -1;
    }
    merges += bodyMerges;
  }
  return merges;
}
