import { useEffect, useRef, useState } from 'preact/hooks';
import type { Vec2 } from '../../geom/types';
import type { EditView, HookRow } from '../../app/hookEdit';
import type { HookNotice } from '../../app/hookGround';
import type { PointerVerb } from '../../app/copy/pointer';
import {
  EDIT_MOVE,
  EDIT_MOVE_CANCEL,
  EDIT_MOVE_HERE,
  EDIT_REMOVE,
  EDIT_UNDO,
  FIX_NEAREST,
  editAddAt,
  editAddButton,
  editFull,
  editHint,
  editListLabel,
  editMoveHint,
  editMoveLabel,
  editMoveTo,
  editsRemoved,
  fixedTo,
  editRemoveLabel,
  holeName,
  hookName,
  removeAllLabel,
  removeThis,
} from '../../app/copy/hooksEdit';

/**
 * The Undo and Redo labels of the hook history and the status line's notice, kept current
 * (`Controller.hookHistoryLabels`, `hookNotice`, `onHookHistory`).
 */
export interface HookHistorySource {
  labels(): { undo: string | null; redo: string | null };
  /** What skadify did to the user's hooks (owner decision 20); null for nothing. */
  notice(): HookNotice | null;
  subscribe(listener: () => void): () => void;
}

function useHookHistory(source: HookHistorySource): { undo: string | null; redo: string | null; notice: HookNotice | null } {
  const read = () => ({ ...source.labels(), notice: source.notice() });
  const [now, setNow] = useState(read);
  useEffect(() => {
    setNow(read());
    return source.subscribe(() => setNow(read()));
  }, [source]);
  return now;
}

const key = (site: Vec2): string => `${site[0]},${site[1]}`;
const siteOf = (value: string): Vec2 | null => {
  const [i, j] = value.split(',').map(Number);
  return i !== undefined && j !== undefined && Number.isFinite(i) && Number.isFinite(j) ? [i, j] : null;
};

/**
 * Hand editing of the picked layout (B3b; combined spec §7b), under its summary in `HooksStep`: the hint, Undo and
 * Redo, and the list of hooks that is the keyboard and screen-reader equivalent of the view: each entry names its
 * place and has Move and Remove; a menu of the empty holes adds a hook or receives a moved one. A red hook carries
 * its sentence and its fixes. Every button acts through the controller; nothing here answers the step.
 */
