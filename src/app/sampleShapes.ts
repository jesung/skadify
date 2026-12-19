// The three sample models (owner, 2026-12-18; supersedes decision 7's bin): a faceted wall planter, a headphone
// hanger and a catch-all tray, each an original shape built here in code, so there is no licence question and no
// asset file. This module is a chunk of its own, reached only by `import()` from app/sample.ts: the page asks for it
// when idle, as it does the later steps' chunk (DESIGN §3.4), so it adds nothing to the first load and a sample click
// makes no request. It imports nothing but types.
//
// Each generator builds one closed solid directly, on shared corners and wound counter-clockwise seen from outside
// (no boolean engine, as for the bin before them). Model frame, mm: the back is the plane y = 0 and the largest flat
// face but for the tray's underside (its opening, not the area, picks the tray's back: DESIGN §6.6), the part stands
// on z = 0 as it hangs, +Z up. Each prints upright without supports (no underside flatter than 45°). The shapes and
// their checks: test/unit/sample.test.ts.
import type { TriMesh } from '../geom/types';

export type SampleShape = 'planter' | 'headphone-hanger' | 'tray';

type V2 = [number, number];
type V3 = [number, number, number];

/** a[i], which the caller knows is there. */
function get<T>(a: readonly T[], i: number): T {
  const v = a[i];
  if (v === undefined) throw new Error(`sample: index ${i} out of range`);
  return v;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

// ── Wall planter ──

/** Widths X at the floor and at the top of the back; depths Y likewise; the rim's Z at the back and how far it falls
 *  towards the front; wall, back and floor thickness; facets across the front, bands up the side; <1 swells the profile. */
const PLANTER = {
  baseWidth: 64,
  topWidth: 104,
  baseDepth: 32,
  topDepth: 60,
  backHeight: 124,
  frontDrop: 36,
  wall: 3,
  back: 4,
  floor: 3,
  segments: 6,
  rings: 5,
  curve: 0.75,
} as const;

interface Arc {
  /** Vertex indices round the arc, from the +X corner round the front to the −X corner. */
  v: number[];
  /** Each vertex's angle, in facets. */
  a: number[];
}

function planter(): TriMesh {
  const p = PLANTER;
  const N = p.segments;
  const K = p.rings;
  const pos: number[] = [];
  const idx: number[] = [];
  // One ring: a half-ellipse arc from the +X corner round the front to the −X corner; `inner` insets it. Odd rings are
  // shifted half a facet, so the bands between rings become triangles (a diamond pattern).
  const ring = (k: number, inner: boolean): Arc => {
    const s = k / K;
    const z0 = inner ? p.floor : 0;
    const v: number[] = [];
    const a: number[] = [];
    for (let i = 0; i <= N; i++) a.push(i);
    if (k % 2) {
      for (let i = 0; i < N; i++) a[i] = i + 0.5;
      a.unshift(0);
    }
    for (const angle of a) {
      const th = (Math.PI * angle) / N;
      // The ring's height at depth y follows the sloping rim, and its radii follow its height: iterate the pair on the
      // outer surface. The inner surface takes the same radii less the walls, so the two stay parallel.
      let h = s;
      let x = 0;
      let y = 0;
      let z = 0;
      for (let it = 0; it < 8; it++) {
        const g = Math.pow(h, p.curve);
        const rx = lerp(p.baseWidth, p.topWidth, g) / 2;
        const ry = lerp(p.baseDepth, p.topDepth, g);
        const top = p.backHeight - (p.frontDrop * ry * Math.sin(th)) / p.topDepth;
        h = (s * top) / p.backHeight;
        // Inside, the same ellipse shrunk by the wall, starting where it crosses the inner face of the back.
        const t0 = inner ? Math.asin(p.back / (ry - p.wall)) : 0;
        const ti = t0 + (1 - (2 * t0) / Math.PI) * th;
        x = (rx - (inner ? p.wall : 0)) * Math.cos(ti);
        y = (ry - (inner ? p.wall : 0)) * Math.sin(ti);
        z = lerp(z0, top, s);
      }
      v.push(pos.length / 3);
      pos.push(x, y, z);
    }
    return { v, a };
  };
  const tri = (a: number, b: number, c: number, flip: boolean): void => {
    if (flip) idx.push(a, c, b);
    else idx.push(a, b, c);
  };
  // Zip two arcs (ring below, ring above) into a band of triangles, then close the band across the back.
  const band = (lo: Arc, hi: Arc, flip: boolean): void => {
    let i = 0;
    let j = 0;
    while (i < lo.v.length - 1 || j < hi.v.length - 1) {
      const stepLo = j === hi.v.length - 1 || (i < lo.v.length - 1 && get(lo.a, i + 1) <= get(hi.a, j + 1));
      if (stepLo) {
        tri(get(lo.v, i), get(lo.v, i + 1), get(hi.v, j), flip);
        i++;
      } else {
        tri(get(lo.v, i), get(hi.v, j + 1), get(hi.v, j), flip);
        j++;
      }
    }
    const l0 = get(lo.v, 0);
    const l1 = get(lo.v, lo.v.length - 1);
    const h0 = get(hi.v, 0);
    const h1 = get(hi.v, hi.v.length - 1);
    tri(l1, l0, h0, flip);
    tri(l1, h0, h1, flip);
  };
  // A convex ring's flat cap, as a fan.
  const cap = (r: Arc, flip: boolean): void => {
    for (let i = 1; i < r.v.length - 1; i++) tri(get(r.v, 0), get(r.v, i), get(r.v, i + 1), flip);
  };
  const rims: Arc[] = [];
  for (const inner of [false, true]) {
    let lo = ring(0, inner);
    cap(lo, !inner); // outside: the underside faces down; inside: the floor faces up
    for (let k = 1; k <= K; k++) {
      const hi = ring(k, inner);
      band(lo, hi, inner);
      lo = hi;
    }
    rims.push(lo);
  }
  // The rim: outer top ring to inner top ring (same vertex count, same angles), all the way round.
  const [rimOut, rimIn] = [get(rims, 0), get(rims, 1)];
  const n = rimOut.v.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tri(get(rimOut.v, i), get(rimOut.v, j), get(rimIn.v, j), false);
    tri(get(rimOut.v, i), get(rimIn.v, j), get(rimIn.v, i), false);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

// ── Headphone hanger ──

/** The back plate: X, Z, thickness, corner chamfer, front-edge bevel. The arm's top is an arc of `radius` across X;
 *  the keel's sides pass through `belly` (share of half width, share of depth). Arm sections from the plate outwards:
 *  distance from the plate's front, top height, half width, keel depth, edge height. The keel is deep and its ridge
 *  climbs, so no underside is flatter than 45°: it prints upright without supports (owner, 2026-12-18). */
const HANGER = {
  width: 84,
  height: 112,
  plate: 5,
  corner: 10,
  bevel: 2.5,
  radius: 40,
  belly: [0.5, 0.5] as V2,
  arm: [
    [0, 97, 28, 42, 5],
    [24, 95.5, 26, 30, 5],
    [48, 97, 25, 26, 5],
    [58, 105, 24, 12, 5],
    [60.5, 103, 21.5, 9, 2.5],
  ] as [number, number, number, number, number][],
};

function headphoneHanger(): TriMesh {
  const p = HANGER;
  const pos: number[] = [];
  const idx: number[] = [];
  const firstArm = get(p.arm, 0);
  // Rings are lists of [x, z], counter-clockwise seen from behind the plate, starting at the right edge: 12 points each.
  const plate = (d: number): V2[] => {
    const w = p.width / 2 - d;
    const lo = d;
    const hi = p.height - d;
    const c = p.corner - 0.586 * d;
    const m = firstArm[1] - 12;
    return [[w, m], [w, hi - c], [w - c, hi], [0, hi], [c - w, hi], [-w, hi - c], [-w, m], [-w, lo + c], [c - w, lo], [0, lo], [w - c, lo], [w, lo + c]];
  };
  const shield = ([, top, hw, keel, flank]: [number, number, number, number, number]): V2[] => {
    const R = p.radius;
    const phi = Math.asin(hw / R);
    const out: V2[] = [];
    for (let i = 0; i < 7; i++) {
      const th = ((3 - i) / 3) * phi;
      out.push([R * Math.sin(th), top - R * (1 - Math.cos(th))]);
    }
    const z = top - R * (1 - Math.cos(phi)) - flank;
    const [bx, bz] = p.belly;
    out.push([-hw, z], [-bx * hw, z - bz * keel], [0, z - keel], [bx * hw, z - bz * keel], [hw, z]);
    return out;
  };
  const ring = (y: number, pts: V2[]): number[] =>
    pts.map(([x, z]) => {
      pos.push(x, y, z);
      return pos.length / 3 - 1;
    });
  const rings = [ring(0, plate(0)), ring(p.plate - p.bevel, plate(0)), ring(p.plate, plate(p.bevel))];
  for (const s of p.arm) rings.push(ring(p.plate + s[0], shield(s)));
  const n = 12;
  const first = get(rings, 0);
  const last = get(rings, rings.length - 1);
  for (let i = 1; i < n - 1; i++) idx.push(get(first, 0), get(first, i), get(first, i + 1), get(last, 0), get(last, i + 1), get(last, i));
  for (let r = 0; r < rings.length - 1; r++) {
    const a = get(rings, r);
    const b = get(rings, r + 1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(get(a, i), get(b, i), get(b, j), get(a, i), get(b, j), get(a, j));
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

// ── Catch-all tray ──

/** The back plate: X, Z, thickness, top-corner chamfer, front-edge bevel; wall and floor thickness; the tray: Y of
 *  its front at the floor, the cut-off front corners, forward lean per mm of height, the upright band at the rim; the
 *  rim's height, the shoulder's height at the plate, its level length and the slope down to the rim. The back is 35
 *  mm (owner, 2026-12-18: "try 35-45 mm"; TODO SM3), the rim and the plan view as at 80 mm, the shoulder at 21, about
 *  the 80 mm tray's share of the plate above the rim (22 left a 0.17 mm face under the corner's cut-off). At 38–43 mm
 *  the hull's plane from the plate's top to the front rim, 20–25° off +Z, ties the opening, and a turned file takes
 *  it as the up with the back not its wall (the orientation zoo reads RXXXXX: right only as modelled); under 38 mm it
 *  is within 20° and the back is its wall too. At 33 mm Skadis loses the Balanced card. */
const TRAY = {
  width: 104,
  height: 35,
  plate: 5,
  corner: 12,
  bevel: 2,
  wall: 3,
  floor: 3,
  depth: 58,
  cut: 16,
  lean: 0.7,
  lip: 4,
  rim: 15,
  shoulder: 21,
  land: 7,
  run: 26,
} as const;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function tray(): TriMesh {
  const p = TRAY;
  const pos: number[] = [];
  const idx: number[] = [];
  const seen = new Map<string, number>();
  // Corners are shared by position: every face that meets one uses the same vertex.
  const vert = (q: V3): number => {
    const k = q.map((x) => Math.round(x * 1000)).join();
    let i = seen.get(k);
    if (i === undefined) {
      i = pos.length / 3;
      seen.set(k, i);
      pos.push(...q);
    }
    return i;
  };
  // A flat polygon (it may be concave, and may have corners along a straight edge), turned to face `out`, by ear clipping.
  const poly = (pts: V3[], out: V3): void => {
    let n: V3 = [0, 0, 0];
    pts.forEach((a, i) => {
      const c = cross(a, get(pts, (i + 1) % pts.length));
      n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]];
    });
    const flip = dot(n, out) < 0;
    const v = flip ? [...pts].reverse() : [...pts];
    if (flip) n = [-n[0], -n[1], -n[2]];
    for (let i = 0, miss = 0; v.length > 2 && miss < v.length; ) {
      const m = v.length;
      const a = get(v, i % m);
      const b = get(v, (i + 1) % m);
      const c = get(v, (i + 2) % m);
      const inside = (q: V3): boolean =>
        ([[a, b], [b, c], [c, a]] as [V3, V3][]).every(([e, f]) => dot(cross(sub(f, e), sub(q, e)), n) > -1e-6);
      if (dot(cross(sub(b, a), sub(c, b)), n) > 1e-6 && !v.some((q) => q !== a && q !== b && q !== c && inside(q))) {
        idx.push(vert(a), vert(b), vert(c));
        v.splice((i + 1) % m, 1);
        miss = 0;
      } else {
        i++;
        miss++;
      }
    }
  };
  // A path on the +X half, continued by its mirror image back the other way.
  const both = (pts: V3[]): V3[] => [...pts, ...pts.map(([x, y, z]): V3 => [-x, y, z]).reverse()];
  const W = p.width / 2;
  const H = p.height;
  const T = p.plate;
  const C = p.corner;
  const b = p.bevel;
  const c2 = C - 0.586 * b;
  const t = p.wall;
  const f = p.floor;
  const hl = p.rim;
  const hb = p.shoulder;
  const y1 = T + p.land;
  const yS = y1 + p.run;
  const yF = p.depth;
  const yA = yF - p.cut;
  const k = 0.4142 * t;
  const Wi = W - t;
  const Wc = W - p.cut;
  const zb = hl - p.lip;
  const L = (z: number): number => p.lean * Math.min(z, zb);
  const A = (z: number): V3 => [W, yA + L(z), z]; // the cut-off front corner, outside
  const F = (z: number): V3 => [Wc, yF + L(z), z];
  const Ai = (z: number): V3 => [Wi, yA - k + L(z), z]; // and inside
  const Fi = (z: number): V3 => [Wc - k, yF - t + L(z), z];
  poly(both([[W, 0, 0], [W, 0, H - C], [W - C, 0, H]]), [0, -1, 0]); // back
  poly(both([[W, 0, 0], A(0), F(0)]), [0, 0, -1]); // underside
  poly(both([[W - C, 0, H], [W - C, T - b, H]]), [0, 0, 1]); // plate top and its bevel
  poly(both([[W - C, T - b, H], [W - b - c2, T, H - b]]), [0, 1, 1]);
  poly(both([[Wi, T, f], [Wi, T, hb], [W - b, T, hb], [W - b, T, H - b - c2], [W - b - c2, T, H - b]]), [0, 1, 0]); // plate front
  for (const z of [0, zb]) {
    // The tray's front in two bands, leaning then upright: outside and inside.
    poly(both([F(z), F(z ? hl : zb)]), [0, 1, 0]);
    poly(both([Fi(z || f), Fi(z ? hl : zb)]), [0, -1, 0]);
  }
  poly([...both([[W, yS, hl], A(hl), F(hl)]), ...both([[Wi, yS, hl], Ai(hl), Fi(hl)]).reverse()], [0, 0, 1]); // level rim
  poly(both([[Wi, T, f], Ai(f), Fi(f)]), [0, 0, 1]); // tray floor
  for (const q of [1, -1]) {
    const face = (pts: V3[], out: V3): void => poly(pts.map(([x, y, z]): V3 => [q * x, y, z]), [q * out[0], out[1], out[2]]);
    face([[W, 0, 0], A(0), A(zb), A(hl), [W, yS, hl], [W, y1, hb], [W, T, hb], [W, T - b, hb], [W, T - b, H - C], [W, 0, H - C]], [1, 0, 0]); // side
    for (const z of [0, zb]) {
      // The cut-off corner, outside and inside.
      face([A(z), F(z), F(z ? hl : zb), A(z ? hl : zb)], [1, 1, 0]);
      face([Ai(z || f), Fi(z || f), Fi(z ? hl : zb), Ai(z ? hl : zb)], [-1, -1, 0]);
    }
    face([[W, 0, H - C], [W - C, 0, H], [W - C, T - b, H], [W, T - b, H - C]], [1, 0, 1]); // plate corner, then its bevels
    face([[W, T - b, hb], [W - b, T, hb], [W - b, T, H - b - c2], [W, T - b, H - C]], [1, 1, 0]);
    face([[W, T - b, H - C], [W - C, T - b, H], [W - b - c2, T, H - b], [W - b, T, H - b - c2]], [1, 1, 1]);
    face([[W, T - b, hb], [W, T, hb], [W - b, T, hb]], [0, 0, 1]);
    face([[W, T, hb], [W - b, T, hb], [Wi, T, hb], [Wi, y1, hb], [W, y1, hb]], [0, 0, 1]); // shoulder top
    face([[W, y1, hb], [Wi, y1, hb], [Wi, yS, hl], [W, yS, hl]], [0, 0, 1]); // slope down to the rim
    face([[Wi, T, f], Ai(f), Ai(zb), Ai(hl), [Wi, yS, hl], [Wi, y1, hb], [Wi, T, hb]], [-1, 0, 0]); // inner side
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

const SHAPES: Record<SampleShape, () => TriMesh> = { planter, 'headphone-hanger': headphoneHanger, tray };

/** The sample's mesh: indexed, wound counter-clockwise seen from outside. */
export function sampleMesh(id: SampleShape): TriMesh {
  return SHAPES[id]();
}

// ── The pictures on the drop card's buttons (owner, 2026-12-18: "small images instead of only text") ──

/** A sample's small picture: its faces as SVG paths in a square viewBox, far to near, each with its fill, a shade of the
 *  part's grey (an SVG presentation attribute, not an inline style, so the CSP's style-src 'self' allows it). */
export interface SampleDrawing {
  viewBox: string;
  faces: { d: string; fill: string }[];
}

/** The part's grey: the 3D view's MODEL_COLOR and the stylesheet's --part, the same in both themes. */
export const PART_COLOR = 0xb9c0c7;
/** The shades, dark to lit: the part's grey scaled from 40 % to 95 %. */
export const SHADES = Array.from({ length: 6 }, (_, i) => {
  const f = 0.4 + (0.55 * i) / 5;
  return `#${[16, 8, 0].map((b) => Math.round(((PART_COLOR >> b) & 255) * f).toString(16).padStart(2, '0')).join('')}`;
});
const BOX = 64;
const MARGIN = 4;
/** Seen from the front and above: turned YAW about Z (the eye towards the model's +X side, drawn on the left) and tilted
 *  PITCH to look down; lit from the front, above and the same +X side. */
const YAW = (28 * Math.PI) / 180;
const PITCH = (-26 * Math.PI) / 180;
const LIGHT: V3 = [0.35, 0.75, 0.55];

const drawings = new Map<SampleShape, SampleDrawing>();

/** The sample drawn flat-shaded: faces turned away are dropped and the rest painted far to near, which draws these
 *  simple shapes right. */
export function sampleDrawing(id: SampleShape): SampleDrawing {
  const kept = drawings.get(id);
  if (kept) return kept;
  const { positions: P, indices: I } = sampleMesh(id);
  const at = (i: number): V3 => {
    const v = 3 * (I[i] ?? 0);
    return [P[v] ?? 0, P[v + 1] ?? 0, P[v + 2] ?? 0];
  };
  // Screen x to the right, screen y down, depth towards the eye; the eye is in front (+Y).
  const view = ([x, y, z]: V3): V3 => {
    const x1 = x * Math.cos(YAW) - y * Math.sin(YAW);
    const y1 = x * Math.sin(YAW) + y * Math.cos(YAW);
    return [-x1, -(y1 * Math.sin(PITCH) + z * Math.cos(PITCH)), y1 * Math.cos(PITCH) - z * Math.sin(PITCH)];
  };
  const lightLength = Math.hypot(...LIGHT);
  const faces: { s: V3[]; depth: number; fill: string }[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const v = [at(t), at(t + 1), at(t + 2)] as const;
    const s = v.map(view) as [V3, V3, V3];
    // Counter-clockwise from outside reads clockwise on a screen whose y points down: a face turned away has area ≥ 0.
    const area = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[1][1] - s[0][1]) * (s[2][0] - s[0][0]);
    if (area >= 0) continue;
    const n = cross(sub(v[1], v[0]), sub(v[2], v[0]));
    const lambert = Math.max(0, dot(n, LIGHT) / (Math.hypot(...n) * lightLength));
    faces.push({ s, depth: (s[0][2] + s[1][2] + s[2][2]) / 3, fill: get(SHADES, Math.round(lambert * (SHADES.length - 1))) });
  }
  faces.sort((a, b) => a.depth - b.depth);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of faces)
    for (const [x, y] of f.s) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  const k = (BOX - 2 * MARGIN) / Math.max(x1 - x0, y1 - y0);
  const ox = (BOX - (x1 - x0) * k) / 2;
  const oy = (BOX - (y1 - y0) * k) / 2;
  const drawing: SampleDrawing = {
    viewBox: `0 0 ${BOX} ${BOX}`,
    faces: faces.map(({ s, fill }) => ({
      d: `${s.map(([x, y], i) => `${i ? 'L' : 'M'}${((x - x0) * k + ox).toFixed(1)} ${((y - y0) * k + oy).toFixed(1)}`).join('')}Z`,
      fill,
    })),
  };
  drawings.set(id, drawing);
  return drawing;
}
