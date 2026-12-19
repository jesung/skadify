// Click and hover on the model (DESIGN §9.4, MVP2), with no pick mode: a drag orbits, a click — the pointer released
// within CLICK_PX and CLICK_MS of where and when it went down — picks. Hover casts at most one ray per animation frame
// and keeps one in flight; the rays are the worker's (pick.ray, its BVH), never built on main.
import { type PerspectiveCamera, Raycaster, Vector2 } from 'three';
import type { Vec3 } from '../geom/types';
import type { PickHit } from '../rpc/protocol';

export const CLICK_PX = 4;
export const CLICK_MS = 500;

export interface PickingHooks {
  /** Picking is on: the Mount step is open and nothing is in flight. */
  enabled(): boolean;
  ray(originM: Vec3, dirM: Vec3): Promise<PickHit | null>;
  /** A click on the view, as a ray. */
  pick(originM: Vec3, dirM: Vec3): void;
  /** What hover found; null when there is nothing to show. */
  hover(hit: PickHit | null): void;
}

/** Attaches the pointer handlers to the canvas; returns their removal. The scene is in M, so world rays are M rays. */
export function attachPicking(canvas: HTMLCanvasElement, camera: PerspectiveCamera, hooks: PickingHooks): () => void {
  const caster = new Raycaster();
  const ndc = new Vector2();
  const rayAt = (x: number, y: number): [Vec3, Vec3] => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / Math.max(r.width, 1)) * 2 - 1, -((y - r.top) / Math.max(r.height, 1)) * 2 + 1);
    caster.setFromCamera(ndc, camera);
    const { origin: o, direction: d } = caster.ray;
    return [
      [o.x, o.y, o.z],
      [d.x, d.y, d.z],
    ];
  };

  let down: { x: number; y: number; at: number } | null = null;
  let latest: { x: number; y: number } | null = null;
  let frame = 0;
  let inFlight = false;
  let shown = false;
  const clear = (): void => {
    latest = null;
    if (shown) hooks.hover(null);
    shown = false;
  };
  const cast = (): void => {
    frame = 0;
    if (!latest || inFlight || down) return;
    if (!hooks.enabled()) return clear();
    const [o, d] = rayAt(latest.x, latest.y);
    latest = null;
    inFlight = true;
    void hooks.ray(o, d).then((hit) => {
      inFlight = false;
      // A button went down or the pointer left meanwhile: the answer is stale.
      if (down || !hooks.enabled()) return clear();
      hooks.hover(hit);
      shown = hit !== null;
      if (latest && frame === 0) frame = requestAnimationFrame(cast);
    });
  };
  const onMove = (e: PointerEvent): void => {
    if (e.buttons !== 0 || e.pointerType === 'touch') return;
    latest = { x: e.clientX, y: e.clientY };
    if (frame === 0 && !inFlight) frame = requestAnimationFrame(cast);
  };
  const onDown = (e: PointerEvent): void => {
    // A second pointer (a two-finger gesture) is never a click.
    down = e.button === 0 && !down && e.isPrimary ? { x: e.clientX, y: e.clientY, at: performance.now() } : null;
    clear();
  };
  const onUp = (e: PointerEvent): void => {
    const start = down;
    down = null;
    if (!start || e.button !== 0 || !hooks.enabled()) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_PX || performance.now() - start.at > CLICK_MS) return;
    const [o, d] = rayAt(e.clientX, e.clientY);
    hooks.pick(o, d);
  };
  const onLeave = (): void => clear();
  const onCancel = (): void => {
    down = null;
  };
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointercancel', onCancel);
  return () => {
    cancelAnimationFrame(frame);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointerleave', onLeave);
    canvas.removeEventListener('pointercancel', onCancel);
  };
}