export function HooksEdit({
  view,
  verb,
  history,
  onAdd,
  onMove,
  onRemove,
  onRemoveAll,
  onFix,
  onSelect,
  onPoint,
  hovered = null,
  onUndo,
  onRedo,
}: {
  view: EditView;
  verb: PointerVerb;
  history: HookHistorySource;
  onAdd: (site: Vec2) => void;
  onMove: (from: Vec2, to: Vec2) => void;
  onRemove: (site: Vec2) => void;
  onRemoveAll: () => void;
  onFix: (site: Vec2) => void;
  /** Selects a hook (null: none); `moving`: its next hole is to be picked. */
  onSelect: (site: Vec2 | null, moving?: boolean) => void;
  /** Points at a hook (null: none) while the mouse is over its row or the keyboard is in it: the view lights it. */
  onPoint: (site: Vec2 | null) => void;
  /** The hook under the mouse in the view (`AppState.hookHovered`): its row is lit. */
  hovered?: Vec2 | null;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const { slots, hooks, free } = view;
  const labels = useHookHistory(history);
  const list = useRef<HTMLOListElement>(null);
  const [addAt, setAddAt] = useState('');
  const [moveTo, setMoveTo] = useState('');
  // The menus name holes that are still empty: a stale value falls back to the first.
  const addValue = free.some((h) => key(h.site) === addAt) ? addAt : free[0] ? key(free[0].site) : '';
  const moveValue = free.some((h) => key(h.site) === moveTo) ? moveTo : free[0] ? key(free[0].site) : '';
  /** A button that goes away with its row: the focus moves to the list, so the keyboard keeps its place. */
  const thenList = (act: () => void) => () => {
    act();
    list.current?.focus();
  };
  // A button that went away under the focus (the last Redo, Add with the layout full): the focus goes to the list.
  const held = useRef(false);
  useEffect(() => {
    if (held.current && (document.activeElement === null || document.activeElement === document.body)) list.current?.focus();
    held.current = false;
  });
  const hold = (act: () => void) => () => {
    held.current = true;
    act();
  };
  // The row the mouse is over and the row the keyboard is in, apart: either lights its hook, the mouse's first, and
  // the end of one leaves the other lit. A press (a click or a tap) ends the keyboard's pointing, also on the button
  // the keyboard had focused, and the focus it gives is not pointing.
  const pointing = useRef<{ over: Vec2 | null; keys: Vec2 | null }>({ over: null, keys: null });
  const point = (over: Vec2 | null | undefined, keys: Vec2 | null | undefined): void => {
    const p = pointing.current;
    if (over !== undefined) p.over = over;
    if (keys !== undefined) p.keys = keys;
    onPoint(p.over ?? p.keys);
  };
  // The list gone (the drawer closed, another step): nothing stays lit.
  useEffect(() => () => onPoint(null), []);
  const holes = (testId: string, value: string, set: (v: string) => void, label: string) => (
    <label class="hook-holes">
      <span>{label}</span>
      <select data-testid={testId} value={value} onChange={(e) => set((e.currentTarget as HTMLSelectElement).value)}>
        {free.map((h) => (
          <option key={key(h.site)} value={key(h.site)}>
            {holeName(h)}
          </option>
        ))}
      </select>
    </label>
  );
  const row = (h: HookRow) => {
    const name = hookName(h, slots);
    const moving = view.moving && h.selected;
    const to = siteOf(moveValue);
    return (
      <li
        key={key(h.site)}
        class="hook-row"
        data-testid={`hook-row-${h.n}`}
        data-site={key(h.site)}
        data-status={h.status}
        data-selected={h.selected ? '1' : '0'}
        data-user={h.user ? '1' : '0'}
        data-lit={hovered && hovered[0] === h.site[0] && hovered[1] === h.site[1] ? '1' : undefined}
        // The row pointed at lights its hook in the view (owner, 2026-12-18; TODO GF2): the mouse over it, or the
        // keyboard in it. A touch is a tap on a button, not pointing.
        onPointerEnter={(e) => e.pointerType !== 'touch' && point(h.site, undefined)}
        onPointerLeave={(e) => e.pointerType !== 'touch' && point(null, undefined)}
        onPointerDown={() => point(undefined, null)}
        onFocusIn={(e) => point(undefined, (e.target as Element).matches(':focus-visible') ? h.site : null)}
        onFocusOut={(e) => {
          if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) point(undefined, null);
        }}
      >
        <div class="hook-line">
          <span class="hook-name" data-testid={`hook-name-${h.n}`}>
            {name}
          </span>
          <span class="hook-actions">
            <button type="button" class="button" data-testid={`hook-move-${h.n}`} aria-label={editMoveLabel(h, slots)} aria-expanded={moving} onClick={() => onSelect(h.site, !moving)}>
              {EDIT_MOVE}
            </button>
            <button type="button" class="button" data-testid={`hook-remove-${h.n}`} aria-label={h.selected ? undefined : editRemoveLabel(h, slots)} onClick={thenList(() => onRemove(h.site))}>
              {h.selected ? removeThis(slots) : EDIT_REMOVE}
            </button>
          </span>
        </div>
        {moving && (
          <div class="hook-move" data-testid="hook-move-panel">
            {free.length > 0 && holes('move-to', moveValue, setMoveTo, editMoveTo(name))}
            <span class="hook-actions">
              {to && (
                <button type="button" class="button" data-testid="move-here" onClick={thenList(() => onMove(h.site, to))}>
                  {EDIT_MOVE_HERE}
                </button>
              )}
              <button type="button" class="button" data-testid="move-cancel" onClick={() => onSelect(h.site, false)}>
                {EDIT_MOVE_CANCEL}
              </button>
            </span>
            <p class="step-note">{editMoveHint(verb)}</p>
          </div>
        )}
        {h.line && (
          <div class={`hook-problem hook-problem-${h.severity}`} data-testid={`hook-problem-${h.n}`}>
            <p role="status">{h.line}</p>
            <span class="hook-actions">
              {h.severity === 'error' && h.nearest && (
                <button type="button" class="button" data-testid={`hook-fix-${h.n}`} onClick={thenList(() => onFix(h.site))}>
                  {FIX_NEAREST}
                </button>
              )}
              {h.severity === 'error' && (
                <button type="button" class="button" data-testid={`hook-fix-remove-${h.n}`} onClick={thenList(() => onRemove(h.site))}>
                  {removeThis(slots)}
                </button>
              )}
              {h.severity === 'warn' && labels.undo && (
                <button type="button" class="button" data-testid={`hook-warn-undo-${h.n}`} onClick={thenList(onUndo)}>
                  {EDIT_UNDO}
                </button>
              )}
            </span>
          </div>
        )}
      </li>
    );
  };
  const add = siteOf(addValue);
  // Owner decision 20: what skadify did to the hooks away from what the user set, named here where it applies.
  const { notice } = labels;
  const moved = notice?.kind === 'moved' ? hooks.find((h) => key(h.site) === key(notice.to)) : undefined;
  const noticeLine = notice?.kind === 'removed' ? editsRemoved(slots) : moved ? fixedTo(moved, slots) : null;
  return (
    <div class="hooks-edit" data-testid="hooks-edit" data-edited={view.edited ? '1' : '0'} data-checked={view.checked ? '1' : '0'} data-blocked={view.blocked ? '1' : '0'} aria-busy={!view.checked}>
      <p class="step-note" data-testid="edit-hint">
        {editHint(verb, slots)}
      </p>
      <p class="hook-history">
        {/* aria-disabled, not disabled: the button keeps the focus when its last step is undone. */}
        <button type="button" class="button" data-testid="edit-undo" aria-disabled={labels.undo === null} onClick={() => labels.undo !== null && onUndo()}>
          {labels.undo ?? EDIT_UNDO}
        </button>
        {labels.redo !== null && (
          <button type="button" class="button" data-testid="edit-redo" onClick={hold(onRedo)}>
            {labels.redo}
          </button>
        )}
      </p>
      {/* Always there, so a screen reader hears the line when it comes. */}
      <p class="hook-notice" role="status" data-testid="edit-notice" hidden={noticeLine === null}>
        {noticeLine}
      </p>
      {view.issueLines.map((line) => (
        <p key={line} class="hook-issue" role="status" data-testid="edit-issue">
          {line}
        </p>
      ))}
      <ol class="hook-list" ref={list} tabIndex={-1} aria-label={editListLabel(slots)} data-testid="hook-list">
        {hooks.map(row)}
      </ol>
      {view.full ? (
        <p class="step-note" data-testid="edit-full">
          {editFull(slots)}
        </p>
      ) : (
        free.length > 0 && (
          <div class="hook-add">
            {holes('add-at', addValue, setAddAt, editAddAt(slots))}
            {add && (
              <button type="button" class="button" data-testid="add-here" onClick={hold(() => onAdd(add))}>
                {editAddButton(slots)}
              </button>
            )}
          </div>
        )
      )}
      <p class="hook-all">
        <button type="button" class="button" data-testid="remove-all" aria-disabled={hooks.length === 0} onClick={() => hooks.length > 0 && onRemoveAll()}>
          {removeAllLabel(slots)}
        </button>
      </p>
    </div>
  );
}
