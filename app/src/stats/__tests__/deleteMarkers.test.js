// Which rows a delete on one device removes on another, and which it must never touch.
import { describe, it, expect, vi } from 'vitest';
vi.mock('../../db/schema', () => ({ db: {} }));
const { findDeleted, withoutDeleted, deletedTheirTeams } = await import('../deleteMarkers');

const OLD = '2026-10-01T00:00:00.000Z', DEL = '2026-10-05T00:00:00.000Z', NEW = '2026-10-09T00:00:00.000Z';
const mark = (key) => ({ type: 'row-uid', key, deleted_at: DEL });
const base = () => ({
  organizations: [{ id: 1, uid: 'o1', updated_at: OLD }],
  teams: [{ id: 1, uid: 't1', org_id: 1, name: 'Varsity', updated_at: OLD }, { id: 2, uid: 't2', org_id: 1, name: 'Varsity', updated_at: OLD }],
  seasons: [{ id: 1, uid: 's1', team_id: 1, updated_at: OLD }, { id: 2, uid: 's2', team_id: 2, updated_at: OLD }],
  players: [{ id: 1, uid: 'p1', team_id: 1, updated_at: OLD }, { id: 2, uid: 'p2', team_id: 2, updated_at: OLD }],
  matches: [{ id: 1, season_id: 1, opponent_id: 1, updated_at: OLD, status: 'in_progress' }, { id: 2, season_id: 2, opponent_id: 1, updated_at: OLD }],
  contacts: [{ id: 1, match_id: 1, timestamp: Date.parse(OLD) }],
  opponents: [{ id: 1, uid: 'x1', name: 'Lincoln', updated_at: OLD }],
  opp_tendencies: [{ id: 1, opp_id: 1, type: 'serve', value: 'Short', created_at: OLD }, { id: 2, opp_id: 1, type: 'serve', value: 'Deep', created_at: OLD }],
  historical_records: [{ id: 1, uid: 'h1', team_id: 1, updated_at: OLD }, { id: 2, uid: 'h2', team_id: 2, updated_at: OLD }],
  accolade_types: [{ id: 1, uid: 'a1', team_id: 2, updated_at: OLD }],
  accolade_winners: [{ id: 1, uid: 'w1', type_id: 1, team_id: 2, updated_at: OLD }],
});
const ids = (data, ...keys) => Object.fromEntries(Object.entries(findDeleted(data, keys.map(mark))).filter(([, s]) => s.size).map(([t, s]) => [t, [...s]]));

describe('findDeleted', () => {
  it('no markers removes nothing', () => expect(ids(base())).toEqual({}));

  it('removes just the marked row', () => {
    expect(ids(base(), 'historical_records:h1')).toEqual({ historical_records: [1] });
  });

  it('keeps a row that was changed after the delete', () => {
    const d = base(); d.historical_records[0].updated_at = NEW;
    expect(ids(d, 'historical_records:h1')).toEqual({});
  });

  it('a deleted team takes its own things only, never a same-named team', () => {
    expect(ids(base(), 'teams:t1')).toEqual({ teams: [1], seasons: [1], matches: [1], players: [1], historical_records: [1] });
  });

  it.each([
    ['team edited', (d) => { d.teams[0].updated_at = NEW; }],
    ['player added', (d) => { d.players.push({ id: 9, team_id: 1, updated_at: NEW }); }],
    ['game added', (d) => { d.matches.push({ id: 9, season_id: 1, updated_at: NEW }); }],
    ['stats tapped', (d) => { d.contacts.push({ id: 9, match_id: 1, timestamp: Date.parse(NEW) }); }],
    ['record added', (d) => { d.historical_records.push({ id: 9, team_id: 1, updated_at: NEW }); }],
  ])('keeps the whole team when used after the delete: %s', (_, change) => {
    const d = base(); change(d);
    expect(ids(d, 'teams:t1')).toEqual({});
  });

  it('a school goes only when all its teams do', () => {
    expect(ids(base(), 'organizations:o1', 'teams:t1').organizations).toBeUndefined();
    expect(ids(base(), 'organizations:o1', 'teams:t1', 'teams:t2').organizations).toEqual([1]);
  });

  it('a deleted opponent takes its notes but not the games', () => {
    expect(ids(base(), 'opponents:x1')).toEqual({ opponents: [1], opp_tendencies: [1, 2] });
    const d = base(); d.matches[1].updated_at = NEW;
    expect(ids(d, 'opponents:x1')).toEqual({});
  });

  it('a deleted award takes its winners, unless one was added since', () => {
    expect(ids(base(), 'accolade_types:a1')).toEqual({ accolade_types: [1], accolade_winners: [1] });
    const d = base(); d.accolade_winners.push({ id: 9, type_id: 1, team_id: 2, updated_at: NEW });
    expect(ids(d, 'accolade_types:a1')).toEqual({});
  });

  it('a deleted scouting note is matched by what it says', () => {
    const note = { type: 'note', key: JSON.stringify(['lincoln', 'serve', 'Short', OLD]), deleted_at: DEL };
    expect([...findDeleted(base(), [note]).opp_tendencies]).toEqual([1]);
  });

  it('ignores the older name-based markers', () => {
    expect(withoutDeleted(base(), [{ type: 'team', key: 'x|varsity', deleted_at: DEL }])).toEqual(base());
    expect(deletedTheirTeams([{ type: 'team', key: 'x' }])).toBe(false);
    expect(deletedTheirTeams([mark('teams:t1')])).toBe(true);
  });
});
