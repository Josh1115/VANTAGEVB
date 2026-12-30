// The W / L / T badge for a finished match. A match closed level (1–1) is a tie,
// not a loss.
const BADGES = {
  W: 'bg-emerald-900/60 text-emerald-400',
  L: 'bg-red-900/60 text-red-400',
  T: 'bg-slate-700 text-slate-300',
};

// Same idea for calendar dots and the colored edge on match cards.
export const RESULT_DOT  = { W: 'bg-emerald-500', L: 'bg-red-500', T: 'bg-slate-400' };
export const RESULT_EDGE = { W: 'border-emerald-600', L: 'border-red-700', T: 'border-slate-500' };

export function matchResult(match) {
  const us = match?.our_sets_won ?? 0, them = match?.opp_sets_won ?? 0;
  const label = us > them ? 'W' : us < them ? 'L' : 'T';
  return { label, badge: BADGES[label] };
}

export const isLoss = (m) => matchResult(m).label === 'L';

// Wins, losses and ties for a list of finished matches.
export function countRecord(matches) {
  const out = { wins: 0, losses: 0, ties: 0 };
  for (const m of matches ?? []) out[{ W: 'wins', L: 'losses', T: 'ties' }[matchResult(m).label]]++;
  return out;
}

// Win rate 0–1, a tie counting as half a win. null before any match.
export function winRate({ wins, losses, ties }) {
  const total = (wins ?? 0) + (losses ?? 0) + (ties ?? 0);
  return total > 0 ? ((wins ?? 0) + (ties ?? 0) / 2) / total : null;
}

// "10–5", or "10–5–1" when there is a tie.
export const fmtRecord = (wins, losses, ties = 0) => `${wins}–${losses}${ties > 0 ? `–${ties}` : ''}`;
