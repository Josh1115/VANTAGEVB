import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';
import { useAuth } from '../../contexts/AuthContext';
import { planEndLine } from '../../utils/planEndLine';

const TONES = { ok: 'text-emerald-400', soon: 'text-amber-400', ended: 'text-red-400' };

// Dashboard, under Sync Now: when the team being shown runs out.
export function TeamEndLine({ teamId }) {
  const { profile } = useAuth();
  const team = useLiveQuery(() => (teamId ? db.teams.get(teamId) : undefined), [teamId]);
  const line = team ? planEndLine(profile, team.name) : null;
  if (!line) return null;
  return <p className={`text-sm font-bold text-center mt-2 mb-3 ${TONES[line.tone]}`}>{line.text}</p>;
}
