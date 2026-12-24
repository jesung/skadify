import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { Card } from '../../src/ui/GuidedParts';

// Owner decision 74: a guided card's heading can be minimized to its title. The button is there only when there is
// more than the title to hide; a help line that says why the primary waits stays out of what folds.
describe('the guided card’s minimize button', () => {
  const card = (props: Record<string, unknown>): string => renderToString(h(Card, { title: 'Here’s where the hooks go', testId: 'g-t', ...props }));

  it('is there when the heading has a help line, notes or a key', () => {
    for (const more of [{ help: 'A line.' }, { notes: h('p', null, 'A note.') }, { legend: h('ul', null) }]) {
      const html = card(more);
      expect(html).toContain('data-testid="g-min"');
      expect(html).toContain('aria-expanded="true"');
      expect(html).toContain('aria-label="Minimize this card"');
    }
  });

  it('is not there on a card with only a title', () => {
    expect(card({})).not.toContain('g-min');
  });

  it('keeps a help line that says why the primary waits out of what folds away', () => {
    // With only that line, there is nothing to fold: no button.
    expect(card({ help: 'Move the red hook first.', attention: true })).not.toContain('g-min');
    // With a key too, the key folds and the line stays with the title, outside the part that folds.
    const html = card({ help: 'Move the red hook first.', attention: true, legend: h('ul', { class: 'k' }) });
    expect(html).toContain('data-testid="g-min"');
    expect(html.indexOf('Move the red hook first.')).toBeLessThan(html.indexOf('class="g-head-more"'));
    expect(html.indexOf('class="k"')).toBeGreaterThan(html.indexOf('class="g-head-more"'));
    // An ordinary help line folds.
    const plain = card({ help: 'A line.', legend: h('ul', null) });
    expect(plain.indexOf('A line.')).toBeGreaterThan(plain.indexOf('class="g-head-more"'));
  });

  it('a wait card with a line that is still empty in its bar has nothing to fold: a title only', () => {
    // The held wait (§8.4): the status line and the spinner are in the bar, not in the heading.
    const html = card({ children: [h('p', { role: 'status' }), h('span', { class: 'g-spinner' })] });
    expect(html).not.toContain('g-min');
    expect(html).toContain('<div class="g-bar-mid"><p role="status"></p><span class="g-spinner"></span></div>');
  });
});

// The card a sure find of old connectors brings (§8.4) says which find it is about on the card itself.
describe('the guided card’s mark of a find', () => {
  const card = (props: Record<string, unknown>): string => renderToString(h(Card, { title: 'Remove the old connectors first?', testId: 'g-t', ...props }));

  it('is the card’s data-found where a tier is given, and absent on every other card', () => {
    expect(card({ found: 'sure' })).toMatch(/^<section class="g-card" data-testid="g-t" data-found="sure" /);
    expect(card({})).not.toContain('data-found');
  });
});
