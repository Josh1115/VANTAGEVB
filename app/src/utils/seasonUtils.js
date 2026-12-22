import { db } from '../db/schema';
import { MATCH_STATUS, SET_STATUS } from '../constants';
import { sortByDateTime } from './seasonSummary';

export function fmtVal(val, decimals = 0) {
  if (val == null || isNaN(val)) return '—';
  return decimals > 0 ? Number(val).toFixed(decimals) : String(Math.round(val));
}

export function fmtPct(val) {
  if (val == null || isNaN(val)) return '—';
  return (val * 100).toFixed(1) + '%';
}

export function fmtHit(val) {
  if (val == null || isNaN(val)) return '—';
  const s = (val * 1000).toFixed(0);
  return (val >= 0 ? '' : '') + (val * 1000 >= 0 ? '.' : '-.') + Math.abs(Number(s)).toString().padStart(3, '0');
}

// Checked in this order so "Super-Sectional" isn't mistaken for "Sectional".
const PLAYOFF_STAGES = [
  [/(3rd|third) place/, 4.5], // after the state semifinals, before the state final
  [/super ?sectional/, 2],
  [/sectional/, 1],
  [/regional/, 0],
  [/quarter ?final/, 3],
  [/semi ?final/, 4],
  [/state/, 5],
  [/first round/, -2],
  [/second round/, -1],
];
const UNKNOWN_ROUND_RANK = 999; // custom names sort last, as they always have
const BLANK_ROUND_RANK = -999;  // rows with an opponent but no round name go first

const normalizeRound = (name) => (name ?? '').trim().toLowerCase()
  .replace(/[\s-]+/g, ' ')
  .replace(/\bsection\b/g, 'sectional');

// Higher = later in the playoffs. Within a stage, "Regional Semifinal" comes
// before "Regional Final".
function roundRank(roundName) {
  const name = normalizeRound(roundName);
  if (!name) return BLANK_ROUND_RANK;
  const stage = PLAYOFF_STAGES.find(([pattern]) => pattern.test(name));
  if (!stage) return UNKNOWN_ROUND_RANK;
  const step = /quarter ?final/.test(name) ? 0 : /semi ?final/.test(name) ? 1 : 2;
  return stage[1] * 10 + step;
}

// "SECTIONAL SEMIFINAL" → "Sectional Semifinal", "super-sectional" → "Super-Sectional".
function formatRoundName(name) {
  return (name ?? '').trim().toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase())
    .replace(/\bIhsa\b/g, 'IHSA');
}

export const MAX_PLAYOFF_SETS = 5;

// Turns what was typed into a round's score boxes into saved numbers. Fully blank
// sets drop out. `incompleteSet` is the first set (1-based) with only one score.
export function readSetScores(sets) {
  const scores = [];
  let incompleteSet = null;
  (sets ?? []).forEach((set, i) => {
    const us = String(set?.us ?? '').trim();
    const opp = String(set?.opp ?? '').trim();
    if (!us && !opp) return;
    if (!us || !opp) { incompleteSet ??= i + 1; return; }
    scores.push({ us: Number(us), opp: Number(opp) });
  });
  return { scores, incompleteSet };
}

// Final score of each finished set, in set order: [{ us, opp }].
export function gameSetScores(sets) {
  return (sets ?? [])
    .filter(s => s.status === SET_STATUS.COMPLETE && s.our_score != null && s.opp_score != null)
    .sort((a, b) => (a.set_number ?? 0) - (b.set_number ?? 0))
    .map(s => ({ us: s.our_score, opp: s.opp_score }));
}

// Adds `set_scores` to each completed playoff game so History can show them.
export async function withPlayoffSetScores(matches) {
  const games = completedPlayoffGames(matches);
  if (!games.length) return matches ?? [];
  const sets = await db.sets.where('match_id').anyOf(games.map(m => m.id)).toArray();
  const byMatch = {};
  for (const s of sets) (byMatch[s.match_id] ??= []).push(s);
  return matches.map(m => (byMatch[m.id] ? { ...m, set_scores: gameSetScores(byMatch[m.id]) } : m));
}

function completedPlayoffGames(matches) {
  return (matches ?? []).filter(
    m => m.status === MATCH_STATUS.COMPLETE && m.match_type === 'ihsa-playoffs' && m.playoff_round?.trim()
  );
}

