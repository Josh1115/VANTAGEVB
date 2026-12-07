import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { TeamTotalsStrip } from '../TeamTotalsStrip';

const render = (props) => renderToString(h(TeamTotalsStrip, props)).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const team = { si_pct: 0.92, ace: 7, apr: 2.14, hit_pct: 0.285, k: 41, k_pct: 0.38, dig: 48, bs: 5, ba: 3 };
const seasonAvgs = { si_pct: 0.88, apr: 2.24, hit_pct: 0.285, dig_ps: 14.5 };

describe('TeamTotalsStrip', () => {
  it('shows all eight stats in four columns', () => {
    const t = render({ team });
    for (const s of ['Serving', 'Passing', 'Attack', 'Defense', '92.0%', '7 Aces', '2.14', '+0.285', '41 Kills', '38.0% Kill %', '48', '6.5 Blocks']) expect(t).toContain(s);
    expect(t).not.toMatch(/[▲▼]/);
  });
  it('compares to the season average, digs per set', () => {
    const t = render({ team, seasonAvgs, setCount: 3 });
    for (const s of ['▲ 4.0%', '▼ 0.10', 'Even', '▲ 1.5/set']) expect(t).toContain(s);
  });
  it('no arrows for a score-only match', () => {
    expect(render({ team: { dig: 0, ace: 0, k: 0, bs: 0, ba: 0, si_pct: null, apr: null, hit_pct: null, k_pct: null }, seasonAvgs })).not.toMatch(/[▲▼]/);
  });
});
