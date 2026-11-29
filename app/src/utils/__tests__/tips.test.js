import { describe, it, expect, beforeEach } from 'vitest';
import { tipText, tipTarget, pageKeyForPath, defaultTipsEnabled, getTipsEnabled, setTipsEnabled, getSeenPages, markPageSeen, resetSeenTips, PAGE_TIPS, NEW_ACCOUNT_DAYS } from '../tips';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const DAY = 86400000;

describe('pageKeyForPath', () => {
  it.each([
    ['/', 'dashboard'], ['/teams/3', 'team'], ['/teams/3/players/9', 'player'], ['/seasons/4', 'season'],
    ['/matches/7/set-lineup', 'lineup'], ['/matches/7/live', 'live'], ['/matches/7/summary', 'summary'],
    ['/opponents', 'opponents'], ['/opponents/2', 'opponents'], ['/records', 'records'], ['/history', 'history'],
    ['/reports', 'reports'], ['/settings', 'settings'], ['/settings/', 'settings'],
  ])('%s → %s', (p, k) => expect(pageKeyForPath(p)).toBe(k));
  it.each(['/teams', '/teams/3/optimizer', '/seasons/4/team', '/help/roster', '/tools', '/privacy'])('%s → none', (p) => expect(pageKeyForPath(p)).toBe(null));
  it('every page key has tips and a valid guide link', () => {
    for (const [k, v] of Object.entries(PAGE_TIPS)) {
      expect(v.tips.length, k).toBeGreaterThan(0);
      for (const tip of v.tips) expect(tipText(tip), k).toMatch(/\S/);
      if (v.guide) expect(v.guide).toMatch(/^\/help\//);
    }
  });
});

describe('who starts with tips on', () => {
  const now = Date.UTC(2026, 10, 29);
  it('new account (10 days) = on', () => expect(defaultTipsEnabled(new Date(now - 10 * DAY).toISOString(), now)).toBe(true));
  it(`old account (${NEW_ACCOUNT_DAYS + 1} days) = off`, () => expect(defaultTipsEnabled(new Date(now - (NEW_ACCOUNT_DAYS + 1) * DAY).toISOString(), now)).toBe(false));
  it('unknown sign-up date = off', () => expect(defaultTipsEnabled(null, now)).toBe(false));
});

describe('on/off + seen pages', () => {
  let s; beforeEach(() => { s = mem(); });
  it('saved choice wins over the default', () => {
    setTipsEnabled(false, s);
    expect(getTipsEnabled(new Date().toISOString(), s)).toBe(false);
    setTipsEnabled(true, s);
    expect(getTipsEnabled('2020-01-01', s)).toBe(true);
  });
  it('default is saved the first time', () => {
    expect(getTipsEnabled(new Date().toISOString(), s)).toBe(true);
    expect(getTipsEnabled('2020-01-01', s)).toBe(true); // stays on, not re-decided
  });
  it('marks pages seen and resets', () => {
    markPageSeen('records', s); markPageSeen('live', s);
    expect([...getSeenPages(s)].sort()).toEqual(['live', 'records']);
    resetSeenTips(s);
    expect(getSeenPages(s).size).toBe(0);
  });
});

describe('Show me targets', () => {
  it('string tips have none; object tips return their spot', () => {
    expect(tipTarget('hi')).toBe(null);
    expect(tipTarget({ text: 'x', show: 'live-undo' })).toBe('live-undo');
    expect(tipText({ text: 'x', show: 'a' })).toBe('x');
  });
  it('16 tips point at a spot, settings ones also tap the tab', () => {
    const all = Object.values(PAGE_TIPS).flatMap((p) => p.tips).filter((t) => tipTarget(t));
    expect(all).toHaveLength(16);
    expect(all.filter((t) => t.click).map((t) => t.show).sort()).toEqual(['settings-tab-data', 'settings-tab-help', 'settings-tab-live-match', 'settings-tab-personalization']);
  });
});