// Every playoff round for a season, final round first. Saved rows are combined
// with completed games: a game updates the row for its round, or adds a row if
// that game was never copied into the list. Games are ordered by date and time;
// rows with no date can only be placed by round name.
// Pairs saved rounds with completed games: exact round + opponent first, then
// round name alone, then opponent alone (a renamed round — a team can't meet the
// same opponent twice in one bracket). Saved rows left over that share an
// opponent with a game are stale copies of it.
function matchPlayoffRounds(rounds, matches) {
  const rows = rounds ?? [];
  const unmatched = new Set(rows.keys());
  const claims = []; // [game, row index or null]
  const sameRound = (r, m) => normalizeRound(r.round) === normalizeRound(m.playoff_round);
  const sameOpponent = (r, m) => !!normalizeRound(m.opponent_name) && normalizeRound(r.opponent) === normalizeRound(m.opponent_name);
  let remaining = completedPlayoffGames(matches);
  for (const isMatch of [(r, m) => sameRound(r, m) && sameOpponent(r, m), sameRound, sameOpponent]) {
    remaining = remaining.filter(m => {
      const i = [...unmatched].find(j => isMatch(rows[j], m));
      if (i === undefined) return true;
      unmatched.delete(i);
      claims.push([m, i]);
      return false;
    });
  }
  for (const m of remaining) claims.push([m, null]);
  const games = completedPlayoffGames(matches);
  const stale = new Set([...unmatched].filter(i => games.some(m => sameOpponent(rows[i], m))));
  return { claims, stale };
}

// Saved rounds with any stale copies of tracked games removed, or null when
// nothing needs to change. Used to clean up duplicates saved by older versions.
export function prunedPlayoffRounds(rounds, matches) {
  const { stale } = matchPlayoffRounds(rounds, matches);
  if (!stale.size) return null;
  return rounds.filter((_, i) => !stale.has(i));
}

export function seasonPlayoffRounds(rounds, matches) {
  const rows = (rounds ?? []).map(r => ({ ...r }));
  const { claims, stale } = matchPlayoffRounds(rows, matches);

  const applyGame = (m, i) => {
    rows[i] = {
      ...rows[i],
      round:      m.playoff_round,
      opponent:   m.opponent_name || rows[i].opponent,
      opp_seed:   m.opponent_playoff_seed != null ? String(m.opponent_playoff_seed) : rows[i].opp_seed,
      result:     (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0) ? 'W' : 'L',
      score:      `${m.our_sets_won ?? 0}-${m.opp_sets_won ?? 0}`,
      date:       m.date,
      match_time: m.match_time,
      // A tracked game's set scores replace any typed ones, so they always
      // agree with the set count above.
      ...(m.set_scores?.length ? { set_scores: m.set_scores } : {}),
    };
  };

  for (const [m, i] of claims) {
    if (i != null) { applyGame(m, i); continue; }
    rows.push({});
    applyGame(m, rows.length - 1);
  }

  return rows
    .filter((_, i) => !stale.has(i))
    .sort((a, b) =>
      (a.date && b.date ? sortByDateTime(a, b) : 0) || roundRank(a.round) - roundRank(b.round)
    )
    .reverse()
    .map(r => (r.round?.trim() ? { ...r, round: formatRoundName(r.round) } : r));
}

const RESULT_PREFIX = { W: 'Won', L: 'Loss' };
const STATE_FINAL_ROUND = /^(ihsa )?state (championship|champs?|finals?)( game| match)?$/;
const STATE_CHAMPIONS = 'State Champions';

// The finish implied by the top of the round list, so the two always agree.
export function inferSeasonFinish(rounds, matches) {
  const last = seasonPlayoffRounds(rounds, matches).find(r => r.round?.trim());
  if (!last) return '';
  if (last.result === 'W' && STATE_FINAL_ROUND.test(normalizeRound(last.round))) return STATE_CHAMPIONS;
  const prefix = RESULT_PREFIX[last.result];
  return prefix ? `${prefix} ${last.round}` : last.round;
}

// True only for a bare round name like "Sectional" or "Regional Semi Final".
// "Regional Champions", "State Championship" and "Round 1" don't count.
const PLAIN_ROUND_NAME = /^(ihsa )?((regional|sectional|super ?sectional|state)s? ?)?((quarter ?|semi ?)?finals?)?$/;

function isPlainRoundName(finish) {
  const name = normalizeRound(finish);
  return !!name && PLAIN_ROUND_NAME.test(name) && roundRank(name) !== UNKNOWN_ROUND_RANK;
}

