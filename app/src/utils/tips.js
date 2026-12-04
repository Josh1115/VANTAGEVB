// Tips / Help pop-up: per-page tips for newer coaches. Pure helpers (no React)
// so they can be unit-tested. On/off + which pages were seen live in
// localStorage (STORAGE_KEYS.TIPS_ENABLED / TIPS_SEEN) — device only, no server.
import { STORAGE_KEYS } from './storage';

export const NEW_ACCOUNT_DAYS = 30;
export const TIPS_CHANGED_EVENT = 'vbstat-tips-changed';

export const PAGE_TIPS = {
  dashboard: { title: 'Dashboard', guide: '/help/first-match', tips: [
    { text: 'On game day, the big Start button starts today’s scheduled match in one tap.', show: 'dash-start' },
    { text: 'Use Schedule Match to add games ahead of time — then game day is one tap.', show: 'dash-schedule' },
    { text: 'Follow the Getting Started checklist to finish setting up your team.', show: 'dash-getting-started' },
    { text: 'Tap Sync to save your stats to the cloud. Always do this before switching to another iPad or computer.', show: 'dash-sync' },
  ] },
  team: { title: 'Team & Roster', guide: '/help/roster', tips: [
    'Tap a player to see their stats, awards, and career numbers.',
    'At the end of the year, use Graduate Seniors to move them off your active roster. Their stats stay saved.',
    'Past Players lets you bring back anyone you removed.',
    'Tap Edit to fix a name or number. To remove a player, swipe their row left (on a computer, hover and click the 🗑).',
  ] },
  season: { title: 'Season', guide: '/help/season-history', tips: [
    'Tap any match to see its full box score and stats.',
    { text: 'Scroll down for your team’s Shot Chart and Serve Placement for the whole season.', show: 'season-shot-chart' },
    { text: 'Tap + Schedule to add upcoming games.', show: 'season-schedule' },
  ] },
  lineup: { title: 'Lineup', guide: '/help/substitutions', tips: [
    'Put players in serving order — the court shows where everyone starts.',
    'Between sets, scroll down for set stats: score, player stats, and how each rotation did.',
  ] },
  live: { title: 'Live Match', guide: '/help/live-match', tips: [
    'Tap a player, then tap what they did (kill, dig, ace…). The score updates for you.',
    { text: 'Made a mistake? UNDO takes back the last tap and tells you what it undid.', show: 'live-undo' },
    { text: 'Tap SETTINGS on the bottom bar for the spray chart, player name format, and other live options.', show: 'live-settings' },
    'To rotate, press and HOLD a ROT button for a moment. Holding (not tapping) stops accidental rotations.',
    'Tap STATS on the bottom bar to check live stats without leaving the match.',
  ] },
  summary: { title: 'Match Summary', guide: '/help/match-summary', tips: [
    { text: 'Tap ✎ to fix the match info, score, or lineup after the game.', show: 'summary-edit' },
    { text: 'The ⬇ Download button (top right) has PDF, CSV, MaxPreps, Box Score and the share card.', show: 'summary-downloads' },
    'Scroll to the Score Timeline for lead changes, ties, and the biggest lead in each set. Hold a point on the graph to see the score.',
  ] },
  player: { title: 'Player', guide: '/help/player-report', tips: [
    'The Awards tab shows every medal and record this player has earned.',
    'In By Game, tap any column title to sort (like most kills first).',
  ] },
  records: { title: 'Records', guide: '/help/records-awards', tips: [
    'Records update automatically after every match — nothing to type in.',
    { text: 'Scroll to the bottom to export your records as a CSV file — a handy backup.', show: 'records-export' },
  ] },
  history: { title: 'History', guide: '/help/season-history', tips: [
    { text: 'Tap + Season to add past seasons from before Vantage. Just type wins and losses.', show: 'history-add-season' },
    'Trophies 🏆 show up for playoff rounds you won.',
  ] },
  reports: { title: 'Reports', guide: '/help/reports', tips: [
    'Pick a team and season at the top, then choose which matches to include.',
    'Scroll down to the Shot Chart to see where your hitters score most.',
  ] },
  opponents: { title: 'Opponents', guide: '/help/scouting', tips: [
    'Tap a team to see your record against them and what they tend to do.',
    'Scouting notes are written automatically after every finished match. Open a team to add your own notes or upload their logo.',
  ] },
  settings: { title: 'Settings', guide: null, tips: [
    { text: 'Personalization: your program name, colors, and look.', show: 'settings-tab-personalization', click: true },
    { text: 'Live Match: turn pop-ups (shot chart, serve zone) on or off.', show: 'settings-tab-live-match', click: true },
    { text: 'Help: step-by-step guides for every part of the app.', show: 'settings-tab-help', click: true },
    { text: 'Data: Cloud Sync and backups — keep your stats safe and on every device.', show: 'settings-tab-data', click: true },
  ] },
};

