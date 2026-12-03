import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useAuth } from '../../contexts/AuthContext';
import { useMatchStore } from '../../store/matchStore';
import { RELEASES, getUnseenReleases, markWhatsNewSeen, mergeReleases, formatVersion, resolveShowMe } from '../../utils/whatsNew';

// One release's notes, in order of how much coaches care:
// New (biggest) → Improved → Fixes (small, muted).
// A note is plain text or { text, to } (to = page for the "Show me" button).
const noteText = (n) => (typeof n === 'string' ? n : n.text);

export function WhatsNewList({ notes, onShowMe }) {
  const { features = [], improvements = [], fixes = [] } = notes;
  return (
    <div className="space-y-4">
      {features.length > 0 && (
        <section>
          <p className="text-[11px] font-black uppercase tracking-wider text-[#E8530B] mb-1.5">✨ New</p>
          <ul className="space-y-1.5">
            {features.map((n) => (
              <li key={noteText(n)} className="flex gap-2 text-sm text-white font-semibold leading-snug">
                <span className="text-primary shrink-0">•</span>
                <span className="flex-1">{noteText(n)}</span>
                {n.to && onShowMe && (
                  <button
                    type="button"
                    onClick={() => onShowMe(n.to)}
                    className="shrink-0 self-start px-2.5 py-1 rounded-lg text-xs font-bold bg-[#E8530B] text-white hover:brightness-110"
                  >
                    Show me
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {improvements.length > 0 && (
        <section>
          <p className="text-[11px] font-black uppercase tracking-wider text-slate-300 mb-1.5">Improved</p>
          <ul className="space-y-1">
            {improvements.map((t) => (
              <li key={t} className="flex gap-2 text-sm text-slate-300 leading-snug">
                <span className="text-slate-500 shrink-0">•</span><span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {fixes.length > 0 && (
        <section>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Fixes</p>
          <ul className="space-y-0.5">
            {fixes.map((t) => (
              <li key={t} className="flex gap-2 text-xs text-slate-500 leading-snug">
                <span className="shrink-0">•</span><span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// Shown once after an update brings new release notes. Never during a live
// match (or on the live/lineup screens). Rendered by Layout outside the
// animated page wrapper so position:fixed works (feedback_vantage_fixed_modals).
export function WhatsNewModal({ hideNav = false }) {
  const { session } = useAuth();
  const matchId = useMatchStore((s) => s.matchId);
  const [unseen, setUnseen] = useState(null);
  const navigate = useNavigate();

  const blocked = !session || !!matchId || hideNav;

  useEffect(() => {
    if (blocked || unseen) return undefined;
    // Small delay so it doesn't pop over the page while it is still loading.
    const t = setTimeout(() => {
      const list = getUnseenReleases(session.user?.created_at);
      if (!list.length) return;
      // Safety net: fixes-only updates never pop up — mark them seen quietly
      // (still listed in Settings → About → What's New).
      const { features, improvements } = mergeReleases(list);
      if (!features.length && !improvements.length) { markWhatsNewSeen(); return; }
      setUnseen(list);
    }, 1200);
    return () => clearTimeout(t);
  }, [blocked, session]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!unseen || blocked) return null;

  const close = () => { markWhatsNewSeen(); setUnseen(null); };
  const showMe = (to) => { close(); navigate(resolveShowMe(to)); };
  const base = unseen.length > 1 ? "What's new since your last update" : "What's new in Vantage";
  const v = formatVersion(unseen[0].version);

  return (
    <WhatsNewShell title={base} version={v} onClose={close}>
      <WhatsNewList notes={mergeReleases(unseen)} onShowMe={showMe} />
    </WhatsNewShell>
  );
}

// Shared look: centered header strip (a shade lighter than the pop-up) and a
// full-width GOT IT! button. Modal gets no title, so the strip replaces it.
function WhatsNewShell({ title, version, onClose, children }) {
  return (
    <Modal
      onClose={onClose}
      footer={<Button variant="primary" onClick={onClose} className="w-full font-black tracking-wide">GOT IT!</Button>}
    >
      <div className="-mx-6 mb-4 px-6 py-4 bg-slate-700/60 border-b border-slate-600/60 rounded-t-2xl text-center">
        <h2 className="text-lg font-bold text-white">{title}</h2>
        {version && <p className="text-xs font-bold text-slate-400 mt-0.5">{version}</p>}
      </div>
      {children}
    </Modal>
  );
}

// Settings → About → What's New: same look; latest update first, then older
// updates underneath with their version + date.
export function WhatsNewHistoryModal({ onClose }) {
  const navigate = useNavigate();
  const [latest, ...older] = RELEASES;
  const showMe = (to) => { onClose(); navigate(resolveShowMe(to)); };
  if (!latest) return null;
  return (
    <WhatsNewShell title="What's new in Vantage" version={formatVersion(latest.version)} onClose={onClose}>
      <WhatsNewList notes={latest} onShowMe={showMe} />
      {older.map((r) => (
        <div key={r.id} className="mt-6">
          <p className="text-xs font-bold text-slate-400 mb-2 pb-1 border-b border-slate-700/60">
            {r.version && <span className="text-slate-200 mr-2">{formatVersion(r.version)}</span>}{r.date}
          </p>
          <WhatsNewList notes={r} onShowMe={showMe} />
        </div>
      ))}
    </WhatsNewShell>
  );
}
