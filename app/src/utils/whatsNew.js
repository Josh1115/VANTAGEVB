import { getIntStorage, STORAGE_KEYS } from './storage';

// "What's New" release notes, shown once after an app update (WhatsNewModal).
//
// HOW TO ADD AN UPDATE: put a new entry at the TOP of RELEASES with a new,
// later `id` (YYYY-MM-DD; add -2, -3 for a second release on the same day).
// Write in plain coach-friendly words, sorted by how much coaches care:
//   features     — brand-new things coaches can do (shown first, biggest)
//   improvements — existing features made better
//   fixes        — small bug fixes most coaches won't notice (shown last, small)
// Any section can be left out. Releases with nothing in them are skipped.
// A feature can be { text, to: '/page' } instead of plain text: it then gets
// a "Show me" button that opens that page (pages without IDs, e.g. /history).
// Use to: '/my-team' for the coach's own team (default team's Roster tab).
//
// VERSION NUMBER (shown in the pop-up title and Settings → About):
//   anything in `features` → middle number up, last back to 0 (1.4.0 → 1.5.0)
//   only improvements/fixes → last number up               (1.4.0 → 1.4.1)
//   first number only for something huge (full redesign)   (1.x → 2.0.0)
// Numbering started at 1.4.0 on Dec 3, 2026 (estimated from history:
// 1.0 = Aug 2026 season launch, +1 per month of new features).
export const RELEASES = [
  {
    id: '2026-12-31',
    version: '2.3.3',
    date: 'Dec 31, 2026',
    fixes: [
      'Career K% and ACE% on the Records page now show the right percentage.',
      'Correcting a stat after a match no longer changes a player\'s sets played.',
      'Records now only count finished matches.',
      'Team block totals now match on every page. Some may look a little different.',
      'Last 5 and Last 10 on the Stats page now put tournament matches in the right order, and Timeout Patterns skips exhibitions.',
      'Vantage now asks your device to keep your saved matches safe when storage runs low.',
    ],
  },
  {
    id: '2026-12-30-2',
    version: '2.3.2',
    date: 'Dec 30, 2026',
    fixes: [
      'Season and career projections no longer drop below a player\'s real totals late in the year, and finished seasons no longer show one.',
      'Ties now show in your record on every screen.',
      'The overall grade in the match report was a little too high. Straight B\'s now show as a B, not a B+.',
      'A player now needs at least 5 rated passes to be a match\'s top passer, and 10 to be ranked in passing on their player page.',
      'Season Progress now matches on the dashboard and season page, and the pass rating arrow no longer shows a false jump.',
    ],
  },
  {
    id: '2026-12-30',
    version: '2.3.1',
    date: 'Dec 30, 2026',
    improvements: [
      'Player pages and live stats now show wVER (the rating adjusted for position) with the correct grade. Some grades will look lower. Your players\' stats didn\'t change; the old grades were too high.',
      'Tied matches now show as ties (10–5–1) and count as half a win.',
    ],
    fixes: [
      'Live win chance now only uses your own team\'s past matches.',
      'Fixed per-set averages in Match Preview, right-side hitters in Offense Balance, and which matches and season the Rotation Optimizer uses.',
    ],
  },
  {
    id: '2026-12-29-2',
    version: '2.3.0',
    date: 'Dec 29, 2026',
    features: [
      { text: 'New Win Factors. Stats → Insights now shows a mark to aim for in each skill, your record when you hit it or miss it, and your last 5 matches. "Work on this first" tells you where to start.', to: '/reports?tab=insights' },
    ],
  },
  {
    id: '2026-12-29',
    version: '2.2.0',
    date: 'Dec 29, 2026',
    features: [
      { text: 'Point Battles: see your record when you win or lose each part of the game, like out-earning your opponent or making fewer errors. Find it on the Stats page under Insights.', to: '/reports' },
      'New Oppo Earned group: your opponent\'s kills, aces and blocks now have their own spot. Given now means only your own errors.',
      { text: 'You choose what counts as in system: only 3s, or 2s and 3s, for passes and for digs. Find it in Settings under Match Rules.', to: '/settings' },
    ],
    improvements: [
      'Some of your past numbers will change. We rechecked our math and fixed what was off. The plays you recorded have not changed.',
      'Win chance is more accurate. Two even teams now start near 50%. This also changes WPA.',
      'In system now looks at the pass or dig right before each hit, and counts only 3s unless you change it.',
      'Avg Pts/ROT now counts every time you were in a rotation, so your best and worst rotations may change.',
      'The timeout screen now counts hitters who were subbed out when it shows attacks by position.',
      'New Match now starts with the team you have selected.',
    ],
    fixes: [
      'The set-by-set chart no longer mixes in your opponent\'s hits.',
      'Receptions typed in from a box score no longer count as perfect passes. They show no pass rating.',
      'Automatic scouting notes now say the rotation is yours, not your opponent\'s.',
      'Serving points now go to the player who served. If you sent an older match to MaxPreps, download that file again.',
    ],
  },
  {
    id: '2026-12-28',
    version: '2.1.4',
    date: 'Dec 28, 2026',
    improvements: [
      'The Stats page now makes it easier to see how often you attack in system vs. out of system, and off free balls vs. transition.',
      'If your stats and the scoreboard don\'t match, Point Distribution now tells you why and which sets to check.',
      'Hitting percentage now looks the same on every page, like .286.',
    ],
    fixes: [
      'Point Distribution now counts video corrections and typed-in box scores correctly, so it matches your other stats.',
      'Insights no longer counts exhibition matches in your wins and losses, unless you pick them.',
    ],
  },
  {
    id: '2026-12-24',
    version: '2.1.3',
    date: 'Dec 24, 2026',
    improvements: [
      'Player profiles now show APR (pass rating) in Splits, Game Log and Career Stats.',
    ],
  },
  {
    id: '2026-12-23',
    version: '2.1.2',
    date: 'Dec 23, 2026',
    fixes: [
      "MaxPreps files now count every point your team wins on a player's serve, not just aces. To update a past match, download its file again and re-upload it.",
    ],
  },
  {
    id: '2026-12-22',
    version: '2.1.1',
    date: 'Dec 22, 2026',
    improvements: [
      "Jump between teammates right from a player's page. Use the arrows or the name menu at the top. It works for past seasons too.",
      'Player pages now show varsity experience as "EXP VAR 3 yrs" instead of "VARSITY 3rd Year."',
    ],
  },
  {
    id: '2026-12-21',
    version: '2.1.0',
    date: 'Dec 21, 2026',
    features: [
      "New on every player's Splits tab: By Month. See each month's numbers side by side, with your team's record that month.",
    ],
  },
  {
    id: '2026-12-09',
    version: '2.0.1',
    improvements: [
      'Season Pass update: If you delete a team within 24 hours of choosing it for a pass (and before playing a match), the pass is free for another team. After that, it stays with that team.',
    ],
  },
  {
    id: '2026-12-08-4',
    version: '2.0.0',
    date: 'Dec 8, 2026',
    features: [
      'Season Passes are here. 1 pass covers 1 team for 9 months from the day you buy it. Already have a package? Nothing changes until it ends.',
    ],
  },
  {
    id: '2026-12-08-3',
    version: '1.7.0',
    date: 'Dec 8, 2026',
    features: [
      'No school logo yet? If another coach has already shared it, Vantage will offer it on your Home page. Just tap "Use it".',
    ],
  },
  {
    id: '2026-12-08-2',
    version: '1.6.0',
    date: 'Dec 8, 2026',
    features: [
      { text: "Varsity Year: mark whether this is a player's 1st, 2nd, 3rd or 4th year on varsity. It shows on their profile and moves up when you start a new season.", to: '/my-team' },
    ],
  },
  {
    id: '2026-12-08',
    version: '1.5.1',
    date: 'Dec 8, 2026',
    improvements: [
      'Reminder: tap Sync Now after every match to back it up. Syncing is not automatic, and the Help guides now explain this clearly.',
      'The login page now shows season pricing up top and answers more common questions.',
    ],
  },
  {
    id: '2026-12-03-2',
    version: '1.5.0',
    date: 'Dec 3, 2026',
    features: [
      { text: 'Middle school teams: pick "Middle School" when adding a school to get 8th, 7th and 6th Grade or A and B Team levels, 6th–8th grades for players, and a "Move Up 8th Graders" step at season end.', to: '/teams' },
    ],
  },
  {
    id: '2026-12-03',
    version: '1.4.0',
    date: 'Dec 3, 2026',
    features: [
      { text: 'Team photos: add a team photo for each season on the Roster tab, with crop and zoom.', to: '/my-team' },
      { text: 'Player photos now show on roster cards (tap the camera to add one), the sub pop-up and the live name bar.', to: '/my-team' },
      'Opponent logos now appear on the spray chart, score timeline, match cards and more.',
    ],
    improvements: [
      'Sync is faster, and skips itself when nothing has changed.',
      'The score flow now shows lead changes, ties and the biggest lead of each set.',
      'Tablet player pages now look like the computer version.',
      'Help tips added to more pages, and empty pages now tell you what to do next.',
      'College commit names link to the player’s profile.',
      'Remove the background from an uploaded college logo with one tap.',
    ],
    fixes: [
      'The app picks up new updates sooner.',
      'Away matches now show “@” everywhere.',
      'Pop-up messages no longer hide under the top edge on iPads.',
      'Finished match scores no longer get cut off on small screens.',
    ],
  },
];

