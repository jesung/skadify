// The guided flow (owner review of 0.9.0, 2026-12-18; storyboard in docs/launch/design/storyboard): the flow's steps,
// answers and engine (app/flow.ts), shown as cards on the 3D view, the one page every visitor gets. skadify makes each
// choice it can, shows it, and asks for one press; fit and print position are not asked. Pure, apart from the view
// flags.
import { hookAttention } from './hookGround';
import { pickedSuggestion } from './layoutPick';
import { noHookFits, selectedSide, type HangsExample } from './side';
import { sizeAsked } from './sizeRule';
import { modelBanners, type AppState, type StepId, type Use } from './store';
import type { FlowView } from './flow';
import { USE_SUGGESTS } from './copy/hooks';
import type { Suggestion, SuggestResult } from '../systems/types';

/** What the guided screens show that is no answer: the side is being fixed by hand; the hooks are placed by hand. */
export interface GuidedFlags {
  fixing: boolean;
  manual: boolean;
  /** The side is picked from Side's list, in its drawer (the keyboard's way: the view has no keyboard map). */
  list?: boolean;
  /** The later steps could not be loaded, so no scan for old connectors will come (ui/LaterSteps.tsx writes it). */
  unscanned?: boolean;
}
let flags: GuidedFlags = { fixing: false, manual: false };
const listeners = new Set<() => void>();
export const guidedFlags = (): GuidedFlags => flags;
export function setGuidedFlags(patch: Partial<GuidedFlags>): void {
  const next = { ...flags, ...patch };
  if (next.fixing === flags.fixing && next.manual === flags.manual && (next.list ?? false) === (flags.list ?? false) && (next.unscanned ?? false) === (flags.unscanned ?? false)) return;
  flags = next;
  for (const listener of [...listeners]) listener();
}
export function watchGuided(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The layout skadify picks for a Use answer: the style it suggests where the part takes it, else the engine's first. */
export function autoLayout(result: SuggestResult, use: Use | null): number {
  const wanted = use ? USE_SUGGESTS[use]?.style : undefined;
  const i = wanted === undefined ? -1 : result.suggestions.findIndex((s) => s.style === wanted);
  return Math.max(0, i);
}

/**
 * skadify's pick for a Use answer, as the alternatives card names it: `autoLayout`'s, so the card and the pick cannot
 * differ. Its reason (`autoReason`) is shown only where it applies. Undefined without a suggestion.
 */
export function autoPick(result: SuggestResult, use: Use | null): Suggestion | undefined {
  return result.suggestions[autoLayout(result, use)];
}

export type GuidedScreen = 'board' | 'drop' | 'reading' | 'seat' | 'pick-side' | 'old-mount' | 'use' | 'hooks' | 'download' | 'after' | 'wait' | 'stopped' | 'drawer';

/**
 * The panel to show in the drawer, for what the guided cards do not ask themselves: the size question, a part with no
 * flat side, Fit opened from the download card, and the hooks placed by hand. Null for none.
 */
export function guidedDrawer(s: AppState, view: FlowView, f: GuidedFlags = flags): StepId | null {
  const { shown } = view;
  // The size question, and what Model says about the file before going on (gaps, a unit guess, a simplified view):
  // its panel says them, and its Continue goes on. A reopened Model is the drop card.
  if (shown === 'model' && s.model !== null && s.phase !== 'loading' && (sizeAsked(s) || (s.flow.open !== 'model' && modelBanners(s.model, s.dismissed).length > 0))) return 'model';
  if (shown === 'side' && s.phase === 'ready' && s.back !== null && !s.removal && (s.back.candidates.length === 0 || f.list === true)) return 'side';
  if (shown === 'fit' && s.flow.open === 'fit') return 'fit';
  if (shown === 'hooks' && f.manual && s.phase === 'ready' && s.place !== null) return 'hooks';
  return null;
}

/**
 * The seat card waits for the scan for connectors the part already has (§8.4): in the ready phase, until `found` is the
 * model's, and past that while the answer asks first and its card is not open yet (`asksFirst`; the card's screen,
 * `old-mount`, comes ahead of this wait). The chunk writes `found` at every end of a scan, a failure too; when the
 * chunk could not be loaded no scan will come, and nothing is waited for.
 */
export function scanHeld(s: AppState, f: GuidedFlags = flags): boolean {
  return s.phase === 'ready' && !f.unscanned && (s.found?.model !== s.model || asksFirst(s, f));
}

/**
 * A find of the part shown that is asked about first (§8.4; owner, 2027-01-01): whatever the scan's tier, until the
 * user keeps the connectors (or the part cannot be asked: `kept`), a removal has been made (a cut part is not asked),
 * the side is confirmed or the detour is taken; and only where the card can open (a listed side). While it holds and
 * the card is not open, the wait card stays (`scanHeld`): the chunk works the card out behind it (app/oldMount.ts) and
 * writes it whole. `found` is written only by the chunk, so nothing is asked before it.
 */
export function asksFirst(s: AppState, f: GuidedFlags = flags): boolean {
  return Boolean(s.phase === 'ready' && !f.fixing && s.found?.model === s.model && s.found.lead && !s.found.kept && !s.model?.removed && s.back?.candidates.length && !s.back.confirmed);
}

/** The card the guided flow shows for a state. */
export function guidedScreen(s: AppState, view: FlowView, f: GuidedFlags = flags): GuidedScreen {
  if (guidedDrawer(s, view, f) !== null) return 'drawer';
  const { shown } = view;
  if (shown === 'board') return 'board';
  if (s.phase === 'loading') return 'reading';
  // A file that failed to read: the banner says why, and the drop card is there for the next one.
  if (shown === 'model') return s.model === null || s.flow.open === 'model' || s.phase === 'error' ? 'drop' : 'wait';
  // The card that removes the connectors a part already has (§8.2), opened by the scan, or by the button on the seat
  // card and the pick-side card: it stays while `removal` is set.
  if (s.removal && s.phase === 'ready' && (shown === 'side' || shown === 'hangs')) return 'old-mount';
  // No analysis and none under way (stopped, or failed): only this wait can end that way. Fit and Print, which
  // skadify answers itself a moment later, are a plain wait.
  if (shown === 'side' && s.back === null) return s.busy === null ? 'stopped' : 'wait';
  const selected = shown === 'side' && selectedSide(s.back as NonNullable<typeof s.back>) !== null;
  if (shown === 'side' && !selected) return 'pick-side';
  if (selected || shown === 'hangs') {
    // The wait card stays until the scan of the part shown has ended, and for a find that asks until its card is
    // written, so one card comes with its answer in hand.
    if (scanHeld(s, f)) return 'wait';
    return 'seat';
  }
  if (shown === 'use') return 'use';
  if (shown === 'hooks') return 'hooks';
  if (shown === 'review') return s.downloaded ? 'after' : 'download';
  return 'wait';
}

/**
 * Whether a click or a tap on the part in the view picks the side under it (the view's `sidePicking`): on Side; on
 * the seat card's detour, once the user said the seat is not right (not under the held wait card, which a detour begun
 * under an error banner can meet); and on the seat card when no hook fits the pose
 * shown, whose title asks for the click. That last case holds only while the card on screen is the seat card in the
 * ready phase: not under the card that removes old connectors (there a click marks a surface), not in the error phase,
 * and not while the example is pending, failed or another pose's. No drawer opens over Hangs, so the screen test comes
 * to that; it is asked all the same, as the rule's one tie to the card on screen: the wait card that holds the seat card
 * for the scan is not the seat card, so no click picks a side under it.
 */
export function takesSideClick(s: AppState, view: FlowView, f: GuidedFlags, example: HangsExample | null): boolean {
  if (view.shown === 'side') return true;
  if (view.shown !== 'hangs') return false;
  if (f.fixing) return !scanHeld(s, f);
  return s.phase === 'ready' && guidedScreen(s, view, f) === 'seat' && noHookFits(s, example);
}

export type AutoStep = { do: 'model' | 'side' | 'fit' | 'print' } | { do: 'pick'; index: number } | null;

/**
 * What the guided flow answers by itself, one step per state: Model once the file is read and its size is not in
 * question; Side, with the suggested side (it is confirmed together with the way up, at the seat card); the layout for
 * the Use answer; Fit and Print with their defaults. Only for the active step: a step opened again is the user's.
 */
export function autoStep(s: AppState, view: FlowView, f: GuidedFlags = flags): AutoStep {
  if (s.phase !== 'ready' || view.shown !== view.active) return null;
  switch (view.active) {
    case 'model':
      // Not over a notice about the file: its panel shows, and its Continue is the user's.
      return s.model !== null && !sizeAsked(s) && modelBanners(s.model, s.dismissed).length === 0 ? { do: 'model' } : null;
    case 'side':
      return s.busy === null && s.back !== null && selectedSide(s.back) !== null ? { do: 'side' } : null;
    case 'hooks':
      if (f.manual || s.busy !== null || s.place === null || s.place.result.suggestions.length === 0) return null;
      // A red hook is the user's to fix; a pick that stands is shown for its press.
      return pickedSuggestion(s) === null && hookAttention(s) === null ? { do: 'pick', index: autoLayout(s.place.result, s.use) } : null;
    case 'fit':
      return { do: 'fit' };
    case 'print':
      return { do: 'print' };
    default:
      return null;
  }
}
