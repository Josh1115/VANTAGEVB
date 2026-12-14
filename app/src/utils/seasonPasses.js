// Season Pass rules: 1 pass = 1 team for 9 months from payment. Kept dependency-free
// (no React, no database) like planLimits.js. A pass row comes from the server's
// season_passes table. `passes === null` means "never loaded", which is not "none".
import { resolvePlanFromProfile, PLAN_TEAMS } from './planLimits';
import { planEndLine, SHORT_DATE } from './planEndLine';

export const PASS_MATCH_LIMIT = 50; // per season, same as a package
export const PASS_REMINDER_DAYS = 30;
export const PASS_NEEDED_MESSAGE = 'This team needs a Season Pass to add or start matches.';

const DAY = 24 * 60 * 60 * 1000;
const norm = (s) => String(s ?? '').trim().toLowerCase();

export const isPassActive = (p, now = new Date()) => !p.removed_at && new Date(p.ends_at) > now;
export const activePasses = (passes, now = new Date()) => (passes ?? []).filter((p) => isPassActive(p, now));
export const waitingPasses = (passes, now = new Date()) => activePasses(passes, now)
  .filter((p) => !p.team_uid)
  .sort((a, b) => new Date(a.ends_at) - new Date(b.ends_at));

// A pass works through the end of its last day in Hawaii, so format it there or
// it can read as the next day.
export function passEndLabel(pass, format = { month: 'short', day: 'numeric', year: 'numeric' }) {
  return new Date(new Date(pass.ends_at).getTime() - 1)
    .toLocaleDateString('en-US', { ...format, timeZone: 'Pacific/Honolulu' });
}

// Last day of a pass bought right now: 9 months after today's Chicago date, the same
// sum the server does (Nov 30 + 9 months = Aug 30; May 31 + 9 months = Feb 28).
export function passEndIfBoughtNow(now = new Date()) {
  const [y, m, d] = now.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }).split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m - 1 + 10, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + 9, Math.min(d, daysInMonth)))
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

// Whole calendar days from today (on this device) to the pass's last day: 0 = today.
export function passDaysLeft(pass, now = new Date()) {
  const [y, m, d] = new Date(new Date(pass.ends_at).getTime() - 1)
    .toLocaleDateString('en-CA', { timeZone: 'Pacific/Honolulu' }).split('-').map(Number);
  return Math.max(0, Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY));
}

// Backup way to recognise a team when its uid changed (two devices' copies combined).
export function passTeamKey(team) {
  return [team.orgName, team.name, team.gender, team.level, team.age_group].map(norm).join('|');
}

const LEVELS = {
  varsity: 'Varsity', jv: 'JV', jv2: 'JV2', soph: 'Sophomore', frosh_soph: 'Frosh/Soph', frosh: 'Freshman', freshman: 'Freshman',
  gr8: '8th Grade', gr7: '7th Grade', gr6: '6th Grade', a_team: 'A Team', b_team: 'B Team', club: 'Club',
};

// A team's name, plus whatever tells it apart from other teams with the same name:
// "Eagles · JV". A pass can't be moved, so two teams must never look the same.
export function passTeamLabel(team, teams) {
  const twins = teams.filter((t) => t.id !== team.id && norm(t.name) === norm(team.name));
  const extra = [
    ['level', (v) => LEVELS[v] ?? v], ['age_group', (v) => v],
    ['gender', (v) => ({ F: 'Girls', M: 'Boys' }[v] ?? v)], ['orgName', (v) => v],
  ].filter(([k]) => team[k] && twins.some((t) => norm(t[k]) !== norm(team[k]))).map(([k, show]) => show(team[k]));
  return [team.name, ...extra].join(' · ');
}

// The one team on this device a pass belongs to: by uid, else by key when exactly one
// fits. null = waiting, not on this device, or unclear.
export function teamForPass(pass, teams) {
  if (!pass.team_uid) return null;
  const byUid = teams.find((t) => t.uid === pass.team_uid);
  if (byUid) return byUid;
  const byKey = pass.team_key ? teams.filter((t) => passTeamKey(t) === pass.team_key) : [];
  return byKey.length === 1 ? byKey[0] : null;
}

// Was this pass's team (or its whole school/club) deleted? `deleted` = { team, organization }:
// Sets of lowercased deletion keys (see deletedTeamKeys in hooks/usePasses.js). Only
// used when the team isn't on this device: deleted means the pass is spent on it,
// not "maybe it just hasn't synced here yet".
export function passTeamDeleted(pass, deleted) {
  if (!pass?.team_key || !deleted) return false;
  const [org, name, gender, level, age] = pass.team_key.split('|');
  if (deleted.organization?.has(org)) return true;
  const base = [org, name, gender, level].join('|');
  return !!deleted.team && (deleted.team.has(age ? `${base}|${age}` : base) || deleted.team.has(base));
}

// Can deleting this pass's team free it for another team? Only within 24 hours of
// attaching it and before the server has seen a match on it (the server has the last word).
export const PASS_FREE_HOURS = 24;
export function canFreePass(pass, now = Date.now()) {
  if (!pass?.team_uid || pass.used_at || !pass.attached_at) return false;
  return now - new Date(pass.attached_at).getTime() < PASS_FREE_HOURS * 3600 * 1000;
}

