import { ratedPasses } from './reportCardGrades';
import { preAppTotal, comboClubs, clubLineValue } from './seasonRecords';
import { compareAwardPrestige } from './awardPresets';
import { fmtHitting } from '../stats/formatters';
// Pure helpers for the pro-style player profile (hero stat strip, team ranks,
// last-5 games, season vs career). No React / DB so they can be unit-tested.

// Adds derived fields the strip needs that computePlayerStats doesn't have.
export function withDerived(row) {
  if (!row) return row;
  const sp = row.sp ?? 0;
  return { ...row, aces_ps: sp > 0 ? (row.ace ?? 0) / sp : null };
}

export function statValue(row, stat) {
  const v = withDerived(row)?.[stat.key];
  return v == null || Number.isNaN(v) ? null : v;
}

// 'rated' = passes that got a rating (typed-in receptions have none).
const volume = (row, field) => (field === 'rated' ? ratedPasses(row) : row?.[field] ?? 0);
const qualifies = (row, stat) => !stat.min || volume(row, stat.min.field) >= stat.min.value;

// 1-based rank of `pid` among teammates for this stat (higher = better).
// `byId` = computePlayerStats output ({ [playerId]: row }). null when the
// player has no value, doesn't meet the volume minimum, or has zero of a
// counted stat ("0 digs, 4th on team" says nothing).
export function teamRank(byId, pid, stat) {
  const entries = Object.entries(byId ?? {}).filter(([, r]) => (r?.sp ?? 0) > 0 && qualifies(r, stat));
  const me = entries.find(([id]) => String(id) === String(pid));
  const mine = me ? statValue(me[1], stat) : null;
  if (mine == null || (mine === 0 && !stat.min)) return null;
  return entries.filter(([, r]) => { const v = statValue(r, stat); return v != null && v > mine; }).length + 1;
}

