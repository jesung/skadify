// The render proxy of a model over PROXY_ABOVE triangles (DESIGN §6.3): vertex clustering on a grid of
// diag / PROXY_GRID cells. Each cell's vertices become one vertex at their mean; a triangle whose corners fall in
// fewer than three cells is dropped, and so is a later triangle of the same body over the same three cells, in
// either winding (the view draws both sides). Triangles keep their order, so each body's proxy triangles are one
// run (`ranges`) and the viewer dims a body left out through the same groups as on the full mesh.
import { PACE_EVERY, type Pace } from './pace';
import type { Body, Proxy, TriMesh, Vec3 } from './types';

/** A model with more triangles than this is drawn by its proxy. */
export const PROXY_ABOVE = 2_000_000;
/** Cells per bbox diagonal. */
export const PROXY_GRID = 400;
/** At most this many proxy vertices: while the occupied cells are more, the grid is halved. */
export const PROXY_MAX_VERTICES = 500_000;

/** The first table size; a table doubles when it is half full. */
const INITIAL_SLOTS = 1 << 16;

const mix = (h: number, x: number): number => {
  h = Math.imul(h ^ x, 0x9e3779b1);
  return h ^ (h >>> 15);
};

interface Clusters {
  clusterOf: Int32Array;
  sums: Float64Array;
  counts: Uint32Array;
  clusters: number;
}

/**
 * Each vertex's cluster (its occupied cell) at `grid` cells per bbox diagonal, and each cluster's sums and count;
 * null as soon as more than `most` cells are occupied.
 */
async function clustersAt(
  P: Float32Array,
  { min, max }: { min: Vec3; max: Vec3 },
  grid: number,
  most: number,
  pace: Pace,
): Promise<Clusters | null> {
  const cell = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / grid || 1;
  const cellOf = (x: number, k: 0 | 1 | 2): number => Math.min(grid, Math.max(0, Math.floor((x - min[k]) / cell)));
  // Cells: open addressing over the cell's three indices; a cell's slot holds its cluster.
  const vertexCount = P.length / 3;
  const clusterOf = new Int32Array(vertexCount);
  let slots = INITIAL_SLOTS;
  let cellKeys = new Int32Array(3 * slots);
  let cellIds = new Int32Array(slots).fill(-1);
  let sums = new Float64Array(3 * 1024);
  let counts = new Uint32Array(1024);
  let clusters = 0;
  const cellSlot = (ix: number, iy: number, iz: number, keys: Int32Array, ids: Int32Array, mask: number): number => {
    let s = mix(mix(mix(0, ix), iy), iz) & mask;
    while ((ids[s] ?? -1) >= 0 && (keys[3 * s] !== ix || keys[3 * s + 1] !== iy || keys[3 * s + 2] !== iz)) s = (s + 1) & mask;
    return s;
  };
  for (let v = 0; v < vertexCount; v++) {
    if ((v & (PACE_EVERY - 1)) === 0) await pace();
    const x = P[3 * v] ?? 0;
    const y = P[3 * v + 1] ?? 0;
    const z = P[3 * v + 2] ?? 0;
    const ix = cellOf(x, 0);
    const iy = cellOf(y, 1);
    const iz = cellOf(z, 2);
    const s = cellSlot(ix, iy, iz, cellKeys, cellIds, slots - 1);
    let c = cellIds[s] ?? -1;
    if (c < 0) {
      c = clusters++;
      if (clusters > most) return null;
      cellKeys[3 * s] = ix;
      cellKeys[3 * s + 1] = iy;
      cellKeys[3 * s + 2] = iz;
      cellIds[s] = c;
      if (c >= counts.length) {
        const [s2, c2] = [new Float64Array(2 * sums.length), new Uint32Array(2 * counts.length)];
        s2.set(sums);
        c2.set(counts);
        [sums, counts] = [s2, c2];
      }
      if (2 * clusters > slots) {
        // Rehash into twice the slots.
        const [keys, ids] = [new Int32Array(6 * slots), new Int32Array(2 * slots).fill(-1)];
        for (let t = 0; t < slots; t++) {
          if ((t & (PACE_EVERY - 1)) === 0) await pace();
          const id = cellIds[t] ?? -1;
          if (id < 0) continue;
          const [a, b, d] = [cellKeys[3 * t] ?? 0, cellKeys[3 * t + 1] ?? 0, cellKeys[3 * t + 2] ?? 0];
          const u = cellSlot(a, b, d, keys, ids, 2 * slots - 1);
          keys.set([a, b, d], 3 * u);
          ids[u] = id;
        }
        [slots, cellKeys, cellIds] = [2 * slots, keys, ids];
      }
    }
    clusterOf[v] = c;
    sums[3 * c] = (sums[3 * c] ?? 0) + x;
    sums[3 * c + 1] = (sums[3 * c + 1] ?? 0) + y;
    sums[3 * c + 2] = (sums[3 * c + 2] ?? 0) + z;
    counts[c] = (counts[c] ?? 0) + 1;
  }
  return { clusterOf, sums, counts, clusters };
}

