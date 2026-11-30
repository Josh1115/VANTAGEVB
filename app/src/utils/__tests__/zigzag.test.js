import { describe, it, expect } from 'vitest';
import { zigzagPath } from '../attackShot';
const pts = (d) => d.replace(/[ML]/g, ' ').trim().split(/\s+/).map((p) => p.split(',').map(Number));
describe('zigzagPath', () => {
  it('starts at the hit spot and ends at the landing spot', () => {
    const p = pts(zigzagPath(1, 2, 7, 5));
    expect(p[0]).toEqual([1, 2]);
    expect(p[p.length - 1]).toEqual([7, 5]);
    expect(p.length).toBeGreaterThan(6);
  });
  it('very short shots are a straight line', () => {
    expect(zigzagPath(0, 0, 0.3, 0)).toBe('M0,0 L0.3,0');
  });
  it('wiggles stay within the amplitude of the straight line', () => {
    const p = pts(zigzagPath(0, 0, 6, 0));
    for (const [, y] of p) expect(Math.abs(y)).toBeLessThanOrEqual(0.08 + 1e-9);
  });
});
