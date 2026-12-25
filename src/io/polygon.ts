// Faces of four or more corners (DESIGN §6.1). The readers fan each from its first corner as its
// indices are read; once the vertices are known, this pass keeps a fan that is right and cuts any
// other face by ear clipping on its own plane. Every face keeps its corners − 2 triangles in the
// slots it has; a face that cannot be cut keeps its fan.
import { PACE_EVERY, type Pace } from '../geom/pace';

// A corner's flags.
const STACKED = 1; // waiting for an ear test
const CLIPPED = 2; // no longer in the ring

// What `held` found.
const FREE = 0;
const HELD = 1;
const PACED = 2; // its units ran out: a pace point is due

/**
 * `polygons` is pairs (first triangle, corners), each a fan from the face's first corner in
 * `indices`. Rewrites, in place, the triangles of the faces it cuts. Returns how many faces kept
 * their fan without that fan being seen to be right: a bad corner, no area, or no cut found.
 *
 * A unit is a corner read, a fan triangle tested, an ear test, a listed corner looked at by an
 * ear test, or a fan triangle written back; `pace` is awaited before every unit whose number is a
 * multiple of PACE_EVERY. A face of n corners, r of them not turning its way, takes under
 * 6n + 3·n·r units.
 */
export async function cutPolygons(
  indices: Uint32Array,
  positions: Float32Array,
  polygons: Uint32Array,
  bad: { has(vertex: number): boolean },
  pace: Pace,
): Promise<number> {
  let largest = 0;
  for (let i = 1; i < polygons.length; i += 2) largest = Math.max(largest, polygons[i] ?? 0);
  // 37 B a corner, sized to the largest face.
  const ring = new Uint32Array(largest); // the corners' vertices
  const xs = new Float64Array(largest); // the two coordinates worked in; the first negated when
  const ys = new Float64Array(largest); // the face turns the other way, so that its area is > 0
  const before = new Uint32Array(largest);
  const after = new Uint32Array(largest);
  const flags = new Uint8Array(largest);
  const listed = new Uint32Array(largest); // corners that did not turn the face's way, in no order
  const stack = new Uint32Array(largest); // corners to test
  const scan = new Uint32Array(3);
  const mask = PACE_EVERY - 1;
  let units = 0;
  let fans = 0;

  // Twice the area of the corners a, b, c.
  const area = (a: number, b: number, c: number): number => {
    const ax = xs[a] ?? 0;
    const ay = ys[a] ?? 0;
    return ((xs[b] ?? 0) - ax) * ((ys[c] ?? 0) - ay) - ((ys[b] ?? 0) - ay) * ((xs[c] ?? 0) - ax);
  };

  for (let at = 0; at < polygons.length; at += 2) {
    const slot = 3 * (polygons[at] ?? 0);
    const n = polygons[at + 1] ?? 0;

    // 1. The ring, read back from the fan, with its Newell sum; a bad corner ends it.
    let [nx, ny, nz] = [0, 0, 0];
    let [px, py, pz] = [0, 0, 0];
    let k = 0;
    for (; k <= n; k++) {
      // The last turn is the closing edge's term: no corner is read.
      if (k < n && (units++ & mask) === 0) await pace();
      const vertex = k === n ? (ring[0] ?? 0) : (indices[k < 2 ? slot + k : slot + 3 * k - 4] ?? 0);
      if (k < n) {
        if (bad.has(vertex)) break;
        ring[k] = vertex;
      }
      const x = positions[3 * vertex] ?? 0;
      const y = positions[3 * vertex + 1] ?? 0;
      const z = positions[3 * vertex + 2] ?? 0;
      if (k > 0) {
        nx += (py - y) * (pz + z);
        ny += (pz - z) * (px + x);
        nz += (px - x) * (py + y);
      }
      px = x;
      py = y;
      pz = z;
    }
    if (k <= n) {
      fans++;
      continue;
    }

    // 2. The axis of the normal's largest component is dropped; its sign is the turning sense.
    const [lx, ly, lz] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
    const drop = lx >= ly && lx >= lz ? 0 : ly >= lz ? 1 : 2;
    const sense = drop === 0 ? nx : drop === 1 ? ny : nz;
    if (!(sense !== 0)) {
      fans++;
      continue;
    }
    const u = (drop + 1) % 3;
    const v = (drop + 2) % 3;
    const flip = sense < 0 ? -1 : 1;

    // 3. The fan is kept when every triangle of it has area. The same loop sets the ring up for
    // step 4: its links, the corners to test and the corners that do not turn the face's way.
    let fanned = true;
    let r = 0;
    for (k = 0; k < n; k++) {
      const vertex = ring[k] ?? 0;
      xs[k] = flip * (positions[3 * vertex + u] ?? 0);
      ys[k] = positions[3 * vertex + v] ?? 0;
      before[k] = k === 0 ? n - 1 : k - 1;
      after[k] = k === n - 1 ? 0 : k + 1;
      flags[k] = STACKED;
      stack[k] = n - 1 - k; // the first corner is tested first
      if (k < 2) continue;
      if ((units++ & mask) === 0) await pace();
      if (!(area(0, k - 1, k) > 0)) fanned = false;
      if (!(area(k - 2, k - 1, k) > 0)) listed[r++] = k - 1;
    }
    if (fanned) continue;
    if (!(area(n - 2, n - 1, 0) > 0)) listed[r++] = n - 1;
    if (!(area(n - 1, 0, 1) > 0)) listed[r++] = 0;

    // 4. Ear clipping. A corner is tested once, and again when a neighbour is clipped.
    let left = n;
    let top = n;
    let out = slot;
    while (left > 3 && top > 0) {
      const ear = stack[--top] ?? 0;
      flags[ear] = 0;
      if ((units++ & mask) === 0) await pace();
      const a = before[ear] ?? 0;
      const c = after[ear] ?? 0;
      if (!(area(a, ear, c) > 0)) continue;
      // An ear holds no listed corner, inside or on its edge; one at a corner of it does not count.
      let state = PACED;
      scan[0] = 0;
      while (state === PACED && (scan[0] ?? 0) < r) {
        if ((units & mask) === 0) await pace();
        scan[1] = r;
        scan[2] = PACE_EVERY - (units & mask);
        state = held(listed, flags, xs, ys, a, ear, c, scan);
        r = scan[1] ?? 0;
        units += PACE_EVERY - (units & mask) - (scan[2] ?? 0);
      }
      if (state === HELD) continue;
      indices[out++] = ring[a] ?? 0;
      indices[out++] = ring[ear] ?? 0;
      indices[out++] = ring[c] ?? 0;
      flags[ear] = CLIPPED;
      after[a] = c;
      before[c] = a;
      left--;
      // The corner after the ear is tested next.
      if (!(flags[a] ?? 0)) {
        flags[a] = STACKED;
        stack[top++] = a;
      }
      if (!(flags[c] ?? 0)) {
        flags[c] = STACKED;
        stack[top++] = c;
      }
    }
    if (left === 3) {
      // The three left are any one of them and its neighbours.
      const b = stack[top - 1] ?? 0;
      const a = before[b] ?? 0;
      const c = after[b] ?? 0;
      if (area(a, b, c) > 0) {
        indices[out++] = ring[a] ?? 0;
        indices[out++] = ring[b] ?? 0;
        indices[out++] = ring[c] ?? 0;
        continue;
      }
    }

    // 5. No cut: the fan is written back.
    for (k = 2; k < n; k++) {
      if ((units++ & mask) === 0) await pace();
      indices[slot + 3 * k - 6] = ring[0] ?? 0;
      indices[slot + 3 * k - 5] = ring[k - 1] ?? 0;
      indices[slot + 3 * k - 4] = ring[k] ?? 0;
    }
    fans++;
  }
  return fans;
}

