import { db } from './schema';
import { FORMAT, MATCH_STATUS, SET_STATUS } from '../constants';
import { matchOutcome } from '../stats/matchSettle';

// Runs on every start: looks at each finished match and corrects its set numbers
// and sets-won count when they are clearly wrong. A match that is right is never
// written to, and a fix never changes who won.
//
// Where the mistakes come from: until 2026-07-02 a mid-match reload forgot which
// set it was on (two "Set 1"s, or 1–0 saved for a 2–0 win), and ending a match
// twice counted the last set twice (3–0 in a best of 3).

// Sets must be numbered 1, 2, 3… With repeats the numbers can't be trusted, so go by
// the order the sets were created (ids; play times would move a redone set last).
export function planSetNumbers(sets) {
  const repeats = new Set(sets.map((s) => s.set_number)).size < sets.length;
  const inOrder = [...sets].sort((a, b) => (repeats ? a.id - b.id : (a.set_number ?? 0) - (b.set_number ?? 0)));
  return inOrder.map((s, i) => ({ id: s.id, from: s.set_number, set_number: i + 1 })).filter((f) => f.from !== f.set_number)
    .map(({ id, set_number }) => ({ id, set_number }));
}

// A coach can type the sets-won count by hand (say, only one set was tracked), so a
// count that merely differs is left alone. It's only wrong for certain when the tracked
// sets decide the match and the saved count is one no finished match can have:
// more wins than the format allows, or too few to have won.
export function planSetCount(match, sets) {
  if (match.format !== FORMAT.BEST_OF_3 && match.format !== FORMAT.BEST_OF_5) return null;
  const need = match.format === FORMAT.BEST_OF_5 ? 3 : 2;
  const us = match.our_sets_won ?? 0, them = match.opp_sets_won ?? 0;
  const real = matchOutcome(sets, match.format);
  const saved = Math.max(us, them);
  if (saved === need || Math.max(real.us, real.them) !== need) return null;
  if (Math.sign(us - them) !== Math.sign(real.us - real.them)) return null;
  return { our_sets_won: real.us, opp_sets_won: real.them };
}

export function planReview(match, sets) {
  if (match?.status !== MATCH_STATUS.COMPLETE || !sets.length
    || sets.some((s) => s.status !== SET_STATUS.COMPLETE)) return null;
  const numbers = planSetNumbers(sets);
  const count   = planSetCount(match, sets);
  return numbers.length || count ? { numbers, count } : null;
}

// Returns how many matches were corrected.
export async function reviewSets() {
  let fixed = 0;
  try {
    const [matches, allSets] = await Promise.all([db.matches.toArray(), db.sets.toArray()]);
    const byMatch = new Map();
    for (const s of allSets) {
      if (!byMatch.has(s.match_id)) byMatch.set(s.match_id, []);
      byMatch.get(s.match_id).push(s);
    }
    for (const { id } of matches.filter((m) => planReview(m, byMatch.get(m.id) ?? []))) {
      await db.transaction('rw', db.matches, db.sets, async () => {
        // Read again inside the transaction, in case it changed meanwhile.
        const match = await db.matches.get(id);
        const plan  = planReview(match, await db.sets.where('match_id').equals(id).toArray());
        if (!plan) return;
        for (const f of plan.numbers) await db.sets.update(f.id, { set_number: f.set_number });
        if (plan.count) {
          await db.matches.update(id, plan.count);
          // A cleanup, not an edit by the coach: put the last-edited time back. It has to
          // be its own write, because the hook in schema.js stamps the one above.
          if (match.updated_at) await db.matches.update(id, { updated_at: match.updated_at });
        }
        fixed++;
      });
    }
  } catch (err) {
    console.warn('[VBStat] set review skipped:', err);
  }
  return fixed;
}
