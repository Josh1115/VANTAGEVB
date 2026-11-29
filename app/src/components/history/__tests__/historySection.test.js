import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { HistorySection } from '../HistorySection';

const clean = (s) => s.replace(/<!-- -->/g, '');
describe('HistorySection', () => {
  it('closed: title, summary, add button, no contents', () => {
    const html = clean(renderToString(h(HistorySection, { icon: '🎓', title: 'College Commits', summary: '3 commits · Latest: A → X', open: false, addLabel: '+ Commit', onAdd: () => {} }, h('p', null, 'INSIDE'))));
    for (const s of ['🎓', 'College Commits', '3 commits · Latest: A → X', '+ Commit', 'aria-expanded="false"']) expect(html).toContain(s);
    expect(html).not.toContain('INSIDE');
  });
  it('open: shows contents in the same card', () => {
    const html = clean(renderToString(h(HistorySection, { icon: '📜', title: 'Program History', open: true }, h('p', null, 'INSIDE'))));
    expect(html).toContain('INSIDE');
    expect(html).toContain('aria-expanded="true"');
    expect(html).not.toContain('<button'); // no add button when onAdd missing
  });
});