export function ordinal(n) {
  if (n == null) return '';
  const s = n % 100;
  if (s >= 11 && s <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] ?? 'th'}`;
}

export function formatStat(v, fmt) {
  if (v == null) return '—';
  if (fmt === 'hit') return fmtHitting(v);
  if (fmt === 'dec2') return v.toFixed(2);
  return v.toFixed(1);
}

// W/L and set score ("2-1", our sets first). Blank when unknown or tied.
export function matchResult(us, them) {
  const result = us == null || them == null || us === them ? null : us > them ? 'W' : 'L';
  return { result, score: result ? `${us}-${them}` : '' };
}

// Last `n` games the player has a line in, newest first, with W/L from the
// match row (sets won vs lost). `matches` = the page's match rows.
export function lastGames(byGameRows, matches, n = 5) {
  const byId = Object.fromEntries((matches ?? []).map((m) => [m.id, m]));
  return (byGameRows ?? [])
    .filter((r) => r.k != null || r.dig != null || r.ace != null || r.ast != null)
    .slice(-n)
    .reverse()
    .map((r) => {
      const m = byId[r._key];
      return { ...r, ...matchResult(m?.our_sets_won, m?.opp_sets_won) };
    });
}

// ── #1 Career table: one row per season + career total ────────────────────
// seasonRows = [{ year, row }] (row = computePlayerStats row for that season,
// oldest first). preApp = player record (pre_vbstat_* totals from before the
// app). Rates in the career row are rebuilt from summed counts.
const CAREER_SUM = ['sp', 'k', 'ae', 'ta', 'ace', 'dig', 'ast', 'blk', 'pa', 'p0', 'p1', 'p2', 'p3'];
const rates = (r) => ({
  ...r,
  kps: r.sp > 0 ? r.k / r.sp : null,
  hit_pct: r.ta > 0 ? (r.k - r.ae) / r.ta : null,
  apr: ratedPasses(r) > 0 ? (r.p1 + r.p2 * 2 + r.p3 * 3) / ratedPasses(r) : null,
});
// current = { year, started } for the team's newest season: if the player has
// no row for it yet, a placeholder row is added (pending = no game started yet,
// shows "-"; started = shows 0s). Placeholders don't count toward the total.
export function buildCareerTable(seasonRows, preApp, current = null) {
  const rows = (seasonRows ?? [])
    .filter((s) => s.row && (s.row.sp ?? 0) > 0)
    .map((s) => rates({ label: String(s.year ?? ''), ...Object.fromEntries(CAREER_SUM.map((k) => [k, s.row[k] ?? 0])) }));
  const pre = {};
  for (const k of ['sp', 'k', 'ace', 'dig', 'ast', 'blk']) {
    const v = Number(preApp?.[`pre_vbstat_${k}`]);
    if (v) pre[k] = v;
  }
  if (Object.keys(pre).length) {
    rows.unshift({ label: 'Before Vantage', ...Object.fromEntries(CAREER_SUM.map((k) => [k, pre[k] ?? 0])), kps: null, hit_pct: null, preApp: true });
  }
  const counted = rows.length;
  const curLabel = current?.year != null ? String(current.year) : '';
  if (curLabel && !rows.some((r) => r.label === curLabel)) {
    rows.push(current.started
      ? { label: curLabel, ...Object.fromEntries(CAREER_SUM.map((k) => [k, 0])), kps: null, hit_pct: null, placeholder: true }
      : { label: curLabel, pending: true, placeholder: true });
  }
  if (!rows.length) return { rows: [], career: null, counted: 0 };
  const sum = Object.fromEntries(CAREER_SUM.map((k) => [k, rows.reduce((a, r) => a + (r.placeholder ? 0 : (r[k] ?? 0)), 0)]));
  const career = rates({ label: 'Career', ...sum });
  // HIT% only from in-app swings: there's no box to type in old attempts or errors.
  career.hit_pct = sum.ta > 0 ? (sum.k - (pre.k ?? 0) - sum.ae) / sum.ta : null;
  // K/S only counts totals from before the app when both kills and sets were typed in:
  // old kills with no old sets would make it far too high (and the reverse too low).
  const typed = (k) => { const v = preApp?.[`pre_vbstat_${k}`]; return v != null && v !== ''; };
  if (!(typed('k') && Number(preApp.pre_vbstat_sp) > 0)) {
    const sp = sum.sp - (pre.sp ?? 0);
    career.kps = sp > 0 ? (sum.k - (pre.k ?? 0)) / sp : null;
  }
  return { rows, career, counted };
}

// ── #2 Season highs from the Game Log rows ────────────────────────────────
const HIGHS = [
  { key: 'k', label: 'Kills' }, { key: 'ace', label: 'Aces' }, { key: 'blks', label: 'Blocks' },
  { key: 'dig', label: 'Digs' }, { key: 'ast', label: 'Assists' },
  { key: 'hit_pct', label: 'Hitting %', hit: true, min: 10 },
];
export function seasonHighs(byGameRows) {
  const out = [];
  for (const h of HIGHS) {
    let best = null;
    for (const r of byGameRows ?? []) {
      const v = r[h.key];
      if (v == null || (h.min && (r.ta ?? 0) < h.min)) continue;
      if (!h.hit && v <= 0) continue;
      if (!best || v > best.value) best = { ...h, value: v, opp: r.opp, away: !!r.away, date: r.date, matchId: r._key };
    }
    if (best) out.push(best);
  }
  return out;
}

// Game Log high tags. groups = [{ rows }] per season (every season the player
// has games in). Returns { 'matchKey|stat': 'CH' | 'SH' } for counting stats.
// CH = career high (best across all seasons), SH = season high. Ties all tagged.
// Needs 3+ games (season, or overall for CH) so one-game seasons aren't all highs.
export const HIGH_TAG_KEYS = ['k', 'ace', 'blks', 'dig', 'ast'];
export function gameHighTags(groups, minGames = 3) {
  const tags = {};
  const all = (groups ?? []).flatMap((g) => g.rows ?? []);
  const best = (rows, key) => Math.max(0, ...rows.map((r) => Number(r[key])).filter(Number.isFinite));
  for (const key of HIGH_TAG_KEYS) {
    const career = all.length >= minGames ? best(all, key) : 0;
    for (const g of groups ?? []) {
      const rows = g.rows ?? [];
      const season = rows.length >= minGames ? best(rows, key) : 0;
      for (const r of rows) {
        const v = Number(r[key]);
        if (!Number.isFinite(v) || v <= 0) continue;
        if (career > 0 && v === career) tags[`${r._key}|${key}`] = 'CH';
        else if (season > 0 && v === season) tags[`${r._key}|${key}`] = 'SH';
      }
    }
  }
  return tags;
}

// ── #3 Splits ─────────────────────────────────────────────────────────────
// Groups of matches (home/away/neutral, wins/losses, last 5, season) and our
// rotations. `statsFor(contacts)` = (contacts) => computePlayerStats row.
// Day of week from a 'YYYY-MM-DD' date, read as a calendar date (no time
// zone shift). Monday-first order for the By Day of Week split.
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function weekdayOf(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date ?? ''));
  if (!m) return null;
  const js = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay(); // 0 = Sunday
  return WEEKDAYS[(js + 6) % 7];
}
// By Month: one split per calendar month, oldest first, labeled with the
// team's record that month ("October (6-2)"). Only when games span 2+ months.
// A match still being played has no win or loss yet.
export const hasResult = (m) => m.status !== 'in_progress' && m.our_sets_won != null && m.opp_sets_won != null;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function monthGroups(sorted, won, lost) {
  const byMonth = new Map();
  for (const m of sorted) {
    const key = /^\d{4}-\d{2}/.test(m.date ?? '') ? m.date.slice(0, 7) : null;
    if (key) (byMonth.get(key) ?? byMonth.set(key, []).get(key)).push(m);
  }
  if (byMonth.size < 2) return [];
  return [...byMonth.entries()].map(([key, ms]) => {
    const done = ms.filter(hasResult);
    const tied = done.filter((m) => !won(m) && !lost(m)).length;
    return {
      group: 'Month',
      label: `${MONTH_NAMES[Number(key.slice(5, 7)) - 1]} (${done.filter(won).length}-${done.filter(lost).length}${tied ? `-${tied}` : ''})`,
      ids: ms.map((m) => m.id),
    };
  });
}
export function splitGroups(matches) {
  const done = (matches ?? []).filter(hasResult);
  const won = (m) => m.our_sets_won > m.opp_sets_won;
  const lost = (m) => m.opp_sets_won > m.our_sets_won;
  const sorted = [...(matches ?? [])].sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
  const isPost = (m) => m.match_type === 'ihsa-playoffs';
  const playoffs = (matches ?? []).filter(isPost);
  return [
    { group: 'Season', label: 'Season', ids: (matches ?? []).map((m) => m.id) },
    { group: 'Recent', label: 'Last 5', ids: sorted.slice(-5).map((m) => m.id) },
    { group: 'Location', label: 'Home', ids: (matches ?? []).filter((m) => m.location === 'home').map((m) => m.id) },
    { group: 'Location', label: 'Away', ids: (matches ?? []).filter((m) => m.location === 'away').map((m) => m.id) },
    { group: 'Location', label: 'Neutral', ids: (matches ?? []).filter((m) => m.location === 'neutral').map((m) => m.id) },
    { group: 'Result', label: 'Wins', ids: done.filter(won).map((m) => m.id) },
    { group: 'Result', label: 'Losses', ids: done.filter(lost).map((m) => m.id) },
    ...monthGroups(sorted, won, lost),
    ...(playoffs.length ? [
      { group: 'Postseason', label: 'Regular Season', ids: (matches ?? []).filter((m) => !isPost(m)).map((m) => m.id) },
      { group: 'Postseason', label: 'Postseason', ids: playoffs.map((m) => m.id) },
    ] : []),
    ...WEEKDAYS.map((day) => ({ group: 'Weekday', label: day, ids: (matches ?? []).filter((m) => weekdayOf(m.date) === day).map((m) => m.id) })),
  ];
}
export function computeSplits(contacts, matches, pid, statsFor) {
  const mine = (contacts ?? []).filter((c) => String(c.player_id) === String(pid) && !c.opponent_contact);
  const rows = [];
  for (const g of splitGroups(matches)) {
    const ids = new Set(g.ids);
    const theirs = mine.filter((c) => ids.has(c.match_id));
    const row = ids.size ? statsFor(theirs) : null;
    // mp = matches this player was in, not every team match in the group
    if (row && (row.sp ?? 0) > 0) rows.push({ ...g, mp: new Set(theirs.map((c) => c.match_id)).size, row, perSet: true });
  }
  for (let r = 1; r <= 6; r++) {
    const row = statsFor(mine.filter((c) => c.rotation_num === r));
    if (row && ((row.k ?? 0) + (row.ace ?? 0) + (row.dig ?? 0) + (row.ast ?? 0) + (row.ta ?? 0) + (row.sa ?? 0) + (row.pa ?? 0)) > 0) {
      rows.push({ group: 'Rotation', label: `Rotation ${r}`, mp: null, row, perSet: false });
    }
  }
  return rows;
}

// ── #4 Achievements feed ──────────────────────────────────────────────────
// lines = computePlayerMatchLines output (any order); clubTiers =
// CAREER_CLUB_TIERS; preApp = player row; awardGroups = page award groups.
// Awards first (most prestigious first, then newest), then everything else
// newest first. Each item: { kind, icon, text, when, matchId? }.
const STAT_NAME = { k: 'kills', ace: 'aces', blk: 'blocks', ast: 'assists', dig: 'digs' };
const CLUB_STAT_NAME = { ...STAT_NAME, pts: 'points', pa: 'serve receptions', p3: 'perfect passes', bs: 'solo blocks', sp: 'sets played' };
export function achievementsFeed(lines, clubTiers, preApp, awardGroups = []) {
  const ordered = [...(lines ?? [])].sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
  const total = Object.fromEntries(Object.keys(clubTiers ?? {}).map((k) => [k, preAppTotal(k, preApp)]));
  const joined = new Set(comboClubs(Object.entries(total).map(([stat, t]) => ({ stat, total: t }))).map((c) => c.key));
  const items = [];
  const firstTen = new Set();
  let firstDouble = false, firstTriple = false;
  let seq = 0;
  for (const l of ordered) {
    const s = l.stats ?? {};
    const at = { when: l.date, matchId: l.matchId, opp: l.opp, away: !!l.away };
    for (const [k, tiers] of Object.entries(clubTiers ?? {})) {
      const before = total[k];
      total[k] += clubLineValue(l, k);
      for (const t of tiers) if (before < t && total[k] >= t) items.push({ kind: 'career', icon: '🏅', text: `Reached ${t.toLocaleString()} career ${CLUB_STAT_NAME[k] ?? k}`, ...at, seq: seq++ });
    }
    for (const c of comboClubs(Object.entries(total).map(([stat, t]) => ({ stat, total: t })))) {
      if (joined.has(c.key)) continue;
      joined.add(c.key);
      items.push({ kind: 'career', icon: '🏅', text: `Joined the ${c.label} (${c.note})`, ...at, seq: seq++ });
    }
    const tens = Object.keys(STAT_NAME).filter((k) => (s[k] ?? 0) >= 10);
    for (const k of tens) {
      if (firstTen.has(k)) continue;
      firstTen.add(k);
      items.push({ kind: 'first', icon: '⭐', text: `First 10+ ${STAT_NAME[k]} match (${s[k]})`, ...at, seq: seq++ });
    }
    if (tens.length >= 2 && !firstDouble) { firstDouble = true; items.push({ kind: 'double', icon: '✌️', text: 'First double-double', ...at, seq: seq++ }); }
    if (tens.length >= 3 && !firstTriple) { firstTriple = true; items.push({ kind: 'triple', icon: '🔥', text: 'First triple-double', ...at, seq: seq++ }); }
  }
  for (const g of awardGroups ?? []) {
    for (const w of g.winners ?? []) items.push({ kind: 'award', icon: '🏆', award: g.type?.name ?? 'Award', text: `${g.type?.name ?? 'Award'}${w.year ? ` (${w.year})` : ''}`, when: w.year ? `${w.year}-12-31` : '', seq: seq++, yearOnly: true });
  }
  const newest = (a, b) => String(b.when ?? '').localeCompare(String(a.when ?? '')) || b.seq - a.seq;
  const awards = items.filter((i) => i.kind === 'award').sort((a, b) => compareAwardPrestige(a.award, b.award) || newest(a, b));
  return [...awards, ...items.filter((i) => i.kind !== 'award').sort(newest)];
}

// ISO date → 9/8/26 (parsed as parts so it never shifts a day by timezone)
export function fmtDate(d) {
  const [y, m, day] = String(d ?? '').slice(0, 10).split('-');
  return y && m && day ? `${Number(m)}/${Number(day)}/${y.slice(2)}` : '—';
}

// ── Bio line ─────────────────────────────────────────────────────────────
// 6 ft 1 in → 6'1". null when no height was entered.
export function fmtHeight(ft, inch) {
  const f = ft === '' || ft == null ? null : Number(ft);
  const i = inch === '' || inch == null ? null : Number(inch);
  if ((f == null || Number.isNaN(f)) && (i == null || Number.isNaN(i))) return null;
  return `${f || 0}'${i || 0}"`;
}

