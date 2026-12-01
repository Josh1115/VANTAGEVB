// Pre-made individual award names a coach can pick from in the History
// page "New Award" pop-up. Custom names can still be typed in.

export const AWARD_PRESETS = [
  { group: 'Team', awards: [
    'Team MVP', 'Offensive Player of the Year', 'Defensive Player of the Year',
    'Most Improved Player', "Coach's Award", 'Newcomer / Rookie of the Year',
    'Best Teammate (Heart & Hustle)', 'Unsung Hero', 'Team Captain',
  ] },
  { group: 'Conference', awards: [
    'All-Conference', 'All-Conference (1st Team)', 'All-Conference (2nd Team)', 'All-Conference (3rd Team)',
    'All-Conference Honorable Mention', 'All-Conference Player of the Year',
  ] },
  { group: 'County', awards: [
    'All-County (1st Team)', 'All-County (2nd Team)', 'All-County (3rd Team)',
    'All-County Honorable Mention', 'All-County Player of the Year', 'All-County Team Captain',
  ] },
  { group: 'District', awards: [
    'All-District', 'All-District (1st Team)', 'All-District (2nd Team)',
    'All-District (3rd Team)', 'All-District Honorable Mention',
  ] },
  { group: 'Area & Newspaper', awards: [
    'All-Area Team', 'All-Area Captain', 'All-Area Player of the Year', 'Player of the Week',
  ] },
  { group: 'Tournament', awards: ['All-Tournament Team', 'Tournament MVP'] },
  { group: 'State', awards: [
    'All-State', 'All-State (1st Team)', 'All-State (2nd Team)', 'All-State (3rd Team)',
    'All-State Honorable Mention', 'State Player of the Year', 'Gatorade State Player of the Year',
  ] },
  { group: 'AVCA / National', awards: [
    'AVCA All-State (1st Team)', 'AVCA All-State (2nd Team)', 'AVCA All-State (3rd Team)',
    'AVCA All-State Honorable Mention', 'AVCA All-Region (1st Team)', 'AVCA All-Region (2nd Team)',
    'AVCA Phenom List', 'All-American (1st Team)', 'All-American (2nd Team)',
    'All-American (3rd Team)', 'All-American Honorable Mention',
  ] },
  { group: 'Academic', awards: ['Academic All-Conference', 'Academic All-State (1st Team)', 'Academic All-State (2nd Team)',
    'Academic All-State (3rd Team)', 'Academic All-State Honorable Mention', 'Scholar Athlete'] },
];

const norm = (s) => String(s ?? '').trim().toLowerCase();

// Presets minus names the team already has (case/space-insensitive).
// Groups that end up empty are dropped.
export function availableAwardPresets(existingNames = []) {
  const taken = new Set(existingNames.map(norm));
  return AWARD_PRESETS
    .map(g => ({ group: g.group, awards: g.awards.filter(a => !taken.has(norm(a))) }))
    .filter(g => g.awards.length > 0);
}

// ── Suggestions ──────────────────────────────────────────────────────────────
// Turns a name into comparable words: lowercase, no punctuation,
// first/second/third → 1st/2nd/3rd, HM → honorable mention.
const WORD_MAP = { first: '1st', second: '2nd', third: '3rd', one: '1st', two: '2nd', three: '3rd',
  hm: 'honorable mention', hon: 'honorable', allstate: 'all state', allconference: 'all conference',
  allamerican: 'all american', mvp: 'mvp', '1': '1st', '2': '2nd', '3': '3rd', avca: 'avca' };
export function awardWords(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
    .filter(Boolean).flatMap(w => (WORD_MAP[w] ?? w).split(' '));
}
const ALL_PRESETS = AWARD_PRESETS.flatMap(g => g.awards);
export const isPresetAward = (name) => ALL_PRESETS.some(a => norm(a) === norm(name));

// Presets that match what was typed. Every typed word must appear in the
// preset (the last one may be partly typed, e.g. "conf"). Best matches first.
// `exclude` = names to leave out (awards the team already has).
export function suggestAwardPresets(text, { limit = 5, exclude = [] } = {}) {
  const q = awardWords(text);
  if (q.length === 0) return [];
  const taken = new Set(exclude.map(norm));
  const scored = [];
  for (const a of ALL_PRESETS) {
    if (taken.has(norm(a))) continue;
    const words = awardWords(a);
    const ok = q.every((w, i) => (i === q.length - 1 ? words.some(x => x.startsWith(w)) : words.includes(w)));
    if (!ok) continue;
    // fewer extra words = closer match; ties keep list order
    scored.push({ a, extra: words.length - q.length, i: scored.length });
  }
  return scored.sort((x, y) => x.extra - y.extra || x.i - y.i).slice(0, limit).map(s => s.a);
}