// True when a saved finish is something the app filled in — a round name, or
// anything starting "Won"/"Loss" — not custom wording like "State Runner-Up".
function isAutoFinish(stored, rounds, matches) {
  const name = normalizeRound(stored);
  if (/^(won|loss) /.test(name) || name === 'state championship' || isPlainRoundName(name)) return true;
  if (name === STATE_CHAMPIONS.toLowerCase()) return true; // so correcting the final's result updates it
  return seasonPlayoffRounds(rounds, matches).some(r => normalizeRound(r.round) === name);
}

// The finish to show: custom wording is kept; otherwise the games decide. A bare
// round name with no known result reads as a loss: a season ends on one unless
// it's won outright, and the old code only saved a bare name after a loss.
// "State" and "State Final" stay bare: those teams may have finished 1st or 3rd.
const STATE_LEVEL_NAME = /^(ihsa )?states?( finals?)?$/;

export function resolveSeasonFinish(stored, rounds, matches) {
  const saved = (stored ?? '').trim();
  const finish = saved && !isAutoFinish(saved, rounds, matches)
    ? saved
    : inferSeasonFinish(rounds, matches) || saved;
  const assumeLoss = isPlainRoundName(finish) && !STATE_LEVEL_NAME.test(normalizeRound(finish));
  return assumeLoss ? `Loss ${formatRoundName(finish)}` : finish;
}

// A season's all-time place on a Records top-10 list, or null if it isn't on it.
// Ties share a place, so two seasons with the same best total are both #1.
export function allTimeRank(rows, isThisSeason) {
  const row = (rows ?? []).find(r => !r.historical && isThisSeason(r));
  if (!row) return null;
  return 1 + rows.filter(r => r.val > row.val).length;
}

// Called when a season is ended: remembers who was on the roster at that moment
// (by player `uid`, which is the same on every synced device), so the finished
// season can always show its roster even after players are archived.
// Won't overwrite a snapshot that already exists (e.g. ended twice).
export async function snapshotSeasonRoster(seasonId, teamId) {
  const season = await db.seasons.get(seasonId);
  if (!season || Array.isArray(season.roster_uids)) return;
  const players = await db.players.where('team_id').equals(teamId)
    .filter(p => p.is_active !== false).toArray();
  await db.seasons.update(seasonId, {
    roster_uids: players.map(p => p.uid).filter(Boolean),
  });
}

// Called immediately when a season is ended. Saves the finish implied by the
// season's games, replacing any earlier auto-filled value but not custom wording.
export async function applyInferredSeasonFinish(seasonId, teamId, year) {
  const matches = await db.matches.where('season_id').equals(seasonId).toArray();

  const existing = await db.season_history
    .where('team_id').equals(teamId)
    .filter(h => String(h.year) === String(year))
    .first();

  const finish = resolveSeasonFinish(existing?.state_finish, existing?.playoff_rounds, matches);
  if (!finish) return;

  if (existing) {
    if (finish !== existing.state_finish) {
      await db.season_history.update(existing.id, { state_finish: finish });
    }
  } else {
    await db.season_history.add({ team_id: teamId, year, state_finish: finish });
  }
}

// Ended seasons whose details were never filled in on History, as plain rows, so the
// season and its record still show there. `records`: { [year]: { wins, losses } }.
export function endedSeasonRows(history, seasons, records) {
  const have = new Set((history ?? []).map(h => String(h.year)));
  const rows = [];
  for (const s of seasons ?? []) {
    const rec = records?.[String(s.year)];
    if (s.status !== 'ended' || !rec || have.has(String(s.year))) continue;
    have.add(String(s.year));
    rows.push({ id: `season-${s.id}`, team_id: s.team_id, year: String(s.year), ...rec, noDetails: true });
  }
  return rows;
}

// ── Our playoff seed ─────────────────────────────────────────────────────────
// A team has one seed for the whole playoffs, so it's stored once — on the
// season's History entry (season_history.playoff_seed) — and every playoff game
// screen reads and writes that same value.

// The number in a saved seed ("#2" → "2"); '' when there isn't one.
export function seedDigits(val) {
  const m = String(val ?? '').match(/\d+/);
  return m ? String(Number(m[0])) : '';
}

async function historyEntryForSeason(seasonId) {
  const season = seasonId != null ? await db.seasons.get(seasonId) : null;
  if (!season) return { season: null, entry: null };
  const entry = await db.season_history
    .where('team_id').equals(season.team_id)
    .filter(h => String(h.year) === String(season.year))
    .first();
  return { season, entry: entry ?? null };
}