// ESPN-style info parts under the name: #12 · OH/RS · 6'1" · Jr · Varsity · Captain.
// Blank fields are skipped.
export function bioParts(player, teamName) {
  const p = player ?? {};
  const pos = [p.position, p.secondary_position].filter(Boolean).join('/');
  return [
    p.jersey_number != null && p.jersey_number !== '' ? `#${p.jersey_number}` : null,
    pos || null,
    fmtHeight(p.height_ft, p.height_in),
    p.year || null,
    teamName || null,
    p.is_captain ? 'Captain' : null,
  ].filter(Boolean);
}

// ── Header season snapshot (ESPN-style "2026 Season Stats" box) ─────────
// Season TOTALS (rates stay rates), picked by position, with team rank.
const SNAP = {
  k:   { key: 'k',       label: 'KILLS',   fmt: 'int' },
  hit: { key: 'hit_pct', label: 'HIT %',   fmt: 'hit', min: { field: 'ta', value: 10 } },
  ace: { key: 'ace',     label: 'ACES',    fmt: 'int' },
  dig: { key: 'dig',     label: 'DIGS',    fmt: 'int' },
  ast: { key: 'ast',     label: 'ASSISTS', fmt: 'int' },
  blk: { key: 'blk',     label: 'BLOCKS',  fmt: 'int' },
  apr: { key: 'apr',     label: 'PASS',    fmt: 'dec2', min: { field: 'rated', value: 10 } },
};

