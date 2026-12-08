import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useLiveQuery } from 'dexie-react-hooks';
import { teamsWithOrg, usePassTeams } from '../../hooks/usePasses';
import { useUiStore } from '../../store/uiStore';
import { PASSES_ENABLED } from '../../constants';
import { activePasses, isPassActive, passEndLabel, passForTeam, passReminders, passTeamLabel, teamEndLine, teamForPass, waitingPasses } from '../../utils/seasonPasses';

const inDays = (n) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

// "Season Pass until May 1, 2027" under a team's name.
export function TeamPassLine({ team }) {
  const { passes } = useAuth();
  const teams = usePassTeams();
  const pass = PASSES_ENABLED && teams ? passForTeam(team, passes, teams) : null;
  if (!pass) return null;
  return isPassActive(pass)
    ? <span className="block text-xs font-medium text-emerald-400">Season Pass until {passEndLabel(pass)}</span>
    : <span className="block text-xs font-medium text-slate-400">Season Pass ended {passEndLabel(pass)}</span>;
}

// Settings: every pass, the team it belongs to, and when it ends.
export function PassList() {
  const { passes } = useAuth();
  const teams = usePassTeams();
  const openPassAttach = useUiStore((s) => s.openPassAttach);
  const active = activePasses(passes);
  if (!PASSES_ENABLED || !teams || !active.length) return null;
  const waiting = waitingPasses(passes);
  return (
    <div className="bg-slate-800/60 rounded-xl p-3 space-y-2">
      <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Season Passes</p>
      {active.filter((p) => p.team_uid).map((p) => {
        const team = teamForPass(p, teams);
        return (
          <div key={p.id} className="flex items-center justify-between gap-3">
            <span className="text-sm text-slate-300">{team ? passTeamLabel(team, teams) : 'Team not on this device (tap Sync Now)'}</span>
            <span className="text-sm font-bold text-emerald-400 shrink-0">Until {passEndLabel(p)}</span>
          </div>
        );
      })}
      {waiting.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-3">
          <button onClick={() => openPassAttach()} className="text-sm font-bold text-primary hover:text-orange-300">Choose a team →</button>
          <span className="text-sm font-bold text-emerald-400 shrink-0">Until {passEndLabel(p)}</span>
        </div>
      ))}
    </div>
  );
}

// Dashboard: one line per team whose pass ends within 30 days.
export function PassReminderCard() {
  const { passes } = useAuth();
  const navigate = useNavigate();
  const teams = usePassTeams();
  const soon = PASSES_ENABLED && teams ? passReminders(passes, teams) : [];
  if (!soon.length) return null;
  return (
    <div className="mx-4 mb-6 rounded-xl border border-amber-700/50 bg-amber-900/20 px-4 py-3 text-center">
      {soon.map(({ team, pass, daysLeft }) => (
        <p key={team.id} className="text-sm text-amber-300">
          The Season Pass for {passTeamLabel(team, teams)} ends <span className="font-black">{inDays(daysLeft)}</span> ({passEndLabel(pass)}).
        </p>
      ))}
      <p className="text-sm text-amber-300">After that, you won&apos;t be able to add or start matches for {soon.length > 1 ? 'those teams' : 'that team'}.</p>
      <button onClick={() => navigate('/upgrade')} className="text-sm font-bold text-primary hover:text-orange-300 mt-1">
        See Season Passes →
      </button>
    </div>
  );
}

// Thin strip across the top for the last 14 days, like the one for packages.
export function PassExpiryBanner() {
  const { passes } = useAuth();
  const navigate = useNavigate();
  const teams = usePassTeams();
  const [first] = PASSES_ENABLED && teams ? passReminders(passes, teams, new Date(), 14) : [];
  if (!first) return null;
  return (
    <div className="bg-amber-900/60 border-b border-amber-700 px-4 py-2 flex items-center justify-between gap-2 text-xs">
      <span className="text-amber-300 font-semibold">{passTeamLabel(first.team, teams)}: pass ends {inDays(first.daysLeft)}</span>
      <button onClick={() => navigate('/upgrade')} className="text-amber-200 font-black underline shrink-0">Renew</button>
    </div>
  );
}

// Dashboard, under Sync Now: when the team being shown runs out.
const END_TONES = { ok: 'text-emerald-400', soon: 'text-amber-400', ended: 'text-red-400' };
export function TeamEndLine({ teamId }) {
  const { profile, passes } = useAuth();
  const teams = useLiveQuery(teamsWithOrg, []);
  const team = teams?.find((t) => t.id === teamId);
  const line = team ? teamEndLine({ profile, passes, teams, team, passesOn: PASSES_ENABLED }) : null;
  if (!line) return null;
  return <p className={`text-sm font-bold text-center mt-2 mb-3 ${END_TONES[line.tone]}`}>{line.text}</p>;
}
