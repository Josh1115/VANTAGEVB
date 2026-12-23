import { useEffect, useMemo, useState } from 'react';
import { liveRecordAlerts, loadLiveRecords } from '../stats/liveRecords';

// School records to beat in this match, and who is close to one right now.
// playerStats / teamStats = this whole match so far (engine rows); roster = players.
export function useRecordAlerts(teamId, matchId, playerStats, teamStats, roster) {
  const [records, setRecords] = useState([]);

  // Read once per match, a moment after the court is up: it adds up past matches.
  useEffect(() => {
    if (!teamId || !matchId) return undefined;
    let cancelled = false;
    const t = setTimeout(() => {
      loadLiveRecords(teamId, matchId)
        .then((r) => { if (!cancelled) setRecords(r); })
        .catch(() => { if (!cancelled) setRecords([]); }); // no alerts is better than a broken match
    }, 1500);
    return () => { cancelled = true; clearTimeout(t); };
  }, [teamId, matchId]);

  const activeAlerts = useMemo(() => {
    const names = Object.fromEntries((roster ?? []).map((p) => [p.id, p.name]));
    return liveRecordAlerts(records, playerStats, teamStats, (pid) => names[pid]);
  }, [records, playerStats, teamStats, roster]);

  return { records, activeAlerts };
}
