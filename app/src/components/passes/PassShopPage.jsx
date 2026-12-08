import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useUiStore } from '../../store/uiStore';
import { PASSES_BEFORE_CHECKOUT_KEY } from '../../utils/checkout';
import { waitingPasses } from '../../utils/seasonPasses';
import { PageHeader } from '../layout/PageHeader';
import { Button } from '../ui/Button';
import { PassShop } from './PassShop';

const TRIES = 15; // every 2 seconds

// The Upgrade page while Season Passes are on.
export function PassShopPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { refreshAccess } = useAuth();
  const openPassAttach = useUiStore((s) => s.openPassAttach);
  const bought = params.get('success') === '1';
  const [arrived, setArrived] = useState(null); // null = waiting, false = gave up, true = here

  // Back from paying: the passes show up a few seconds later, once Stripe tells the server.
  useEffect(() => {
    if (!bought) return undefined;
    let stop = false;
    let timer;
    let before = [];
    try { before = JSON.parse(sessionStorage.getItem(PASSES_BEFORE_CHECKOUT_KEY) ?? '[]'); } catch { /* private mode */ }
    async function look(tries) {
      const fresh = await refreshAccess();
      if (stop) return;
      if (fresh?.passes.some((p) => !before.includes(p.id))) {
        setArrived(true);
        if (waitingPasses(fresh.passes).length) openPassAttach();
      } else if (tries > 1) {
        timer = setTimeout(() => look(tries - 1), 2000);
      } else {
        setArrived(false);
      }
    }
    look(TRIES);
    return () => { stop = true; clearTimeout(timer); };
  }, [bought, refreshAccess, openPassAttach]);

  const banner = 'rounded-xl px-4 py-3 text-sm font-semibold text-center border';
  return (
    <div className="pb-safe-bottom">
      <PageHeader title="Get Season Passes" />
      <div className="p-4 max-w-lg mx-auto flex flex-col gap-5">
        {bought && arrived && (
          <div className={`${banner} bg-emerald-900/40 border-emerald-700 text-emerald-300`}>
            <p>You&rsquo;re all set! Your passes are ready.</p>
            <Button className="mt-3" onClick={() => navigate('/')}>Go to Dashboard</Button>
          </div>
        )}
        {bought && arrived === null && (
          <div className={`${banner} bg-slate-800 border-slate-600 text-slate-300`}>Payment received. Getting your passes ready…</div>
        )}
        {bought && arrived === false && (
          <div className={`${banner} bg-amber-900/30 border-amber-700 text-amber-300`}>
            Your payment went through, but your passes are taking longer than usual. Close and reopen Vantage in a minute. Still missing? Email vantagevb@gmail.com. Please don&rsquo;t buy again.
          </div>
        )}
        {params.get('canceled') === '1' && (
          <div className={`${banner} bg-slate-800 border-slate-600 text-slate-400`}>No problem. You weren&rsquo;t charged.</div>
        )}
        {params.get('checkout_failed') === '1' && (
          <div className={`${banner} bg-red-900/40 border-red-700 text-red-300`}>We couldn&rsquo;t open checkout. Pick your passes below to try again.</div>
        )}
        <PassShop />
      </div>
    </div>
  );
}
