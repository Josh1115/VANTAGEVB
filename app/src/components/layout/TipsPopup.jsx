import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useMatchStore } from '../../store/matchStore';
import {
  PAGE_TIPS, pageKeyForPath, getTipsEnabled, setTipsEnabled,
  getSeenPages, markPageSeen, TIPS_CHANGED_EVENT, tipText, tipTarget,
} from '../../utils/tips';

// Tips / Help card for newer coaches. Shows once per page (first visit) while
// tips are on. Rendered by Layout OUTSIDE the animated page wrapper so its
// position:fixed isn't trapped by a transform (see feedback_vantage_fixed_modals).
export function TipsPopup({ hideNav = false }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { session } = useAuth();
  const createdAt = session?.user?.created_at ?? null;
  const pageKey = pageKeyForPath(pathname);

  const [version, setVersion] = useState(0);   // bumps when Settings changes tips
  const [shownKey, setShownKey] = useState(null);
  const [idx, setIdx] = useState(0);
  const [neverAgain, setNeverAgain] = useState(false);

  // Live match: only before the first point of the match.
  const liveIdle = useMatchStore((s) => s.setNumber === 1 && s.ourScore === 0 && s.oppScore === 0 && s.rallyCount === 0);

  useEffect(() => {
    const onChange = () => setVersion((v) => v + 1);
    window.addEventListener(TIPS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(TIPS_CHANGED_EVENT, onChange);
  }, []);

  // Pick up the page's tips a moment after arriving (no flash on quick hops).
  useEffect(() => {
    if (!session || !pageKey || !PAGE_TIPS[pageKey]) return undefined;
    if (!getTipsEnabled(createdAt) || getSeenPages().has(pageKey)) return undefined;
    const t = setTimeout(() => { setShownKey(pageKey); setIdx(0); setNeverAgain(false); }, 700);
    return () => clearTimeout(t);
  }, [pageKey, session, createdAt, version]);

  const page = shownKey && shownKey === pageKey ? PAGE_TIPS[shownKey] : null;
  const target = page ? tipTarget(page.tips[idx]) : null;

  // "Show me" only appears when the spot is actually on screen right now
  // (pages load in pieces, so re-check while the card is open).
  const [foundTarget, setFoundTarget] = useState(null); // target key seen on screen
  useEffect(() => {
    if (!target) return undefined;
    const check = () => setFoundTarget(document.querySelector(`[data-tip="${target}"]`) ? target : null);
    const t0 = setTimeout(check, 0);
    const iv = setInterval(check, 800);
    return () => { clearTimeout(t0); clearInterval(iv); };
  }, [target]);
  const hasTarget = !!target && foundTarget === target;

  if (!page) return null;
  if (shownKey === 'live' && !liveIdle) return null;

  const close = () => {
    markPageSeen(shownKey);
    if (neverAgain) setTipsEnabled(false);
    setShownKey(null);
  };
  const last = idx >= page.tips.length - 1;
  const tip = page.tips[idx];

  const showMe = () => {
    const el = document.querySelector(`[data-tip="${target}"]`);
    if (!el) return;
    if (tip.click) el.click();
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('tip-glow');
    void el.offsetWidth; // restart the glow if tapped twice
    el.classList.add('tip-glow');
    setTimeout(() => el.classList.remove('tip-glow'), 2600);
  };

  return (
    <div
      className={`fixed inset-x-0 z-[60] flex justify-center px-3 pointer-events-none`}
      style={hideNav ? { top: 'calc(env(safe-area-inset-top) + 0.75rem)' } : { bottom: 'calc(env(safe-area-inset-bottom) + 5.5rem)' }}
      role="dialog"
      aria-label={`Tip for ${page.title}`}
    >
      <div className="pointer-events-auto w-full max-w-md bg-slate-900 border border-primary/60 rounded-2xl shadow-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-black uppercase tracking-wider text-primary">💡 Tip — {page.title}</p>
          {page.tips.length > 1 && <p className="text-[11px] font-semibold text-slate-400 tabular-nums">{idx + 1} of {page.tips.length}</p>}
        </div>
        <p className="text-sm text-white leading-snug">{tipText(tip)}</p>
        <div className="flex items-center gap-2">
          {page.guide && (
            <button className="text-xs font-bold text-primary underline underline-offset-2" onClick={() => { close(); navigate(page.guide); }}>
              Full guide →
            </button>
          )}
          <div className="flex-1" />
          {hasTarget && (
            <button className="px-3 py-1.5 rounded-lg text-xs font-bold border border-primary text-primary" onClick={showMe}>
              Show me
            </button>
          )}
          {!last && (
            <button className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-700 text-white" onClick={() => setIdx((i) => i + 1)}>
              Next tip
            </button>
          )}
          <button className="px-3 py-1.5 rounded-lg text-xs font-bold bg-primary text-white" onClick={close}>
            Got it
          </button>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-400">
          <input type="checkbox" checked={neverAgain} onChange={(e) => setNeverAgain(e.target.checked)} />
          Don&rsquo;t show tips anymore
        </label>
      </div>
    </div>
  );
}