export function snapshotStatsFor(position) {
  const p = String(position ?? '').toUpperCase();
  if (p === 'S')                return [SNAP.ast, SNAP.ace, SNAP.dig, SNAP.k];
  if (p === 'L' || p === 'DS')  return [SNAP.dig, SNAP.apr, SNAP.ace, SNAP.ast];
  if (p === 'MB' || p === 'MH') return [SNAP.k, SNAP.hit, SNAP.blk, SNAP.ace];
  return [SNAP.k, SNAP.hit, SNAP.ace, SNAP.dig];
}

const fmtSnap = (v, fmt) => {
  if (v == null || Number.isNaN(v)) return '—';
  if (fmt === 'int') return Number.isInteger(v) ? String(v) : v.toFixed(1); // half blocks
  return formatStat(v, fmt);
};

// current = { year, row, byId, matchesPlayed, record:{w,l,t} } for the open season.
// pastRows = [{ year, row }] oldest→newest (career table input). When the
// open season has no sets yet, falls back to the newest past season with
// sets (no team ranks — teammates aren't loaded for it). null = nothing.
// Change vs last season: { up, text } or null. Counting stats per set
// ("+0.8/set"), HIT% as "+.045", PASS as "+0.15". Too small to show = null.
export function statChange(cur, prev, stat) {
  if (!cur || !prev || !qualifies(cur, stat) || !qualifies(prev, stat)) return null;
  const rate = (r) => {
    if (stat.fmt !== 'int') return statValue(r, stat);
    const sp = r.sp ?? 0;
    return sp > 0 ? (r[stat.key] ?? 0) / sp : null;
  };
  const a = rate(cur), b = rate(prev);
  if (a == null || b == null) return null;
  const d = a - b;
  const digits = stat.fmt === 'hit' ? 3 : stat.fmt === 'dec2' ? 2 : 1;
  const shown = Math.abs(d).toFixed(digits);
  if (Number(shown) === 0) return null;
  const num = stat.fmt === 'hit' ? shown.replace(/^0/, '') : shown;
  return { up: d > 0, text: `${d > 0 ? '+' : '-'}${num}${stat.fmt === 'int' ? '/set' : ''}` };
}

