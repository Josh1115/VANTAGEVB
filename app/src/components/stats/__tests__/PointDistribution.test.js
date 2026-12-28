import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PointQualityPanel, PointDistribution } from '../PointQualityPanel';

const pq = {
  scored: 25,
  earned: { total: 13, ace: 3, k: 9, sblk: 1, hblk: 0 },
  free:   { total: 7,  se: 4, ae: 2, bhe: 0, net: 1 },
  given:  { total: 5,  se: 2, ae: 3, p0: 0, lift: 0, dbl: 0, net: 0, rot: 0 },
};
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Point Distribution (combined box)', () => {
  const html = renderToStaticMarkup(h(PointQualityPanel, { pq, oppScored: 20 }));
  const t = text(html);
  it('shows total, shares and breakdowns in one box', () => {
    expect(t).toContain('Point Distribution');
    expect(t).not.toContain('pts'); // total removed from the top-right
    expect(t).toMatch(/Earned 13 \(52%\) = ACE 3/);
    expect(t).toMatch(/Free 7 \(28%\) = SE 4/);
    expect(t).toMatch(/Given 5 \(20%\) = SE 2/);
    expect(t).toContain('ACE 3 · K 9 · SBLK 1');
    expect(t).toContain('2.60 : 1'); // ratio with 2 decimals
    expect(t).toContain('SE 2 · AE 3');
    expect(t).not.toContain('HBLK'); // zero parts hidden
  });
  it('old separate Earned / Free / Given boxes are gone, pie sits beside the rows', () => {
    expect(t).not.toContain('Earned — we scored');
    expect(html).toContain('flex flex-wrap items-center'); // pie beside the rows, or under them in a narrow box
    expect(html).toContain('</span> <span class="whitespace-nowrap">'); // long lists can wrap instead of running under the pie
    expect(html).toContain('justify-center');
  });
  it('averages (divisor) show one decimal', () => {
    const r = text(renderToStaticMarkup(h(PointDistribution, { divisor: 2, rows: [{ name: 'Earned', hint: 'x', total: 6.5, items: [['K', 4.5]] }, { name: 'Given', hint: 'y', total: 3.5, items: [] }] })));
    expect(r).not.toContain('pts');
    expect(r).toMatch(/Earned 6\.5 \(65%\) = K 4\.5/);
    expect(r).toContain('K 4.5');
  });
  it('nothing scored → no box', () => {
    expect(renderToStaticMarkup(h(PointDistribution, { rows: [{ name: 'Earned', hint: '', total: 0, items: [] }] }))).toBe('');
  });
});