export async function getOurSeed(seasonId) {
  const { entry } = await historyEntryForSeason(seasonId);
  return seedDigits(entry?.playoff_seed);
}

// Saves our seed for the season. A blank box never erases a saved seed.
export async function saveOurSeed(seasonId, seed) {
  const digits = seedDigits(seed);
  if (!digits) return;
  const { season, entry } = await historyEntryForSeason(seasonId);
  if (!season) return;
  if (entry) {
    if (seedDigits(entry.playoff_seed) !== digits) {
      await db.season_history.update(entry.id, { playoff_seed: digits });
    }
  } else {
    await db.season_history.add({ team_id: season.team_id, year: season.year, playoff_seed: digits });
  }
}

// ── Playoff titles from games ────────────────────────────────────────────────
// Titles are only given for winning a Regional final, Sectional final or the
// Super-Sectional, plus State placements (champion, runner-up, 3rd, 4th).
// A bare stage name ("Regional") doesn't count: it may not be the final.
const STAGE_FINAL = /\b(final|finals|championship|champs?)\b/;
const NOT_FINAL = /\b(semi ?finals?|quarter ?finals?)\b/;

// The title (or null) a finished playoff game earns.
export function titleForGame(roundName, won) {
  const n = normalizeRound(roundName);
  if (!n) return null;
  if (/(3rd|third) place/.test(n)) return won ? 'State 3rd Place' : 'State 4th Place';
  if (STATE_FINAL_ROUND.test(n)) return won ? 'State Champions' : 'State Runner-Up';
  if (!won || NOT_FINAL.test(n)) return null;
  if (/super ?sectional/.test(n)) return 'Super-Sectional Champions';
  if (/sectional/.test(n) && STAGE_FINAL.test(n)) return 'Sectional Champions';
  if (/regional/.test(n) && STAGE_FINAL.test(n)) return 'Regional Champions';
  return null;
}

// ── Playoff round picker ─────────────────────────────────────────────────────
// Tap choices on the schedule forms, in bracket order.
export const PLAYOFF_ROUND_CHOICES = [
  'Regional Semifinal', 'Regional Final', 'Sectional Semifinal', 'Sectional Final',
  'Super-Sectional', 'State Semifinal', 'State Final', '3rd Place',
];
const THIRD_PLACE = '3rd Place';

// Best guess at the round to schedule next, from the season's finished playoff
// games: the round after the furthest one played, if it was won. Losing a State
// Semifinal leads to the 3rd Place game. Null when there's nothing to guess
// (no playoff games yet, eliminated, or the season's final game is done).
export function nextPlayoffRound(matches) {
  const games = completedPlayoffGames(matches);
  if (!games.length) return null;
  const last = games.reduce((a, b) => (roundRank(b.playoff_round) > roundRank(a.playoff_round) ? b : a));
  const lastRank = roundRank(last.playoff_round);
  if (lastRank === UNKNOWN_ROUND_RANK) return null;
  const won = (last.our_sets_won ?? 0) > (last.opp_sets_won ?? 0);
  if (!won) return lastRank === roundRank('State Semifinal') ? THIRD_PLACE : null;
  return PLAYOFF_ROUND_CHOICES.find(c => c !== THIRD_PLACE && roundRank(c) > lastRank) ?? null;
}

// ── Graduating seniors ───────────────────────────────────────────────────────
// Grades come from the player form ("Senior") or roster imports ("Sr", "SR.",
// "12", "12th", "Senior"), so match them all.
export function isSeniorYear(year) {
  return /^(sr\.?|senior|12(th)?)$/i.test(String(year ?? '').trim());
}

// Middle school: 8th graders move up to high school (their "last year" here).
// Matches "8th Grade" (player form), "8", "8th", "Gr 8", "Grade 8".
export function isEighthGradeYear(year) {
  return /^(8(th)?( grade)?|gr(ade|\.)? ?8)$/i.test(String(year ?? '').trim());
}

// Last year on this team: seniors (high school) or 8th graders (middle school).
export function isFinalYear(year) {
  return isSeniorYear(year) || isEighthGradeYear(year);
}

// Wording for players leaving the roster: 8th graders "move up", seniors
// "graduate". Middle school wording only when every leaver is an 8th grader.
export function leaverWords(players) {
  const list = players ?? [];
  const ms = list.length > 0 && list.every(p => isEighthGradeYear(p?.year));
  return ms
    ? { one: '8th grader', many: '8th graders', Many: '8th Graders', verb: 'Move Up', past: 'moved up', ing: 'Moving up…', stay: '6th and 7th graders stay' }
    : { one: 'senior', many: 'seniors', Many: 'Seniors', verb: 'Graduate', past: 'graduated', ing: 'Graduating…', stay: 'Freshmen through juniors stay' };
}

