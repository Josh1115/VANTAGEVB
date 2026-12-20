import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useMatchStore } from '../../store/matchStore';

// How often to actively re-check for a new version while the app is open.
// The browser only checks for a changed service-worker script on a genuine
// page load — a backgrounded/resumed PWA (the common mobile case: switching
// back to it rather than force-closing and relaunching) never gets one, so
// without this an update can sit undetected until the app is fully killed
// and reopened. Checking on foreground-resume covers that case immediately;
// this interval is just a backstop for a session left open uninterrupted.
const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
// Extra checks (page/tab change, window focus, back online) run at most this often.
const MIN_CHECK_GAP_MS = 60 * 1000;

export function UpdatePrompt() {
  const registrationRef = useRef(null);
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      registrationRef.current = registration;
    },
  });
  const matchId = useMatchStore(s => s.matchId);
  const [pendingUpdate, setPendingUpdate] = useState(false);
  const { pathname } = useLocation();
  const lastCheckRef = useRef(0);

  // Check for a new version, but not more than once a minute (cheap either way).
  const checkSoon = () => {
    const now = Date.now();
    if (now - lastCheckRef.current < MIN_CHECK_GAP_MS) return;
    lastCheckRef.current = now;
    registrationRef.current?.update()?.catch?.(() => {});
  };

  // Every page/tab change inside the app → check (throttled).
  useEffect(() => { checkSoon(); }, [pathname]);

  // Actively check for a new version — on foreground resume (covers a PWA
  // reopened from the background, not just a fresh load) and periodically
  // as a backstop for a long-running session. registration.update() is a
  // cheap conditional-GET of the SW script; if it's unchanged this is a
  // no-op, and if it changed the existing needRefresh flow below handles it.
  useEffect(() => {
    const checkForUpdate = () => registrationRef.current?.update()?.catch?.(() => {});

    const onVisible = () => { if (document.visibilityState === 'visible') checkForUpdate(); };
    document.addEventListener('visibilitychange', onVisible);
    // Computers: clicking back into the browser window doesn't fire visibilitychange.
    window.addEventListener('focus', checkSoon);
    // Back online after bad gym Wi-Fi.
    window.addEventListener('online', checkForUpdate);
    const interval = setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', checkSoon);
      window.removeEventListener('online', checkForUpdate);
      clearInterval(interval);
    };
  }, []);

  // When an update arrives, apply immediately if no match is live — otherwise defer.
  useEffect(() => {
    if (!needRefresh) return;
    if (!matchId) {
      updateServiceWorker(true);
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional (reviewed 2026-12-20): resets/loading state when inputs change; works as intended
      setPendingUpdate(true);
    }
  }, [needRefresh]); // eslint-disable-line react-hooks/exhaustive-deps

  // When the match ends and an update is waiting, apply it automatically.
  useEffect(() => {
    if (pendingUpdate && !matchId) {
      updateServiceWorker(true);
    }
  }, [matchId, pendingUpdate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Only show the banner while a match is actively in progress with a pending update.
  if (!pendingUpdate || !matchId) return null;

  return (
    <div className="fixed bottom-24 left-0 right-0 z-50 px-4 pointer-events-none">
      <div className="bg-slate-800 border border-slate-600/80 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 shadow-xl pointer-events-auto">
        <p className="text-xs text-slate-300 leading-snug">
          App update ready — will apply automatically after your match.
        </p>
        <button
          onClick={() => updateServiceWorker(true)}
          className="text-xs font-bold text-primary shrink-0 hover:text-orange-300 transition-colors whitespace-nowrap"
        >
          Apply now
        </button>
      </div>
    </div>
  );
}
