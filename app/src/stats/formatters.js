// Null-safe wrapper — returns '—' when val is null/undefined/NaN
export const fmt = (val, fn) => (val == null || (typeof val === 'number' && isNaN(val))) ? '—' : fn(val);

// .312 / -.045 / 1.000  (hitting%)
export const fmtHitting = (val) =>
  fmt(val, v => v.toFixed(3).replace(/^(-?)0\./, '$1.').replace(/^-\.000$/, '.000'));

// 2.34  (pass avg)
export const fmtPassRating = (val) => fmt(val, v => v.toFixed(2));

// 18.3%  (ace%, SO%, BP%, etc.)
export const fmtPct = (val) => fmt(val, v => (v * 100).toFixed(1) + '%');

// Live match win probability — shows <1% / >99% instead of 0% / 100% while play
// is ongoing; exact 0% and 100% are reserved for concluded sets/matches.
export function fmtWinProb(prob) {
  if (prob === 0) return '0%';
  if (prob === 1) return '100%';
  const pct = Math.round(prob * 100);
  if (pct === 0)   return '<1%';
  if (pct === 100) return '>99%';
  return `${pct}%`;
}

// 45.6%  (manually entered percentage — stored as the percentage value directly)
export const fmtRawPct = (val) => fmt(val, v => v.toFixed(1) + '%');

// Integer counts  (kills, aces, digs, etc.)
export const fmtCount  = (val) => fmt(val, v => String(Math.round(v)));

// Block totals — shows halves (7.5). Pass the stat row to keep rows made only of
// stats from before the half-block change rounded, as they always were.
export const fmtBlocks = (val, row) => fmt(val, v =>
  Number.isInteger(v) || (row && !row.blk_new) ? String(Math.round(v)) : v.toFixed(1));

// Fractional per-set rates  (KPS, BPS, DiPS, APS, etc.)
export const fmtRate = (val) => fmt(val, v => v.toFixed(2));

// +3.24 / -1.45  (Volleyball Efficiency Rating)
export const fmtVER = (val) => fmt(val, v => (v >= 0 ? '+' : '') + v.toFixed(2));

// Date formatters
const DATE_FMT_FULL  = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const DATE_FMT_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

// "Jan 5, 2026"
export const fmtDate = (iso) => iso ? DATE_FMT_FULL.format(new Date(iso)) : '—';

// "Jan 5" (no year)
export const fmtDateShort = (iso) => iso ? DATE_FMT_SHORT.format(new Date(iso)) : '—';

// Player name display — format is one of:
//   'initial_last' (default) → "J. Smith"
//   'first_last'             → "John Smith"
//   'last'                   → "Smith"
//   'first'                  → "John"
//   'nickname'               → nickname if set, else first name
export function fmtPlayerName(name, nickname, format) {
  if (!name) return '';
  const parts = name.trim().split(/\s+/);
  const first = parts[0];
  const last  = parts[parts.length - 1];
  switch (format) {
    case 'first_last': return name.trim();
    case 'last':       return last;
    case 'first':      return first;
    case 'nickname':   return nickname || first;
    case 'initial_last':
    default:
      return parts.length === 1 ? first : `${first[0]}. ${last}`;
  }
}

// Pass average rating (null when no passes)
export function calcAPR(passes) {
  if (!passes.length) return null;
  return passes.reduce((s, v) => s + v, 0) / passes.length;
}
