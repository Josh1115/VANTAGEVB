import { describe, it, expect } from 'vitest';
import { seasonRecord, lastN, headToHead, seriesLabel, rotationWatch, topPlayer, barShare, sameOpponent } from '../matchPreview';

const m = (id, date, opp, us, them, extra = {}) => ({
  id, date, opponent_name: opp, our_sets_won: us, opp_sets_won: them, status: 'complete', ...extra,
});

const games = [
  m(1, '2026-09-01', 'Hawks', 3, 1),
  m(2, '2026-09-05', 'Eagles', 0, 3),
  m(3, '2026-09-09', ' hawks ', 1, 3),
  m(4, '2026-09-12', 'Bears', 3, 0, { match_type: 'exhibition' }),
  m(5, '2026-09-15', 'Owls', 3, 2),
  m(6, '2026-09-20', 'Lions', 3, 0),
  m(7, '2026-09-25', 'Hawks', 0, 0, { status: 'scheduled' }),
];

describe('match preview helpers', () => {
  it('season record skips exhibitions and unplayed games', () => {
    expect(seasonRecord(games)).toEqual({ wins: 3, losses: 2, ties: 0 });
  });

  it('last 5 is newest first and only finished games', () => {
    expect(lastN(games, 5).map(g => g.id)).toEqual([6, 5, 4, 3, 2]);
  });

  it('head-to-head matches name ignoring case/spaces, excludes the preview game', () => {
    const h = headToHead(games, games[6]);
    expect(h.games.map(g => g.id)).toEqual([3, 1]);
    expect([h.wins, h.losses]).toEqual([1, 1]);
    expect(seriesLabel(h)).toBe('Series tied 1–1');
  });

  it('matches by opponent id even when the name changed', () => {
    expect(sameOpponent({ opponent_id: 9, opponent_name: 'X' }, { opponent_name: 'Y' }, 9)).toBe(true);
    expect(sameOpponent({ opponent_name: '' }, { opponent_name: '' })).toBe(false);
  });

  it('series labels', () => {
    expect(seriesLabel({ wins: 0, losses: 0 })).toBe('First meeting');
    expect(seriesLabel({ wins: 0, losses: 0, ties: 1 })).toBe('Series tied 0–0–1');
    expect(seriesLabel({ wins: 2, losses: 0 })).toBe('Lead series 2–0');
    expect(seriesLabel({ wins: 0, losses: 1 })).toBe('Trail series 0–1');
  });

  it('rotation watch ignores thin rotations and needs two', () => {
    const rot = { rotations: {
      1: { so_pct: 0.7, so_opp: 20 }, 2: { so_pct: 0.9, so_opp: 3 },
      3: { so_pct: 0.4, so_opp: 15 }, 4: { so_pct: 0.55, so_opp: 12 },
    } };
    const w = rotationWatch(rot);
    expect(w.best.rot).toBe(1);
    expect(w.worst.rot).toBe(3);
    expect(rotationWatch({ rotations: { 1: { so_pct: 0.5, so_opp: 30 } } })).toBeNull();
  });

  it('top player ignores zeros', () => {
    expect(topPlayer({ 4: { k: 0 }, 7: { k: 12 }, 9: { k: 5 } }, ps => ps.k)).toEqual({ id: 7, val: 12 });
    expect(topPlayer({ 4: { k: 0 } }, ps => ps.k)).toBeNull();
  });

  it('bar share handles negatives, missing and lower-is-better', () => {
    expect(barShare(3, 1)).toBe(0.75);
    expect(barShare(null, 1)).toBe(0.5);
    expect(barShare(1, 3, true)).toBe(0.75);
    expect(barShare(0.2, -0.1)).toBeGreaterThan(0.5);
  });
});
