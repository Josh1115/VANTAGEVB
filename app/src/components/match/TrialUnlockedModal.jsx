import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

const SEEN_KEY = 'vantage_trial_unlocked_seen';

// One-time pop-up for a trial coach's first finished match: points them to
// the best things that match just unlocked.
export function TrialUnlockedModal({ show, teamId, seasonId }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(() => {
    try { return !localStorage.getItem(SEEN_KEY); } catch { return false; }
  });
  if (!show || !open) return null;

  const close = () => {
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode */ }
    setOpen(false);
  };
  const go = (path) => { close(); navigate(path); };

  const items = [
    { icon: '📊', title: 'This Match Summary', text: 'Top performers, score timeline, shot chart and more. Scroll down.', action: close, cta: 'Stay here' },
    teamId && { icon: '👤', title: 'Player Profiles', text: 'Every player now has a profile with stats, highs and awards.', action: () => go(`/teams/${teamId}`), cta: 'Open roster' },
    seasonId && { icon: '📈', title: 'Season Stats', text: 'Team totals and leaders that grow with every match.', action: () => go(`/seasons/${seasonId}`), cta: 'Open season' },
    { icon: '📋', title: 'Reports', text: 'Rotation, serving and attacking breakdowns.', action: () => go('/reports'), cta: 'Open reports' },
  ].filter(Boolean);

  return (
    <Modal
      title="🎉 Look what you just unlocked"
      onClose={close}
      footer={<Button onClick={close}>Got it</Button>}
    >
      <p className="text-sm text-slate-300 mb-3">Your first match is in the books. Here&apos;s what Vantage built from it:</p>
      <div className="space-y-2">
        {items.map((it) => (
          <button
            key={it.title}
            onClick={it.action}
            className="w-full text-left flex items-start gap-3 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 hover:border-primary transition-colors"
          >
            <span className="text-xl leading-none mt-0.5">{it.icon}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-bold text-white">{it.title}</span>
              <span className="block text-xs text-slate-400">{it.text}</span>
            </span>
            <span className="text-xs font-bold text-primary shrink-0 mt-0.5">{it.cta} →</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
