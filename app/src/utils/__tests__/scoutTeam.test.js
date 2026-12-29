import { describe, it, expect, afterEach, vi } from 'vitest';
import { getScoutTeamId, setScoutTeamId } from '../scoutTeam';

describe('Scouting team filter', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('follows the dashboard team, never changes it, and resets when that team changes', () => {
    const store = { vbstat_default_team_id: '3' };
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: (k) => store[k] ?? null, setItem, removeItem: setItem });
    expect(getScoutTeamId()).toBe(3);
    setScoutTeamId(5);
    expect(getScoutTeamId()).toBe(5);
    setScoutTeamId(null); // All Teams
    expect(getScoutTeamId()).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    store.vbstat_default_team_id = '1';
    expect(getScoutTeamId()).toBe(1);
  });
});
