// The help page names every step the guided flow's strip shows, in its order, and links only within the site (§9.11).
import type { VNode } from 'preact';
import { describe, expect, it } from 'vitest';
import { FIT_ADJUST, FIT_HELP, FIT_TEST_FIRST } from '../../src/app/copy/fitPanel';
import { fitTestWhat } from '../../src/app/copy/fitTestPieces';
import { BOARD_T_LABEL } from '../../src/app/copy/boardThickness';
import { G_STEPS } from '../../src/app/copy/guided';
import { SIDE_REASON_LARGEST, SIDE_REASON_OPENING } from '../../src/app/copy/side';
import { HelpPage } from '../../src/pages/help';

type Node = VNode<Record<string, unknown>> | string | number | boolean | null | undefined | Node[];

/** Renders a VNode tree of plain elements (no hooks) to its text, calling function components. */
function textOf(node: Node): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node.type === 'function') return textOf((node.type as (p: unknown) => Node)(node.props));
  return textOf(node.props.children as Node);
}

/** Every element of the tree, depth first. */
function elements(node: Node): VNode<Record<string, unknown>>[] {
  if (node === null || node === undefined || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(elements);
  if (typeof node.type === 'function') return elements((node.type as (p: unknown) => Node)(node.props));
  return [node, ...elements(node.props.children as Node)];
}

describe('the help page', () => {
  const page = HelpPage() as Node;
  const all = elements(page);

  it('lists every step, in the order of the guided flow, by the name its step strip shows', () => {
    const list = all.find((e) => e.props['data-testid'] === 'help-steps');
    expect(list?.type).toBe('ol');
    const items = elements(list?.props.children as Node).filter((e) => e.type === 'li' && e !== list);
    const order = ['board', 'part', 'use', 'hooks', 'download'] as const;
    expect(items.map((li) => (textOf(li).split(/[:(]/)[0] ?? '').trim())).toEqual(order.map((k) => G_STEPS[k]));
    // Slot boards' name for Hooks is said too.
    expect(textOf(items[order.indexOf('hooks')] as Node)).toContain(G_STEPS.slots);
    // Your part says the side's rule (§6.6: the opening's way up first, then the side) in the words the card itself
    // uses, and its known limit: a part that opens to the front.
    const side = textOf(items[order.indexOf('part')] as Node).replace(/\s+/g, ' ');
    expect(side).toContain(SIDE_REASON_OPENING.replace(/^it keeps/, 'keeps').replace(/\.$/, ''));
    expect(side).toContain(SIDE_REASON_LARGEST.replace(/^it is /, '').replace(/\.$/, ''));
    expect(side).toMatch(/opens to the front, like a cubby.*skadify then suggests a side that turns the opening up\..*For a cubby, click its closed back panel/);
  });

  // Owner decision 37: the slicer decides the print position; the page names none, and no supports.
  it('names no print position and no supports', () => {
    const text = textOf(page);
    expect(text).not.toMatch(/on its side|as hung|supports|narrower/i);
  });

  it('quotes the Fit panel and the fit test as the app words them', () => {
    const text = textOf(page).replace(/\s+/g, ' ');
    for (const line of [FIT_HELP, `“${FIT_ADJUST}”`, `“${FIT_TEST_FIRST}”`, fitTestWhat(false)]) expect(text).toContain(line);
  });

  // L4c1: the page names the setting by the label the control shows, and says where it is and what it is for.
  it('names the board thickness by its label, under Spacing', () => {
    const text = textOf(page).replace(/\s+/g, ' ');
    expect(BOARD_T_LABEL).toBe('Board thickness');
    expect(text).toContain(`${BOARD_T_LABEL}, under it, is for a SKÅDIS board that is not the usual 5 mm.`);
    expect(text).toMatch(/Spacing spreads connectors that are far apart, for a print that shrank\. Board thickness, under it,/);
  });

  it('links only to the site’s own pages', () => {
    const hrefs = all.map((e) => e.props.href).filter((h) => h !== undefined);
    expect(hrefs).toEqual(['../fit-test/', '../privacy/']);
  });

  it('says nothing about a load rating except that there is none', () => {
    const text = textOf(page);
    expect(text).toContain('skadify makes no load or strength rating');
    expect(text).not.toMatch(/\d+\s?kg/);
  });
});