// ── Prestige ranking ─────────────────────────────────────────────────────────
// Highest first. Based on how many players compete for the award.
export const AWARD_PRESTIGE = [
  'All-American (1st Team)', 'All-American (2nd Team)', 'All-American (3rd Team)',
  'All-American Honorable Mention', 'AVCA Phenom List',
  'Gatorade State Player of the Year', 'State Player of the Year',
  'AVCA All-Region (1st Team)', 'All-State (1st Team)', 'AVCA All-State (1st Team)', 'All-State',
  'AVCA All-Region (2nd Team)', 'All-State (2nd Team)', 'AVCA All-State (2nd Team)',
  'All-State (3rd Team)', 'AVCA All-State (3rd Team)',
  'All-State Honorable Mention', 'AVCA All-State Honorable Mention',
  'All-Area Player of the Year', 'All-County Player of the Year', 'All-Conference Player of the Year',
  'All-Area Captain', 'All-Area Team', 'All-County Team Captain',
  'All-County (1st Team)', 'All-District (1st Team)', 'All-District',
  'All-Conference (1st Team)', 'All-Conference',
  'All-County (2nd Team)', 'All-District (2nd Team)', 'All-Conference (2nd Team)',
  'All-County (3rd Team)', 'All-District (3rd Team)', 'All-Conference (3rd Team)',
  'All-County Honorable Mention', 'All-District Honorable Mention', 'All-Conference Honorable Mention',
  'Tournament MVP', 'All-Tournament Team', 'Player of the Week',
  'Team MVP', 'Offensive Player of the Year', 'Defensive Player of the Year', 'Team Captain',
  "Coach's Award", 'Most Improved Player', 'Newcomer / Rookie of the Year',
  'Best Teammate (Heart & Hustle)', 'Unsung Hero',
  'Academic All-State (1st Team)', 'Academic All-State (2nd Team)', 'Academic All-State (3rd Team)',
  'Academic All-State Honorable Mention', 'Academic All-Conference', 'Scholar Athlete',
];
const PRESTIGE_INDEX = new Map(AWARD_PRESTIGE.map((a, i) => [norm(a), i]));
// Custom (typed-in) awards sit just above the team awards.
const CUSTOM_RANK = AWARD_PRESTIGE.indexOf('Team MVP') - 0.5;

// ── Stat leaders ("1st in State in Kills") ──────────────────────────────────
export const LEADER_STATS = ['Kills', 'Aces', 'Blocks', 'Assists', 'Digs'];
export const LEADER_LEVELS = ['Conference', 'District', 'County', 'Area', 'State'];

export function ordinal(n) {
  const v = Math.trunc(Number(n));
  const t = v % 100;
  const suf = (t >= 11 && t <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[v % 10] ?? 'th');
  return `${v}${suf}`;
}

// Whole number 1–999 or null.
export function leaderPlace(raw) {
  const n = Number(String(raw ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : null;
}

export function statLeaderName(stat, level, place) {
  const n = leaderPlace(place);
  if (!n || !LEADER_STATS.includes(stat) || !LEADER_LEVELS.includes(level)) return '';
  return `${ordinal(n)} in ${level} in ${stat}`;
}

const LEADER_RE = /^(\d+)(?:st|nd|rd|th) in (conference|district|county|area|state) in (kills|aces|blocks|assists|digs)$/;
// Each level sits just above that level's Honorable Mention; lower place = higher.
const LEADER_ANCHOR = {
  state: 'All-State Honorable Mention', area: 'All-Area Team', county: 'All-County Honorable Mention',
  district: 'All-District Honorable Mention', conference: 'All-Conference Honorable Mention',
};
function leaderRank(name) {
  const m = LEADER_RE.exec(norm(name));
  if (!m) return null;
  const place = Number(m[1]);
  if (place < 1 || place > 999) return null;
  return AWARD_PRESTIGE.indexOf(LEADER_ANCHOR[m[2]]) - 0.5 + place / 2000;
}

// Stat-leader awards are one award per stat + level ("Conference Kills Leader");
// each winner carries their own `place` (2nd, 19th…).
export function leaderTypeName(stat, level) {
  if (!LEADER_STATS.includes(stat) || !LEADER_LEVELS.includes(level)) return '';
  return `${level} ${stat} Leader`;
}
const LEADER_TYPE_RE = /^(conference|district|county|area|state) (kills|aces|blocks|assists|digs) leaders?$/;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// { stat, level } for a stat-leader award name, else null.
export function parseLeaderType(name) {
  const m = LEADER_TYPE_RE.exec(norm(name));
  return m ? { level: cap(m[1]), stat: cap(m[2]) } : null;
}
export const isLeaderType = (name) => parseLeaderType(name) != null;
// Old one-award-per-place names ("2nd in Conference in Kills") → { stat, level, place }.
export function parseOldLeaderName(name) {
  const m = LEADER_RE.exec(norm(name));
  if (!m) return null;
  const place = leaderPlace(m[1]);
  return place ? { place, level: cap(m[2]), stat: cap(m[3]) } : null;
}
// What a single winner earned: "2nd in Conference in Kills" for a stat-leader
// award with a place, otherwise just the award name.
export function winnerAwardName(typeName, place) {
  const t = parseLeaderType(typeName);
  const n = leaderPlace(place);
  return t && n ? statLeaderName(t.stat, t.level, n) : String(typeName ?? '');
}
// A stat-leader award with no place yet sits at the bottom of its level's band.
function leaderTypeRank(name) {
  const t = parseLeaderType(name);
  return t ? AWARD_PRESTIGE.indexOf(LEADER_ANCHOR[norm(t.level)]) - 0.5 + 999.5 / 2000 : null;
}

// Lower number = more prestigious.
export const awardRank = (name) => PRESTIGE_INDEX.get(norm(name)) ?? leaderRank(name) ?? leaderTypeRank(name) ?? CUSTOM_RANK;

// Sort helper: most prestigious first, then A→Z.
export function compareAwardPrestige(a, b) {
  return awardRank(a) - awardRank(b) || String(a ?? '').localeCompare(String(b ?? ''));
}
