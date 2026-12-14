import { useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { useAuth } from '../contexts/AuthContext';
import { useUiStore } from '../store/uiStore';
import { usePlan } from './usePlan';
import { PASSES_ENABLED } from '../constants';
import { MATCHES_LOCKED_MESSAGE } from '../utils/planLimits';
import { PASS_NEEDED_MESSAGE, teamAccess, teamForPass } from '../utils/seasonPasses';

// Deleted teams and schools on this device, for passTeamDeleted (lowercased keys).
export async function deletedTeamKeys() {
  const rows = await db.tombstones.where('type').anyOf(['team', 'organization']).toArray();
  const out = { team: new Set(), organization: new Set() };
  for (const r of rows) out[r.type].add(String(r.key ?? '').toLowerCase());
  return out;
}

// Every team with its school/club name, which a pass needs to recognise a team.
export async function teamsWithOrg() {
  const [teams, orgs] = await Promise.all([db.teams.toArray(), db.organizations.toArray()]);
  const names = new Map(orgs.map((o) => [o.id, o.name]));
  return teams.map((t) => ({ ...t, orgName: names.get(t.org_id) ?? '' }));
}

// Which passes belong to these teams. Look this up before removing them, free after.
export async function passIdsForTeams(passes, teamIds) {
  if (!passes?.length || !teamIds.length) return [];
  const all = await teamsWithOrg();
  return passes.filter((p) => teamIds.includes(teamForPass(p, all)?.id)).map((p) => p.id);
}

export function usePassTeams() {
  return useLiveQuery(() => (PASSES_ENABLED ? teamsWithOrg() : []), []);
}

// The one check every "add or start a match" screen uses.
//   locked / message: for a banner, from what this device already knows
//   check():          run before saving → { ok, message, plan, matchLimit, passId }
// While passes are off this is exactly the old account-wide plan check.
export function useMatchAccess(teamId) {
  const { profile, passes, refreshAccess } = useAuth();
  const { plan, matchLimit, matchesLocked } = usePlan();
  const openPassAttach = useUiStore((s) => s.openPassAttach);
  const teams = usePassTeams();
  const deleted = useLiveQuery(() => (PASSES_ENABLED ? deletedTeamKeys() : null), []);
  const team = teams?.find((t) => t.id === teamId);
  const now = PASSES_ENABLED && team ? teamAccess({ profile, passes, teams, team, deleted }) : null;

  const check = useCallback(async () => {
    if (!PASSES_ENABLED) return { ok: !matchesLocked, message: matchesLocked ? MATCHES_LOCKED_MESSAGE : '', plan, matchLimit, passId: null };
    const [list, gone] = await Promise.all([teamsWithOrg(), deletedTeamKeys()]);
    const own = list.find((t) => t.id === teamId);
    const result = (a, ok = true, message = '') => ({ ok, message, plan: a.plan, matchLimit: a.matchLimit, passId: a.pass?.id ?? null });
    const known = teamAccess({ profile, passes, teams: list, team: own, deleted: gone });
    // Clearly covered: no waiting on the network.
    if (known.status === 'ok' && ['master', 'package', 'pass'].includes(known.source)) return result(known);
    // Not clearly covered: ask the server, in case they just paid on another device.
    const fresh = await refreshAccess();
    if (!fresh) return result({ ...known, pass: null }); // can't check: never stop a match for that
    const access = teamAccess({ ...fresh, teams: list, team: own, deleted: gone });
    if (access.status === 'attach') {
      openPassAttach(teamId);
      return result(access, false, 'Choose the team for your Season Pass, then try again.');
    }
    if (access.status === 'locked') return result({ ...access, pass: null }, false, PASS_NEEDED_MESSAGE);
    return result(access);
  }, [profile, passes, refreshAccess, plan, matchLimit, matchesLocked, openPassAttach, teamId]);

  return {
    locked: PASSES_ENABLED ? now?.status === 'locked' : matchesLocked,
    message: PASSES_ENABLED ? PASS_NEEDED_MESSAGE : MATCHES_LOCKED_MESSAGE,
    plan: now?.plan ?? plan,
    matchLimit: now?.matchLimit ?? matchLimit,
    check,
  };
}
