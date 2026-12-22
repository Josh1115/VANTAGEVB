// What happens to a match after one of its sets is redone, re-typed or deleted.
import { db } from '../db/schema';
import { FORMAT, MATCH_STATUS, SET_STATUS, SIDE } from '../constants';

// Sets typed in by hand can lack a winner, so fall back to the score.
const setWinner = (s) => s.winner
  ?? (s.our_score > s.opp_score ? SIDE.US : s.opp_score > s.our_score ? SIDE.THEM : null);

// Sets won from finished sets, and whether either team has won the match.
export function matchOutcome(sets, format) {
  const done = sets.filter((s) => s.status === SET_STATUS.COMPLETE);
  const us   = done.filter((s) => setWinner(s) === SIDE.US).length;
  const them = done.filter((s) => setWinner(s) === SIDE.THEM).length;
  const need = format === FORMAT.BEST_OF_5 ? 3 : 2;
  return { us, them, over: us >= need || them >= need };
}

// Nobody has won, nothing is being played, and the match isn't closed: the coach
// has to say whether there's another set or the match ended there.
export function needsNextSetChoice(match, sets) {
  return match?.status === MATCH_STATUS.IN_PROGRESS
    && sets.some((s) => s.status === SET_STATUS.COMPLETE)
    && !sets.some((s) => s.status === SET_STATUS.IN_PROGRESS)
    && !matchOutcome(sets, match.format).over;
}

const scout = (matchId) => { import('./autoScout').then((m) => m.autoScoutMatch(matchId)).catch(() => {}); };

// Recounts the match after a set was redone. Ends it only when a team has won.
// An unfinished set with points in it is never deleted; it stays open to finish.
// Returns { done, nextSetId }.
export async function settleMatch(matchId) {
  const match = await db.matches.get(matchId);
  const sets  = await db.sets.where('match_id').equals(matchId).sortBy('set_number');
  const { us, them, over } = matchOutcome(sets, match?.format);
  let open = sets.filter((s) => s.status === SET_STATUS.IN_PROGRESS);
  if (over && open.length) {
    const kept = [];
    for (const s of open) {
      const played = (await db.rallies.where('set_id').equals(s.id).count())
        + (await db.contacts.where('set_id').equals(s.id).count());
      if (played || s.our_fudge || s.opp_fudge) kept.push(s);
      else await db.sets.delete(s.id);
    }
    open = kept;
  }
  const done = over && !open.length;
  await db.matches.update(matchId, {
    status:       done ? MATCH_STATUS.COMPLETE : MATCH_STATUS.IN_PROGRESS,
    our_sets_won: us,
    opp_sets_won: them,
  });
  if (done) scout(matchId);
  return { done, nextSetId: open[0]?.id ?? null };
}

// "Play the next set": opens it, unless one is already open.
export async function startNextSet(matchId) {
  await db.transaction('rw', db.sets, async () => {
    const sets = await db.sets.where('match_id').equals(matchId).toArray();
    if (sets.some((s) => s.status === SET_STATUS.IN_PROGRESS)) return;
    await db.sets.add({
      match_id:   matchId,
      set_number: Math.max(0, ...sets.map((s) => s.set_number)) + 1,
      status:     SET_STATUS.IN_PROGRESS,
      our_score:  0,
      opp_score:  0,
    });
  });
}

// "Match is over": closes it at the current set count, even a tie.
export async function closeMatch(matchId) {
  const sets = await db.sets.where('match_id').equals(matchId).toArray();
  const { us, them } = matchOutcome(sets);
  await db.matches.update(matchId, { status: MATCH_STATUS.COMPLETE, our_sets_won: us, opp_sets_won: them });
  scout(matchId);
}
