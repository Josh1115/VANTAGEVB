import { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { usePassTeams } from '../../hooks/usePasses';
import { usePlan, PLAN_PRICES } from '../../hooks/usePlan';
import { startPlanCheckout } from '../../utils/checkout';
import { ALL_FEATURES, PLAN_TEAMS } from '../../utils/planLimits';
import { packageEndLabel } from '../../utils/planEndLine';
import { isPassActive, passEndIfBoughtNow, passEndLabel, passForTeam, passTeamLabel } from '../../utils/seasonPasses';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { PassList } from './PassInfo';

const passCount = (n) => `${n} Season Pass${n > 1 ? 'es' : ''}`;

// The Season Pass price list. Used by the Upgrade page and Settings → Pricing.
export function PassShop() {
  const { session, profile, passes } = useAuth();
  const { plan, isMaster, hasPackage, expiresAt } = usePlan();
  const teams = usePassTeams() ?? [];
  const [loading, setLoading] = useState(null); // plan key being opened
  const [confirm, setConfirm] = useState(null); // plan key waiting on the "already covered" warning
  const [error, setError] = useState('');

  const packageUntil = hasPackage && plan !== 'trial' && !isMaster && expiresAt ? packageEndLabel(expiresAt) : null;
  const covered = teams
    .map((t) => ({ id: t.id, name: passTeamLabel(t, teams), pass: passForTeam(t, passes, teams) }))
    .filter((t) => t.pass && isPassActive(t.pass));

  async function buy(key) {
    setConfirm(null);
    setError('');
    setLoading(key);
    try {
      if (!session) throw new Error('Not signed in');
      await startPlanCheckout(session, key, profile?.plan_expires_at ?? null);
    } catch (err) {
      // fetch throws a TypeError when it can't reach the server at all
      setError(err instanceof TypeError ? "Couldn't reach checkout. Check your internet and try again." : err.message);
      setLoading(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="text-center">
        <p className="text-base font-black text-white">1 pass = 1 team for 9 months</p>
        {isMaster
          ? <p className="text-sm text-yellow-400 mt-1">Master account: unlimited teams, no expiration. You don&apos;t need a pass.</p>
          : <p className="text-sm text-slate-300 mt-1">Buy today and it&apos;s good through <span className="font-bold text-white">{passEndIfBoughtNow()}</span>.</p>}
      </div>

      {packageUntil && (
        <p className="text-sm text-slate-300 text-center">Your current package runs until <span className="font-bold text-white">{packageUntil}</span>.</p>
      )}
      <PassList />

      {error && (
        <div className="bg-red-900/40 border border-red-700 rounded-xl px-4 py-3 text-sm text-red-300">{error}</div>
      )}

      <div className="rounded-xl overflow-hidden border border-slate-700 divide-y divide-slate-700">
        {Object.entries(PLAN_PRICES).map(([key, price]) => (
          <button
            key={key}
            type="button"
            disabled={isMaster || loading !== null}
            onClick={() => (covered.length || packageUntil ? setConfirm(key) : buy(key))}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left bg-slate-800/40 enabled:hover:bg-slate-700/60 enabled:active:bg-slate-700 transition-colors disabled:cursor-default"
          >
            <span>
              <span className="block text-sm font-bold text-white">{passCount(PLAN_TEAMS[key])}</span>
              <span className="block text-xs text-slate-400">{PLAN_TEAMS[key] > 1 ? `${PLAN_TEAMS[key]} teams, one pass each` : '1 team'} · 50 matches per season</span>
            </span>
            <span className="flex items-center gap-2 shrink-0">
              <span className="text-base font-black text-primary">{loading === key ? 'Opening…' : price}</span>
              {!isMaster && <span className="text-slate-500">›</span>}
            </span>
          </button>
        ))}
      </div>
      <p className="text-sm text-slate-400 text-center">
        Need more than 5? <a href="mailto:vantagevb@gmail.com?subject=More%20than%205%20Season%20Passes" className="text-primary font-semibold hover:text-orange-300">Contact us</a>
      </p>

      <div className="bg-slate-800/60 rounded-xl p-4">
        <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-3">Everything included</p>
        <ul className="flex flex-col gap-1.5">
          {ALL_FEATURES.map((f) => (
            <li key={f} className="flex items-start gap-2 text-sm text-slate-300">
              <span className="text-emerald-400 mt-px leading-none shrink-0">✓</span>{f}
            </li>
          ))}
        </ul>
      </div>

      <p className="text-xs text-slate-500 text-center">
        One-time payment. Never renews by itself. All sales are final. Payments are processed by Stripe, so no card data touches our servers.
      </p>

      {confirm && (
        <Modal
          title="Before you buy"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
              <Button onClick={() => buy(confirm)}>Continue to payment</Button>
            </>
          }
        >
          <ul className="text-sm text-slate-300 space-y-1">
            {packageUntil && <li>Your package already covers your teams until <span className="font-bold text-white">{packageUntil}</span>.</li>}
            {covered.map((t) => (
              <li key={t.id}>{t.name} is already covered until <span className="font-bold text-white">{passEndLabel(t.pass)}</span>.</li>
            ))}
          </ul>
          <p className="text-sm text-amber-300 mt-3 pb-2">A new pass starts today and won&apos;t add on to that time.</p>
        </Modal>
      )}
    </div>
  );
}
