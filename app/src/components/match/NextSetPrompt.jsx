import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { matchOutcome, startNextSet, closeMatch } from '../../stats/matchSettle';
import { useUiStore, selectShowToast } from '../../store/uiStore';

// Asked on the match summary when no team has won and no set is open (for
// example, a redone set changed 2–0 to 1–1). Closing it changes nothing.
export function NextSetPrompt({ matchId, match, sets, onClose }) {
  const navigate  = useNavigate();
  const showToast = useUiStore(selectShowToast);
  const [busy, setBusy] = useState(false);
  const { us, them } = matchOutcome(sets, match.format);

  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch { showToast('Failed to save. Try again.', 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal
      title={`Sets are ${us}–${them}. What's next?`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => run(async () => { await closeMatch(matchId); onClose(); })}>
            Match Is Over
          </Button>
          <Button disabled={busy} onClick={() => run(async () => { await startNextSet(matchId); navigate(`/matches/${matchId}/set-lineup`); })}>
            Play the Next Set
          </Button>
        </>
      }
    >
      <p className="text-slate-300">No team has won enough sets to finish this match yet.</p>
    </Modal>
  );
}
