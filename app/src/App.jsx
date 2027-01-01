import { useState, useRef, useEffect, useSyncExternalStore, lazy, Suspense } from 'react';
import { RouterProvider } from 'react-router-dom';
import { router } from './router';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { TermsGate } from './components/auth/TermsGate';
// Only logged-out users see these, so they load on demand instead of at startup.
const LoginPage         = lazy(() => import('./components/auth/LoginPage').then(m => ({ default: m.LoginPage })));
const SignupWizard      = lazy(() => import('./components/auth/SignupWizard').then(m => ({ default: m.SignupWizard })));
const ResetPasswordPage = lazy(() => import('./components/auth/ResetPasswordPage').then(m => ({ default: m.ResetPasswordPage })));
const DataRepairScreen  = lazy(() => import('./components/shared/DataRepairScreen').then(m => ({ default: m.DataRepairScreen })));
const PublicLegalPage   = lazy(() => import('./components/auth/PublicLegalPage').then(m => ({ default: m.PublicLegalPage })));
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { getRepairState, subscribeRepairState } from './db/openState';
import { legalPageFor } from './utils/legalPath';

// Opened straight on /terms or /privacy (e.g. from the signup form): show it to
// anyone. Going there from inside the app still uses the router's pages.
const openedLegalPage = legalPageFor(window.location.pathname);

// sessionStorage key marking "already redirected home this tab" — see the
// redirect logic below. Also referenced (as the same literal, to avoid a
// circular import) by AuthContext's sign-out/switch, which clear it so a
// genuine new login still lands on the dashboard.
const HOME_REDIRECT_KEY = 'vbstat_home_redirected';

function AppShell() {
  const { session, loading, recoveryMode, clearRecoveryMode } = useAuth();
  const [view, setView] = useState('login'); // 'login' | 'signup'
  const hasRedirectedHome = useRef(false);
  const repair = useSyncExternalStore(subscribeRepairState, getRepairState);

  // Catch-up auto-scouting a few seconds after sign-in: any finished match that
  // still has no scouting notes (older games, box scores, games from another device).
  useEffect(() => {
    if (loading || !session || repair) return undefined;
    const t = setTimeout(() => { import('./stats/autoScout').then((m) => m.autoScoutAll()).catch(() => {}); }, 5000);
    return () => clearTimeout(t);
  }, [loading, session, repair]);

  useEffect(() => {
    if (!loading) {
      document.title = session ? 'VANTAGE' : 'Vantage: Volleyball Stats App for Coaches';
    }
  }, [session, loading]);

  // The first time auth resolves to a logged-in session — whether from a
  // fresh login or an already-valid session restored on app boot — reset
  // the URL to home so the user never lands on whatever page happened to
  // be open last, on any device. sessionStorage (not localStorage) is the
  // signal for "already did this": it survives a plain refresh in the same
  // tab (so refreshing keeps you on the current page) but is empty again on
  // a brand-new tab/device, and is explicitly cleared on sign-out/account
  // switch in AuthContext so a genuine re-login still goes home.
  if (!loading && session && !hasRedirectedHome.current) {
    hasRedirectedHome.current = true;
    let alreadyThisTab = false;
    try { alreadyThisTab = sessionStorage.getItem(HOME_REDIRECT_KEY) === '1'; } catch { /* private mode etc */ }
    if (!alreadyThisTab) {
      try { sessionStorage.setItem(HOME_REDIRECT_KEY, '1'); } catch { /* best-effort */ }
      router.navigate('/', { replace: true });
    }
  }

  const spinner = (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
    </div>
  );

  if (loading) return spinner;

  if (recoveryMode) {
    return <Suspense fallback={spinner}><ResetPasswordPage onDone={clearRecoveryMode} /></Suspense>;
  }

  if (!session) {
    if (view === 'signup') {
      return (
        <Suspense fallback={spinner}>
          <SignupWizard
            onComplete={() => setView('login')}
            onBack={() => setView('login')}
            onLogin={() => setView('login-form')}
          />
        </Suspense>
      );
    }
    return <Suspense fallback={spinner}><LoginPage startOnForm={view === 'login-form'} onSignup={() => setView('signup')} /></Suspense>;
  }

  // This device's saved data won't open: offer a repair instead of a broken app.
  if (repair) return <Suspense fallback={spinner}><DataRepairScreen repair={repair} /></Suspense>;

  return (
    <TermsGate>
      <RouterProvider router={router} />
    </TermsGate>
  );
}

export default function App() {
  if (openedLegalPage) {
    return (
      <ErrorBoundary>
        <Suspense fallback={null}><PublicLegalPage page={openedLegalPage} /></Suspense>
      </ErrorBoundary>
    );
  }
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
