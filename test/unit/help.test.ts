// The help page names every step the guided flow's strip shows, in its order, and links only within the site (§9.11).
import type { VNode } from 'preact';
import { describe, expect, it } from 'vitest';
import { FIT_ADJUST, FIT_HELP, FIT_TEST_FIRST } from '../../src/app/copy/fitPanel';
import { fitTestWhat } from '../../src/app/copy/fitTestPieces';
import { G_NOT_RIGHT, G_STEPS } from '../../src/app/copy/guided';
import { FOUND_KEEP, OLD_MOUNT_GO, OLD_MOUNT_LINK } from '../../src/app/copy/oldMountNames';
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

  it('says, under Your part, how the connectors a part already has are found and removed, in the app’s own words (§8.2, §8.4)', () => {
    const list = all.find((e) => e.props['data-testid'] === 'help-steps');
    const items = elements(list?.props.children as Node).filter((e) => e.type === 'li' && e !== list);
    // The five items and their order are as before.
    expect(items.map((li) => (textOf(li).split(/[:(]/)[0] ?? '').trim())).toEqual([G_STEPS.board, G_STEPS.part, G_STEPS.use, G_STEPS.hooks, G_STEPS.download]);
    const part = textOf(items[1] as Node).replace(/\s+/g, ' ');
    const said = part.slice(part.indexOf('skadify notices the'));
    expect(said).toBe(
      `skadify notices the SKÅDIS-style connectors a part already has: it shows them in red and asks whether to take them off first. Nothing is removed until you press “${OLD_MOUNT_GO}”; “${FOUND_KEEP}” leaves the part as it is. If the red is on the wrong surface, click the right one. For connectors skadify did not notice, press “${OLD_MOUNT_LINK}” where it shows how the part hangs, and click the surface they stand on: they are shown in red the same way. The side they stood on then goes on the board, if new connectors fit there. Both are marked Beta.`,
    );
    expect(said.endsWith('Both are marked Beta.')).toBe(true);
    expect([FOUND_KEEP, OLD_MOUNT_LINK, OLD_MOUNT_GO]).toEqual(['Keep them', 'Remove connectors the part already has', 'Remove them']);
    // The way in is the seat card's own button: the detour is no longer part of it.
    expect(said).not.toContain(G_NOT_RIGHT);
    // Slot boards read it too: connectors, never hooks.
    expect(said).not.toMatch(/hooks/i);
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
