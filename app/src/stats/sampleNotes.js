// Small honesty helpers: what a number should be compared to, and how much data is behind it.

// Typical high-school-and-up rally split, same as the Rotations guide. An even matchup
// must add up to 100: every rally the receiver doesn't win, the server does.
export const SIDEOUT_NEUTRAL = 60;
export const BREAK_NEUTRAL = 100 - SIDEOUT_NEUTRAL;

export const MIN_ATTACKS = 20;       // fewer swings than this gets a "small sample" tag
export const MIN_WINS_AND_LOSSES = 10; // same bar as "High confidence" on Win Factors

export const smallAttackSample = (ta) => ta > 0 && ta < MIN_ATTACKS;

// Win % after timeouts (whole numbers) against our normal rally win %.
export function timeoutVsNormal(pct, basePct) {
  if (pct == null || basePct == null) return null;
  const diff = pct - basePct;
  return {
    tone: diff >= 5 ? 'good' : diff <= -5 ? 'bad' : 'same',
    text: diff === 0 ? 'Same as normal' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)} vs normal`,
  };
}

export function winLossSampleNote(wins, losses, isSet = false) {
  const n = Math.min(wins, losses);
  if (n >= MIN_WINS_AND_LOSSES) return null;
  const word = losses <= wins ? (isSet ? 'set lost' : 'loss') : (isSet ? 'set won' : 'win');
  const many = { 'set lost': 'sets lost', loss: 'losses', 'set won': 'sets won', win: 'wins' }[word];
  return `Small sample: only ${n} ${n === 1 ? word : many}`;
}

// "Showing 55 of 1,796 serves", or null when every serve is on the chart.
export function serveCoverage(plotted, total) {
  if (!(total > plotted)) return null;
  return `Showing ${plotted.toLocaleString('en-US')} of ${Math.round(total).toLocaleString('en-US')} serves. Only serves with a saved landing spot appear.`;
}