// A tip is a string or { text, show?, click? }. `show` = the data-tip="…" spot
// the "Show me" button scrolls to and lights up; `click` also taps it (tabs).
export const tipText = (tip) => (typeof tip === 'string' ? tip : tip.text);
export const tipTarget = (tip) => (typeof tip === 'string' ? null : tip.show ?? null);

// Route path → PAGE_TIPS key (null = no tips on this page).
export function pageKeyForPath(pathname = '') {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/') return 'dashboard';
  if (/^\/teams\/\d+\/players\/\d+$/.test(p)) return 'player';
  if (/^\/teams\/\d+$/.test(p)) return 'team';
  if (/^\/seasons\/\d+$/.test(p)) return 'season';
  if (/^\/matches\/\d+\/set-lineup$/.test(p)) return 'lineup';
  if (/^\/matches\/\d+\/live$/.test(p)) return 'live';
  if (/^\/matches\/\d+\/summary$/.test(p)) return 'summary';
  if (/^\/opponents(\/\d+)?$/.test(p)) return 'opponents';
  if (['/records', '/history', '/reports', '/settings'].includes(p)) return p.slice(1);
  return null;
}

// New accounts (signed up within NEW_ACCOUNT_DAYS) start with tips ON; older
// accounts start OFF. Once decided (or changed in Settings) the choice is saved.
export function defaultTipsEnabled(createdAt, now = Date.now()) {
  const t = createdAt ? new Date(createdAt).getTime() : NaN;
  if (Number.isNaN(t)) return false;
  return now - t <= NEW_ACCOUNT_DAYS * 24 * 60 * 60 * 1000;
}

export function getTipsEnabled(createdAt, storage = localStorage) {
  const v = storage.getItem(STORAGE_KEYS.TIPS_ENABLED);
  if (v === '1') return true;
  if (v === '0') return false;
  const on = defaultTipsEnabled(createdAt);
  storage.setItem(STORAGE_KEYS.TIPS_ENABLED, on ? '1' : '0');
  return on;
}

export function setTipsEnabled(on, storage = localStorage) {
  storage.setItem(STORAGE_KEYS.TIPS_ENABLED, on ? '1' : '0');
  notify();
}

export function getSeenPages(storage = localStorage) {
  try { return new Set(JSON.parse(storage.getItem(STORAGE_KEYS.TIPS_SEEN) || '[]')); }
  catch { return new Set(); }
}

export function markPageSeen(key, storage = localStorage) {
  const seen = getSeenPages(storage);
  seen.add(key);
  storage.setItem(STORAGE_KEYS.TIPS_SEEN, JSON.stringify([...seen]));
}

export function resetSeenTips(storage = localStorage) {
  storage.removeItem(STORAGE_KEYS.TIPS_SEEN);
  notify();
}

function notify() {
  try { window.dispatchEvent(new Event(TIPS_CHANGED_EVENT)); } catch { /* no window in tests */ }
}
