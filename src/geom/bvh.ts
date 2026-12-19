// A triangle BVH (DESIGN §6.4) over any soup: open, non-manifold or a subset of a mesh. Built in O(n): triangles
// sorted by the 30-bit Morton code of their centroid (a stable LSD radix sort, three passes of 10 bits, so equal
// codes keep triangle order), each node's range split at its middle entry, bounds filled bottom-up. Nodes are
// depth-first, a node's left child right after it. Ray queries test triangles in Float64.
import { PACE_EVERY, type Pace } from './pace';
import type { TriMesh, Vec3 } from './types';

/** The most triangles in a leaf. */
export const BVH_LEAF = 8;
/** Floats per node: min xyz, max xyz, then two uint32 slots: an inner node's right child, or a leaf's first entry
 *  in `order` and its count with LEAF_BIT set. */
const STRIDE = 8;
const LEAF_BIT = 0x80000000;
/** A balanced tree over at most 5 M triangles is under 23 levels deep; traversal keeps one pending node per level. */
const STACK = 64;
/** A node is skipped when the ray enters its box past tMax by more than this, relative: Möller–Trumbore's rounded t
 *  of a triangle on the box's face can lie an ulp or so before the box's exact entry. */
const PRUNE_PAD = 2 ** -30;

export interface Bvh {
  /** STRIDE floats per node; bounds are float32 values of float32 positions, so exact. */
  nodes: Float32Array;
  /** The same buffer as nodes, read as links. */
  links: Uint32Array;
  /** Triangle ids in leaf order. */
  order: Uint32Array;
  nodeCount: number;
}

export interface RayHit {
  tri: number;
  /** The hit is o + t·d. */
  t: number;
  /** Barycentric weights of corners 1 and 2; corner 0's is 1 − u − v. */
  u: number;
  v: number;
}

type Soup = Pick<TriMesh, 'positions' | 'indices'>;

/** Spreads the low 10 bits of x to every third bit. */
function spread(x: number): number {
  x = (x | (x << 16)) & 0x030000ff;
  x = (x | (x << 8)) & 0x0300f00f;
  x = (x | (x << 4)) & 0x030c30c3;
  return (x | (x << 2)) & 0x09249249;
}

/** Leaves of a range of `size` entries split at its middle down to BVH_LEAF: the tree has 2·leaves − 1 nodes. */
function leafCount(size: number, memo: Map<number, number>): number {
  if (size <= BVH_LEAF) return 1;
  const known = memo.get(size);
  if (known !== undefined) return known;
  const count = leafCount(size >> 1, memo) + leafCount(size - (size >> 1), memo);
  memo.set(size, count);
  return count;
}

/**
 * The BVH of the triangles `tris` (every triangle when omitted), in that order where their codes are equal. Holds
 * no per-entry bounds or centroids: the codes recompute each centroid, the leaves read their triangles' corners.
 * Besides what it returns, it allocates four Uint32Arrays of one number per entry.
 */
