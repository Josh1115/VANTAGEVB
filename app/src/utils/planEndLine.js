import { resolvePlanFromProfile } from './planLimits';

const SOON_MS = 30 * 24 * 60 * 60 * 1000;

// Last full day of a package ("through Jan 31"): they end at midnight Chicago time.
export function packageEndLabel(expiresAt) {
  return new Date(new Date(expiresAt).getTime() - 1)
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
}

// What the dashboard says under Sync Now about when a team runs out: { text, tone },
// or null when there's no date to show (trial, or the plan isn't known yet).
export function planEndLine(profile, teamName, now = new Date()) {
  if (!profile) return null;
  const { plan, isActive, isMaster, expiresAt } = resolvePlanFromProfile(profile);
  if (isMaster) return { text: `${teamName}: no expiration (Master)`, tone: 'ok' };
  if (plan === 'trial' || !expiresAt) return null;
  if (!isActive) return { text: `${teamName}: plan ended ${packageEndLabel(expiresAt)}`, tone: 'ended' };
  return { text: `${teamName}: active until ${packageEndLabel(expiresAt)}`, tone: expiresAt - now <= SOON_MS ? 'soon' : 'ok' };
}
