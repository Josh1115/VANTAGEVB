// Which rotation to start a set in. The one calculation behind every "best rotation to
// start" and "by starting rotation" number, so the screens can't disagree.
//
// Plays a set to 25, win by 2, from each rotation using its own sideout and serving %.
// Our rotation only moves on when we side out. Rotations with no data use the team average.

const TARGET     = 25;
const DEUCE_CAP  = 50;   // very long deuce: call it even
const MIN_PLAYS  = 5;    // serve and receive chances a rotation needs before we recommend it
const TIE        = 0.0005; // win chance gap that shows as the same number
export const LITTLE_DIFFERENCE = 0.03; // best vs. worst win chance under 3% isn't worth a lineup change

const mean = (xs, dflt) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : dflt);

// rows: [{ id: 1-6, so_pct, bp_pct, so_opp, bp_opp, ... }]
// Returns null with no rows, else { avgSo, avgBp, rates, serve, receive }. serve / receive:
//   all    every rotation, in order: { ...row, rot, pts, win, enough }
//   best   the recommended ones (more than one = a tie), best first; [] if none has enough plays
//   worst  rot number of the weakest, null unless 2+ have enough plays and they differ
//   spread best minus worst win chance; little = too close to matter
export function computeStartRotations(rows) {
  if (!rows?.length) return null;
  const avgSo = mean(rows.filter((r) => r.so_pct != null).map((r) => r.so_pct), 0.58);
  const avgBp = mean(rows.filter((r) => r.bp_pct != null).map((r) => r.bp_pct), 0.42);
  const rowOf = new Map(rows.map((r) => [Number(r.id), r]));
  const rates = {};
  for (let r = 1; r <= 6; r++) rates[r] = { so: rowOf.get(r)?.so_pct ?? avgSo, bp: rowOf.get(r)?.bp_pct ?? avgBp };

  const memo = new Map(); // shared by all 12 starts
  const play = (us, them, rot, serving) => {
    if (us >= TARGET && us - them >= 2)     return { pts: us, win: 1 };
    if (them >= TARGET && them - us >= 2)   return { pts: us, win: 0 };
    if (us > DEUCE_CAP || them > DEUCE_CAP) return { pts: us, win: 0.5 };
    const key = ((us * 100 + them) * 10 + rot) * 2 + (serving ? 1 : 0);
    const hit = memo.get(key);
    if (hit) return hit;
    const p = serving ? rates[rot].bp : rates[rot].so;
    const w = play(us + 1, them, serving ? rot : (rot % 6) + 1, true);
    const l = play(us, them + 1, rot, false);
    const out = { pts: p * w.pts + (1 - p) * l.pts, win: p * w.win + (1 - p) * l.win };
    memo.set(key, out);
    return out;
  };

  const scenario = (serving) => {
    const all = [1, 2, 3, 4, 5, 6].map((rot) => {
      const row = rowOf.get(rot);
      return {
        ...row, rot, name: row?.name ?? `R${rot}`, ...play(0, 0, rot, serving),
        enough: (row?.so_opp ?? 0) >= MIN_PLAYS && (row?.bp_opp ?? 0) >= MIN_PLAYS,
      };
    });
    const ranked = all.filter((r) => r.enough).sort((a, b) => b.win - a.win);
    const best   = ranked.filter((r) => ranked[0].win - r.win < TIE);
    const spread = ranked.length > 1 ? ranked[0].win - ranked.at(-1).win : null;
    return {
      all, best, spread,
      worst:  spread >= TIE ? ranked.at(-1).rot : null,
      little: spread != null && spread < LITTLE_DIFFERENCE,
    };
  };
  return { avgSo, avgBp, rates, serve: scenario(true), receive: scenario(false) };
}