export function seasonSnapshot({ position, pid, current, pastRows = [] }) {
  const stats = snapshotStatsFor(position);
  const has = (r) => (r?.sp ?? 0) > 0;
  let src = has(current?.row) ? { ...current, last: false } : null;
  if (!src) {
    const prev = [...pastRows].reverse().find((s) => has(s.row) && String(s.year) !== String(current?.year ?? ''));
    if (prev) src = { year: prev.year, row: prev.row, byId: null, last: true };
  }
  if (!src) return null;
  const sub = [
    src.matchesPlayed ? `${src.matchesPlayed} MP` : null,
    `${src.row.sp} SETS`,
    src.record && (src.record.w || src.record.l || src.record.t) ? `TEAM ${src.record.w}-${src.record.l}${src.record.t ? `-${src.record.t}` : ''}` : null,
  ].filter(Boolean).join(' · ');
  // Last season (newest earlier season with sets) for the ▲/▼ change line.
  // Totals are compared per set so a half-finished season isn't always ▼.
  const prev = !src.last && (src.row.sp ?? 0) >= 6
    ? [...pastRows].reverse().find((r) => has(r.row) && Number(r.year) < Number(src.year))
    : null;
  return {
    title: `${src.year ? `${src.year} ` : ''}Season Stats`,
    last: src.last,
    sub,
    stats: stats.map((s) => ({
      label: s.label,
      value: fmtSnap(statValue(src.row, s), s.fmt),
      rank: src.byId ? teamRank(src.byId, pid, s) : null,
      change: prev ? statChange(src.row, prev.row, s) : null,
    })),
  };
}