// Rank of the furthest known playoff round a season reached (higher = further),
// or null when no round has a recognised name.
export function furthestPlayoffRank(rounds) {
  const ranks = (rounds ?? []).map(r => roundRank(r.round))
    .filter(n => n !== UNKNOWN_ROUND_RANK && n !== BLANK_ROUND_RANK);
  return ranks.length ? Math.max(...ranks) : null;
}

// ── Grade bump (Start New Season) ────────────────────────────────────────────
// Grades come in many spellings ("Junior", "Jr", "JR.", "11", "11th"). Returns
// 0=Fr 1=So 2=Jr 3=Sr, or null when the grade isn't recognised (club ages, blank).
const GRADE_PATTERNS = [
  /^(fr\.?|fresh\.?|freshman|9(th)?)$/i,
  /^(so\.?|soph\.?|sophomore|10(th)?)$/i,
  /^(jr\.?|junior|11(th)?)$/i,
];
export function gradeIndex(year) {
  const raw = String(year ?? '').trim();
  if (isSeniorYear(raw)) return 3;
  const i = GRADE_PATTERNS.findIndex(re => re.test(raw));
  return i === -1 ? null : i;
}

// The next grade in the same style as the input, or null for seniors and
// unrecognised grades (those are left alone).
const GRADE_WORDS = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
const GRADE_ABBR  = ['Fr', 'So', 'Jr', 'Sr'];
// Middle school grades 6 and 7 move up one, keeping the input's style
// ("6th Grade" → "7th Grade", "6th" → "7th", "6" → "7", "Gr 6" → "Gr 7").
const MS_GRADE = /^(?:(gr(?:ade|\.)? ?)([67])|([67])(th)?( grade)?)$/i;
function nextMiddleSchoolGrade(raw) {
  const m = raw.match(MS_GRADE);
  if (!m) return null;
  if (m[2]) return `${m[1]}${Number(m[2]) + 1}`;
  return `${Number(m[3]) + 1}${m[4] ?? ''}${m[5] ?? ''}`;
}

export function nextGrade(year) {
  const raw = String(year ?? '').trim();
  const ms = nextMiddleSchoolGrade(raw);
  if (ms) return ms;
  const idx = gradeIndex(raw);
  if (idx == null || idx >= 3) return null;
  const n = idx + 1;
  const num = raw.match(/^\d+(th)?$/i);
  if (num) return `${9 + n}${num[1] ? 'th' : ''}`;
  if (/^[a-z]{5,}$/i.test(raw)) return GRADE_WORDS[n];
  let out = GRADE_ABBR[n];
  if (raw === raw.toUpperCase()) out = out.toUpperCase();
  if (raw.endsWith('.')) out += '.';
  return out;
}

// What a returning player's grade becomes for a new season of `newYear`.
// grade_year remembers the season a player was last bumped for, so running
// Start New Season twice can't bump the same player twice.
export function gradeForNewSeason(player, newYear) {
  if (player?.grade_year != null && Number(player.grade_year) >= Number(newYear)) return player.year;
  return nextGrade(player?.year) ?? player?.year;
}

// Which year of varsity this is for a player (1–4), moved up for a new season.
// Blank stays blank, 4 is the most, and grade_year stops a double bump.
export function varsityYearForNewSeason(player, newYear) {
  const n = player?.varsity_year ?? null;
  if (n == null) return null;
  if (player.grade_year != null && Number(player.grade_year) >= Number(newYear)) return n;
  return Math.min(4, Number(n) + 1);
}

// A player's grade DURING a given season (for records from past seasons).
// Start New Season saves each changed player's before-values on the new
// season (new_season_changes.players), so walk the team's later seasons in
// order: the first roll-over that touched this player holds their grade from
// before it. A later season with no roll-over record (made without Start
// Season) means we can't know: return '' rather than guess. No later season
// touched them: their grade hasn't changed, so the current one applies.
export function gradeInSeason(player, seasonId, seasons) {
  if (!player) return '';
  const order = (a, b) => (Number(a.year) - Number(b.year)) || (a.id - b.id);
  const sorted = [...(seasons ?? [])].sort(order);
  const at = sorted.findIndex(s => s.id === seasonId);
  if (at === -1) return '';
  for (const later of sorted.slice(at + 1)) {
    const rolled = later.new_season_changes?.players;
    if (!Array.isArray(rolled)) return '';
    const hit = rolled.find(r => r.id === player.id || (r.uid && player.uid && r.uid === player.uid));
    if (hit) return hit.year ?? '';
  }
  return player.year ?? '';
}

