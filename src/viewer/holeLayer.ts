// The holes under the part while its layout is edited by hand (B3b; combined spec §7b; fable-review change 4): one
// mark per hole, drawn as DOM elements over the canvas at the projected lattice sites, and the click or tap that picks
// one. A mark is a 44 × 44 px box centred on its hole; the pointer goes through to the canvas (a drag still orbits),
// and a click, as picking.ts defines one, goes to the nearest mark whose centre is within HIT_PX. Main computes what
// to draw (app/hookEdit.ts `holeMarks`) and injects it; this module draws and picks only.
import { type PerspectiveCamera, Vector3 } from 'three';
import type { HoleMarks } from '../app/hookEdit';
import type { Vec2 } from '../geom/types';
import { CLICK_MS, CLICK_PX } from './picking';

/** Half the side of a mark's hit box: a pointer within this many CSS px of a hole's centre picks it. */
export const HIT_PX = 22;

export class HoleLayer {
  /** The marks drawn; null outside the edit view. The same key again rebuilds nothing. */
  shown: HoleMarks | null = null;
  private readonly root: HTMLDivElement;
  private readonly tip: HTMLDivElement;
  private marks: Array<{ el: HTMLDivElement; at: Vector3; x: number; y: number; visible: boolean }> = [];
  private hovered = -1;
  /** The mark lit for the list's row pointed at (`HoleMarks.pointed`); −1 for none. */
  private pointedAt = -1;
  /** The hook last said to be under the mouse (`hoverHook`), as `row,hole`; '' for none. */
  private hoverSaid = '';
  private hoverQueued = false;
  private readonly hoverHook: (site: Vec2 | null) => void;
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: PerspectiveCamera;
  private readonly undo: () => void;
  private readonly v = new Vector3();