// The team's pass with the latest end date, expired ones included (for "Pass ended…").
export function passForTeam(team, passes, teams) {
  return (passes ?? [])
    .filter((p) => !p.removed_at && teamForPass(p, teams)?.id === team.id)
    .sort((a, b) => new Date(b.ends_at) - new Date(a.ends_at))[0] ?? null;
}

// May this coach add or start a match for this team?
//   status: 'ok' | 'attach' (a paid pass is waiting for a team) | 'locked'
//   source: what allowed it. plan/matchLimit are what the match screens should enforce.
// Master is checked first. Anything we can't be sure about is allowed.
export function teamAccess({ profile, passes, teams, team, deleted = null, now = new Date() }) {
  const base = resolvePlanFromProfile(profile);
  const { plan, matchLimit } = base;
  if (base.isMaster) return { status: 'ok', source: 'master', plan, matchLimit, pass: null };
  const allow = (source, pass = null) => ({ status: 'ok', source, plan: 'pass', matchLimit: PASS_MATCH_LIMIT, pass });
  const pass = team ? passForTeam(team, passes, teams) : null;
  if (pass && isPassActive(pass, now)) return allow('pass', pass);
  if (base.isActive && plan !== 'trial') return { status: 'ok', source: 'package', plan, matchLimit, pass: null };
  const active = activePasses(passes, now);
  // Buying a pass ends the trial, even if this device hasn't heard about it yet.
  if (plan === 'trial' && active.length === 0) return { status: 'ok', source: 'trial', plan, matchLimit, pass: null };
  if (!profile || passes == null || !team) return allow('unknown');
  if (active.some((p) => !p.team_uid)) return { ...allow('waiting'), status: 'attach' };
  if (active.some((p) => !teamForPass(p, teams) && !passTeamDeleted(p, deleted))) return allow('unclear');
  return { status: 'locked', source: null, plan: 'inactive', matchLimit: PASS_MATCH_LIMIT, pass };
}

// How many teams with an open season the account may have. Setup is free without a
// package; a trial or package keeps its own limit, plus one for each team with a pass.
export function teamLimit(profile, passes, now = new Date()) {
  const { plan, isActive } = resolvePlanFromProfile(profile);
  if (!isActive) return Infinity;
  const active = activePasses(passes, now);
  if (plan === 'trial' && active.length) return Infinity;
  const passTeams = new Set(active.filter((p) => p.team_uid).map((p) => p.team_uid)).size;
  return (PLAN_TEAMS[plan] ?? 0) + passTeams + active.filter((p) => !p.team_uid).length;
}

// Team to suggest for a waiting pass: only when the coach has one team and nothing
// covers it yet. Otherwise ask.
export function suggestedTeam({ profile, passes, teams, now = new Date() }) {
  if (teams.length !== 1) return null;
  const { isActive, plan } = resolvePlanFromProfile(profile);
  if (isActive && plan !== 'trial') return null;
  const pass = passForTeam(teams[0], passes, teams);
  return pass && isPassActive(pass, now) ? null : teams[0];
}

// Which waiting pass to ask about. Passes the coach is keeping for a new team
// (`forNewTeam` ids) go to new teams first and to existing teams last.
export function pickWaitingPass(waiting, forNewTeam, isNewTeam = false) {
  return waiting.find((p) => forNewTeam.includes(p.id) === isNewTeam) ?? waiting[0] ?? null;
}

// Teams whose pass is about to run out, soonest first.
export function passReminders(passes, teams, now = new Date(), days = PASS_REMINDER_DAYS) {
  return teams
    .map((team) => ({ team, pass: passForTeam(team, passes, teams) }))
    .filter(({ pass }) => pass && isPassActive(pass, now) && passDaysLeft(pass, now) <= days)
    .map((r) => ({ ...r, daysLeft: passDaysLeft(r.pass, now) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

// What the dashboard says about this team's end date with passes on: its own pass
// first, otherwise the same line packages get. null = no date to show.
export function teamEndLine({ profile, passes, teams, team, now = new Date() }) {
  if (!profile) return null;
  const { plan, isActive, isMaster, expiresAt } = resolvePlanFromProfile(profile);
  const name = passTeamLabel(team, teams);
  const pass = passForTeam(team, passes, teams);
  const packageEnds = isActive && plan !== 'trial' && expiresAt ? expiresAt : null;
  if (!isMaster && pass && isPassActive(pass, now) && !(packageEnds > new Date(pass.ends_at))) {
    const soon = passDaysLeft(pass, now) <= PASS_REMINDER_DAYS;
    return { text: `${name} Expires: ${passEndLabel(pass, SHORT_DATE)}`, tone: soon ? 'soon' : 'ok' };
  }
  if (isActive) return planEndLine(profile, name, now);
  if (teamAccess({ profile, passes, teams, team, now }).status === 'ok') return null;
  if (pass) return { text: `${name} Expired: ${passEndLabel(pass, SHORT_DATE)}`, tone: 'ended' };
  return planEndLine(profile, name, now) ?? { text: `${name}: no Season Pass yet`, tone: 'ended' };
}
