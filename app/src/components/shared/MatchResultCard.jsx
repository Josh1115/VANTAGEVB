import { PlayoffSeed } from '../ui/PlayoffSeed';
import { TeamLogo } from './TeamLogo';
import { MATCH_STATUS } from '../../constants';
import { fmtDate } from '../../stats/formatters';

// Finished / live match card used on the season page and the Team Schedule tab:
// green/red left edge, big W/L, (sets won), set scores with a win/loss tick.
// match.sets = that match's set rows (sorted by set_number).
export function MatchResultCard({ match, playoffLabel, onOpen, onMaxPreps, onDelete }) {
  return (
    <div
      onClick={onOpen}
      className={`group w-full bg-surface rounded-xl px-4 py-3 text-left flex flex-wrap items-center justify-between hover:bg-slate-700 transition-colors cursor-pointer border-l-4 ${
        match.status === MATCH_STATUS.COMPLETE
          ? (match.our_sets_won ?? 0) > (match.opp_sets_won ?? 0) ? 'border-emerald-600' : 'border-red-700'
          : match.status === MATCH_STATUS.IN_PROGRESS ? 'border-primary' : 'border-transparent'
      }`}
    >
      <div className="flex items-center gap-2.5">
        {/* Logo spans both rows; details line sits right under the name */}
        {/* Phones: card is already tight (set scores + MaxPreps), so the logo stays small and inline below */}
        <TeamLogo src={match.opp_logo} className="hidden sm:inline-block h-11 w-auto max-w-[3rem] shrink-0" />
        <div>
        <div className="font-semibold flex items-center gap-1.5 flex-wrap">
          <span>
            <span className="whitespace-nowrap">
              <TeamLogo src={match.opp_logo} className="sm:hidden h-6 w-auto max-w-[2rem] align-[-6px] mr-1.5" />
              <PlayoffSeed match={match} />
              {match.opponent_name}
            </span>
            {match.opponent_maxpreps_rank != null && (
              <span className="text-slate-400 font-normal"> #{match.opponent_maxpreps_rank}</span>
            )}
            {match.opponent_record && (
              <span className="text-slate-400 font-normal"> ({match.opponent_record})</span>
            )}
          </span>
          {match.match_type === 'tourney' && match.tournament_name && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-900/50 text-violet-300 uppercase tracking-wide">{match.tournament_name}</span>
          )}
          {match.match_type === 'ihsa-playoffs' && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-900/50 text-cyan-400 uppercase tracking-wide">{match.playoff_round || playoffLabel}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
          {match.location && (
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${
              match.location === 'home' ? 'bg-emerald-900/50 text-emerald-400' :
              match.location === 'away' ? 'bg-red-900/50 text-red-400' :
                                           'bg-slate-700 text-slate-400'
            }`}>
              {match.location === 'home' ? 'H' : match.location === 'away' ? 'A' : 'N'}
            </span>
          )}
          {match.conference && (
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${
              match.conference === 'conference' ? 'bg-blue-900/50 text-blue-400' : 'bg-slate-700 text-slate-400'
            }`}>
              {match.conference === 'conference' ? 'CON' : 'NC'}
            </span>
          )}
          <span className="text-xs text-slate-400">{fmtDate(match.date)}</span>
        </div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {match.status === MATCH_STATUS.COMPLETE && (
          <button
            onClick={onMaxPreps}
            className="text-xs font-bold px-2 py-1 rounded bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
          >
            MaxPreps
          </button>
        )}
        <button
          onClick={(e) => { e.stopPropagation(); onDelete?.(); }}
          className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-slate-500 hover:text-red-400"
          title="Delete match"
          aria-label="Delete match"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            <path d="M10 11v6" />
            <path d="M14 11v6" />
            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
          </svg>
        </button>
        {/* Same result layout as the dashboard's match bars: W/L, (sets), | set scores | */}
        <div className="text-right flex flex-col items-end gap-1">
          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            {match.status === MATCH_STATUS.COMPLETE && (() => {
              const won = (match.our_sets_won ?? 0) > (match.opp_sets_won ?? 0);
              return (
                <>
                  <span className={`text-sm font-black px-1.5 py-0.5 rounded ${won ? 'bg-emerald-900/60 text-emerald-400' : 'bg-red-900/60 text-red-400'}`}>
                    {won ? 'W' : 'L'}
                  </span>
                  <span className="text-sm font-semibold text-slate-400">({match.our_sets_won ?? 0}-{match.opp_sets_won ?? 0})</span>
                </>
              );
            })()}
            {match.status !== MATCH_STATUS.COMPLETE && (
              <span className="text-sm font-mono">{match.our_sets_won ?? 0}–{match.opp_sets_won ?? 0}</span>
            )}
            {match.sets?.length > 0 && (
              <>
                {match.status === MATCH_STATUS.COMPLETE && <span className="hidden sm:inline text-sm text-slate-500">|</span>}
                <SetScores match={match} className="hidden sm:inline-flex" />
                {match.status === MATCH_STATUS.COMPLETE && <span className="hidden sm:inline text-sm text-slate-500">|</span>}
              </>
            )}
          </div>
          {match.status !== MATCH_STATUS.COMPLETE && (
            <div className={`text-xs flex items-center gap-1 ${match.status === MATCH_STATUS.IN_PROGRESS ? 'text-primary' : 'text-slate-400'}`}>
              {match.status === MATCH_STATUS.IN_PROGRESS && (
                <span className="serve-pulse inline-block w-1.5 h-1.5 rounded-full bg-primary" />
              )}
              {match.status === MATCH_STATUS.IN_PROGRESS ? 'Live' : 'Setup'}
            </div>
          )}
        </div>
      </div>
      {/* Phones: set scores get their own full-width line so they aren't cut off */}
      {match.sets?.length > 0 && (
        <div className="w-full sm:hidden flex justify-end mt-1.5">
          <SetScores match={match} className="inline-flex" />
        </div>
      )}
    </div>
  );
}

function SetScores({ match, className = '' }) {
  return (
    <span className={`font-mono text-slate-300 items-center gap-1 ${match.status === MATCH_STATUS.COMPLETE ? 'text-sm' : 'text-xs'} ${className}`}>
      {match.sets.map((st, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <span className="text-slate-500">·</span>}
          <span className="flex flex-col items-center">
            <span>{st.our_score ?? 0}-{st.opp_score ?? 0}</span>
            <span className={`w-3 h-px mt-0.5 rounded-full ${(st.our_score ?? 0) > (st.opp_score ?? 0) ? 'bg-emerald-500' : 'bg-red-500'}`} />
          </span>
        </span>
      ))}
    </span>
  );
}