export async function buildBvh({ positions: P, indices: I }: Soup, pace: Pace, tris?: Uint32Array): Promise<Bvh> {
  const n = tris ? tris.length : I.length / 3;
  const due = (i: number): boolean => (i & (PACE_EVERY - 1)) === 0;
  // Centroids × 3, in Float64 from the float32 corners; computed twice (bounds, then codes) rather than stored.
  let loX = Infinity, loY = Infinity, loZ = Infinity;
  let hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity;
  for (let i = 0; i < n; i++) {
    if (due(i)) await pace();
    const t = tris ? (tris[i] ?? 0) : i;
    const a = 3 * (I[3 * t] ?? 0);
    const b = 3 * (I[3 * t + 1] ?? 0);
    const c = 3 * (I[3 * t + 2] ?? 0);
    const x = (P[a] ?? 0) + (P[b] ?? 0) + (P[c] ?? 0);
    const y = (P[a + 1] ?? 0) + (P[b + 1] ?? 0) + (P[c + 1] ?? 0);
    const z = (P[a + 2] ?? 0) + (P[b + 2] ?? 0) + (P[c + 2] ?? 0);
    if (x < loX) loX = x;
    if (x > hiX) hiX = x;
    if (y < loY) loY = y;
    if (y > hiY) hiY = y;
    if (z < loZ) loZ = z;
    if (z > hiZ) hiZ = z;
  }
  // Entry i's code (i: the position in `tris`); the sort moves entry numbers.
  const [sX, sY, sZ] = [hiX - loX, hiY - loY, hiZ - loZ].map((range) => 1023 / Math.max(range, 1e-30)) as [number, number, number];
  let keys = new Uint32Array(n);
  let entries = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    if (due(i)) await pace();
    const t = tris ? (tris[i] ?? 0) : i;
    const a = 3 * (I[3 * t] ?? 0);
    const b = 3 * (I[3 * t + 1] ?? 0);
    const c = 3 * (I[3 * t + 2] ?? 0);
    const x = (P[a] ?? 0) + (P[b] ?? 0) + (P[c] ?? 0);
    const y = (P[a + 1] ?? 0) + (P[b + 1] ?? 0) + (P[c + 1] ?? 0);
    const z = (P[a + 2] ?? 0) + (P[b + 2] ?? 0) + (P[c + 2] ?? 0);
    keys[i] = (spread(Math.floor((x - loX) * sX)) | (spread(Math.floor((y - loY) * sY)) << 1) | (spread(Math.floor((z - loZ) * sZ)) << 2)) >>> 0;
    entries[i] = i;
  }
  let keys2 = new Uint32Array(n);
  let entries2 = new Uint32Array(n);
  const count = new Uint32Array(1024);
  for (let shift = 0; shift < 30; shift += 10) {
    count.fill(0);
    for (let i = 0; i < n; i++) {
      if (due(i)) await pace();
      const d = ((keys[i] ?? 0) >>> shift) & 1023;
      count[d] = (count[d] ?? 0) + 1;
    }
    let sum = 0;
    for (let d = 0; d < 1024; d++) {
      const c = count[d] ?? 0;
      count[d] = sum;
      sum += c;
    }
    for (let i = 0; i < n; i++) {
      if (due(i)) await pace();
      const d = ((keys[i] ?? 0) >>> shift) & 1023;
      const at = count[d] ?? 0;
      count[d] = at + 1;
      keys2[at] = keys[i] ?? 0;
      entries2[at] = entries[i] ?? 0;
    }
    [keys, keys2] = [keys2, keys];
    [entries, entries2] = [entries2, entries];
  }
  // Leaf order: the triangle ids, reusing keys2's buffer.
  const order = keys2;
  for (let i = 0; i < n; i++) {
    if (due(i)) await pace();
    const e = entries[i] ?? 0;
    order[i] = tris ? (tris[e] ?? 0) : e;
  }

  // Topology: tasks [rightOf, first, count]; a node's number is taken when its task is popped, so the left child,
  // pushed last, follows its parent, and a right child records its number in its parent.
  const nodeCount = 2 * leafCount(n, new Map()) - 1;
  const nodes = new Float32Array(STRIDE * nodeCount);
  const links = new Uint32Array(nodes.buffer);
  let next = 0;
  const stack: number[] = [-1, 0, n];
  while (stack.length > 0) {
    const size = stack.pop() ?? 0;
    const first = stack.pop() ?? 0;
    const rightOf = stack.pop() ?? -1;
    const node = next++;
    if (due(node)) await pace();
    if (rightOf >= 0) links[STRIDE * rightOf + 6] = node;
    if (size <= BVH_LEAF) {
      links[STRIDE * node + 6] = first;
      links[STRIDE * node + 7] = (size | LEAF_BIT) >>> 0;
      continue;
    }
    const mid = first + (size >> 1);
    stack.push(node, mid, first + size - mid, -1, first, mid - first);
  }
  // Bounds, children before parents: every child's number is above its parent's.
  for (let node = nodeCount - 1; node >= 0; node--) {
    if (due(node)) await pace();
    const o = STRIDE * node;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity;
    let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const link = links[o + 7] ?? 0;
    if (link & LEAF_BIT) {
      const first = links[o + 6] ?? 0;
      for (let i = first; i < first + (link & ~LEAF_BIT); i++) for (let j = 3 * (order[i] ?? 0), end = j + 3; j < end; j++) {
        const v = 3 * (I[j] ?? 0);
        const x = P[v] ?? 0;
        const y = P[v + 1] ?? 0;
        const z = P[v + 2] ?? 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
    } else {
      const l = STRIDE * (node + 1);
      const r = STRIDE * (links[o + 6] ?? 0);
      x0 = Math.min(nodes[l] ?? 0, nodes[r] ?? 0);
      y0 = Math.min(nodes[l + 1] ?? 0, nodes[r + 1] ?? 0);
      z0 = Math.min(nodes[l + 2] ?? 0, nodes[r + 2] ?? 0);
      x1 = Math.max(nodes[l + 3] ?? 0, nodes[r + 3] ?? 0);
      y1 = Math.max(nodes[l + 4] ?? 0, nodes[r + 4] ?? 0);
      z1 = Math.max(nodes[l + 5] ?? 0, nodes[r + 5] ?? 0);
    }
    nodes[o] = x0;
    nodes[o + 1] = y0;
    nodes[o + 2] = z0;
    nodes[o + 3] = x1;
    nodes[o + 4] = y1;
    nodes[o + 5] = z1;
  }
  return { nodes, links, order, nodeCount };
}

