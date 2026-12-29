import { describe, expect, it } from 'vitest';
import { computeTrainFactors } from '../trainFactors';

const APR = { label: 'Pass Rating', key: 'apr', src: 'team', higherBetter: true, fmt: String };
const SE  = { label: 'Serve Error %', key: 'se_pct', src: 'team', higherBetter: false, fmt: String };
const SO  = { label: 'Sideout %', key: 'so_pct', src: 'rotation', higherBetter: true, fmt: String };
const u = (order, team, extra = {}) => ({ order: [order, 0], weight: 1, hasStats: true, stats: { team, rotation: { so_pct: team.so } }, ...extra });

describe('computeTrainFactors', () => {
  it('sets the mark halfway and splits the record', () => {
    const wins = [2.2, 2.4, 2.0, 2.2].map((apr, i) => u(i, { apr }));
    const losses = [1.6, 2.1, 1.7].map((apr, i) => u(10 + i, { apr }));
    const { train: [r], focus } = computeTrainFactors(wins, losses, [APR]);
    expect(r.winAvg).toBeCloseTo(2.2); expect(r.lossAvg).toBeCloseTo(1.8);
    expect(r.mark).toBeCloseTo(2.0);
    expect(r.gap).toBe('big');
    expect(r.hitRecord).toEqual({ w: 4, l: 1 }); // 2.0 exactly on the mark counts as hit
    expect(r.missRecord).toEqual({ w: 0, l: 2 });
    expect(r.last).toEqual([true, true, false, true, false]); // oldest to newest
    expect(r.smallSample).toBe(true);
    expect(focus).toBeNull(); // hit in 3 of the last 5
  });

  it('works when lower is better, and picks it as the focus when it is slipping', () => {
    const wins = [0.05, 0.06, 0.05].map((se_pct, i) => u(i, { se_pct }));
    const losses = [0.15, 0.14, 0.16].map((se_pct, i) => u(5 + i, { se_pct }));
    const { train: [r], focus } = computeTrainFactors(wins, losses, [SE]);
    expect(r.mark).toBeCloseTo(0.1);
    expect(r.hitRecord).toEqual({ w: 3, l: 0 });
    expect(focus.key).toBe('se_pct');
  });

  it('gives no mark when the stat is worse in wins', () => {
    const { train: [r], focus } = computeTrainFactors([1.5, 1.6].map((apr, i) => u(i, { apr })), [2.3, 2.4].map((apr, i) => u(5 + i, { apr })), [APR]);
    expect(r).toMatchObject({ gap: 'none', reversed: true });
    expect(r.mark).toBeUndefined();
    expect(focus).toBeNull();
  });

  it('calls a tie about the same, not reversed', () => {
    const same = (from) => [0.1, 0.1].map((se_pct, i) => u(from + i, { se_pct }));
    expect(computeTrainFactors(same(0), same(5), [SE]).train[0]).toMatchObject({ gap: 'none', reversed: false });
  });

  it('leaves out matches with no stats and keeps results apart', () => {
    const wins = [u(0, { apr: 2.2, so: 0.7 }), u(1, { apr: 2.2, so: 0.7 }), u(2, { apr: 0, so: 0 }, { hasStats: false })];
    const losses = [u(3, { apr: 1.8, so: 0.4 }), u(4, { apr: 1.8, so: 0.4 })];
    const { train, results } = computeTrainFactors(wins, losses, [APR, SO]);
    expect(train.map((r) => r.key)).toEqual(['apr']);
    expect(train[0].winAvg).toBeCloseTo(2.2);
    expect(results.map((r) => r.key)).toEqual(['so_pct']);
    expect(results[0].mark).toBeUndefined();
  });
});
