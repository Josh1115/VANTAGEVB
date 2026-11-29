import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { PlayerHero } from '../PlayerHero';
import { PlayerOverview } from '../PlayerOverview';

const clean = (s) => s.replace(/<!-- -->/g, '');

describe('PlayerHero renders', () => {
  it('name, info line, key stats + ranks, commit', () => {
    const html = clean(renderToString(h(PlayerHero, {
      player: { name: 'Jane Q Smith', jersey_number: 12, position: 'OH', year: 'Jr.' },
      teamName: 'Varsity', seasonLabel: '2026', commit: { college: 'Ohio State', logo_data: 'data:image/png;base64,AA' },
      keyStats: [{ label: 'KILLS/SET', value: '3.4', rank: 1 }, { label: 'HIT %', value: '+0.285', rank: 2 }, { label: 'ACES/SET', value: '0.6', rank: null }, { label: 'DIGS/SET', value: '2.9', rank: 4 }],
    })));
    for (const s of ['Jane Q', 'Smith', '#12 · OH · Jr. · Varsity', '2026 season', 'KILLS/SET', '1st on team', '2nd on team', '4th on team', 'Ohio State', 'JQ']) expect(html).toContain(s);
  });
  it('avatar: camera badge + initials with no photo, photo when saved', () => {
    const none = clean(renderToString(h(PlayerHero, { player: { name: 'Jane Smith' } })));
    expect(none).toContain('aria-label="Add profile photo"');
    expect(none).toContain('JS');
    const pic = clean(renderToString(h(PlayerHero, { player: { name: 'Jane Smith', photo_data: 'data:image/jpeg;base64,AAA' } })));
    expect(pic).toContain('aria-label="Change profile photo"');
    expect(pic).toContain('src="data:image/jpeg;base64,AAA"');
  });
  it('faded school name sits before the jersey number', () => {
    const html = clean(renderToString(h(PlayerHero, { player: { name: 'Jane Smith', jersey_number: 7 }, schoolName: 'Lincoln High' })));
    expect(html).toContain('>LINCOLN<');
    expect(html).toContain('>HIGH<');
    expect(html).toMatch(/>#<\/span><span>7</);                            // small # right before the big number
    expect(html.indexOf('>LINCOLN<')).toBeLessThan(html.indexOf('>#</span><span>7')); // school comes first
    expect(clean(renderToString(h(PlayerHero, { player: { name: 'Jane Smith' } })))).not.toContain('aria-hidden="true" class="pointer-events-none select-none absolute inset-y-0');
  });
  it('one-word name, no number, no stats', () => {
    const html = clean(renderToString(h(PlayerHero, { player: { name: 'Pele' } })));
    expect(html).toContain('Pele');
    expect(html).not.toContain('on team');
  });
});

describe('PlayerOverview renders', () => {
  it('recent games, career table, season highs, achievements', () => {
    const html = clean(renderToString(h(PlayerOverview, {
      games: [{ _key: 1, date: '11/2', opp: 'Lincoln', result: 'W', score: '3-1', k: 12, hit_pct: 0.31, ace: 2, dig: 8, ast: 1 }],
      career: {
        rows: [{ label: '2025', sp: 40, k: 100, kps: 2.5, hit_pct: 0.2, ace: 10, dig: 80, ast: 3, blk: 4.5 }, { label: '2026', sp: 50, k: 200, kps: 4, hit_pct: 0.3, ace: 15, dig: 90, ast: 5, blk: 6 }],
        career: { label: 'Career', sp: 90, k: 300, kps: 3.3333, hit_pct: 0.25, ace: 25, dig: 170, ast: 8, blk: 10.5 },
      },
      highs: [{ key: 'k', label: 'Kills', value: 21, opp: 'Lincoln', date: '10/3', matchId: 5 }, { key: 'hit_pct', label: 'Hitting %', hit: true, value: 0.45, opp: 'Elk', date: '9/9', matchId: 6 }],
      feed: [{ icon: '🏅', text: 'Reached 250 career kills', opp: 'Lincoln', when: '2026-10-03', matchId: 5 }, { icon: '🏆', text: 'Team MVP (2025)', yearOnly: true }],
    })));
    for (const s of ['Recent Matches', 'Lincoln', '3-1', '+0.310', 'Career Stats', '2025', 'Career', '300', '3.3', '10.5', 'Season Highs', '21', '+0.450', 'vs Elk · 9/9', 'Achievements', 'Reached 250 career kills', 'vs Lincoln · 10/3/26', 'Team award']) expect(html).toContain(s);
  });
  it('one season = no career total row; empty overview still renders', () => {
    const one = clean(renderToString(h(PlayerOverview, { games: [], career: { rows: [{ label: '2026', sp: 1, k: 1 }], career: { label: 'Career', sp: 1, k: 1 } } })));
    expect(one).toContain('No matches played yet');
    expect(one).not.toContain('>Career<');
    expect(clean(renderToString(h(PlayerOverview, {})))).toContain('Recent Matches');
  });
});

describe('PlayerSplits renders', () => {
  it('groups + rotation totals only', async () => {
    const { PlayerSplits } = await import('../PlayerSplits');
    const html = clean(renderToString(h(PlayerSplits, { splits: [
      { group: 'Season', label: 'Season', mp: 10, perSet: true, row: { sp: 30, k: 90, kps: 3, hit_pct: 0.25, ace: 5, dig: 40, ast: 2, blk: 3 } },
      { group: 'Location', label: 'Home', mp: 5, perSet: true, row: { sp: 15, k: 50, kps: 3.33, hit_pct: 0.3 } },
      { group: 'Rotation', label: 'Rotation 1', mp: null, perSet: false, row: { sp: 9, k: 12, kps: 1.3, hit_pct: 0.1 } },
    ] })));
    for (const s of ['Overall', 'Home / Away', 'By Rotation', 'Rotation 1', '+0.250', 'per-set numbers']) expect(html).toContain(s);
    expect(clean(renderToString(h(PlayerSplits, { splits: [] })))).toContain('No stats to split yet');
  });
});