/**
 * The proxy of `mesh` (repaired: every vertex used), whose bodies cover its triangles in order and whose
 * bbox is `bbox`, with at most `maxVertices` vertices. Paced every PACE_EVERY vertices, triangles and table slots.
 * Each array owns its buffer.
 */
export async function renderProxy(
  { positions: P, indices: I }: Pick<TriMesh, 'positions' | 'indices'>,
  bodies: readonly Pick<Body, 'triStart' | 'triCount'>[],
  bbox: { min: Vec3; max: Vec3 },
  pace: Pace,
  grid = PROXY_GRID,
  maxVertices = PROXY_MAX_VERTICES,
): Promise<Proxy> {
  // A model whose vertices share few cells (a lattice of small separate parts) would keep nearly every triangle:
  // over maxVertices cells, the grid is halved and the pass starts again. At grid 1 there are at most 8 cells.
  let at = await clustersAt(P, bbox, grid, grid > 1 ? maxVertices : Infinity, pace);
  while (!at) {
    grid = Math.floor(grid / 2);
    at = await clustersAt(P, bbox, grid, grid > 1 ? maxVertices : Infinity, pace);
  }
  const { clusterOf, sums, counts, clusters } = at;

  // Triangles: a slot holds a sorted cluster triple and the proxy triangle that took it. An entry from an earlier
  // body (its triangle before the current body's run) is taken over: only repeats within a body are dropped.
  let tSlots = INITIAL_SLOTS;
  let triKeys = new Int32Array(3 * tSlots);
  let triIds = new Int32Array(tSlots).fill(-1);
  let taken = 0;
  const triSlot = (a: number, b: number, c: number, keys: Int32Array, ids: Int32Array, mask: number): number => {
    let s = mix(mix(mix(1, a), b), c) & mask;
    while ((ids[s] ?? -1) >= 0 && (keys[3 * s] !== a || keys[3 * s + 1] !== b || keys[3 * s + 2] !== c)) s = (s + 1) & mask;
    return s;
  };
  let out = new Uint32Array(3 * INITIAL_SLOTS);
  let kept = 0;
  const used = new Int32Array(clusters).fill(-1);
  let usedCount = 0;
  const ranges: Proxy['ranges'] = [];
  let step = 0;
  for (const { triStart, triCount } of bodies) {
    const start = kept;
    for (let t = triStart; t < triStart + triCount; t++) {
      if ((step++ & (PACE_EVERY - 1)) === 0) await pace();
      const a = clusterOf[I[3 * t] ?? 0] ?? 0;
      const b = clusterOf[I[3 * t + 1] ?? 0] ?? 0;
      const c = clusterOf[I[3 * t + 2] ?? 0] ?? 0;
      if (a === b || b === c || c === a) continue;
      const lo = Math.min(a, b, c);
      const hi = Math.max(a, b, c);
      const mid = a + b + c - lo - hi;
      const s = triSlot(lo, mid, hi, triKeys, triIds, tSlots - 1);
      const id = triIds[s] ?? -1;
      if (id >= start) continue; // this body has a triangle over these three cells
      triIds[s] = kept;
      if (id < 0) {
        triKeys[3 * s] = lo;
        triKeys[3 * s + 1] = mid;
        triKeys[3 * s + 2] = hi;
        if (2 * ++taken > tSlots) {
          const [keys, ids] = [new Int32Array(6 * tSlots), new Int32Array(2 * tSlots).fill(-1)];
          for (let u = 0; u < tSlots; u++) {
            if ((u & (PACE_EVERY - 1)) === 0) await pace();
            const was = triIds[u] ?? -1;
            if (was < 0) continue;
            const [p, q, r] = [triKeys[3 * u] ?? 0, triKeys[3 * u + 1] ?? 0, triKeys[3 * u + 2] ?? 0];
            const w = triSlot(p, q, r, keys, ids, 2 * tSlots - 1);
            keys.set([p, q, r], 3 * w);
            ids[w] = was;
          }
          [tSlots, triKeys, triIds] = [2 * tSlots, keys, ids];
        }
      }
      if (3 * kept === out.length) {
        const grown = new Uint32Array(2 * out.length);
        grown.set(out);
        out = grown;
      }
      if ((used[a] ?? -1) < 0) used[a] = usedCount++;
      if ((used[b] ?? -1) < 0) used[b] = usedCount++;
      if ((used[c] ?? -1) < 0) used[c] = usedCount++;
      out[3 * kept] = used[a] ?? 0;
      out[3 * kept + 1] = used[b] ?? 0;
      out[3 * kept + 2] = used[c] ?? 0;
      kept++;
    }
    ranges.push({ triStart: start, triCount: kept - start });
  }

  const positions = new Float32Array(3 * usedCount);
  for (let c = 0; c < clusters; c++) {
    if ((c & (PACE_EVERY - 1)) === 0) await pace();
    const u = used[c] ?? -1;
    if (u < 0) continue;
    const n = counts[c] ?? 1;
    positions[3 * u] = (sums[3 * c] ?? 0) / n;
    positions[3 * u + 1] = (sums[3 * c + 1] ?? 0) / n;
    positions[3 * u + 2] = (sums[3 * c + 2] ?? 0) / n;
  }
  return { positions, indices: out.slice(0, 3 * kept), ranges };
}
