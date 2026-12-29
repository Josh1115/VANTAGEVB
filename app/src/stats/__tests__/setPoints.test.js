import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { totalPoints } from '../setPoints';
import { PointQualityPanel } from '../../components/stats/PointQualityPanel';

const done = (id, our_score, opp_score) => ({ id, status: 'complete', our_score, opp_score });
const live = (id, o = {}) => ({ id, status: 'in_progress', our_score: 0, opp_score: 0, ...o });
const pts = (set_id, us, them) => [...Array(us).fill('us'), ...Array(them).fill('them')].map((point_winner) => ({ set_id, point_winner }));

describe('scoreboard points', () => {
  it('finished sets use their final score, even with no taps or fewer taps', () => {
    expect(totalPoints([done(1, 25, 20), done(2, 20, 25)], [])).toEqual({ us: 45, them: 45 });
    expect(totalPoints([done(1, 25, 20)], pts(1, 22, 20))).toEqual({ us: 25, them: 20 });
  });
  it('a set being played counts for both teams, with score fixes', () => {
    expect(totalPoints([done(1, 25, 20), live(2, { our_fudge: 1 })], pts(2, 8, 10))).toEqual({ us: 34, them: 30 });
  });
  it('the on-screen score wins for the set being played', () => {
    expect(totalPoints([done(1, 25, 20), live(2)], pts(2, 8, 10), { setId: 2, us: 9, them: 11 })).toEqual({ us: 34, them: 31 });
  });
  it('no sets = 0', () => expect(totalPoints(undefined, undefined)).toEqual({ us: 0, them: 0 }));
});

describe('Points Scored / Pts Diff box', () => {
  const pq = (scored) => ({ scored, earned: { total: scored, k: scored }, free: { total: 0 }, given: { total: 0 }, opp: { total: 20, k: 20 }, conceded: 20 });
  const text = (props) => renderToStaticMarkup(h(PointQualityPanel, props)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  it('uses the scoreboard and says how many points have no play', () => {
    const t = text({ pq: pq(22), ourScored: 25, oppScored: 20 });
    expect(t).toMatch(/Points Scored 25 Pts Diff \+5 Opp Points 20 3 of our points were not tagged to a play/);
  });
  it('one point, a match, and more tags than points', () => {
    expect(text({ pq: pq(24), ourScored: 25, oppScored: 20 })).toContain('1 of our points was not tagged');
    expect(text({ pq: pq(25), ourScored: 25, oppScored: 20 })).not.toMatch(/tagged/i);
    expect(text({ pq: pq(27), ourScored: 25, oppScored: 20 })).toContain('Tagged plays add up to 2 more than the scoreboard');
  });
  it('per-set view divides both teams once', () => {
    expect(text({ pq: pq(40), ourScored: 50, oppScored: 40, divisor: 2 })).toMatch(/Points Scored 25\.0 Pts Diff \+5\.0 Opp Points 20\.0/);
  });
});
