// Faces of four or more corners (DESIGN §6.1). The readers fan each from its first corner as its
// indices are read; once the vertices are known, this pass keeps a fan that is right and cuts any
// other face by ear clipping on its own plane. Corners in a row at one position are read as one
// corner, each kept in a triangle with no area. Every face keeps its corners − 2 triangles in the
// slots it has; a face for which no cut is found keeps its fan.
import { PACE_EVERY, type Pace } from '../geom/pace';

// A corner's flags.
const STACKED = 1; // waiting for an ear test
const CLIPPED = 2; // no longer in the ring

// What `held` found.
const FREE = 0;
const HELD = 1;
const PACED = 2; // its units ran out: a pace point is due

// A float64 cross-product component of float32 differences is off by under 4 · 2⁻⁵³ of its two
// terms' sizes (three roundings a term, one for their difference); twice that is allowed.
const NOISE = 2 ** -50;
// Every finite float32 times this is a whole number, exact in float64.
const WHOLE = 2 ** 149;

/**
 * `polygons` is pairs (first triangle, corners), each a fan from the face's first corner in
 * `indices`. Rewrites, in place, the triangles of the faces it cuts. Returns how many faces kept
 * a fan that is not known to be right: a bad corner, corners that cancel out (a face that crosses
 * itself) or no cut found.
 *
 * A corner at the position of the kept corner before it is set aside, and so is a last kept
 * corner at the position of the first. The kept ring is judged and cut. When its fan is right,
 * the face's own fan is that fan and triangles with no area, and is left. When it is cut, the cut
 * takes the face's first slots and each corner set aside takes one of the rest, in the face's
 * order: (the corner before it in the face, itself, the next kept corner round the ring).
 *
 * Not counted: a face left as its right fan, and a face seen to have no area, which is fewer than
 * three kept corners or every fan triangle of the face having exactly no area (each cross product
 * of two corners taken from the first is exactly zero in the float32 coordinates as stored, with
 * no rounding: where float64 cannot settle it, it is worked in whole numbers).
 * Corners on a line that float32 puts a little off it are not seen so.
 *
 * A unit is a corner read, a fan triangle tested, an ear test, a listed corner looked at by an
 * ear test, a triangle written for a corner set aside, or a fan triangle written back; `pace` is
 * awaited before every unit whose number is a multiple of PACE_EVERY. A face of n corners, r of
 * its kept corners not turning its way, takes under 7n + 3·n·r units.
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
  // 41 B a corner, sized to the largest face. All but `ring` are over the kept corners.
  const ring = new Uint32Array(largest); // the corners' vertices
  const kept = new Uint32Array(largest); // each kept corner's place in the face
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

    // 1. The ring, read back from the fan, with its Newell sum; a bad corner ends it. A corner at
    // the position of the one before it is not kept (its Newell term is zero).
    let [nx, ny, nz] = [0, 0, 0];
    let [px, py, pz] = [0, 0, 0];
    let x0 = 0;
    let y0 = 0;
    let z0 = 0;
    let m = 0;
    let flat = true; // every fan triangle so far has exactly no area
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
      if (k === 0) {
        x0 = x;
        y0 = y;
        z0 = z;
        kept[m++] = 0;
      } else if (k < n) {
        if (x !== px || y !== py || z !== pz) kept[m++] = k;
        if (flat && k > 1) {
          const ax = px - x0;
          const ay = py - y0;
          const az = pz - z0;
          const bx = x - x0;
          const by = y - y0;
          const bz = z - z0;
          const p0 = ay * bz;
          const p1 = az * bx;
          const p2 = ax * by;
          const d0 = p0 - az * by;
          const d1 = p1 - ax * bz;
          const d2 = p2 - ay * bx;
          // float64 rounds the differences. It settles a cross product whose terms are all zero
          // (a term is zero only when a difference is) and one with a component well off zero;
          // any other is worked exactly.
          if (d0 === 0 && d1 === 0 && d2 === 0) {
            if (p0 !== 0 || p1 !== 0 || p2 !== 0) flat = inLine(x0, y0, z0, px, py, pz, x, y, z);
          } else if (
            Math.abs(d0) > NOISE * (Math.abs(p0) + Math.abs(az * by)) ||
            Math.abs(d1) > NOISE * (Math.abs(p1) + Math.abs(ax * bz)) ||
            Math.abs(d2) > NOISE * (Math.abs(p2) + Math.abs(ay * bx))
          ) {
            flat = false;
          } else {
            flat = inLine(x0, y0, z0, px, py, pz, x, y, z);
          }
        }
      }
      px = x;
      py = y;
      pz = z;
    }
    if (k <= n) {
      fans++;
      continue;
    }
    // A last kept corner at the first corner's position closes the ring: not kept.
    while (m > 1) {
      const last = 3 * (ring[kept[m - 1] ?? 0] ?? 0);
      if (positions[last] !== x0 || positions[last + 1] !== y0 || positions[last + 2] !== z0) break;
      m--;
    }
    // Fewer than three positions: no area, and the fan has none.
    if (m < 3) continue;

    // 2. The axis of the normal's largest component is dropped; its sign is the turning sense.
    const [lx, ly, lz] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
    const drop = lx >= ly && lx >= lz ? 0 : ly >= lz ? 1 : 2;
    const sense = drop === 0 ? nx : drop === 1 ? ny : nz;
    if (!(sense !== 0)) {
      // The corners cancel out: no area, or a face that crosses itself.
      if (!flat) fans++;
      continue;
    }
    const u = (drop + 1) % 3;
    const v = (drop + 2) % 3;
    const flip = sense < 0 ? -1 : 1;

    // 3. The fan is kept when every triangle of the kept ring's has area: the face's own fan is
    // then that one and triangles with no area. The same loop sets the ring up for step 4: its
    // links, the corners to test and the corners that do not turn the face's way.
    let fanned = true;
    let r = 0;
    for (k = 0; k < m; k++) {
      const vertex = ring[kept[k] ?? 0] ?? 0;
      xs[k] = flip * (positions[3 * vertex + u] ?? 0);
      ys[k] = positions[3 * vertex + v] ?? 0;
      before[k] = k === 0 ? m - 1 : k - 1;
      after[k] = k === m - 1 ? 0 : k + 1;
      flags[k] = STACKED;
      stack[k] = m - 1 - k; // the first corner is tested first
      if (k < 2) continue;
      if ((units++ & mask) === 0) await pace();
      if (!(area(0, k - 1, k) > 0)) fanned = false;
      if (!(area(k - 2, k - 1, k) > 0)) listed[r++] = k - 1;
    }
    if (fanned) continue;
    if (!(area(m - 2, m - 1, 0) > 0)) listed[r++] = m - 1;
    if (!(area(m - 1, 0, 1) > 0)) listed[r++] = 0;

    // 4. Ear clipping. A corner is tested once, and again when a neighbour is clipped.
    let left = m;
    let top = m;
    let out = slot;
    let cut = false;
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
      indices[out++] = ring[kept[a] ?? 0] ?? 0;
      indices[out++] = ring[kept[ear] ?? 0] ?? 0;
      indices[out++] = ring[kept[c] ?? 0] ?? 0;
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
        indices[out++] = ring[kept[a] ?? 0] ?? 0;
        indices[out++] = ring[kept[b] ?? 0] ?? 0;
        indices[out++] = ring[kept[c] ?? 0] ?? 0;
        cut = true;
      }
    }
    if (cut) {
      // A triangle with no area for each corner set aside, in the face's order: the corner before
      // it, itself, and the next kept corner round the ring.
      for (let i = 0; m < n && i < m; i++) {
        const next = i === m - 1 ? 0 : (kept[i + 1] ?? 0);
        const end = i === m - 1 ? n : next;
        for (let j = (kept[i] ?? 0) + 1; j < end; j++) {
          if ((units++ & mask) === 0) await pace();
          indices[out++] = ring[j - 1] ?? 0;
          indices[out++] = ring[j] ?? 0;
          indices[out++] = ring[next] ?? 0;
        }
      }
      continue;
    }

    // 5. No cut: the face's fan is written back.
    for (k = 2; k < n; k++) {
      if ((units++ & mask) === 0) await pace();
      indices[slot + 3 * k - 6] = ring[0] ?? 0;
      indices[slot + 3 * k - 5] = ring[k - 1] ?? 0;
      indices[slot + 3 * k - 4] = ring[k] ?? 0;
    }
    if (!flat) fans++;
  }
  return fans;
}

/**
 * Whether the cross product of (p − o) and (q − o) is exactly zero: in whole numbers, since float64
 * rounds the differences of float32 coordinates far apart in size. Only for the corners float64
 * cannot settle. A coordinate that is not finite: not seen to be so.
 */
function inLine(ox: number, oy: number, oz: number, px: number, py: number, pz: number, qx: number, qy: number, qz: number): boolean {
  if (!Number.isFinite(ox + oy + oz + px + py + pz + qx + qy + qz)) return false;
  const [x0, y0, z0] = [BigInt(ox * WHOLE), BigInt(oy * WHOLE), BigInt(oz * WHOLE)];
  const [ax, ay, az] = [BigInt(px * WHOLE) - x0, BigInt(py * WHOLE) - y0, BigInt(pz * WHOLE) - z0];
  const [bx, by, bz] = [BigInt(qx * WHOLE) - x0, BigInt(qy * WHOLE) - y0, BigInt(qz * WHOLE) - z0];
  return ay * bz === az * by && az * bx === ax * bz && ax * by === ay * bx;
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
