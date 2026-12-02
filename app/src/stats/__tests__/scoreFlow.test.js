import { describe, it, expect } from 'vitest';
import { setScoreFlow, matchScoreFlow, setsLabel } from '../scoreFlow';

const run = (seq) => { // 'u'/'o' per rally
  const pts = [{ us: 0, opp: 0 }]; let us = 0, opp = 0;
  for (const c of seq) { c === 'u' ? us++ : opp++; pts.push({ us, opp }); }
  return pts;
};

describe('setScoreFlow', () => {
  it('counts ties, lead changes through a tie, biggest lead/deficit', () => {
    // 1-0, 1-1(tie), 1-2, 1-3, 2-3, 3-3(tie), 4-3, 5-3
    expect(setScoreFlow(run('uooouuuu'.slice(0, 1) + 'ooo' + 'uuuu'))).toEqual({ leadChanges: 2, ties: 2, maxLead: 2, maxDeficit: 2 });
  });
  it('0-0 start is not a tie; wire-to-wire has no lead changes', () => {
    expect(setScoreFlow(run('uuuu'))).toEqual({ leadChanges: 0, ties: 0, maxLead: 4, maxDeficit: 0 });
  });
  it('handles empty input', () => {
    expect(setScoreFlow([])).toEqual({ leadChanges: 0, ties: 0, maxLead: 0, maxDeficit: 0 });
  });
});

describe('matchScoreFlow', () => {
  it('sums counts and keeps the set of the biggest lead/deficit', () => {
    const t = matchScoreFlow([
      { setNumber: 1, flow: { leadChanges: 2, ties: 3, maxLead: 2, maxDeficit: 4 } },
      { setNumber: 2, flow: { leadChanges: 1, ties: 1, maxLead: 6, maxDeficit: 1 } },
    ]);
    expect(t).toEqual({ leadChanges: 3, ties: 4, maxLead: 6, maxLeadSets: [2], maxDeficit: 4, maxDeficitSets: [1] });
  });
});

describe('ties for biggest lead', () => {
  it('lists every set with the same biggest margin', () => {
    const f = (maxLead, maxDeficit) => ({ leadChanges: 0, ties: 0, maxLead, maxDeficit });
    const t = matchScoreFlow([{ setNumber: 1, flow: f(5, 2) }, { setNumber: 2, flow: f(3, 2) }, { setNumber: 3, flow: f(5, 0) }]);
    expect(t.maxLeadSets).toEqual([1, 3]);
    expect(t.maxDeficitSets).toEqual([1, 2]);
    expect(setsLabel(t.maxLeadSets)).toBe('Sets 1 & 3');
    expect(setsLabel([1, 2, 4])).toBe('Sets 1, 2 & 4');
    expect(setsLabel([2])).toBe('Set 2');
    expect(setsLabel([])).toBe(null);
  });
});
