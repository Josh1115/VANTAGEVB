import { useState } from 'react';
import { Link } from 'react-router-dom';
import { WhatsNewHistoryModal } from '../layout/WhatsNewModal';
import { TERMS_STORAGE_KEY } from '../auth/TermsGate';

import { LIST, LIST_ROW } from './SettingsUI';
import { currentVersion } from '../../utils/whatsNew';

// Version comes from the What's New notes (utils/whatsNew.js), not package.json.
const APP_VERSION = currentVersion();

const HEAD = 'text-lg font-bold text-white mb-2';

// About tab: mission, contact/support, app version, and the legal
// links (Terms, Privacy) that used to be their own Legal tab.
export function AboutTab() {
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  return (
    <div className="p-4 space-y-6">
      <section>
        <h2 className={HEAD}>Our Mission</h2>
        <p className="max-w-2xl text-base text-slate-200 leading-relaxed">
          Vantage exists to help coaches make better decisions in the moment, help players see their growth over time, and help every program honor its history. We believe great volleyball is built one decision, one season, and one legacy at a time.
        </p>
      </section>

      {/* Contact & app info */}
      <div>
        <p className={HEAD}>Support</p>
        <div className={LIST}>
          <a href="mailto:vantagevb@gmail.com" className={LIST_ROW}>
            <span className="flex items-center gap-3">
              <svg className="w-5 h-5 shrink-0 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <path d="M22 6l-10 7L2 6" />
              </svg>
              <span className="flex flex-col items-start">
                Contact Us
                <span className="text-sm font-normal text-slate-400">vantagevb@gmail.com</span>
              </span>
            </span>
            <span className="text-slate-400 text-lg leading-none">›</span>
          </a>
          <button type="button" onClick={() => setShowWhatsNew(true)} className={LIST_ROW}>
            <span className="flex items-center gap-3">
              <svg className="w-5 h-5 shrink-0 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3l1.9 5.8L20 10l-5 3.6L16.5 20 12 16.5 7.5 20 9 13.6 4 10l6.1-1.2z" />
              </svg>
              What&apos;s New
            </span>
            <span className="text-slate-400 text-lg leading-none">›</span>
          </button>
          {showWhatsNew && <WhatsNewHistoryModal onClose={() => setShowWhatsNew(false)} />}
          {APP_VERSION && (
            <div className={`${LIST_ROW} hover:bg-transparent active:bg-transparent`}>
              <span className="flex items-center gap-3">
                <svg className="w-5 h-5 shrink-0 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="16" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12.01" y2="8" />
                </svg>
                App Version
              </span>
              <span className="text-slate-300 font-mono text-sm">{APP_VERSION}</span>
            </div>
          )}
        </div>
      </div>

      {/* Legal */}
      <div>
        <p className={HEAD}>Legal</p>
        <div className={LIST}>
        <Link
          to="/terms"
          className={LIST_ROW}
        >
          <span className="flex items-center gap-3">
            <svg className="w-5 h-5 shrink-0 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
              <polyline points="10 9 9 9 8 9" />
            </svg>
            <span className="flex flex-col items-start">
              Terms &amp; Conditions
              {(() => {
                try {
                  const raw = localStorage.getItem(TERMS_STORAGE_KEY);
                  if (!raw) return null;
                  let acceptedAt = null;
                  try { acceptedAt = JSON.parse(raw).acceptedAt ?? null; } catch { /* old plain-string format */ }
                  if (!acceptedAt) return <span className="text-sm font-normal text-slate-400">Agreed (date not recorded)</span>;
                  const fmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
                  return <span className="text-sm font-normal text-slate-400">Agreed {fmt.format(new Date(acceptedAt))}</span>;
                } catch { return null; }
              })()}
            </span>
          </span>
          <span className="text-slate-400 text-lg leading-none">›</span>
        </Link>
        <Link
          to="/privacy"
          className={LIST_ROW}
        >
          <span className="flex items-center gap-3">
            <svg className="w-5 h-5 shrink-0 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
            Privacy Policy
          </span>
          <span className="text-slate-400 text-lg leading-none">›</span>
        </Link>
        </div>
      </div>

    </div>
  );
}