/**
 * Whether the triangle of the corners a, b, c holds a listed corner, from listed[scan[0]] on.
 * `scan` is (the place in the list, the list's length, the units left before a pace point), read
 * and written back; a clipped corner met on the way leaves the list. Not async: the loop that
 * takes nearly all of a large face's time is compiled as a plain one.
 */
function held(
  listed: Uint32Array,
  flags: Uint8Array,
  xs: Float64Array,
  ys: Float64Array,
  a: number,
  b: number,
  c: number,
  scan: Uint32Array,
): number {
  const [ax, ay, bx, by, cx, cy] = [xs[a] ?? 0, ys[a] ?? 0, xs[b] ?? 0, ys[b] ?? 0, xs[c] ?? 0, ys[c] ?? 0];
  let i = scan[0] ?? 0;
  let r = scan[1] ?? 0;
  let units = scan[2] ?? 0;
  let state = FREE;
  while (i < r) {
    if (units === 0) {
      state = PACED;
      break;
    }
    units--;
    const other = listed[i] ?? 0;
    if ((flags[other] ?? 0) & CLIPPED) {
      listed[i] = listed[--r] ?? 0;
      continue;
    }
    i++;
    const x = xs[other] ?? 0;
    const y = ys[other] ?? 0;
    if ((x === ax && y === ay) || (x === bx && y === by) || (x === cx && y === cy)) continue;
    if (
      (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0 &&
      (cx - bx) * (y - by) - (cy - by) * (x - bx) >= 0 &&
      (ax - cx) * (y - cy) - (ay - cy) * (x - cx) >= 0
    ) {
      state = HELD;
      break;
    }
  }
  scan[0] = i;
  scan[1] = r;
  scan[2] = units;
  return state;
}
