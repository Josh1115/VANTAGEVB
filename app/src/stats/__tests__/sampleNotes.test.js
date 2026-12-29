import { describe, expect, it } from 'vitest';
import { BREAK_NEUTRAL, SIDEOUT_NEUTRAL, serveCoverage, smallAttackSample, timeoutVsNormal, winLossSampleNote } from '../sampleNotes';
import { computeTimeoutEffectiveness } from '../engine';
import { scoutNoteView } from '../../utils/scoutNotes';

describe('honesty notes', () => {
  it('typical sideout and break add up to 100', () => expect(SIDEOUT_NEUTRAL + BREAK_NEUTRAL).toBe(100));

  it('judges timeouts against our normal rally win %', () => {
    expect(timeoutVsNormal(55, 55)).toEqual({ tone: 'same', text: 'Same as normal' });
    expect(timeoutVsNormal(61, 55)).toEqual({ tone: 'good', text: '+6 vs normal' });
    expect(timeoutVsNormal(45, 55)).toEqual({ tone: 'bad', text: '−10 vs normal' });
    expect(timeoutVsNormal(null, 55)).toBeNull();
    const rallies = ['us', 'them', 'us', 'us'].map((point_winner, i) => ({ set_id: 1, rally_number: i + 1, point_winner }));
    const te = computeTimeoutEffectiveness([{ set_id: 1, rally_number: 2, side: 'us' }], rallies);
    expect(te.base_pct).toBe(0.75);
    expect(te.us.win_pct).toBeCloseTo(2 / 3);
    expect(computeTimeoutEffectiveness([], []).base_pct).toBeNull();
  });

  it('flags small samples', () => {
    expect([0, 4, 19, 20].map(smallAttackSample)).toEqual([false, true, true, false]);
    expect(winLossSampleNote(28, 7)).toBe('Small sample: only 7 losses');
    expect(winLossSampleNote(1, 12, true)).toBe('Small sample: only 1 set won');
    expect(winLossSampleNote(20, 10)).toBeNull();
  });

  it('says how many serves are charted', () => {
    expect(serveCoverage(55, 1796)).toMatch(/^Showing 55 of 1,796 serves/);
    expect(serveCoverage(20, 20)).toBeNull();
  });

  it('files auto serving notes under Their Serving, leaves typed targets alone', () => {
    const v = (value) => scoutNoteView({ type: 'serve_target', value }).type;
    expect(v('6 aces on us, 14 serve err')).toBe('their_serving');
    expect(v('1 ace on us')).toBe('their_serving');
    expect(v('Short zones 1 & 6')).toBe('serve_target');
  });
});
