import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { warningWords, type CompareColumn, type ComparePreview, type Comparison } from '../../app/compare';
import { NOT_ON_CARDS, WARNING_TEXT } from '../../app/strings';
import {
  COMPARE_CAPTION,
  COMPARE_OTHERS,
  COMPARE_PICK,
  COMPARE_PICK_ROW,
  COMPARE_SUPPORTS,
  notBuilt,
} from '../../app/copy/hooks';
import { changeSpacing } from '../../app/copy/spacing';
import type { FactRow } from '../../app/layoutFacts';
import { BetaLine, BetaTag } from '../Beta';
import { Mark } from '../Mark';
import { LockNotes } from './LockNotes';

/** Where the comparison's drawn layouts come from: the controller's hooks region. */
export interface CompareSource {
  previews(): ReadonlyMap<string, ComparePreview>;
  subscribe(listener: () => void): () => void;
  /** How many columns the user has pointed at so far (the controller's comparePointed). */
  pointed(): number;
}

/** The drawn layouts, read again whenever one arrives. */
export function useComparePreviews(source: CompareSource): ReadonlyMap<string, ComparePreview> {
  const [, tick] = useState(0);
  useEffect(() => source.subscribe(() => tick((n) => n + 1)), [source]);
  return source.previews();
}

/** The frame's phone layout is on (frame.css's narrow breakpoint): the comparison is cards. */
const NARROW = '(max-width: 699.98px)';
export function useNarrow(): boolean {
  const media = typeof matchMedia === 'function' ? matchMedia(NARROW) : null;
  const [narrow, setNarrow] = useState(media?.matches ?? false);
  useEffect(() => {
    if (!media) return;
    const update = (): void => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return narrow;
}

/**
 * A cell's words: the value and its small print. An unfit column's reason is said once, under the column. The small
 * print of a layout that fits ("Fits your part?": Yes) is the wide-spacing warning (owner decision 19; layoutFacts'
 * `spread`), so it carries the warning's bar, as it does in Fit: words and a mark, never colour alone.
 */
function FactValue({ row, bare }: { row: FactRow; bare?: boolean }) {
  return (
    <>
      <span class="fact-value">{row.value}</span>
      {row.small && !bare && (
        <small class={row.key === 'fits' ? 'fact-small card-warning' : 'fact-small'} role={row.key === 'fits' ? 'note' : undefined}>
          {row.small}
        </small>
      )}
    </>
  );
}

/**
 * The five rows as a list: a card of the phone comparison, and the summary after a pick (B3b's edit view shows the
 * same list from the same function). The first row, "Lifts off if pulled up?", is set heavier.
 */
export function FactsList({ rows, bare, testId }: { rows: readonly FactRow[]; bare?: boolean; testId?: string }) {
  return (
    <dl class="facts" data-testid={testId}>
      {rows.map((row) => (
        <div key={row.key} class={`fact fact-${row.key}`}>
          <dt>{row.label}</dt>
          <dd data-fact={row.key}>
            <FactValue row={row} bare={bare} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A layout's warnings (by code) in plain words, each with its bar: never colour alone. */
export function LayoutWarnings({ warnings, testId }: { warnings: readonly string[]; testId?: string }) {
  const words = warningWords(warnings, WARNING_TEXT, NOT_ON_CARDS);
  if (words.length === 0) return null;
  return (
    <ul class="layout-warnings" data-testid={testId}>
      {words.map((text) => (
        <li key={text} class="card-warning">
          {text}
        </li>
      ))}
    </ul>
  );
}

/** Where Spacing is not 0, the layouts are drawn and built with it: said where it applies (owner decision 20). */
export function SpacingNote({ spacing }: { spacing: number }) {
  if (spacing === 0) return null;
  return (
    <p class="step-note" data-testid="hooks-spacing">
      {changeSpacing(spacing)}
    </p>
  );
}

interface CompareProps {
  view: Comparison;
  /** The suggestion drawn on the model, by id; null for none. */
  drawn: string | null;
  /** The kind the user picked before comparing again; null on a first visit. */
  picked: string | null;
  /** Fit's Spacing, percent. */
  spacing: number;
  /** Draws suggestion `index` on the model. */
  onPreview: (index: number) => void;
  /** "Pick this one" on suggestion `index`. */
  onPick: (index: number) => void;
}

/** A column's or a card's head: the layout's name, its one mark and the narrow-top line. `Name`: the name's element. */
function ColumnHead({ column, picked, n, Name }: { column: CompareColumn; picked: string | null; n: number; Name: 'h3' | 'span' }) {
  return (
    <>
      <Name class="compare-name" id={`compare-name-${n}`}>
        {column.name}
      </Name>
      {/* Beta (copy/beta.ts): the name's sibling, so the name reads as it did. */}
      {column.beta && <BetaTag id="apart" />}
      {/* One mark a column: the user's own pick outranks the suggestion. */}
      {column.unfit !== null ? null : picked === column.kind ? (
        <Mark mark="you-chose" testId={`compare-mark-${n}`} />
      ) : (
        column.suggested !== null && <Mark mark="suggested" reason={column.suggested} testId={`compare-mark-${n}`} />
      )}
      {column.note && (
        <span class="compare-note" data-testid={`compare-note-${n}`}>
          {column.note}
        </span>
      )}
    </>
  );
}

/**
 * "Pick this one" (or, not built, why): straight under the rows, in a column and in a card, so it is the same reach
 * everywhere. In the table the buttons share a row, and Tab walks them in column order.
 */
function PickButton({ column, n, onPreview, onPick }: { column: CompareColumn; n: number } & Pick<CompareProps, 'onPreview' | 'onPick'>) {
  const { index } = column;
  if (index === null) {
    return (
      <span class="compare-unfit" data-testid={`compare-unfit-${n}`}>
        {notBuilt(column.unfit ?? '')}
      </span>
    );
  }
  return (
    <button
      type="button"
      class="button compare-pick"
      data-testid={`compare-pick-${n}`}
      aria-describedby={`compare-name-${n}`}
      onFocus={() => onPreview(index)}
      onClick={() => {
        // The comparison goes with the pick: the focus moves to the question first (§9.8).
        document.getElementById('q-hooks')?.focus();
        onPick(index);
      }}
    >
      {COMPARE_PICK}
    </button>
  );
}

/** Under the button: the lock notes (every layout with room for a lock plug) and the engine's warnings for the layout. */
function ColumnNotes({ column, n }: { column: CompareColumn; n: number }) {
  return (
    <>
      {column.lockLine !== null && <LockNotes line={column.lockLine} testId={`compare-lock-${n}`} />}
      <LayoutWarnings warnings={column.warnings} testId={`compare-warnings-${n}`} />
    </>
  );
}

const columnAttrs = (column: CompareColumn, n: number, drawn: string | null) => ({
  'data-testid': `compare-col-${n}`,
  'data-kind': column.kind,
  'data-id': column.id,
  'data-fits': column.unfit === null ? '1' : '0',
  'data-previewed': column.index !== null && column.id === drawn ? '1' : '0',
});

/** Wide screens: one table, row labels in the first column, one column per layout. A click on a column previews it. */
function CompareTable({ view, drawn, picked, onPreview, onPick }: CompareProps) {
  const { columns } = view;
  const labels = columns[0]?.rows ?? [];
  const cls = (c: CompareColumn): string => (c.unfit === null ? 'compare-col' : 'compare-col compare-col-unfit');
  const point = (c: CompareColumn) => (c.index === null ? undefined : () => onPreview(c.index as number));
  return (
    <div class="compare-scroll">
      <table class="compare-table" data-testid="compare-table" data-columns={columns.length}>
        <caption class="visually-hidden">{COMPARE_CAPTION}</caption>
        <thead>
          <tr>
            <td class="compare-corner" />
            {columns.map((c, n) => (
              <th key={c.id} scope="col" class={cls(c)} {...columnAttrs(c, n, drawn)} onClick={point(c)}>
                <ColumnHead column={c} picked={picked} n={n} Name="span" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((label, r) => (
            <tr key={label.key} class={`compare-row compare-row-${label.key}`}>
              <th scope="row">{label.label}</th>
              {columns.map((c, n) => {
                const row = c.rows[r] as FactRow;
                return (
                  <td key={c.id} class={cls(c)} data-testid={`compare-cell-${n}-${row.key}`} onClick={point(c)}>
                    <FactValue row={row} bare={c.unfit !== null && row.key === 'fits'} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              <span class="visually-hidden">{COMPARE_PICK_ROW}</span>
            </th>
            {columns.map((c, n) => (
              <td key={c.id} class={cls(c)}>
                <PickButton column={c} n={n} onPreview={onPreview} onPick={onPick} />
              </td>
            ))}
          </tr>
          {columns.some((c) => c.lockLine !== null || c.warnings.length > 0) && (
            <tr>
              <td />
              {columns.map((c, n) => (
                <td key={c.id} class={cls(c)}>
                  <ColumnNotes column={c} n={n} />
                </td>
              ))}
            </tr>
          )}
        </tfoot>
      </table>
    </div>
  );
}

/**
 * Phones (change 4): swipeable cards, one layout a card, the same rows. The card in view is the one drawn on the
 * model; a card that is not built leaves the view as it is.
 */
function CompareCards({ view, drawn, picked, onPreview, onPick }: CompareProps) {
  const { columns } = view;
  const list = useRef<HTMLUListElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current !== null && clearTimeout(timer.current)), []);
  // The list opens on the card of the layout drawn on the model (before the first paint): the picked one when comparing
  // again, or the one previewed in the table before the window got narrow. The card in view is always the one drawn.
  useLayoutEffect(() => {
    const el = list.current;
    const n = columns.findIndex((c) => c.index !== null && c.id === drawn);
    const card = el?.children[n] as HTMLElement | undefined;
    if (el && card) el.scrollLeft = card.offsetLeft - el.offsetLeft - (el.clientWidth - card.offsetWidth) / 2;
  }, []);
  const settle = (): void => {
    const el = list.current;
    if (!el) return;
    const mid = el.getBoundingClientRect().left + el.clientWidth / 2;
    let index: number | null = null;
    let nearest = Infinity;
    for (let n = 0; n < el.children.length; n++) {
      const box = (el.children[n] as Element).getBoundingClientRect();
      const d = Math.abs((box.left + box.right) / 2 - mid);
      if (d < nearest) [nearest, index] = [d, columns[n]?.index ?? null];
    }
    if (index !== null) onPreview(index);
  };
  const onScroll = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(settle, 120);
  };
  return (
    <ul class="compare-cards" data-testid="compare-cards" data-columns={columns.length} ref={list} onScroll={onScroll}>
      {columns.map((c, n) => (
        <li key={c.id} class={c.unfit === null ? 'compare-card' : 'compare-card compare-col-unfit'} {...columnAttrs(c, n, drawn)}>
          <ColumnHead column={c} picked={picked} n={n} Name="h3" />
          <FactsList rows={c.rows} bare={c.unfit !== null} testId={`compare-facts-${n}`} />
          <PickButton column={c} n={n} onPreview={onPreview} onPick={onPick} />
          <ColumnNotes column={c} n={n} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Hooks, compare (combined spec §7a; changes 2, 3, 4 and 8): every layout as a finished version of the user's part,
 * the same rows in the same order, nothing preselected and no column highlighted. There is no Continue: the only way
 * on is a column's "Pick this one". Every cell is the facts module's output for that layout.
 */
export function HooksCompare(props: CompareProps) {
  const { view } = props;
  const narrow = useNarrow();
  return (
    <div class="compare" data-testid="compare" data-layout={narrow ? 'cards' : 'table'} data-slots={view.slots ? '1' : '0'}>
      {narrow ? <CompareCards {...props} /> : <CompareTable {...props} />}
      {view.others.length > 0 && (
        <div class="compare-others" data-testid="compare-others">
          <h3 class="compare-others-title">{COMPARE_OTHERS}</h3>
          <ul>
            {view.others.map((c) => (
              <li key={c.id} data-kind={c.kind}>
                <span class="compare-name">{c.name}</span>: {c.unfit}
              </li>
            ))}
          </ul>
        </div>
      )}
      <SpacingNote spacing={props.spacing} />
      {view.columns.some((c) => c.beta) && <BetaLine id="apart" listed />}
      {!view.slots && (
        <p class="step-note" data-testid="compare-supports">
          {COMPARE_SUPPORTS}
        </p>
      )}
    </div>
  );
}
