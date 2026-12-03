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

// Same prices in cents, for working out upgrade prices. The server never uses
// these: it reads the real amounts from Stripe (create-checkout).
export const PLAN_CENTS = {
  '1_team':      7999,
  '2_teams':     13999,
  '3_teams':     18999,
  '4_teams':     22999,
  '5plus_teams': 25999,
};

const fmtCents = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;

// "Upgrade for $X": a coach on an active paid plan pays only the difference to
// move to a bigger plan. `currentPlan` is the effective plan from usePlan()
// (already 'inactive' once expired). Returns { cents, label } or null when it
// isn't an upgrade (no active paid plan, same plan, or a smaller plan).
export function upgradePrice(currentPlan, targetPlan) {
  const from = PLAN_CENTS[currentPlan], to = PLAN_CENTS[targetPlan];
  if (from == null || to == null || to <= from) return null;
  return { cents: to - from, label: fmtCents(to - from) };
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
  'Vantage Point - Full Live Match Stat Entry',
  'Complete Access To Records, History, And Stats Pages',
  'Detailed Player & Team Analysis',
  'Rotation Analysis & Optimization',
  'Opponent Scouting & Tracking',
  'Practice Tools',
  'Up To 50 Matches Per Team Per Season',
  'PDF, CSV & MaxPreps Export (Trial User May Have Limitations)',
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
