// Plan constants and pure plan-resolution logic, kept dependency-free (no React,
// no AuthContext) so both the usePlan() hook and non-component code (like
// AuthContext's own cloud sync) can use them without a circular import.

// Number of teams allowed per plan
export const PLAN_TEAMS = {
  inactive:      0,
  trial:         1,
  '1_team':      1,
  '2_teams':     2,
  '3_teams':     3,
  '4_teams':     4,
  '5plus_teams': 5,
  master:        99,
};

export const PLAN_PRICES = {
  '1_team':      '$79.99',
  '2_teams':     '$139.99',
  '3_teams':     '$189.99',
  '4_teams':     '$229.99',
  '5plus_teams': '$259.99',
};

// Plans can't be upgraded part-way: a coach on an active paid plan isn't offered a
// bigger one. `currentPlan` is the effective plan from usePlan() ('inactive' once expired).
export function isBiggerPlan(currentPlan, targetPlan) {
  return PLAN_PRICES[currentPlan] != null && PLAN_TEAMS[targetPlan] > PLAN_TEAMS[currentPlan];
}

export const PLAN_LABELS = {
  trial:         'Trial',
  '1_team':      '1 Team',
  '2_teams':     '2 Teams',
  '3_teams':     '3 Teams',
  '4_teams':     '4 Teams',
  '5plus_teams': '5 Teams',
};

export const TRIAL_MATCH_LIMIT = 5;

// Features shared across every paid plan — only team count and price differ.
export const ALL_FEATURES = [
  'Live stat tracking for every touch',
  'Timeout and between-set insights',
  'Player and team stats, with attack and serve spray charts',
  'Rotation analysis and lineup optimizer',
  'Opponent scouting',
  'Record books, program history and player awards',
  'Whiteboard and practice tools',
  'PDF, CSV and MaxPreps exports',
  'Works offline, and Sync Now shares it across your devices',
  'Up to 50 matches per team per season',
];

// Numeric tier: 0=inactive, 1=trial, 2=paid, 3=master
export const PLAN_TIER = {
  inactive:      0,
  trial:         1,
  '1_team':      2,
  '2_teams':     2,
  '3_teams':     2,
  '4_teams':     2,
  '5plus_teams': 2,
  master:        3,
};

// Resolves a raw profiles row into the effective plan info, applying expiration.
// Shared by usePlan() and any non-React code (e.g. AuthContext's cloud sync) that
// needs to know a user's real teamsAllowed/matchLimit without rendering a component.
export function resolvePlanFromProfile(profile) {
  const rawPlan = profile?.plan ?? 'inactive';
  const now = new Date();
  const expiresAt = profile?.plan_expires_at ? new Date(profile.plan_expires_at) : null;
  const isExpired = expiresAt ? expiresAt < now : false;
  const plan = (rawPlan !== 'inactive' && rawPlan !== 'master' && isExpired) ? 'inactive' : rawPlan;
  const isActive = plan !== 'inactive';
  const teamsAllowed = PLAN_TEAMS[plan] ?? 0;
  const matchLimit = plan === 'trial' ? TRIAL_MATCH_LIMIT
    : plan === 'master' ? Infinity
    : isActive ? 50
    : Infinity;

  return { plan, isActive, isMaster: plan === 'master', teamsAllowed, matchLimit, isExpired, expiresAt };
}

const RENEWAL_REMINDER_DAYS = 30;

// Days left to show on the dashboard's renewal reminder, or null for no reminder.
// Paid plans only: a trial or master account has nothing to renew.
export function renewalReminderDays(tier, daysUntilExpiry) {
  if (tier !== PLAN_TIER['1_team'] || daysUntilExpiry == null) return null;
  return daysUntilExpiry <= RENEWAL_REMINDER_DAYS ? daysUntilExpiry : null;
}

export const MATCHES_LOCKED_MESSAGE = 'Your plan has expired. Renew your plan to add or start matches.';

// True when the account's plan no longer allows new matches. matchLimit stays
// Infinity for inactive plans on purpose, so sync and restore keep working on an
// expired account. No profile means the plan is unknown (still loading), not
// expired, so it must never lock a paying coach out.
export function matchesLockedForProfile(profile) {
  return !!profile && !resolvePlanFromProfile(profile).isActive;
}
