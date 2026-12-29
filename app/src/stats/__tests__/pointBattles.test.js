import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { computePointBattles } from '../pointBattles';
import { computePointQuality } from '../engine';
import { PointBattles } from '../../components/stats/PointBattles';

// Point groups the way the engine makes them: our kills/aces, their errors, our errors, their kills/aces
const pq = ({ k = 0, ace = 0, free = 0, given = 0, ok = 0, oa = 0 }) => computePointQuality([
  { action: 'attack', result: 'kill', count: k }, { action: 'serve', result: 'ace', count: ace },
  { opponent_contact: true, action: 'serve', result: 'error', count: free }, { action: 'serve', result: 'error', count: given },
  { opponent_contact: true, action: 'attack', result: 'kill', count: ok }, { action: 'pass', result: '0', count: oa },
]);
const outEarn = pq({ k: 30, free: 5, given: 10, ok: 20 });
const clean   = pq({ k: 20, free: 10, given: 5, ok: 30 });
const both    = pq({ k: 30, free: 10, given: 5, ok: 20 });
const neither = pq({ k: 20, free: 5, given: 10, ok: 30 });
const text = (props) => renderToStaticMarkup(h(PointBattles, props)).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('computePointBattles', () => {
  const r = computePointBattles([outEarn, outEarn, outEarn, both, clean], [outEarn, clean, clean, neither]);
  const by = Object.fromEntries(r.battles.map((b) => [b.key, b]));
  it('records when each battle is won and lost', () => {
    expect(by.earned).toMatchObject({ won: { w: 4, l: 1 }, lost: { w: 1, l: 3 }, tied: 0 });
    expect(by.earned.swing).toBeCloseTo(0.8 - 0.25);
    expect(by.errors).toMatchObject({ won: { w: 2, l: 2 }, lost: { w: 3, l: 2 } });
  });
  it('splits every match into exactly one of the four combinations', () => {
    expect(r.combos).toEqual({ both: { w: 1, l: 0 }, earnedOnly: { w: 3, l: 1 }, errorsOnly: { w: 1, l: 2 }, neither: { w: 0, l: 1 } });
  });
  it('ties are left out, and too few on one side is not ranked', () => {
    expect(by.aces).toMatchObject({ won: { w: 0, l: 0 }, lost: { w: 0, l: 0 }, tied: 9, swing: null });
    expect(r.battles.at(-1).swing).toBeNull();
    const swings = r.battles.map((b) => b.swing).filter((s) => s != null);
    expect(swings).toEqual([...swings].sort((a, b) => b - a));
    expect(computePointBattles([], [])).toBeNull();
  });
});

describe('PointBattles', () => {
  it('says which matters more, and names what was left out', () => {
    const t = text({ won: [outEarn, outEarn, outEarn], lost: [clean, clean, clean], skipped: 1 });
    expect(t).toContain("You're 3–0 when you only out-earn them, and 0–3 when you only win the error battle. Earning points matters more");
    expect(t).toContain('1 match left out: no opponent stats.');
  });
  it('makes no claim from too few matches', () => {
    const t = text({ won: [outEarn], lost: [clean], skipped: 2, isSet: true });
    expect(t).not.toContain('matters more');
    expect(t).toContain('2 sets left out');
  });
});
