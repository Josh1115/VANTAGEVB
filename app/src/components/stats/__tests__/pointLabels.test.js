import { describe, it, expect } from 'vitest';
import { classifyPoint, detectMethod } from '../../../stats/pointLabels';

describe('point labels', () => {
  it.each([
    [{ action: 'pass', result: '0' }, 'OPP ACE'],
    [{ action: 'set', result: 'ball_handling_error' }, 'BHE'],
    [{ action: 'freeball_receive', result: 'free_ball_error' }, 'DROP'],
  ])('%o is labeled %s on both screens', (c, label) => {
    expect(classifyPoint(c, 'them')).toEqual({ label, ours: false });
    expect(detectMethod([c])).toEqual({ label, us: false });
  });
  it('a good pass is not a point', () => {
    expect(classifyPoint({ action: 'pass', result: '2' }, 'us').label).toBe('?');
    expect(detectMethod([{ action: 'pass', result: '2' }, { action: 'attack', result: 'kill', player_id: 1 }]).label).toBe('K');
  });
});
