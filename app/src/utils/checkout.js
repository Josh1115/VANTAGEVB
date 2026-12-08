import { PASSES_ENABLED } from '../constants';
import { readCachedPasses } from './passApi';

// Shared helper for starting a Stripe Checkout session for a specific plan.
// Used by the Settings plan rows, the Upgrade page, and the post-signup
// "pending plan" flow (a plan picked before the visitor had an account).

// localStorage key: set when an anonymous visitor picks a plan before signing
// up. Read once a real session exists, then cleared.
export const PENDING_PLAN_KEY = 'vantage_pending_plan';

// sessionStorage key: the plan end date before checkout, so the Upgrade page can
// tell when the payment has landed even if the profile refreshed first.
export const EXPIRY_BEFORE_CHECKOUT_KEY = 'vantage_expiry_before_checkout';

// sessionStorage key: the passes this coach had before checkout, so the Upgrade page
// can tell when the new ones have arrived.
export const PASSES_BEFORE_CHECKOUT_KEY = 'vantage_passes_before_checkout';

// With Season Passes on, '3_teams' buys 3 passes instead of a 3-team package.
export async function startPlanCheckout(session, planKey, expiresBefore) {
  if (expiresBefore !== undefined) {
    try { sessionStorage.setItem(EXPIRY_BEFORE_CHECKOUT_KEY, JSON.stringify(expiresBefore ?? null)); } catch { /* private mode */ }
  }
  if (PASSES_ENABLED) {
    try { sessionStorage.setItem(PASSES_BEFORE_CHECKOUT_KEY, JSON.stringify((readCachedPasses() ?? []).map((p) => p.id))); } catch { /* private mode */ }
  }
  const res = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-checkout`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(PASSES_ENABLED ? { plan: planKey, kind: 'pass' } : { plan: planKey }),
    }
  );
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? 'Checkout failed');
  window.location.href = json.url;
}
