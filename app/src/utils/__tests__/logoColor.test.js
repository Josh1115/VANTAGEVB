import { describe, it, expect } from 'vitest';
import { pickMainColor, readableOnDark, tooClose, opponentColor } from '../logoColor';

// Build an RGBA pixel array from [count, [r,g,b,a]] pairs.
const px = (...parts) => {
  const out = [];
  for (const [n, c] of parts) for (let i = 0; i < n; i++) out.push(...c);
  return new Uint8ClampedArray(out);
};
const WHITE = [255, 255, 255, 255], BLACK = [0, 0, 0, 255], CLEAR = [0, 0, 0, 0], GRAY = [128, 128, 128, 255];

describe('logo main color', () => {
  it('red-and-white logo → red', () => {
    expect(pickMainColor(px([60, [200, 20, 30, 255]], [40, WHITE], [100, CLEAR]))).toBe('#c8141e');
  });
  it('ignores black outlines and see-through background', () => {
    expect(pickMainColor(px([30, [0, 60, 160, 255]], [50, BLACK], [200, CLEAR]))).toBe('#003ca0');
  });
  it('all black / white / gray logo → no color', () => {
    expect(pickMainColor(px([50, BLACK], [50, WHITE], [50, GRAY]))).toBe(null);
  });
  it('a tiny speck of color does not count', () => {
    expect(pickMainColor(px([2, [200, 20, 30, 255]], [98, WHITE]))).toBe(null);
  });
  it('empty logo → no color', () => {
    expect(pickMainColor(new Uint8ClampedArray(0))).toBe(null);
  });
});

describe('readable + clash rules', () => {
  it('navy gets lightened, bright colors stay as is', () => {
    expect(readableOnDark('#0a1f5c')).not.toBe('#0a1f5c');
    expect(readableOnDark('#22c55e')).toBe('#22c55e');
  });
  it('orange vs orange clashes; red vs blue does not', () => {
    expect(tooClose('#e8530b', '#f06010')).toBe(true);
    expect(tooClose('#c8141e', '#3b82f6')).toBe(false);
  });
  it('opponent color falls back (null) when it matches ours or is missing', () => {
    expect(opponentColor('#f06010', '#e8530b')).toBe(null);
    expect(opponentColor(null, '#e8530b')).toBe(null);
    expect(opponentColor('#3b82f6', '#e8530b')).toBe('#3b82f6');
  });
});

import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TeamComparison } from '../../components/stats/TeamComparison';
describe('Team vs Opponent uses the opponent color', () => {
  const team = { k: 38, ae: 12, ace: 5, se: 6, dig: 40, blk: 4 };
  const opp  = { k: 31, ae: 15, ace: 7, se: 9, dig: 35, blk: 2 };
  it('opponent color replaces yellow', () => {
    const html = renderToStaticMarkup(h(TeamComparison, { team, opp, oppColor: '#3b82f6' }));
    expect(html).toContain('background-color:#3b82f6');
    expect(html).toContain('color:#3b82f6');      // their better number (aces 7 > 5)
    expect(html).not.toContain('amber-400');
  });
  it('no color → yellow like before', () => {
    const html = renderToStaticMarkup(h(TeamComparison, { team, opp }));
    expect(html).toContain('bg-amber-400');
    expect(html).toContain('text-amber-400');
  });
});