// Header info as two lines under the name:
// 1) #12 · OH/RS · 6'1"   2) Jr · Varsity · Captain. Empty lines dropped.
// Labeled ESPN-style rows (NUMBER, HEIGHT, POSITION, YEAR) for the player header (right of the | line).
// Full labels on wide screens, `short` on phones (room for the name).
// Blank values are left out; captain is a label-less row.
// Varsity experience, ESPN-style "EXP": years on varsity counting this one.
const VARSITY_YEARS = { 1: '1 yr', 2: '2 yrs', 3: '3 yrs', 4: '4 yrs' };
export function bioRows(player, { graduated = false, varsity = false } = {}) {
  const p = player ?? {};
  const pos = [p.position, p.secondary_position].filter(Boolean).join('/');
  const year = p.year ? `${p.year}${graduated ? ' 🎓' : ''}` : (graduated ? '🎓' : null);
  return [
    { label: 'NUMBER', short: 'NO', value: p.jersey_number != null && p.jersey_number !== '' ? `#${p.jersey_number}` : null },
    { label: 'HEIGHT', short: 'HT', value: fmtHeight(p.height_ft, p.height_in) },
    { label: 'POSITION', short: 'POS', value: pos || null },
    { label: 'YEAR', value: year },
    { label: 'EXP VAR', short: 'EXP VAR', value: varsity ? VARSITY_YEARS[p.varsity_year] : null },
    { label: '', value: p.is_captain ? 'Captain' : null },
  ].filter((r) => r.value);
}