const SEEN_KEY = 'vantage_whats_new_seen';

// '/my-team' → the coach's default team page (opens on Roster); falls back
// to the Teams list if no default team is set. Other paths pass through.
export function resolveShowMe(to) {
  if (to !== '/my-team') return to;
  const id = getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID, null);
  return id ? `/teams/${id}` : '/teams';
}

export const latestReleaseId = () => RELEASES[0]?.id ?? null;

// "1.4.0" → "v1.4", "1.4.1" → "v1.4.1" (a trailing .0 is dropped).
export const formatVersion = (v) => (v ? `v${v.replace(/\.0$/, '')}` : '');
export const currentVersion = () => formatVersion(RELEASES[0]?.version);

// Releases this device hasn't shown yet (newest first).
// - Nothing stored + account made after the latest release → brand-new coach:
//   nothing to show (everything is new to them).
// - Nothing stored + older account → existing coach seeing this for the first
//   time: show only the latest release, not the whole history.
export function getUnseenReleases(accountCreatedAt) {
  const latest = latestReleaseId();
  if (!latest) return [];
  let seen = null;
  try { seen = localStorage.getItem(SEEN_KEY); } catch { /* private mode */ }
  if (!seen) {
    const created = accountCreatedAt ? String(accountCreatedAt).slice(0, 10) : null;
    if (created && created >= latest.slice(0, 10)) { markWhatsNewSeen(); return []; }
    return RELEASES.slice(0, 1);
  }
  return RELEASES.filter((r) => r.id > seen);
}

export function markWhatsNewSeen() {
  const latest = latestReleaseId();
  if (!latest) return;
  try { localStorage.setItem(SEEN_KEY, latest); } catch { /* private mode */ }
}

// Combine several releases into one New / Improved / Fixes list (newest first).
export function mergeReleases(releases) {
  return {
    features: releases.flatMap((r) => r.features ?? []),
    improvements: releases.flatMap((r) => r.improvements ?? []),
    fixes: releases.flatMap((r) => r.fixes ?? []),
  };
}
