// Point Battles: our record when we win or lose each match-up of point types.
// Built from the four point groups in computePointQuality.

const blocks = (pq) => pq.earned.sblk + pq.earned.hblk;

// us / them read one match's (or set's) point groups. vsOppo = measured against
// everything the opponent earned; the rest are like for like.
export const BATTLES = [
  { key: 'earned',  label: 'Earned vs Oppo Earned',         vsOppo: true, us: (p) => p.earned.total,                 them: (p) => p.opp.total },
  { key: 'net',     label: 'Earned minus Given vs Oppo Earned', vsOppo: true, us: (p) => p.earned.total - p.given.total, them: (p) => p.opp.total },
  { key: 'k_all',   label: 'Kills alone vs Oppo Earned',    vsOppo: true, us: (p) => p.earned.k,                     them: (p) => p.opp.total },
  { key: 'ab_free', label: 'Aces + Blocks + Free vs Oppo Earned', vsOppo: true, us: (p) => p.earned.ace + blocks(p) + p.free.total, them: (p) => p.opp.total },
  { key: 'kills',   label: 'Kills vs Oppo Kills',           us: (p) => p.earned.k,   them: (p) => p.opp.k },
  { key: 'aces',    label: 'Aces vs Oppo Aces',             us: (p) => p.earned.ace, them: (p) => p.opp.ace },
  { key: 'blocks',  label: 'Blocks vs Oppo Blocks',         us: blocks,              them: (p) => p.opp.blk },
  { key: 'errors',  label: 'Free vs Given (error battle)',  us: (p) => p.free.total, them: (p) => p.given.total },
];

export const MIN_SAMPLE = 3; // fewer than this on either side is too little to rank

const empty  = () => ({ w: 0, l: 0 });
const count  = (r) => r.w + r.l;
export const winPct = (r) => (count(r) ? r.w / count(r) : null);

// won / lost: arrays of computePointQuality results, one per match (or set) won or lost.
// Returns null with nothing to compare, else
//   battles: [{ key, label, vsOppo, won: {w,l}, lost: {w,l}, tied, swing }] biggest swing first;
//            swing = win% when we win the battle minus win% when we lose it, null if too few
//   combos:  record by "out-earned them" and "won the error battle"
export function computePointBattles(won = [], lost = []) {
  const units = [...won.map((pq) => ({ pq, res: 'w' })), ...lost.map((pq) => ({ pq, res: 'l' }))];
  if (!units.length) return null;

  const battles = BATTLES.map(({ us, them, ...b }) => {
    const out = { ...b, won: empty(), lost: empty(), tied: 0 };
    for (const { pq, res } of units) {
      const d = us(pq) - them(pq);
      if (d === 0) out.tied++;
      else out[d > 0 ? 'won' : 'lost'][res]++;
    }
    const enough = count(out.won) >= MIN_SAMPLE && count(out.lost) >= MIN_SAMPLE;
    return { ...out, swing: enough ? winPct(out.won) - winPct(out.lost) : null };
  }).sort((a, b) => (b.swing ?? -9) - (a.swing ?? -9));

  const combos = { both: empty(), earnedOnly: empty(), errorsOnly: empty(), neither: empty() };
  for (const { pq, res } of units) {
    const e = pq.earned.total > pq.opp.total;
    const f = pq.free.total > pq.given.total;
    combos[e ? (f ? 'both' : 'earnedOnly') : (f ? 'errorsOnly' : 'neither')][res]++;
  }
  return { battles, combos, total: units.length };
}
