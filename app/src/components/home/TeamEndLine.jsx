import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '../../contexts/AuthContext';
import { teamsWithOrg } from '../../hooks/usePasses';
import { PASSES_ENABLED } from '../../constants';
import { planEndLine } from '../../utils/planEndLine';
import { teamEndLine } from '../../utils/seasonPasses';

const TONES = { ok: 'text-emerald-400', soon: 'text-amber-400', ended: 'text-red-400' };

// Dashboard, under Sync Now: when the team being shown runs out.
export function TeamEndLine({ teamId }) {
  const { profile, passes } = useAuth();
  const teams = useLiveQuery(teamsWithOrg, []);
  const team = teams?.find((t) => t.id === teamId);
  if (!team) return null;
  const line = PASSES_ENABLED ? teamEndLine({ profile, passes, teams, team }) : planEndLine(profile, team.name);
  if (!line) return null;
  return <p className={`text-sm font-bold text-center mt-2 mb-3 ${TONES[line.tone]}`}>{line.text}</p>;
}
