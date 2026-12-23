// The W / L / T badge for a finished match. A match closed level (1–1) is a tie,
// not a loss.
const BADGES = {
  W: 'bg-emerald-900/60 text-emerald-400',
  L: 'bg-red-900/60 text-red-400',
  T: 'bg-slate-700 text-slate-300',
};

export function matchResult(match) {
  const us = match?.our_sets_won ?? 0, them = match?.opp_sets_won ?? 0;
  const label = us > them ? 'W' : us < them ? 'L' : 'T';
  return { label, badge: BADGES[label] };
}

export const isLoss = (m) => matchResult(m).label === 'L';