  /**
   * `tap`: a click or tap on a hole, by its lattice site. `hoverHook`: the hook under the mouse, by its site, null when
   * the mouse leaves it (TODO GF2: its row in the list is lit); never told of an empty hole.
   */
  constructor(host: HTMLElement, canvas: HTMLCanvasElement, camera: PerspectiveCamera, tap: (site: Vec2) => void, hoverHook: (site: Vec2 | null) => void = () => {}) {
    this.canvas = canvas;
    this.hoverHook = hoverHook;
    this.camera = camera;
    this.root = document.createElement('div');
    this.root.className = 'hole-layer';
    this.root.dataset.testid = 'hole-layer';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.hidden = true;
    this.tip = document.createElement('div');
    this.tip.className = 'hole-tip';
    this.tip.hidden = true;
    this.root.append(this.tip);
    host.append(this.root);

    let down: { x: number; y: number; at: number } | null = null;
    const onDown = (e: PointerEvent): void => {
      // A second pointer (a two-finger gesture) is never a click.
      down = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY, at: performance.now() } : null;
    };
    const onUp = (e: PointerEvent): void => {
      const start = down;
      down = null;
      if (!start || e.button !== 0 || !this.shown) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_PX || performance.now() - start.at > CLICK_MS) return;
      const k = this.nearest(e.clientX, e.clientY);
      const mark = this.shown.marks[k];
      if (mark) tap([mark.site[0], mark.site[1]]);
    };
    const onMove = (e: PointerEvent): void => {
      if (e.pointerType === 'touch' || !this.shown) return;
      this.hover(e.buttons === 0 ? this.nearest(e.clientX, e.clientY) : -1);
    };
    const onLeave = (): void => this.hover(-1);
    const onCancel = (): void => {
      down = null;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('pointercancel', onCancel);
    this.undo = () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointercancel', onCancel);
    };
  }

  /** Marks drawn; 0 outside the edit view. */
  get count(): number {
    return this.marks.length;
  }

  /** Draws `marks`; null clears. Returns true when the edit view opened or closed. */
  set(marks: HoleMarks | null): boolean {
    const toggled = (marks === null) !== (this.shown === null);
    if (marks?.key === this.shown?.key) {
      this.shown = marks;
      this.point(marks?.pointed ?? null);
      return toggled;
    }
    this.shown = marks;
    for (const m of this.marks) m.el.remove();
    this.marks = [];
    this.pointedAt = -1;
    this.hover(-1);
    this.root.hidden = marks === null;
    this.root.dataset.moving = marks?.moving ? '1' : '0';
    if (!marks) return toggled;
    const m = marks.T_MW;
    for (const mark of marks.marks) {
      const el = document.createElement('div');
      el.className = 'hole-mark';
      el.dataset.testid = 'hole-mark';
      el.dataset.site = `${mark.site[0]},${mark.site[1]}`;
      el.dataset.kind = mark.kind;
      el.dataset.state = mark.state;
      el.dataset.selected = mark.selected ? '1' : '0';
      el.dataset.nearest = mark.nearest ? '1' : '0';
      el.dataset.label = mark.label;
      el.hidden = true;
      this.root.append(el);
      // (x_W, 0, z_W) in M: the back plane, where the hole meets the part.
      const [x, z] = mark.w;
      const at = new Vector3((m[0] ?? 0) * x + (m[8] ?? 0) * z + (m[12] ?? 0), (m[1] ?? 0) * x + (m[9] ?? 0) * z + (m[13] ?? 0), (m[2] ?? 0) * x + (m[10] ?? 0) * z + (m[14] ?? 0));
      this.marks.push({ el, at, x: 0, y: 0, visible: false });
    }
    // Placed at once from the camera as it stands (the next draw places them again): a tap between this update and
    // that draw still finds its hole.
    this.project();
    this.point(marks.pointed ?? null);
    return toggled;
  }

  /** Lights the hook in `site` (the list's row pointed at); null: none. Only a hook's mark is lit. */
  private point(site: Vec2 | null): void {
    const k = site ? (this.shown?.marks.findIndex((m) => m.kind === 'hook' && m.site[0] === site[0] && m.site[1] === site[1]) ?? -1) : -1;
    if (k === this.pointedAt) return;
    const before = this.marks[this.pointedAt];
    if (before) before.el.dataset.pointed = '0';
    this.pointedAt = k;
    const mark = this.marks[k];
    if (mark) mark.el.dataset.pointed = '1';
  }

  /** Puts every mark where its hole is on screen; called after each draw of the scene, whose camera it reads. */
  project(): void {
    if (this.marks.length === 0) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    for (const mark of this.marks) {
      const p = this.v.copy(mark.at).project(this.camera);
      mark.x = ((p.x + 1) / 2) * w;
      mark.y = ((1 - p.y) / 2) * h;
      mark.visible = p.z > -1 && p.z < 1 && mark.x >= 0 && mark.x <= w && mark.y >= 0 && mark.y <= h;
      mark.el.hidden = !mark.visible;
      // Through the CSSOM: the page's CSP allows no style attribute.
      if (mark.visible) mark.el.style.transform = `translate(${Math.round(mark.x * 10) / 10}px, ${Math.round(mark.y * 10) / 10}px)`;
    }
  }

  dispose(): void {
    this.undo();
    this.root.remove();
    this.marks = [];
    this.shown = null;
  }

  /** The mark whose centre is nearest the pointer, within HIT_PX; −1 for none. */
  private nearest(clientX: number, clientY: number): number {
    const r = this.canvas.getBoundingClientRect();
    const [x, y] = [clientX - r.left, clientY - r.top];
    let best = -1;
    let bestD = HIT_PX;
    this.marks.forEach((mark, k) => {
      if (!mark.visible) return;
      // The box, not a circle: a mark is hit anywhere in its 44 px square.
      const d = Math.max(Math.abs(mark.x - x), Math.abs(mark.y - y));
      if (d <= bestD) {
        const tie = d === bestD && best >= 0;
        if (!tie || Math.hypot(mark.x - x, mark.y - y) < Math.hypot((this.marks[best]?.x ?? 0) - x, (this.marks[best]?.y ?? 0) - y)) best = k;
        bestD = d;
      }
    });
    return best;
  }

  /** The mark under the mouse: highlighted, and an empty hole says what a click does. */
  private hover(k: number): void {
    if (k === this.hovered) return;
    const before = this.marks[this.hovered];
    if (before) before.el.dataset.hover = '0';
    this.hovered = k;
    const mark = this.marks[k];
    const spec = this.shown?.marks[k];
    this.canvas.style.cursor = mark ? 'pointer' : '';
    const hook = mark && spec?.kind === 'hook' ? spec.site : null;
    const said = hook ? `${hook[0]},${hook[1]}` : '';
    if (said !== this.hoverSaid) {
      this.hoverSaid = said;
      // Told after this update, the latest only: a store write from inside it would come back into `set` while the
      // marks are being rebuilt, and the list's pointed hook would lose its ring.
      if (!this.hoverQueued) {
        this.hoverQueued = true;
        queueMicrotask(() => {
          this.hoverQueued = false;
          const now = this.hoverSaid;
          this.hoverHook(now === '' ? null : [Number(now.split(',')[0]), Number(now.split(',')[1])]);
        });
      }
    }
    if (!mark || !spec) {
      this.tip.hidden = true;
      return;
    }
    mark.el.dataset.hover = '1';
    const text = spec.kind === 'free' && !this.shown?.moving ? (this.shown?.tip ?? '') : '';
    this.tip.hidden = text === '';
    this.tip.textContent = text;
    this.tip.style.transform = `translate(${Math.round(mark.x)}px, ${Math.round(mark.y)}px)`;
  }
}
