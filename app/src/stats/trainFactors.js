// Insights tab, Win Factors: for each stat, a "mark" halfway between the average in
// wins and in losses, our record when we hit it vs missed it, and the last 5 matches.
// Describes what goes along with winning; it does not prove what causes it.
import { pickMetricVal } from './engine';

// Things a team can practice, and how finely each mark is rounded (matches how it's shown).
// Every other Win Factor is a result: winning rallies more often is winning.
const TRAINABLE = { apr: 0.01, aeps: 0.1, se_pct: 0.01, hit_pct: 0.001, ace_pct: 0.01, bps: 0.01 };

export const LAST_N = 5;
const MIN_PER_SIDE = 5; // fewer matches than this hitting, or missing, the mark = small sample
const BIG_GAP = 0.8, SOME_GAP = 0.4; // usual large / small-to-medium cutoffs for this kind of score

// How much a stat separates wins from losses, relative to how much it normally moves
// around from match to match (Cohen's-d-style effect size). The denominator is floored
// relative to the metric's own scale — with only a couple of matches per side, a
// variance of exactly 0 is a sample-size artifact, not proof the stat is perfectly
// consistent, so don't let it blow the score up to infinity.
export function effectSize(winVal, lossVal, winVar, lossVar) {
  const gap = Math.abs(winVal - lossVal);
  const pooledSd = Math.sqrt(((winVar ?? 0) + (lossVar ?? 0)) / 2);
  const scale = (Math.abs(winVal) + Math.abs(lossVal)) / 2 || 1;
  return gap / Math.max(pooledSd, scale * 0.05);
}

function summarize(rows) {
  const w = rows.reduce((s, r) => s + r.weight, 0);
  const avg = rows.reduce((s, r) => s + r.v * r.weight, 0) / w;
  return { avg, variance: rows.reduce((s, r) => s + r.weight * (r.v - avg) ** 2, 0) / w };
}

// units: computeWinCorrelation's win.units + loss.units. metrics: INSIGHT_METRICS.
export function computeTrainFactors(winUnits, lossUnits, metrics) {
  const units = [...winUnits.map((u) => ({ ...u, won: true })), ...lossUnits.map((u) => ({ ...u, won: false }))]
    .filter((u) => u.hasStats) // a score typed with no stats isn't a match with 0 errors
    .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]);

  const rows = metrics.map((metric) => {
    const vals = units
      .map((u) => ({ won: u.won, weight: u.weight, v: pickMetricVal(metric.src, metric.key, u.stats) }))
      .filter((r) => typeof r.v === 'number' && !Number.isNaN(r.v));
    const wins = vals.filter((r) => r.won), losses = vals.filter((r) => !r.won);
    if (wins.length < 2 || losses.length < 2) return null;
    const W = summarize(wins), L = summarize(losses);
    const impact = effectSize(W.avg, L.avg, W.variance, L.variance);
    const expected = metric.higherBetter ? W.avg > L.avg : W.avg < L.avg;
    const gap = !expected || impact < SOME_GAP ? 'none' : impact >= BIG_GAP ? 'big' : 'some';

    const step = TRAINABLE[metric.key];
    const base = { ...metric, trainable: step != null, winAvg: W.avg, lossAvg: L.avg, impact, gap, reversed: !expected && impact >= SOME_GAP };
    if (step == null || gap === 'none') return base;

    const mark = Math.round((W.avg + L.avg) / 2 / step) * step;
    const hit = (v) => (metric.higherBetter ? v >= mark - 1e-9 : v <= mark + 1e-9);
    const record = (list) => ({ w: list.filter((r) => r.won).length, l: list.filter((r) => !r.won).length });
    const hits = vals.filter((r) => hit(r.v)), misses = vals.filter((r) => !hit(r.v));
    return {
      ...base, mark,
      hitRecord: record(hits), missRecord: record(misses),
      last: vals.slice(-LAST_N).map((r) => hit(r.v)),
      smallSample: Math.min(hits.length, misses.length) < MIN_PER_SIDE,
    };
  }).filter(Boolean);

  const rank = { big: 2, some: 1, none: 0 };
  const byImpact = (a, b) => rank[b.gap] - rank[a.gap] || b.impact - a.impact;
  const train = rows.filter((r) => r.trainable).sort(byImpact);
  // Strongest stat missed in most of the last few matches; none = nothing slipping.
  const focus = train.find((r) => r.last?.length >= 3 && r.last.filter((h) => !h).length > r.last.length / 2) ?? null;
  return { train, results: rows.filter((r) => !r.trainable).sort(byImpact), focus };
}
