import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/layout/PageHeader';
import { PassShopPage } from '../components/passes/PassShopPage';
import { PASSES_ENABLED } from '../constants';
import { packageEndLabel } from '../utils/planEndLine';
import { supabase } from '../utils/supabase';
import { useAuth } from '../contexts/AuthContext';
import { PLAN_PRICES, PLAN_LABELS, usePlan, isBiggerPlan } from '../hooks/usePlan';
import { ALL_FEATURES } from '../utils/planLimits';
import { startPlanCheckout, EXPIRY_BEFORE_CHECKOUT_KEY } from '../utils/checkout';

const PLANS = [
  { key: '1_team',      teams: 1,  highlight: false },
  { key: '2_teams',     teams: 2,  highlight: true  },
  { key: '3_teams',     teams: 3,  highlight: false },
  { key: '4_teams',     teams: 4,  highlight: false },
  { key: '5plus_teams', teams: 5,  highlight: false },
];

export function UpgradePage() {
  return PASSES_ENABLED ? <PassShopPage /> : <PackagePage />;
}

function PackagePage() {
  const { profile, refreshProfile, session } = useAuth();
  const [loadingPlan, setLoadingPlan] = useState(null);
  const [error, setError] = useState('');
  const [searchParams] = useSearchParams();

  // The effective plan: an expired plan counts as inactive, so its owner can buy it again.
  const { plan: normalizedPlan, expiresAt } = usePlan();
  const successPlan    = searchParams.get('plan');
  const didSucceed      = searchParams.get('success') === '1';
  const didCancel       = searchParams.get('canceled') === '1';
  const checkoutFailed  = searchParams.get('checkout_failed') === '1';

  // Poll until the webhook has landed and the plan matches
  useEffect(() => {
    if (!didSucceed || !successPlan || !session) return;

    let cancelled = false;
    let attempts = 0;
    const MAX_ATTEMPTS = 10;
    // A renewal keeps the same plan name, so only a new end date proves the payment landed.
    // Saved at checkout start; the profile may already show the new date by now.
    let saved;
    try { saved = sessionStorage.getItem(EXPIRY_BEFORE_CHECKOUT_KEY); } catch { saved = null; }
    const expiryBefore = saved != null ? JSON.parse(saved) : (profile?.plan_expires_at ?? null);

    async function checkPlan() {
      if (cancelled) return;
      const { data } = await supabase
        .from('profiles')
        .select('plan, plan_expires_at')
        .eq('id', session.user.id)
        .single();
      const landed = data?.plan === successPlan && (data?.plan_expires_at ?? null) !== expiryBefore;
      if (landed || attempts >= MAX_ATTEMPTS) {
        try { sessionStorage.removeItem(EXPIRY_BEFORE_CHECKOUT_KEY); } catch { /* ignore */ }
        if (!cancelled) refreshProfile();
      } else {
        attempts++;
        setTimeout(checkPlan, 2000);
      }
    }

    checkPlan();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional (reviewed 2026-12-20): deps chosen on purpose; adding the rest would re-run too often
  }, [didSucceed, successPlan, session]);

  async function handleUpgrade(planKey) {
    setError('');
    setLoadingPlan(planKey);
    try {
      if (!session) throw new Error('Not signed in');
      await startPlanCheckout(session, planKey, profile?.plan_expires_at ?? null);
    } catch (err) {
      setError(err.message);
      setLoadingPlan(null);
    }
  }

  const currentLabel = PLAN_LABELS[normalizedPlan];
  const isRenewing = normalizedPlan === 'inactive' && !!profile?.stripe_customer_id;

  return (
    <div className="pb-safe-bottom">
      <PageHeader title={isRenewing ? 'Renew Vantage' : 'Get Vantage'} />

      <div className="p-4 max-w-lg mx-auto flex flex-col gap-5">

        {/* Success / cancel banners */}
        {didSucceed && successPlan && (
          <div className="bg-emerald-900/40 border border-emerald-700 rounded-xl px-4 py-3 text-sm text-emerald-300 font-semibold text-center">
            You&rsquo;re all set on {PLAN_LABELS[successPlan] ?? successPlan}. Let&rsquo;s go!
          </div>
        )}
        {didCancel && (
          <div className="bg-slate-800 border border-slate-600 rounded-xl px-4 py-3 text-sm text-slate-400 text-center">
            No problem — you can subscribe any time.
          </div>
        )}
        {checkoutFailed && (
          <div className="bg-red-900/40 border border-red-700 rounded-xl px-4 py-3 text-sm text-red-300 text-center">
            We couldn&rsquo;t start checkout for the plan you picked. Pick a plan below to try again.
          </div>
        )}

        {/* Current plan */}
        {currentLabel && (
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-400">Current plan:</span>
            <span className="text-sm font-bold text-primary">
              {currentLabel} / season
              {expiresAt && `, expires on ${packageEndLabel(expiresAt)}`}
            </span>
          </div>
        )}

        {error && (
          <div className="bg-red-900/40 border border-red-700 rounded-xl px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {/* What's included — shared across all plans */}
        <div className="bg-slate-800/60 rounded-xl p-4">
          <div className="text-xs font-black text-slate-400 uppercase tracking-widest mb-3">
            Everything included
          </div>
          <ul className="flex flex-col gap-1.5">
            {ALL_FEATURES.map(f => (
              <li key={f} className="flex items-start gap-2 text-sm text-slate-300">
                <span className="text-emerald-400 mt-px leading-none shrink-0">✓</span>
                {f}
              </li>
            ))}
          </ul>
        </div>

        {/* Plan cards — only differ by team count and price */}
        <div className="text-xs font-black text-slate-400 uppercase tracking-widest">
          Choose your team count
        </div>

        {PLANS.filter((plan) => !isBiggerPlan(normalizedPlan, plan.key)).map((plan) => {
          const owned   = normalizedPlan === plan.key;
          const renewable = owned && !!expiresAt; // a plan with no end date has nothing to renew
          const loading = loadingPlan === plan.key;
          const disabled = loadingPlan !== null && !loading;
          const teamsLabel = plan.teams === 99 ? '5+ Teams' : `${plan.teams} Team${plan.teams > 1 ? 's' : ''}`;

          return (
            <div
              key={plan.key}
              className={`rounded-xl border overflow-hidden ${
                plan.highlight
                  ? 'border-primary bg-primary/5'
                  : 'border-slate-700 bg-surface'
              }`}
            >
              {plan.highlight && (
                <div className="bg-primary text-white text-[10px] font-black tracking-widest text-center py-1">
                  MOST POPULAR
                </div>
              )}
              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-base font-black text-white">{teamsLabel}</div>
                  <div className="text-xs text-slate-400 mt-0.5">50 matches/season</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xl font-black text-white">{PLAN_PRICES[plan.key]}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">per season</div>
                </div>
              </div>
              <div className="px-4 pb-4">
                {owned && !renewable ? (
                  <div className="w-full rounded-xl bg-slate-700 py-2.5 text-sm font-bold text-slate-400 text-center">
                    Current Plan
                  </div>
                ) : (
                  <button
                    onClick={() => handleUpgrade(plan.key)}
                    disabled={disabled || loading}
                    className={`w-full rounded-xl py-2.5 text-sm font-black tracking-wide transition-all active:scale-[0.97] disabled:opacity-50 ${
                      plan.highlight
                        ? 'bg-primary text-white'
                        : 'bg-slate-700 text-white hover:bg-slate-600'
                    }`}
                  >
                    {loading ? 'Redirecting…' : `${isRenewing || renewable ? 'Renew' : 'Purchase'} — ${PLAN_PRICES[plan.key]}`}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {isBiggerPlan(normalizedPlan, '5plus_teams') && (
          <p className="text-sm text-slate-400 text-center">Need more teams? <a href="mailto:vantagevb@gmail.com?subject=More%20teams" className="text-primary font-semibold hover:text-orange-300">Contact us</a></p>
        )}
        <p className="text-xs text-slate-500 text-center pb-2">
          One-time payment per season. Payments processed by Stripe — no card data touches our servers.
        </p>
      </div>
    </div>
  );
}
