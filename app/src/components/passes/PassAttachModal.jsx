import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { usePassTeams } from '../../hooks/usePasses';
import { useUiStore, selectShowToast } from '../../store/uiStore';
import { attachPass, readPassesForNewTeam, setPassForNewTeam } from '../../utils/passApi';
import { isPassActive, passEndLabel, passForTeam, passTeamKey, pickWaitingPass, suggestedTeam, waitingPasses } from '../../utils/seasonPasses';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

const ASKED_KEY = 'vbstat_pass_asked'; // asked once per app open

// Opens by itself on the dashboard when a paid pass has no team yet, and from the
// match screens when the team being used needs that pass.
export function PassAttachHost() {
  const { passes } = useAuth();
  const { pathname } = useLocation();
  const teams = usePassTeams();
  const request = useUiStore((s) => s.passAttach);
  const open = useUiStore((s) => s.openPassAttach);
  const close = useUiStore((s) => s.closePassAttach);
  const waiting = waitingPasses(passes);
  const pass = request ? pickWaitingPass(waiting, readPassesForNewTeam(), request.isNewTeam) : null;

  useEffect(() => {
    if (!teams || pathname !== '/') return;
    // Skip passes being kept for a new team: they're offered once that team exists.
    const kept = readPassesForNewTeam();
    const next = waitingPasses(passes).find((p) => !kept.includes(p.id));
    if (!next || sessionStorage.getItem(ASKED_KEY) === next.id) return;
    sessionStorage.setItem(ASKED_KEY, next.id);
    open();
  }, [passes, teams, pathname, open]);

  if (!request || !pass || !teams) return null;
  return <PassAttachModal key={pass.id} pass={pass} teams={teams} teamId={request.teamId} onClose={close} />;
}

function PassAttachModal({ pass, teams, teamId, onClose }) {
  const navigate = useNavigate();
  const showToast = useUiStore(selectShowToast);
  const openPassAttach = useUiStore((s) => s.openPassAttach);
  const { profile, passes, notePassAttached, refreshAccess } = useAuth();
  const waiting = waitingPasses(passes).length;
  const [pickedId, setPickedId] = useState(() => (
    teams.find((t) => t.id === teamId) ?? suggestedTeam({ profile, passes, teams }))?.id ?? null);
  const [saving, setSaving] = useState(false);
  const picked = teams.find((t) => t.id === pickedId) ?? null;
  const until = passEndLabel(pass);
  const coveredUntil = (team) => {
    const p = passForTeam(team, passes, teams);
    return p && isPassActive(p) ? passEndLabel(p) : null;
  };
  // Say which school/club too when the name alone doesn't tell teams apart.
  const label = (t) => (teams.some((o) => o.id !== t.id && o.name === t.name)
    ? [t.name, t.age_group, { F: 'Girls', M: 'Boys' }[t.gender], t.orgName].filter(Boolean).join(' · ')
    : t.name);

  async function confirm() {
    setSaving(true);
    const key = passTeamKey(picked);
    const ok = await attachPass(pass.id, picked.uid, key);
    setSaving(false);
    if (ok) {
      setPassForNewTeam(pass.id, false);
      notePassAttached(pass.id, picked.uid, key);
      showToast(`${picked.name} is active until ${until}`, 'success');
      onClose();
    } else if (ok === false) {
      showToast('That pass is already being used. Your passes were refreshed.', 'error');
      refreshAccess();
      onClose();
    } else {
      showToast("Couldn't reach the server. You can keep stats now and choose the team later.", 'error');
      onClose();
    }
  }

  function chooseNewTeam() {
    setPassForNewTeam(pass.id, true);
    // Another pass still needs an answer: ask about it now, before leaving for Teams.
    const kept = readPassesForNewTeam();
    const next = waitingPasses(passes).find((p) => !kept.includes(p.id));
    if (next) {
      sessionStorage.setItem(ASKED_KEY, next.id);
      openPassAttach();
      showToast("Saved for your new team. Now your other pass:", 'info');
      return;
    }
    onClose();
    navigate('/teams');
    showToast("Add your new team and we'll ask about this pass", 'info');
  }

  if (picked) {
    const covered = coveredUntil(picked);
    return (
      <Modal
        title={`Use this pass for ${label(picked)}?`}
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setPickedId(null)}>A different team</Button>
            <Button disabled={saving} onClick={confirm}>{saving ? 'Saving…' : 'Yes'}</Button>
          </>
        }
      >
        <p className="text-sm text-slate-300">
          {label(picked)} will be active until <span className="font-bold text-white">{until}</span>.
        </p>
        {covered && (
          <p className="text-sm text-amber-300 mt-2">
            This team already has a pass until {covered}. The two passes overlap; they don&apos;t add together.
          </p>
        )}
        <p className="text-sm text-slate-400 mt-2 pb-2">A pass stays with its team and can&apos;t be moved to another one.</p>
      </Modal>
    );
  }

  return (
    <Modal
      title="Which team is this pass for?"
      onClose={onClose}
      footer={<Button variant="secondary" onClick={onClose}>Later</Button>}
    >
      <p className="text-sm text-slate-300">
        {waiting > 1 ? `You have ${waiting} Season Passes without a team. This one` : 'Your Season Pass'} runs until{' '}
        <span className="font-bold text-white">{until}</span>.
      </p>
      {teams.length === 0 && (
        <p className="text-sm text-slate-400 mt-2">Already have teams on another device? Tap Sync Now first.</p>
      )}
      <div className="mt-3 mb-2 rounded-xl border border-slate-700 divide-y divide-slate-700 overflow-hidden">
        {teams.map((t) => {
          const covered = coveredUntil(t);
          return (
            <button
              key={t.id}
              onClick={() => setPickedId(t.id)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-700 transition-colors"
            >
              <span className="font-semibold text-white">{label(t)}</span>
              {covered && <span className="text-xs text-emerald-400 shrink-0">Active until {covered}</span>}
            </button>
          );
        })}
        <button onClick={chooseNewTeam} className="w-full px-4 py-3 text-left font-semibold text-primary hover:bg-slate-700 transition-colors">
          + A new team
        </button>
      </div>
    </Modal>
  );
}
