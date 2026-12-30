// Season info card: team · season, rankings, big W/L, sets, record splits,
// season progress. Shared by the season page (full schedule) and the team
// page's Schedule tab — same layout as the dashboard's season box, no animations.
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';
import { MATCH_STATUS } from '../../constants';
import { fmtPct } from '../../stats/formatters';
import { sortByDateTime, seasonProgress } from '../../utils/seasonSummary';
import { countRecord, winRate, fmtRecord } from '../../utils/matchResult';
import { resolveSeasonFinish, seasonTitles } from '../../utils/seasonUtils';

export function SeasonInfoCard({ season, team: teamProp = null, matches = [], historyEntry = null }) {
  const fetchedTeam = useLiveQuery(
    () => (teamProp || !season?.team_id ? undefined : db.teams.get(season.team_id)),
    [teamProp, season?.team_id]
  );
  const team = teamProp ?? fetchedTeam ?? null;
  const orgLogo = useLiveQuery(
    async () => (team?.org_id ? (await db.organizations.get(team.org_id))?.logo_data_url ?? null : null),
    [team?.org_id]
  );
  if (!season) return null;

  const classification = season.classification ?? null;
  const classRank      = historyEntry?.class_rank    ?? null;
  const stateRank      = historyEntry?.state_rank    ?? null;
  const nationalRank   = historyEntry?.national_rank ?? null;
  // Newest first, so "Last 5" is the 5 most recent.
  const completedNonExhib = matches
    .filter((m) => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
    .sort((a, b) => sortByDateTime(b, a));
  const { wins, losses, ties } = countRecord(completedNonExhib);
  const homeRec    = countRecord(completedNonExhib.filter((m) => m.location === 'home'));
  const awayRec    = countRecord(completedNonExhib.filter((m) => m.location === 'away'));
  const neutRec    = countRecord(completedNonExhib.filter((m) => m.location === 'neutral'));
  const confRec    = countRecord(completedNonExhib.filter((m) => m.conference === 'conference'));
  const tourneyRec = countRecord(completedNonExhib.filter((m) => m.match_type === 'tourney'));
  const last5      = completedNonExhib.slice(0, 5);
  // Titles won (🏆 line under the ranks), same as the dashboard, once ended.
  const titles = season.status === 'ended' ? seasonTitles(historyEntry?.title, completedNonExhib) : [];
  // Season result badge between WINS and LOSSES (same as the dashboard), once ended.
  const finish = season.status === 'ended'
    ? resolveSeasonFinish(historyEntry?.state_finish, historyEntry?.playoff_rounds, matches.filter((m) => m.match_type !== 'exhibition'))
    : '';

  const setsW = completedNonExhib.reduce((a, m) => a + (m.our_sets_won ?? 0), 0);
  const setsL = completedNonExhib.reduce((a, m) => a + (m.opp_sets_won ?? 0), 0);
  const winPct = winRate({ wins, losses, ties });
  const ranks = [
    { label: classification ? `CLASS ${classification}` : 'CLASS', cur: classRank },
    { label: team?.state ?? 'STATE', cur: stateRank },
    { label: 'NATIONAL', cur: nationalRank },
  ].filter((r) => r.cur != null && r.cur !== '');
  const progress = seasonProgress(matches, MATCH_STATUS.COMPLETE); // same matches as the dashboard's bar
  const rec = (r, label) => (
    <span className="text-white font-semibold">
      {fmtRecord(r.wins, r.losses, r.ties)} <span className="text-orange-500">{label}</span>
    </span>
  );
  const dot = <span className="text-blue-400 font-black">·</span>;
  return (
    <div className="bg-surface rounded-xl overflow-hidden">
      {/* Header: team · season, then rankings */}
      <div className="px-4 py-2 border-b border-slate-700/60 text-center">
        <div className="flex items-center justify-center gap-2 flex-wrap">
          {orgLogo && <img src={orgLogo} alt="" className="h-6 w-auto max-w-[2.5rem] object-contain shrink-0" />}
          <span className="text-[17.5px] font-black tracking-widest text-white uppercase" style={{ fontFamily: "'Orbitron', sans-serif" }}>
            {team?.name ?? '—'}
          </span>
          <span className="text-white font-black text-xl">·</span>
          <span className="text-[15px] text-white font-semibold uppercase">{season.name ?? season.year}</span>
        </div>
        {ranks.length > 0 ? (
          <div className="mt-0.5 flex items-center justify-center flex-wrap gap-x-2">
            {ranks.map((r, idx) => (
              <span key={r.label} className="flex items-center">
                {idx > 0 && <span className="text-slate-600 mr-2">·</span>}
                <span className="text-[15px] font-black text-amber-400 tracking-wide">{r.label}: #{r.cur}</span>
              </span>
            ))}
          </div>
        ) : classification ? (
          <div className="mt-0.5 text-[15px] font-black text-amber-400 tracking-wide">CLASS {classification}</div>
        ) : null}
        {titles.length > 0 && (
          <div className="mt-1 text-[12.5px] font-black tracking-wide text-amber-300">
            🏆 {titles.join(' · ')}
          </div>
        )}
      </div>

      {/* W / L numbers */}
      <div className="relative grid grid-cols-2 divide-x divide-slate-700/60">
        {finish && (
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none w-[92px] px-2 py-1.5 rounded-2xl bg-slate-900 border border-amber-500/70 text-center shadow-lg">
            <span className="block text-[9px] font-bold tracking-[0.15em] text-slate-400">FINISH</span>
            <span className="block text-[12px] font-black leading-tight text-amber-300">{finish}</span>
          </span>
        )}
        <div className="py-5 text-center">
          <div className="text-[72px] font-black text-emerald-400 tabular-nums leading-none tracking-[0.15em]" style={{ fontFamily: "'Orbitron', sans-serif" }}>{wins}</div>
          <div className="text-[15px] font-black tracking-[0.2em] text-emerald-700 mt-2">WINS</div>
        </div>
        <div className="py-5 text-center">
          <div className="text-[72px] font-black text-red-400 tabular-nums leading-none tracking-[0.15em]" style={{ fontFamily: "'Orbitron', sans-serif" }}>{losses}</div>
          <div className="text-[15px] font-black tracking-[0.2em] text-red-800 mt-2">LOSSES</div>
        </div>
      </div>

      {/* Ties — only when there is one */}
      {ties > 0 && (
        <div className="px-4 py-2 border-t border-slate-700/60 flex items-center justify-center gap-2">
          <span className="text-[22px] font-black text-slate-200 tabular-nums leading-none" style={{ fontFamily: "'Orbitron', sans-serif" }}>{ties}</span>
          <span className="text-[15px] font-black tracking-[0.2em] text-slate-400">{ties === 1 ? 'TIE' : 'TIES'}</span>
        </div>
      )}

      {/* Sets row */}
      <div className="px-4 py-2 border-t border-slate-700/60 flex flex-col items-center justify-center gap-0.5 text-xs">
        <span className="font-black tracking-[0.2em] text-white">SETS</span>
        <span className="font-black tabular-nums tracking-[0.15em]">
          <span className="text-emerald-400">{setsW}</span>
          <span className="text-slate-400">–</span>
          <span className="text-red-400">{setsL}</span>
        </span>
      </div>

      {/* Record splits */}
      <div className="px-4 py-2.5 border-t border-slate-700/60 flex items-center justify-center gap-3 flex-wrap text-xs">
        <span className="font-black text-primary">{fmtPct(winPct)} MATCH WIN</span>
        {dot}{rec(homeRec, 'HOME')}
        {dot}{rec(awayRec, 'AWAY')}
        {dot}{rec(neutRec, 'NEUT')}
        {dot}{rec(confRec, 'CONF')}
        {dot}{rec(tourneyRec, 'TOURN')}
        {dot}{rec(countRecord(last5), `LAST ${last5.length || 5}`)}
      </div>

      {/* Season progress (static) */}
      {season.status !== 'ended' && progress.total > 0 && (
        <div className="px-4 pt-2 pb-3 border-t border-slate-700/60">
          <div className="flex justify-between text-[10px] font-bold tracking-[0.15em] text-white mb-1.5">
            <span>SEASON PROGRESS · {Math.round((progress.completed / progress.total) * 100)}%</span>
            <span>{progress.completed} / {progress.total}</span>
          </div>
          <div className="h-1.5 bg-slate-700 rounded-full overflow-hidden">
            <div className="h-full bg-primary rounded-full" style={{ width: `${(progress.completed / progress.total) * 100}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
