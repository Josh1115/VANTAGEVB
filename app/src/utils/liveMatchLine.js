// What the Home page's "Match In Progress" card says. Read from the sets and
// rallies, because a match's own set count and a set's score are only written
// once they finish.
export function liveMatchLine(sets, cur, rallies = []) {
  const done = sets.filter((s) => s.status === 'complete');
  const won  = (side) => done.filter((s) => s.winner === side).length;
  const line = { sets: `${won('us')}–${won('them')}`, current: `Set ${done.length + 1} 0–0` };
  if (!cur) return line;
  const pts = (side) => rallies.filter((r) => r.point_winner === side).length;
  const redo = isRedoingSet(cur, sets);
  line.current = `${redo ? 'Redoing ' : ''}Set ${cur.set_number} ${pts('us') + (cur.our_fudge ?? 0)}–${pts('them') + (cur.opp_fudge ?? 0)}`;
  return line;
}

// A finished set that was reopened to be entered again: marked when it's reopened,
// or (reopened before the mark existed) a later set is already done.
export const isRedoingSet = (set, sets) => set?.status === 'in_progress'
  && (!!set.revising || sets.some((s) => s.status === 'complete' && s.set_number > set.set_number));

// Set rows with the real score on a set still being played. Its row keeps the
// score it started with until the set ends, so count its points instead.
export function withLiveScores(sets, rallies = []) {
  return sets.map((s) => {
    if (s.status !== 'in_progress') return s;
    const pts = (side) => rallies.filter((r) => r.set_id === s.id && r.point_winner === side).length;
    return { ...s, our_score: pts('us') + (s.our_fudge ?? 0), opp_score: pts('them') + (s.opp_fudge ?? 0) };
  });
}
