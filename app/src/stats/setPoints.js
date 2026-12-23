// Points each team really has, from the scoreboard (not from tagged plays).
// A finished set has its final score. A set still being played has 0 saved on it
// until it ends, so its score is its points so far plus any score fixes.
export function setPoints(set, rallies) {
  if (set.status === 'complete') return { us: set.our_score ?? 0, them: set.opp_score ?? 0 };
  const mine = (rallies ?? []).filter((r) => r.set_id === set.id);
  return {
    us:   mine.filter((r) => r.point_winner === 'us').length   + (set.our_fudge ?? 0),
    them: mine.filter((r) => r.point_winner === 'them').length + (set.opp_fudge ?? 0),
  };
}

// Every set added up. `live` = { setId, us, them }: the on-screen score for the
// set being played, used in place of what's saved for it.
export function totalPoints(sets, rallies, live = null) {
  const bySet = new Map();
  for (const r of rallies ?? []) {
    if (!bySet.has(r.set_id)) bySet.set(r.set_id, []);
    bySet.get(r.set_id).push(r);
  }
  return (sets ?? []).reduce((sum, s) => {
    const p = live && s.id === live.setId ? live : setPoints(s, bySet.get(s.id));
    return { us: sum.us + p.us, them: sum.them + p.them };
  }, { us: 0, them: 0 });
}
