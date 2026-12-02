import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { readTrialCreated } from '../utils/trialMatchCount';
import { TRIAL_MATCH_LIMIT } from '../constants';

// What a trial coach has built so far — shown on the dashboard trial card and
// the upgrade pop-up so they see what they keep by upgrading.
// Returns undefined while loading, null when `enabled` is false.
export function useTrialStats(enabled) {
  return useLiveQuery(async () => {
    if (!enabled) return null;
    const [matches, players, stats, shots] = await Promise.all([
      db.matches.count(),
      db.players.filter((p) => !p.removed).count(),
      db.contacts.count(),
      db.contacts.filter((c) => c.court_x != null).count(),
    ]);
    const used = Math.min(TRIAL_MATCH_LIMIT, Math.max(readTrialCreated(), matches));
    return { used, limit: TRIAL_MATCH_LIMIT, matches, players, stats, shots };
  }, [enabled]);
}

const n = (v) => v.toLocaleString();
const plural = (v, word) => `${n(v)} ${word}${v === 1 ? '' : 's'}`;

// "3 matches, 1,240 stats and 12 player profiles" — skips zero items.
export function trialStatsSentence(s) {
  if (!s) return '';
  const parts = [
    s.matches > 0 && plural(s.matches, 'match').replace('matchs', 'matches'),
    s.stats > 0 && plural(s.stats, 'stat'),
    s.players > 0 && plural(s.players, 'player profile'),
    s.shots > 0 && plural(s.shots, 'charted shot'),
  ].filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
