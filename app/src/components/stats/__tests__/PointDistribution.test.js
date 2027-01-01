import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PointQualityPanel, PointDistribution } from '../PointQualityPanel';

const pq = {
  scored: 25,
  earned: { total: 13, ace: 3, k: 9, sblk: 1, hblk: 0 },
  free:   { total: 7,  se: 4, ae: 2, bhe: 0, net: 1 },
  opp:    { total: 15, k: 11, ace: 1, blk: 3 },
  conceded: 20,
  given:  { total: 5,  se: 2, ae: 3, lift: 0, dbl: 0, net: 0, rot: 0 },
};
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Earned vs bars', () => {
  const show = (earned, opp, given = 5) => text(renderToStaticMarkup(h(PointQualityPanel, {
    pq: { ...pq, earned: { ...pq.earned, total: earned }, opp: { ...pq.opp, total: opp }, given: { ...pq.given, total: given } } })));
  it('shows both bars, each with its own ratio and label', () => {
    const t = show(29, 39, 11); // a real loss that Earned vs Given alone called "In Control"
    expect(t).toMatch(/Earned vs Oppo Earned 29 : 39 0\.74 : 1 EARNED Oppo Earned Overpowered/);
    expect(t).toMatch(/Earned vs Given 29 : 11 2\.64 : 1 EARNED Given Clean/);
  });
  it('label cutoffs, and zero on either side', () => {
    expect(show(35, 20)).toContain('1.75 : 1 EARNED Oppo Earned Dominant');
    expect(show(28, 20)).toContain('1.40 : 1 EARNED Oppo Earned In Control');
    expect(show(20, 20)).toContain('1.00 : 1 EARNED Oppo Earned Even');
    expect(show(19, 20)).toContain('0.95 : 1 EARNED Oppo Earned Outplayed');
    expect(show(5, 0)).toContain('∞ : 1 EARNED Oppo Earned Dominant');
    expect(show(0, 5)).toContain('0.00 : 1 EARNED Oppo Earned Overpowered');
    expect(show(0, 0)).not.toContain('Earned vs Oppo Earned');
  });
});

describe('Point Distribution (combined box)', () => {
  const html = renderToStaticMarkup(h(PointQualityPanel, { pq, oppScored: 20 }));
  const t = text(html);
  it('shows total, shares and breakdowns in one box', () => {
    expect(t).toContain('Point Distribution');
    expect(t).not.toContain('pts'); // total removed from the top-right
    expect(t).toMatch(/Earned 13 \(33%\) = ACE 3/);
    expect(t).toMatch(/Free 7 \(18%\) = SE 4/);
    expect(t).toMatch(/Given 5 \(13%\) = SE 2/);
    expect(t).toContain('ACE 3 · K 9 · SBLK 1');
    expect(t).toContain('2.60 : 1'); // ratio with 2 decimals
    expect(t).toContain('SE 2 · AE 3');
    expect(t).toMatch(/Oppo Earned 15 \(38%\) = ACE 1 · K 11 · BLK 3/);
    expect(t).toContain('it counts here as their block'); // why AE is lower here
    expect(t).not.toContain('not tagged'); // 13 + 7 + 20 = 40 points played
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
