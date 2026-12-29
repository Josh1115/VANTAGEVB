// Timeout screen: who is taking our swings, by position. Counts every hitter in
// `contacts`, including players who have since been subbed out.
// positions = { [playerId]: position label }.
const GROUP = { OH: 'OUTSIDE', DS: 'OUTSIDE', MB: 'MIDDLE', OPP: 'OPPOSITE', RS: 'OPPOSITE', S: 'SETTER' };
const ORDER = ['OUTSIDE', 'MIDDLE', 'OPPOSITE', 'SETTER'];

export function computeAttackByPosition(contacts, positions) {
  const groups = {};
  let totalTA = 0;
  for (const c of contacts ?? []) {
    if (c.action !== 'attack' || c.opponent_contact) continue;
    const cat = GROUP[String(positions?.[c.player_id] ?? '').toUpperCase()] ?? 'OTHER';
    const g = (groups[cat] ??= { ta: 0, k: 0, ae: 0 });
    const n = c.count ?? 1;
    totalTA += n;
    g.ta += n;
    if (c.result === 'kill')  g.k += n;
    if (c.result === 'error') g.ae += n;
  }
  // OTHER (a libero, or a player with no position) only shows when it has swings.
  return [...ORDER, ...(groups.OTHER ? ['OTHER'] : [])].map((cat) => {
    const { ta, k, ae } = groups[cat] ?? { ta: 0, k: 0, ae: 0 };
    return {
      cat, ta, k, ae,
      pct:     totalTA > 0 ? ta / totalTA : null,
      k_pct:   ta > 0 ? k / ta : null,
      hit_pct: ta > 0 ? (k - ae) / ta : null,
    };
  });
}
