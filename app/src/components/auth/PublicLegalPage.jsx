import { useEffect } from 'react';
import { TermsContent } from './TermsContent';
import { PrivacyPolicyContent } from './PrivacyPolicyContent';

// Terms / Privacy opened straight from a link: readable by anyone, signed in or
// not. Shown without the app around it (no router), so it uses plain links.
export function PublicLegalPage({ page }) {
  const title = page === 'terms' ? 'Terms & Conditions' : 'Privacy Policy';

  useEffect(() => {
    document.title = `${title} | Vantage`;
    // Browser Back to an app page after a refresh here: load that page for real.
    const reload = () => { if (!window.location.hash) window.location.reload(); };
    window.addEventListener('popstate', reload);
    return () => window.removeEventListener('popstate', reload);
  }, [title]);

  return (
    <div className="min-h-screen bg-bg text-white">
      <div className="sticky top-0 z-10 bg-surface border-b border-slate-700 flex items-center gap-3 px-4 pb-3 pt-safe">
        <h1 className="font-bold text-lg tracking-wide flex-1">{title}</h1>
        <a href="/" className="text-sm font-semibold text-primary">Go to Vantage</a>
      </div>
      {page === 'terms' ? <TermsContent /> : <PrivacyPolicyContent />}
    </div>
  );
}