/**
 * Möller–Trumbore in Float64: the ray o + t·d against triangle `tri`, at any t; null when it misses or lies in the
 * triangle's plane. With eps > 0, also a near miss (u, v ≥ −eps and u + v ≤ 1 + eps), for a caller that treats a
 * hit near an edge as ambiguous: a ray through an edge or a vertex can miss both triangles by rounding.
 */
export function intersect(P: ArrayLike<number>, I: ArrayLike<number>, tri: number, o: Vec3, d: Vec3, eps = 0): RayHit | null {
  const a = 3 * (I[3 * tri] ?? 0);
  const b = 3 * (I[3 * tri + 1] ?? 0);
  const c = 3 * (I[3 * tri + 2] ?? 0);
  const [ax, ay, az] = [P[a] ?? 0, P[a + 1] ?? 0, P[a + 2] ?? 0];
  const [e1x, e1y, e1z] = [(P[b] ?? 0) - ax, (P[b + 1] ?? 0) - ay, (P[b + 2] ?? 0) - az];
  const [e2x, e2y, e2z] = [(P[c] ?? 0) - ax, (P[c + 1] ?? 0) - ay, (P[c + 2] ?? 0) - az];
  const [px, py, pz] = [d[1] * e2z - d[2] * e2y, d[2] * e2x - d[0] * e2z, d[0] * e2y - d[1] * e2x];
  const det = e1x * px + e1y * py + e1z * pz;
  if (det === 0) return null;
  const inv = 1 / det;
  const [sx, sy, sz] = [o[0] - ax, o[1] - ay, o[2] - az];
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < -eps || u > 1 + eps) return null;
  const [qx, qy, qz] = [sy * e1z - sz * e1y, sz * e1x - sx * e1z, sx * e1y - sy * e1x];
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  if (v < -eps || u + v > 1 + eps) return null;
  return { tri, t: (e2x * qx + e2y * qy + e2z * qz) * inv, u, v };
}

/**
 * Visits each triangle the ray o + t·d meets with tMin ≤ t ≤ tMax (with `eps`, the near misses too), in no set
 * order. `visit` returns the new tMax: tMax to go on, the hit's t to look only nearer, −Infinity to stop.
 */
