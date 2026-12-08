import { resolvePlanFromProfile, TRIAL_MATCH_LIMIT } from './planLimits';

const SOON_MS = 30 * 24 * 60 * 60 * 1000;

// Last full day of a package ("through Jan 31"): they end at midnight Chicago time.
export function packageEndLabel(expiresAt, format = { month: 'short', day: 'numeric', year: 'numeric' }) {
  return new Date(new Date(expiresAt).getTime() - 1)
    .toLocaleDateString('en-US', { ...format, timeZone: 'America/Chicago' });
}

// 01/31/27, for the dashboard line.
export const SHORT_DATE = { month: '2-digit', day: '2-digit', year: '2-digit' };

// What the dashboard says under Sync Now about when a team runs out: { text, tone },
// or null when there's nothing to show (the plan isn't known yet, or has no end date).
export function planEndLine(profile, teamName, now = new Date()) {
  if (!profile) return null;
  const { plan, isActive, isMaster, expiresAt } = resolvePlanFromProfile(profile);
  if (isMaster) return { text: `${teamName} Expires: ∞`, tone: 'ok' };
  if (plan === 'trial') return { text: `${teamName} Expires: After ${TRIAL_MATCH_LIMIT}th match`, tone: 'ok' };
  if (!expiresAt) return null;
  if (!isActive) return { text: `${teamName} Expired: ${packageEndLabel(expiresAt, SHORT_DATE)}`, tone: 'ended' };
  return { text: `${teamName} Expires: ${packageEndLabel(expiresAt, SHORT_DATE)}`, tone: expiresAt - now <= SOON_MS ? 'soon' : 'ok' };
}
