import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { computeStartRotations } from '../startRotations';
import { RotationSpotlight } from '../../components/stats/RotationSpotlight';

const rows = (so, bp, n = 50) => so.map((s, i) => ({ id: String(i + 1), name: `R${i + 1}`, so_pct: s, bp_pct: bp[i], so_opp: n, bp_opp: n }));
const flat = (v) => Array(6).fill(v);
const uneven = rows([0.75, 0.6, 0.55, 0.45, 0.5, 0.6], [0.6, 0.45, 0.4, 0.3, 0.35, 0.45]);
const text = (r) => renderToStaticMarkup(h(RotationSpotlight, { rows: r })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('computeStartRotations', () => {
  it('an even team is 50/50, with points from sets played win by 2', () => {
    const s = computeStartRotations(rows(flat(0.5), flat(0.5))).serve;
    expect(s.all[0].win).toBeCloseTo(0.5, 5);
    expect(s.all[0].pts).toBeCloseTo(22.365, 2);
    expect(s).toMatchObject({ worst: null, little: true });
    expect(s.best).toHaveLength(6); // all tied
  });
  it('certain results: always win 25-0, always lose 0-25', () => {
    expect(computeStartRotations(rows(flat(1), flat(1))).receive.all[2]).toMatchObject({ pts: 25, win: 1 });
    expect(computeStartRotations(rows(flat(0), flat(0))).serve.all[2]).toMatchObject({ pts: 0, win: 0 });
  });
  it('the best rotation is the one with the highest win chance', () => {
    const { serve, receive } = computeStartRotations(uneven);
    for (const s of [serve, receive]) {
      expect(s.best[0].win).toBe(Math.max(...s.all.map((r) => r.win)));
      expect(s.all[s.worst - 1].win).toBe(Math.min(...s.all.map((r) => r.win)));
    }
    // Checked against 400,000 random sets: R6 54.9% (it leads straight into strong R1), R1 54.3%
    expect(serve.best[0].rot).toBe(6);
    expect(serve.all[0].win).toBeCloseTo(0.543, 2);
    expect(serve.little).toBe(false);
  });
  it('a rotation with under 5 chances is never best or worst', () => {
    const r = uneven.map((x) => (x.id === '1' ? { ...x, bp_opp: 4 } : x));
    const { serve } = computeStartRotations(r);
    expect(serve.all[0].enough).toBe(false);
    expect(serve.best.map((b) => b.rot)).not.toContain(1);
    const none = computeStartRotations(rows(flat(0.5), flat(0.5), 2)).serve;
    expect(none).toMatchObject({ best: [], worst: null, little: false });
    expect(computeStartRotations([])).toBeNull();
  });
});

describe('RotationSpotlight', () => {
  it('shows the same points and win chance as the shared calculation', () => {
    const b = computeStartRotations(uneven).serve.best[0];
    expect(text(uneven)).toContain(`Best Rotation to Start Serving: R6 ${Math.round(b.win * 100)}% to win the set · ${b.pts.toFixed(1)} pts expected`);
    expect(text(uneven)).not.toContain('Little difference');
  });
  it('says so when it barely matters', () => {
    expect(text(rows([0.61, 0.6, 0.6, 0.6, 0.6, 0.6], flat(0.42)))).toContain('Little difference between rotations');
  });
  it('asks for more plays instead of guessing', () => {
    expect(text(rows(flat(0.5), flat(0.5), 2))).toContain('requires 5+');
  });
});