export function traverse(
  { nodes, links, order }: Bvh,
  { positions: P, indices: I }: Soup,
  o: Vec3,
  d: Vec3,
  tMin: number,
  tMax: number,
  visit: (hit: RayHit) => number,
  eps = 0,
): void {
  const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
  const stack = new Int32Array(STACK);
  let top = 0;
  stack[top++] = 0;
  while (top > 0) {
    const node = stack[--top] ?? 0;
    const at = STRIDE * node;
    let [t0, t1] = [tMin, tMax];
    for (let k = 0; k < 3; k++) {
      let near = ((nodes[at + k] ?? 0) - (o[k] ?? 0)) * (inv[k] ?? 0);
      let far = ((nodes[at + 3 + k] ?? 0) - (o[k] ?? 0)) * (inv[k] ?? 0);
      if (near > far) [near, far] = [far, near];
      // 0 · ∞: the ray runs in the slab's plane; that axis does not bound it.
      if (Number.isNaN(near) || Number.isNaN(far)) [near, far] = [-Infinity, Infinity];
      if (near > t0) t0 = near;
      if (far < t1) t1 = far;
    }
    // Past a finite tMax by more than the pad; a box beside an axis-parallel ray has t1 = −∞.
    if (t0 > t1 + (Number.isFinite(t1) ? (eps + PRUNE_PAD) * (Math.abs(t1) + 1) : 0)) continue;
    const link = links[at + 7] ?? 0;
    if (link & LEAF_BIT) {
      const first = links[at + 6] ?? 0;
      for (let i = first; i < first + (link & ~LEAF_BIT); i++) {
        const hit = intersect(P, I, order[i] ?? 0, o, d, eps);
        if (hit && hit.t >= tMin && hit.t <= tMax) {
          tMax = visit(hit);
          if (tMax < tMin) return;
        }
      }
    } else {
      stack[top++] = links[at + 6] ?? 0;
      stack[top++] = node + 1;
    }
  }
}

/** The nearest hit with t in [tMin, tMax]; of equal t, the lower triangle id. */
export function rayFirstHit(bvh: Bvh, mesh: Soup, o: Vec3, d: Vec3, tMin = 0, tMax = Infinity): RayHit | null {
  let best: RayHit | null = null;
  traverse(bvh, mesh, o, d, tMin, tMax, (hit) => {
    if (!best || hit.t < best.t || (hit.t === best.t && hit.tri < best.tri)) best = hit;
    return best.t;
  });
  return best;
}

/** Whether any triangle meets the ray with t in [tMin, tMax]. */
export function rayAnyHit(bvh: Bvh, mesh: Soup, o: Vec3, d: Vec3, tMin = 0, tMax = Infinity): boolean {
  let found = false;
  traverse(bvh, mesh, o, d, tMin, tMax, () => {
    found = true;
    return -Infinity;
  });
  return found;
}

/**
 * Visits each entry of every leaf whose bounds contain the box [lo, hi] (each axis: node min ≤ lo, hi ≤ node max):
 * every entry whose own bounds contain it, and possibly others, which the caller tests.
 */
export function containing({ nodes, links, order }: Bvh, lo: Vec3, hi: Vec3, visit: (tri: number) => void): void {
  const stack = new Int32Array(STACK);
  let top = 0;
  stack[top++] = 0;
  while (top > 0) {
    const node = stack[--top] ?? 0;
    const at = STRIDE * node;
    let around = true;
    for (let k = 0; k < 3; k++) around &&= (nodes[at + k] ?? 0) <= (lo[k] ?? 0) && (hi[k] ?? 0) <= (nodes[at + 3 + k] ?? 0);
    if (!around) continue;
    const link = links[at + 7] ?? 0;
    if (link & LEAF_BIT) {
      const first = links[at + 6] ?? 0;
      for (let i = first; i < first + (link & ~LEAF_BIT); i++) visit(order[i] ?? 0);
    } else {
      stack[top++] = links[at + 6] ?? 0;
      stack[top++] = node + 1;
    }
  }
}
