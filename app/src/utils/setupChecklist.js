// Getting Started checklist for a RETURNING season (team already had one):
// which of its three steps are done.
//  roster   — a player is on the active roster who wasn't part of the Start
//             Season roll-over (i.e. the coach added someone new). Seasons made
//             without the wizard have no roll-over record: any active player counts.
//  schedule — the new season has at least one match on it.
//  match    — a match in the new season has been started or finished.
export function returningProgress(season, teamPlayers = [], seasonMatches = []) {
  const rolled = season?.new_season_changes?.players;
  const active = teamPlayers.filter((p) => p.is_active !== false && !p.removed);
  let roster;
  if (Array.isArray(rolled)) {
    const ids  = new Set(rolled.map((r) => r.id));
    const uids = new Set(rolled.map((r) => r.uid).filter(Boolean));
    roster = active.some((p) => !ids.has(p.id) && !(p.uid && uids.has(p.uid)));
  } else {
    roster = active.length > 0;
  }
  return {
    roster,
    schedule: seasonMatches.length > 0,
    match:    seasonMatches.some((m) => m.status === 'in_progress' || m.status === 'complete'),
  };
}
