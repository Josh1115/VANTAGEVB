// Shared opponent logo library (Supabase functions in
// supabase/migrations/20261201_shared_logos.sql). Uses direct fetch with the
// access token from React state (supabase-js session calls can sign users out
// on iOS Safari). Every call fails quietly: offline = no suggestions, no errors.
import { db } from '../db/schema';
import { getIntStorage, STORAGE_KEYS } from './storage';

const US_STATES = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID',
  illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA',
  maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV',
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD',
  tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA',
  'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'district of columbia': 'DC',
};
export const STATE_CODES = [...new Set(Object.values(US_STATES))].sort();

// "Illinois" / "il" / "IL" -> "IL"; anything else -> '' (unknown).
export function stateCode(s) {
  const t = String(s ?? '').trim();
  if (!t) return '';
  if (t.length === 2 && STATE_CODES.includes(t.toUpperCase())) return t.toUpperCase();
  return US_STATES[t.toLowerCase()] ?? '';
}

// The coach's own state: default team's school, else any school with a state.
export async function getHomeState() {
  try {
    const teamId = getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID, null);
    const team = teamId ? await db.teams.get(teamId) : null;
    const org = team?.org_id ? await db.organizations.get(team.org_id) : null;
    if (stateCode(org?.state)) return stateCode(org.state);
    const orgs = await db.organizations.toArray();
    return stateCode(orgs.find((o) => stateCode(o.state))?.state);
  } catch {
    return '';
  }
}

async function rpc(session, fn, body) {
  if (!session?.access_token || !navigator.onLine) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!r.ok) return null;
    const text = await r.text();
    return text ? JSON.parse(text) : true;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function shareLogo(session, name, state, logo) {
  return rpc(session, 'share_logo', { p_name: name, p_state: stateCode(state), p_logo: logo });
}

export function reportSharedLogo(session, id) {
  return rpc(session, 'report_shared_logo', { p_id: id });
}

// Best logo for a school: same state first (most coaches), else the most-shared
// one from another state. Returns { id, state, logo, coaches, sameState } or null.
export async function findSharedLogo(session, name, homeState) {
  const rows = await rpc(session, 'find_shared_logos', { p_name: name });
  if (!Array.isArray(rows) || !rows.length) return null;
  const home = stateCode(homeState);
  const same = home ? rows.find((r) => r.state === home) : null;
  const pick = same ?? rows[0];
  return { ...pick, sameState: !!same || !home || pick.state === home };
}

export const schoolNameKey = (n) => String(n ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// Schools where the coach tapped "No thanks" (own school = 'own:' + name).
const DISMISS_KEY = 'vantage_shared_logo_dismissed';
export const dismissedLogos = () => {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]')); } catch { return new Set(); }
};
export function dismissLogo(key) {
  const d = dismissedLogos(); d.add(key);
  localStorage.setItem(DISMISS_KEY, JSON.stringify([...d]));
}
export const isOwnLogoDeclined = (name) => dismissedLogos().has(`own:${schoolNameKey(name)}`);

// Logo for the coach's OWN school. Never one labeled with a different state;
// showState = we don't know the coach's state, so show where the logo is from.
export async function findOwnSchoolLogo(session, name, state) {
  const own = stateCode(state);
  const hit = await findSharedLogo(session, name, own);
  if (!hit || (own && hit.state && hit.state !== own)) return null;
  return { ...hit, showState: !own && !!hit.state };
}