// ── Season record pills ──────────────────────────────────────────────────────
// rows: [{ key, year, wins, losses, playoffWins, furthestRound }]. Returns { [key]: [pill labels] }.
// Biggest Turnaround: largest win % jump over the previous full season.
// Longest Playoff Run: furthest playoff round reached (furthestRound from furthestPlayoffRank).
// Win % and fewest losses need a full-ish season (MIN_PILL_GAMES) so a 1-0 start
// or a half-entered old season can't take the record. Ties all get the pill.
export const MIN_PILL_GAMES = 10;
export function seasonRecordPills(rows) {
  const full = rows.filter(r => r.wins != null && r.losses != null && r.wins + r.losses >= MIN_PILL_GAMES);
  const pct = r => r.wins / (r.wins + r.losses);
  const bestPct = full.length ? Math.max(...full.map(pct)) : null;
  const fewestLosses = full.length ? Math.min(...full.map(r => r.losses)) : null;
  const mostPlayoffWins = Math.max(0, ...rows.map(r => r.playoffWins ?? 0));
  const byYear = [...full].sort((a, b) => String(a.year).localeCompare(String(b.year)));
  const jump = new Map();
  for (let i = 1; i < byYear.length; i++) {
    if (String(byYear[i].year) === String(byYear[i - 1].year)) continue;
    jump.set(byYear[i], pct(byYear[i]) - pct(byYear[i - 1]));
  }
  const bestJump = jump.size ? Math.max(...jump.values()) : 0;
  const furthest = Math.max(-Infinity, ...rows.map(r => r.furthestRound ?? -Infinity));
  const out = {};
  for (const r of rows) {
    const pills = [];
    const isFull = full.includes(r);
    if (isFull && bestPct > 0 && pct(r) === bestPct) pills.push('Best Win %');
    if (isFull && r.losses === fewestLosses) pills.push('Fewest Losses');
    if (mostPlayoffWins > 0 && r.playoffWins === mostPlayoffWins) pills.push('Most Playoff Wins');
    if (bestJump > 0 && jump.get(r) === bestJump) pills.push('Biggest Turnaround');
    if (furthest > -Infinity && r.furthestRound === furthest) pills.push('Longest Playoff Run');
    out[r.key] = pills;
  }
  return out;
}

// True when a won round deserves a trophy icon: any "Champions" title above,
// plus a State Semifinal win (not a title, but it sends the team to the final).
export function isTrophyRound(roundName, won) {
  if (!won) return false;
  if (titleForGame(roundName, true)?.endsWith('Champions')) return true;
  return /^(ihsa )?state semi ?finals?( game| match)?$/.test(normalizeRound(roundName));
}

// Which automatic title a typed one means, so the same title isn't shown twice
// ("Regional Champs" typed + "Regional Champions" from the games).
function sameAsAutoTitle(typed) {
  const t = normalizeRound(typed);
  if (/state/.test(t)) {
    if (/(3rd|third)/.test(t)) return 'State 3rd Place';
    if (/(4th|fourth)/.test(t)) return 'State 4th Place';
    if (/(runner|2nd|second)/.test(t)) return 'State Runner-Up';
    if (/champ/.test(t)) return 'State Champions';
  }
  if (!/champ/.test(t)) return null;
  if (/super ?sectional/.test(t)) return 'Super-Sectional Champions';
  if (/sectional/.test(t)) return 'Sectional Champions';
  if (/regional/.test(t)) return 'Regional Champions';
  return null;
}

// A season's titles: the ones typed in, plus any earned in tracked playoff games.
export function seasonTitles(typedTitles, matches) {
  const typed = (Array.isArray(typedTitles) ? typedTitles : typedTitles ? [typedTitles] : [])
    .map(t => String(t).trim()).filter(Boolean);
  const have = new Set(typed.map(sameAsAutoTitle).filter(Boolean));
  const auto = [];
  for (const m of completedPlayoffGames(matches)) {
    const title = titleForGame(m.playoff_round, (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0));
    if (title && !have.has(title)) { have.add(title); auto.push(title); }
  }
  return [...typed, ...auto];
}
