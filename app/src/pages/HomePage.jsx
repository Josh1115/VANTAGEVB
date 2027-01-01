import { ratedPasses } from '../utils/reportCardGrades';
import { blockTotal } from '../stats/blockRules';
import { Fragment, useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import { TeamLogo } from '../components/shared/TeamLogo';
import { findMatchOpponent } from '../utils/shrinkLogo';
import { PlayoffSeed } from '../components/ui/PlayoffSeed';
import { supabase } from '../utils/supabase';
import { STORAGE_KEYS, getStorageItem, setStorageItem, getIntStorage, getPlayoffLabel, getBoolStorage, setBoolStorage } from '../utils/storage';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { liveMatchLine } from '../utils/liveMatchLine';
import { db } from '../db/schema';
import { MATCH_STATUS, PASSES_ENABLED } from '../constants';
import { fmtDate, fmtHitting, fmtPct } from '../stats/formatters';
import { currentStreak, seasonOpener, sortByDateTime, postseasonSide, seasonProgress } from '../utils/seasonSummary';
import { PostseasonDivider } from '../components/shared/PostseasonDivider';
import { allTimeRank, resolveSeasonFinish, seasonTitles } from '../utils/seasonUtils';
import { cloudSaveLine, lastCloudSave } from '../utils/lastCloudSave';
import { computePlayerStats, computeTeamStats } from '../stats/engine';
import { deleteMatch, getContactsForMatches } from '../stats/queries';
import { useUiStore, selectShowToast } from '../store/uiStore';
import { PassReminderCard } from '../components/passes/PassInfo';
import { useAuth } from '../contexts/AuthContext';
import { usePlan } from '../hooks/usePlan';
import { renewalReminderDays } from '../utils/planLimits';
import { packageEndLabel } from '../utils/planEndLine';
import { TeamEndLine } from '../components/home/TeamEndLine';
import { useTrialStats, trialStatsSentence } from '../hooks/useTrialStats';
import { useStorageEstimate } from '../hooks/useStorageEstimate';
import { syncWithCloud, SYNC_STEP_LABELS } from '../stats/backup';
import { friendlySyncError } from '../utils/syncErrorMessage';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { NetDivider } from '../components/ui/NetDivider';
import { SwipeableMatchCard } from '../components/ui/SwipeableMatchCard';
import { CourtWhiteboard } from '../components/match/CourtWhiteboard';
import { Spinner } from '../components/ui/Spinner';
import { SeasonKickoffModal } from '../components/shared/SeasonKickoffModal';
import { DashboardHeader } from '../components/home/DashboardHeader';
import { RankEditModal } from '../components/home/RankEditModal';
import { SchoolLogoPopup } from '../components/home/SchoolLogoPopup';
import { SyncDoneModal } from '../components/shared/SyncDoneModal';
import { shouldShowSyncSteps, SYNC_DONE_TOAST } from '../utils/syncSteps';
import { returningProgress } from '../utils/setupChecklist';
import { matchResult, isLoss, countRecord, winRate, fmtRecord, RESULT_DOT, RESULT_EDGE } from '../utils/matchResult';

// Dashboard pop-ups load the first time they open (not part of the startup download).
const StartSeasonWizard = lazy(() => import('../components/home/StartSeasonWizard').then(m => ({ default: m.StartSeasonWizard })));
const EditScheduledMatchModal = lazy(() => import('../components/home/EditScheduledMatchModal').then(m => ({ default: m.EditScheduledMatchModal })));

// "5 minutes ago" / "3 hours ago" / "2 days ago" style relative timestamp,
// for showing when the last cloud sync happened.
function fmtRelativeTime(ms) {
  if (!ms) return null;
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;
}

// Converts "HH:MM" (24h) → "H:MM AM/PM"
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

// Returns 'TODAY' / 'TOMORROW' / null, comparing local calendar days (not raw ms)
// so a match at 11pm tonight and one at 1am tomorrow aren't lumped together wrong.
function getMatchDayLabel(dateStr) {
  if (!dateStr) return null;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((startOfDay(new Date(dateStr)) - startOfDay(new Date())) / 86400000);
  if (diffDays === 0) return 'TODAY';
  if (diffDays === 1) return 'TOMORROW';
  return null;
}

function computeTodayDisplay() {
  const d = new Date();
  const day   = d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  const month = d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  return `${day} · ${month} ${d.getDate()}`;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// ─── Sub-components ───────────────────────────────────────────────────────────


function SetPips({ ourSets, oppSets, big }) {
  const our = ourSets ?? 0;
  const opp = oppSets ?? 0;
  const dotSize = big ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5';
  if (our + opp === 0) return <span className={`text-slate-500 font-mono ${big ? 'text-sm' : 'text-xs'}`}>–</span>;
  return (
    <div className="flex gap-1 items-center">
      {Array.from({ length: our }).map((_, i) => (
        <span key={`o${i}`} className={`${dotSize} rounded-full bg-primary`} />
      ))}
      {Array.from({ length: opp }).map((_, i) => (
        <span key={`t${i}`} className={`${dotSize} rounded-full bg-slate-600`} />
      ))}
    </div>
  );
}

// ─── Schedule calendar ────────────────────────────────────────────────────────

function ScheduleCalendar({ matches, navigate, scoreDetail, onDeleteConfirm, openEditMatch, playoffLabel }) {
  const today = useMemo(() => new Date().toLocaleDateString('en-CA'), []); // YYYY-MM-DD local

  const availableMonths = useMemo(() => {
    const set = new Set();
    for (const m of matches) { if (m.date) set.add(m.date.slice(0, 7)); }
    return [...set].sort();
  }, [matches]);

  // null = "use default derived from matches"; set by user navigation
  const [calMonthOverride, setCalMonthOverride] = useState(null);

  // Always resolve to a valid month in availableMonths.
  // If override is set and still valid, use it; otherwise derive from matches.
  const calMonthKey = useMemo(() => {
    if (calMonthOverride && availableMonths.includes(calMonthOverride)) return calMonthOverride;
    if (!availableMonths.length) return today.slice(0, 7);
    // Compare using first 10 chars (YYYY-MM-DD) so ISO timestamps work correctly
    const upcoming = matches.find(m => m.date?.slice(0, 10) >= today && m.status !== MATCH_STATUS.COMPLETE);
    return (upcoming ?? matches[matches.length - 1]).date.slice(0, 7);
  }, [calMonthOverride, availableMonths, matches, today]);

  const [calSelected, setCalSelected] = useState(null);

  const year  = parseInt(calMonthKey.slice(0, 4), 10);
  const month = parseInt(calMonthKey.slice(5, 7), 10) - 1;

  const matchesByDate = useMemo(() => {
    const map = {};
    for (const m of matches) { if (m.date) (map[m.date.slice(0, 10)] ??= []).push(m); }
    return map;
  }, [matches]);

  const firstDay    = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthLabel  = new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const curIdx  = availableMonths.indexOf(calMonthKey);
  const hasPrev = curIdx > 0;
  const hasNext = curIdx < availableMonths.length - 1;

  function goMonth(dir) {
    setCalMonthOverride(availableMonths[curIdx + dir]);
    setCalSelected(null);
  }

  function dotCls(match) {
    if (match.status === MATCH_STATUS.COMPLETE)
      return RESULT_DOT[matchResult(match).label];
    if (match.status === MATCH_STATUS.IN_PROGRESS) return 'bg-primary';
    if (match.match_type === 'tourney') return 'bg-violet-400';
    return 'bg-orange-400';
  }

  function locLabel(match) {
    if (match.location === 'home') return 'H';
    if (match.location === 'away') return 'A';
    if (match.location === 'neutral') return 'N';
    return '';
  }

  const selectedMatches = calSelected ? (matchesByDate[calSelected] ?? []) : [];
  const DAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  return (
    <div className="flex flex-col gap-3">
      {/* Month nav */}
      <div className="flex items-center justify-between px-1">
        <button
          onClick={() => goMonth(-1)}
          disabled={!hasPrev}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-lg text-slate-400 hover:text-white hover:bg-slate-700 disabled:opacity-25 disabled:pointer-events-none transition-colors"
        >‹</button>
        <span className="text-sm font-bold text-white tracking-wide">{monthLabel}</span>
        <button
          onClick={() => goMonth(1)}
          disabled={!hasNext}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-lg text-slate-400 hover:text-white hover:bg-slate-700 disabled:opacity-25 disabled:pointer-events-none transition-colors"
        >›</button>
      </div>

      {/* Day-of-week header */}
      <div className="grid grid-cols-7 text-center">
        {DAY_LABELS.map(d => (
          <div key={d} className="text-[10px] md:text-[12px] font-bold text-slate-500 py-0.5">{d}</div>
        ))}
      </div>

      {/* Day cells */}
      <div className="grid grid-cols-7 rounded-xl overflow-hidden border border-white/20">
        {Array.from({ length: firstDay }).map((_, i) => <div key={`pad${i}`} className="border border-white/20 min-h-[46px]" />)}
        {Array.from({ length: daysInMonth }).map((_, i) => {
          const day     = i + 1;
          const dateStr = `${calMonthKey}-${String(day).padStart(2, '0')}`;
          const dayMatches = matchesByDate[dateStr] ?? [];
          const isToday    = dateStr === today;
          const isSelected = calSelected === dateStr;
          const hasMatch   = dayMatches.length > 0;
          return (
            <button
              key={day}
              onClick={() => hasMatch ? setCalSelected(isSelected ? null : dateStr) : undefined}
              className={`flex flex-col items-center pt-1.5 pb-2 border border-white/20 min-h-[46px] transition-colors
                ${isSelected ? 'bg-slate-600' : hasMatch ? 'hover:bg-slate-700/60 active:bg-slate-700' : 'cursor-default'}
                ${isToday && !isSelected ? 'ring-1 ring-inset ring-primary/50' : ''}
              `}
            >
              <span className={`self-start pl-1.5 text-xs font-semibold leading-none
                ${isSelected ? 'text-white' : isToday ? 'text-primary' : hasMatch ? 'text-slate-200' : 'text-slate-600'}
              `}>{day}</span>
              {hasMatch && (
                <div className="flex gap-1 mt-1 flex-wrap justify-center">
                  {dayMatches.slice(0, 4).map((m, di) => (
                    // Opponent logo (if uploaded) above the result dot + H/A/N letter;
                    // smaller logos on busy tourney days so up to 4 still fit.
                    <span key={di} className="flex flex-col items-center gap-0.5">
                      {dayMatches.length === 1 ? (
                        <TeamLogo src={m.opp_logo} className="h-7 w-auto max-w-[2.25rem]" />
                      ) : (
                        // 2+ games: every logo gets the same square box so they match (and line up even if one has no logo)
                        <span className={`${dayMatches.length > 2 ? 'h-4 w-4' : 'h-5 w-5'} flex items-center justify-center shrink-0`}>
                          <TeamLogo src={m.opp_logo} className="max-h-full max-w-full w-auto h-auto" />
                        </span>
                      )}
                      <span className="flex items-center gap-0.5">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls(m)}`} />
                        {locLabel(m) && (
                          <span className="text-[9px] md:text-[11px] font-bold leading-none text-slate-400">{locLabel(m)}</span>
                        )}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-3 px-1 flex-wrap">
        <span className="flex items-center gap-1 text-[10px] md:text-[12px] text-slate-500"><span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />Win</span>
        <span className="flex items-center gap-1 text-[10px] md:text-[12px] text-slate-500"><span className="w-2 h-2 rounded-full bg-red-500 inline-block" />Loss</span>
        {matches.some(m => m.status === MATCH_STATUS.COMPLETE && matchResult(m).label === 'T') && (
          <span className="flex items-center gap-1 text-[10px] md:text-[12px] text-slate-500"><span className={`w-2 h-2 rounded-full ${RESULT_DOT.T} inline-block`} />Tie</span>
        )}
        <span className="flex items-center gap-1 text-[10px] md:text-[12px] text-slate-500"><span className="w-2 h-2 rounded-full bg-orange-400 inline-block" />Upcoming</span>
        <span className="flex items-center gap-1 text-[10px] md:text-[12px] text-slate-500"><span className="w-2 h-2 rounded-full bg-violet-400 inline-block" />Tourney</span>
      </div>

      {/* Selected day cards */}
      {selectedMatches.length > 0 && (
        <div className="flex flex-col gap-2 pt-3 border-t border-slate-700/50">
          <p className="text-[10px] md:text-[12px] font-black uppercase tracking-widest text-slate-500">
            {new Date(calSelected + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
          {selectedMatches.map(match => (
            <SwipeableMatchCard key={match.id} onDeleteConfirm={() => onDeleteConfirm(match)}>
              {match.status === MATCH_STATUS.SCHEDULED ? (
                <div onClick={() => navigate(`/matches/${match.id}/preview`)} className="w-full bg-surface rounded-xl px-4 py-3 flex items-center justify-between border-l-4 border-transparent cursor-pointer hover:bg-slate-700 transition-colors">
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    {/* Logo spans both rows; details line sits right under the name */}
                    <TeamLogo src={match.opp_logo} className="h-9 w-9 sm:h-11 sm:w-12 !object-center shrink-0" keepSpace />
                    <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                      <span>
                        <span className="whitespace-nowrap">
                          <PlayoffSeed match={match} />
                          {match.opponent_name ?? 'vs. Unknown'}
                        </span>
                        {match.opponent_record && (
                          <span className="text-slate-400 font-normal"> ({match.opponent_record})</span>
                        )}
                      </span>
                      {match.match_type === 'tourney' && match.tournament_name && (
                        <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-violet-900/50 text-violet-300 uppercase tracking-wide">{match.tournament_name}</span>
                      )}
                      {match.match_type === 'ihsa-playoffs' && (
                        <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-cyan-900/50 text-cyan-400 uppercase tracking-wide">{match.playoff_round || playoffLabel}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      {match.location && (
                        <span className={`text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          match.location === 'home' ? 'bg-emerald-900/50 text-emerald-400' :
                          match.location === 'away' ? 'bg-red-900/50 text-red-400' :
                                                      'bg-slate-700 text-slate-400'
                        }`}>
                          {match.location === 'home' ? 'H' : match.location === 'away' ? 'A' : 'N'}
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        Scheduled{match.match_time ? ` · ${fmtTime(match.match_time)}` : ''}
                      </span>
                    </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={(e) => { e.stopPropagation(); openEditMatch(match); }}
                      className="text-xs font-semibold px-2.5 py-1 rounded bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
                    >
                      Edit
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); navigate(`/matches/new?season=${match.season_id}&match=${match.id}`); }}
                      className="text-xs font-semibold px-2.5 py-1 rounded bg-amber-900/40 text-amber-400 hover:bg-amber-900/60 transition-colors"
                    >
                      ▶ Start
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); onDeleteConfirm(match); }}
                      className="p-1.5 text-slate-500 hover:text-red-400 transition-colors"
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
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => navigate(
                    match.status === MATCH_STATUS.COMPLETE
                      ? `/matches/${match.id}/summary`
                      : `/matches/${match.id}/live`
                  )}
                  className={`group w-full bg-surface p-4 text-left flex items-center justify-between hover:bg-slate-700 rounded-xl transition-colors border-l-4 cursor-pointer ${
                    match.status === MATCH_STATUS.COMPLETE
                      ? RESULT_EDGE[matchResult(match).label]
                      : match.status === MATCH_STATUS.IN_PROGRESS ? 'border-primary' : 'border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    {/* Logo spans both rows; details line sits right under the name */}
                    <TeamLogo src={match.opp_logo} className="h-9 w-9 sm:h-11 sm:w-12 !object-center shrink-0" keepSpace />
                    <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                      <span>
                        <span className="whitespace-nowrap">
                          <PlayoffSeed match={match} />
                          {match.opponent_name ?? 'vs. Unknown'}
                        </span>
                        {match.opponent_maxpreps_rank != null && (
                          <span className="text-slate-400 font-normal"> #{match.opponent_maxpreps_rank}</span>
                        )}
                        {match.opponent_record && (
                          <span className="text-slate-400 font-normal"> ({match.opponent_record})</span>
                        )}
                      </span>
                      {match.match_type === 'tourney' && match.tournament_name && (
                        <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-violet-900/50 text-violet-300 uppercase tracking-wide">{match.tournament_name}</span>
                      )}
                      {match.match_type === 'ihsa-playoffs' && (
                        <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-cyan-900/50 text-cyan-400 uppercase tracking-wide">{match.playoff_round || playoffLabel}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      {match.location && (
                        <span className={`text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          match.location === 'home' ? 'bg-emerald-900/50 text-emerald-400' :
                          match.location === 'away' ? 'bg-red-900/50 text-red-400' :
                                                      'bg-slate-700 text-slate-400'
                        }`}>
                          {match.location === 'home' ? 'H' : match.location === 'away' ? 'A' : 'N'}
                        </span>
                      )}
                      {match.conference && (
                        <span className={`text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          match.conference === 'conference' ? 'bg-blue-900/50 text-blue-400' : 'bg-slate-700 text-slate-400'
                        }`}>
                          {match.conference === 'conference' ? 'CON' : 'NC'}
                        </span>
                      )}
                    </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={(e) => { e.stopPropagation(); onDeleteConfirm(match); }}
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
                    <div className="text-right flex flex-col items-end gap-1">
                      <div className="flex items-center gap-1.5">
                        {match.status === MATCH_STATUS.COMPLETE && (() => {
                          const { label, badge } = matchResult(match);
                          return (
                            <>
                              <span className={`text-sm font-black px-1.5 py-0.5 rounded ${badge}`}>
                                {label}
                              </span>
                              <span className="text-sm font-semibold text-slate-400">({match.our_sets_won ?? 0}-{match.opp_sets_won ?? 0})</span>
                            </>
                          );
                        })()}
                        {scoreDetail === 'scores' && match.sets?.length
                          ? (
                            <>
                              {match.status === MATCH_STATUS.COMPLETE && <span className="text-sm text-slate-500">|</span>}
                              <span className={`font-mono text-slate-300 inline-flex items-center gap-1 ${match.status === MATCH_STATUS.COMPLETE ? 'text-sm' : 'text-xs'}`}>
                                {match.sets.map((s, i) => (
                                  <span key={i} className="inline-flex items-center gap-1">
                                    {i > 0 && <span className="text-slate-500">·</span>}
                                    <span className="flex flex-col items-center">
                                      <span>{s.our_score ?? 0}-{s.opp_score ?? 0}</span>
                                      <span className={`w-3 h-px mt-0.5 rounded-full ${(s.our_score ?? 0) > (s.opp_score ?? 0) ? 'bg-emerald-500' : 'bg-red-500'}`} />
                                    </span>
                                  </span>
                                ))}
                              </span>
                              {match.status === MATCH_STATUS.COMPLETE && <span className="text-sm text-slate-500">|</span>}
                            </>
                          )
                          : <SetPips ourSets={match.our_sets_won} oppSets={match.opp_sets_won} big={match.status === MATCH_STATUS.COMPLETE} />
                        }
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
                </div>
              )}
            </SwipeableMatchCard>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Win-streak sparkles ──────────────────────────────────────────────────────
// Each gold star jumps to a random spot around the 55px streak circle every time
// its twinkle finishes, and the three run on different clocks, so the twinkles
// land in no fixed order (a set order read as one star circling clockwise).
const SPARKLE_DURATIONS = [2.1, 2.7, 3.3]; // seconds — mismatched so they drift apart

function placeSparkle(el) {
  const angle  = Math.random() * Math.PI * 2;
  const radius = 21 + Math.random() * 11;          // from the inner face out past the rim
  el.style.left = `${27.5 + radius * Math.cos(angle) - 4.5}px`; // 4.5 = half the 9px glyph
  el.style.top  = `${27.5 + radius * Math.sin(angle) - 4.5}px`;
}

function StreakSparkles() {
  // Random start offsets picked once — re-picking on every Home re-render would
  // restart the animations mid-twinkle.
  const [delays] = useState(() => SPARKLE_DURATIONS.map((dur) => (Math.random() * dur).toFixed(2)));
  return SPARKLE_DURATIONS.map((dur, i) => (
    <span
      key={dur}
      aria-hidden="true"
      className="streak-sparkle"
      ref={(el) => { if (el && !el.style.left) placeSparkle(el); }}
      style={{ animationDuration: `${dur}s`, animationDelay: `${delays[i]}s` }}
      onAnimationIteration={(e) => placeSparkle(e.currentTarget)}
    >✦</span>
  ));
}

// ─── Main page ────────────────────────────────────────────────────────────────

export function HomePage() {
  const navigate = useNavigate();
  const isWin = (match) => (match.our_sets_won ?? 0) > (match.opp_sets_won ?? 0);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [showWhiteboard, setShowWhiteboard] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const showToast = useUiStore(selectShowToast);
  const { session, profile, refreshProfile } = useAuth();
  const { plan, teamsAllowed, matchLimit, isMaster, isActive, tier, expiresAt, daysUntilExpiry } = usePlan();
  const trialStats = useTrialStats(plan === 'trial');
  // Start New Season wizard (gender → level → end old season → returning players).
  const [showNewSeason, setShowNewSeason] = useState(false);
  const renewalDays = renewalReminderDays(tier, daysUntilExpiry);
  const [cloudSaving, setCloudSaving] = useState(false);
  const [syncStep, setSyncStep] = useState(null);
  const [lastSyncedAt, setLastSyncedAt] = useState(() => {
    const raw = getStorageItem(STORAGE_KEYS.LAST_CLOUD_SYNC);
    return raw ? Number(raw) : null;
  });
  // The cloud's own save time: this device's note misses syncs made from Settings or another device.
  const [cloudSave, setCloudSave] = useState(null);
  useEffect(() => {
    if (!session?.access_token) return;
    let live = true;
    lastCloudSave(session).then((r) => {
      // Keep a sync that finished while we were asking.
      if (live) setCloudSave((prev) => (prev?.status === 'found' && !(new Date(r.at) > new Date(prev.at)) ? prev : r));
    });
    return () => { live = false; };
  }, [session]);

  // ── One-time "2026 season kickoff" popup ──────────────────────────────────
  // Shows once per account, on the first dashboard visit Aug 13 – Nov 30, 2026 (2026 season only).
  const [showKickoffPopup, setShowKickoffPopup] = useState(false);
  useEffect(() => {
    if (!profile || !session || profile.seen_2026_kickoff_message) return;
    if (new Date() < new Date(2026, 7, 13)) return; // month is 0-indexed: 7 = August
    if (new Date() >= new Date(2026, 11, 1)) return; // 2026 season only: never shown from Dec 1, 2026 on
    setShowKickoffPopup(true);
    supabase
      .from('profiles')
      .update({ seen_2026_kickoff_message: true })
      .eq('id', session.user.id)
      .then(() => refreshProfile());
  }, [profile, session, refreshProfile]);

  const [showSyncDone, setShowSyncDone] = useState(false);
  async function handleSaveToCloud() {
    setCloudSaving(true);
    try {
      const result = await syncWithCloud(supabase, session, { teamsAllowed, matchLimit, isMaster, onProgress: setSyncStep });
      const now = Date.now();
      setStorageItem(STORAGE_KEYS.LAST_CLOUD_SYNC, now);
      setLastSyncedAt(now);
      setCloudSave({ status: 'found', at: new Date(now).toISOString() });
      if (result === 'unchanged') showToast('Already up to date — nothing new to sync.', 'success');
      else if (shouldShowSyncSteps()) setShowSyncDone(true);
      else showToast(SYNC_DONE_TOAST, 'success');
    } catch (e) {
      showToast(friendlySyncError(e, 'Sync failed'), 'error');
    } finally {
      setCloudSaving(false);
      setSyncStep(null);
    }
  }
  const [matchView, setMatchView] = useState(() => {
    const v = getStorageItem(STORAGE_KEYS.MATCH_VIEW_DEFAULT, 'closest');
    return v === 'recent' ? 'closest' : v;
  });
  const scoreDetail  = getStorageItem(STORAGE_KEYS.SCORE_DETAIL, 'scores');
  const playoffLabel = getPlayoffLabel();

  // ── Schedule-edit modal ────────────────────────────────────────────────────
  // null = closed; an object = editing that match (see EditScheduledMatchModal)
  const [editingMatch, setEditingMatch] = useState(null);

  // ── Rank-edit popup ────────────────────────────────────────────────────────
  const [rankModalOpen, setRankModalOpen] = useState(false);

  const [todayDisplay, setTodayDisplay] = useState(computeTodayDisplay);
  useEffect(() => {
    const refresh = () => setTodayDisplay(computeTodayDisplay());
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  // Bumped by the on-dashboard team switcher so the storage-backed default
  // team/season below are re-read and every dependent live query re-runs
  // without a full navigation away and back.
  const [, bumpTeamSwitch] = useState(0);
  const defaultTeamId   = getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID);
  const defaultSeasonId = getIntStorage(STORAGE_KEYS.DEFAULT_SEASON_ID);
  function handleStartNewSeason() {
    if (!PASSES_ENABLED && !isActive && !isMaster) { showToast('Your plan has expired. Renew your plan to start a new season.', 'error'); return; }
    setShowNewSeason(true);
  }

  // Teams for the dashboard's quick-switch pills — null (pills hidden) unless
  // the account has more than one team. Each carries its most recent season so
  // switching lands on something the dashboard can actually show.
  const switchableTeams = useLiveQuery(async () => {
    const [teams, seasons] = await Promise.all([
      db.teams.toArray(),
      db.seasons.toArray(),
    ]);
    if (teams.length < 2) return null;
    const latestSeasonId = (teamId) => {
      const owned = seasons.filter((s) => s.team_id === teamId);
      if (!owned.length) return null;
      return owned.reduce((a, b) => {
        const ya = Number(a.year), yb = Number(b.year);
        return yb > ya || (yb === ya && b.id > a.id) ? b : a;
      }).id;
    };
    return teams
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((t) => ({
        id:       t.id,
        name:     t.name ?? t.abbreviation ?? 'Team',
        gender:   t.gender ?? null,
        seasonId: latestSeasonId(t.id),
      }));
  }, []);

  // Split the switch pills into gender groups (Girls | Boys) only when the
  // account actually has teams of more than one gender.
  const teamPillGroups = useMemo(() => {
    if (!switchableTeams) return null;
    const LABELS = { F: 'Girls', M: 'Boys', Mixed: 'Mixed' };
    const order  = ['F', 'M', 'Mixed'];
    const byGender = new Map();
    for (const t of switchableTeams) {
      const key = t.gender ?? 'other';
      if (!byGender.has(key)) byGender.set(key, []);
      byGender.get(key).push(t);
    }
    if (byGender.size < 2) return [{ label: null, teams: switchableTeams }];
    return [...byGender.keys()]
      .sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
      .map((key) => ({ label: LABELS[key] ?? null, teams: byGender.get(key) }));
  }, [switchableTeams]);

  function handleSwitchTeam(team) {
    if (team.id === defaultTeamId) return;
    setStorageItem(STORAGE_KEYS.DEFAULT_TEAM_ID, team.id);
    setStorageItem(STORAGE_KEYS.DEFAULT_SEASON_ID, team.seasonId ?? null);
    bumpTeamSwitch((n) => n + 1);
  }

  const recentMatches = useLiveQuery(async () => {
    let matches;
    if (matchView === 'schedule') {
      const all = defaultSeasonId
        ? await db.matches.where('season_id').equals(defaultSeasonId).toArray()
        : await db.matches.toArray();
      matches = all.sort(sortByDateTime);
    } else {
      const now = Date.now();
      const all = defaultSeasonId
        ? await db.matches.where('season_id').equals(defaultSeasonId).toArray()
        : await db.matches.toArray();
      // Pick the 5 matches closest to today, then re-sort just those 5 into
      // true chronological order so the card stack shows the most recent
      // match on top and the furthest-out of the five on the bottom.
      matches = all
        .sort((a, b) => Math.abs(new Date(a.date) - now) - Math.abs(new Date(b.date) - now))
        .slice(0, 5)
        .sort(sortByDateTime);
    }

    const seasonIds = [...new Set(matches.map((m) => m.season_id).filter(Boolean))];
    const seasons = seasonIds.length ? await db.seasons.bulkGet(seasonIds) : [];
    const seasonMap = Object.fromEntries(seasons.filter(Boolean).map((s) => [s.id, s]));

    // Opponents table is small: load once for names + uploaded logos (by id, else by name).
    const allOpps = await db.opponents.toArray();
    const oppById = new Map(allOpps.map((o) => [o.id, o]));
    const oppByName = new Map(allOpps.map((o) => [String(o.name ?? '').trim().toLowerCase(), o]));

    const enriched = matches.map((m) => {
      const name = m.opponent_name ?? oppById.get(m.opponent_id)?.name ?? null;
      const opp = oppById.get(m.opponent_id) ?? oppByName.get(String(name ?? '').trim().toLowerCase());
      return { ...m, season: seasonMap[m.season_id], opponent_name: name, opp_logo: opp?.logo_data_url ?? null };
    });

    const active = enriched.find((m) => m.status === MATCH_STATUS.IN_PROGRESS);
    if (active) {
      const sets = await db.sets.where('match_id').equals(active.id).sortBy('set_number');
      const cur  = sets.find((s) => s.status === 'in_progress') ?? null;
      const rallies = cur ? await db.rallies.where('set_id').equals(cur.id).toArray() : [];
      active.live = liveMatchLine(sets, cur, rallies);
    }

    const completeIds = enriched.filter((m) => m.status === MATCH_STATUS.COMPLETE).map((m) => m.id);
    if (completeIds.length) {
      const allSets = await db.sets.where('match_id').anyOf(completeIds).sortBy('set_number');
      const setsById = {};
      for (const s of allSets) { (setsById[s.match_id] ??= []).push(s); }
      enriched.forEach((m) => { m.sets = setsById[m.id] ?? []; });
    }

    return enriched;
  }, [matchView, defaultSeasonId]);

  const seasonRecord = useLiveQuery(async () => {
    if (!defaultTeamId || !defaultSeasonId) return null;
    const [team, season, allSeasonMatches] = await Promise.all([
      db.teams.get(defaultTeamId),
      db.seasons.get(defaultSeasonId),
      db.matches.where('season_id').equals(defaultSeasonId)
        .filter(m => m.match_type !== 'exhibition')
        .toArray(),
    ]);
    const matches = allSeasonMatches.filter(m => m.status === MATCH_STATUS.COMPLETE);
    if (!team || !season) return null;
    // Match on season year first (how HistoryPage links entries); fall back
    // to the season name for users who keyed history entries that way.
    const historyEntry = await db.season_history
      .where('team_id').equals(defaultTeamId)
      .filter(h => String(h.year) === String(season.year) || (season.name != null && String(h.year) === season.name))
      .first();
    const { wins, losses, ties } = countRecord(matches);
    const tiesIn = (test) => countRecord(matches.filter(test)).ties;
    const setsW  = matches.reduce((n, m) => n + (m.our_sets_won ?? 0), 0);
    const setsL  = matches.reduce((n, m) => n + (m.opp_sets_won ?? 0), 0);
    const homeW  = matches.filter(m => m.location === 'home'    &&  isWin(m)).length;
    const homeL  = matches.filter(m => m.location === 'home'    &&  isLoss(m)).length;
    const awayW  = matches.filter(m => m.location === 'away'    &&  isWin(m)).length;
    const awayL  = matches.filter(m => m.location === 'away'    &&  isLoss(m)).length;
    const neutW  = matches.filter(m => m.location === 'neutral' &&  isWin(m)).length;
    const neutL  = matches.filter(m => m.location === 'neutral' &&  isLoss(m)).length;
    const confW   = matches.filter(m => m.conference === 'conference' &&  isWin(m)).length;
    const confL   = matches.filter(m => m.conference === 'conference' &&  isLoss(m)).length;
    const tourneyW = matches.filter(m => m.match_type === 'tourney' &&  isWin(m)).length;
    const tourneyL = matches.filter(m => m.match_type === 'tourney' &&  isLoss(m)).length;
    const last5  = [...matches].sort(sortByDateTime).reverse().slice(0, 5);
    const streak = currentStreak(matches);
    // Season opener shown while nothing has been played yet.
    const opener = matches.length ? null : seasonOpener(allSeasonMatches, MATCH_STATUS.COMPLETE);
    const org = team?.org_id ? await db.organizations.get(team.org_id).catch(() => null) : null;
    const last5W = last5.filter(isWin).length;
    const last5L = last5.filter(isLoss).length;
    // Progress bar only tracks the regular-season slate (reg-season + tourney),
    // so playoff matches don't count toward "season" completion.
    const seasonEnded = season.status === 'ended';
    return {
      teamName:   team.name ?? team.abbreviation ?? 'Team',
      seasonName: season.name ?? String(season.year),
      wins, losses, ties, total: matches.length,
      winPct:  winRate({ wins, losses, ties }),
      setsW, setsL,
      homeW, homeL, awayW, awayL, neutW, neutL, confW, confL, tourneyW, tourneyL, last5W, last5L,
      homeT: tiesIn(m => m.location === 'home'), awayT: tiesIn(m => m.location === 'away'), neutT: tiesIn(m => m.location === 'neutral'),
      confT: tiesIn(m => m.conference === 'conference'), tourneyT: tiesIn(m => m.match_type === 'tourney'), last5T: countRecord(last5).ties, last5Count: last5.length,
      matchProgress: seasonProgress(allSeasonMatches, MATCH_STATUS.COMPLETE),
      streak: seasonEnded ? null : streak,
      seasonEnded,
      finish: seasonEnded ? resolveSeasonFinish(historyEntry?.state_finish, historyEntry?.playoff_rounds, allSeasonMatches) : '',
      opener: opener ? { opponent: opener.opponent_name ?? 'TBD', date: opener.date, location: opener.location ?? null } : null,
      logoUrl: org?.logo_data_url ?? null,
      stateRank:        historyEntry?.state_rank         ?? null,
      nationalRank:     historyEntry?.national_rank      ?? null,
      classRank:        historyEntry?.class_rank         ?? null,
      prevStateRank:    historyEntry?.prev_state_rank    ?? null,
      prevNationalRank: historyEntry?.prev_national_rank ?? null,
      prevClassRank:    historyEntry?.prev_class_rank    ?? null,
      ranksFinal:       !!historyEntry?.ranks_final,
      // Titles won (typed on History + earned in tracked playoff games), shown once the season ends.
      titles:           seasonEnded ? seasonTitles(historyEntry?.title, matches) : [],
      // Stored as free text on HistoryPage ("#2"), so strip any leading "#".
      playoffSeed:      String(historyEntry?.playoff_seed ?? '').replace(/^#\s*/, '').trim() || null,
      teamState:        team.state ?? null,
      classification:   season.classification ?? null,
      seasonYear:       season.year,
    };
  }, [defaultTeamId, defaultSeasonId]);

  // ── Season progress bar: animate fill-in on first load ─────────────────────
  // Triggers once the real season data actually arrives (it loads from the
  // database asynchronously) rather than on a fixed timer after mount — a
  // fixed timer risked flipping to "ready" before the data existed, so the
  // bar would just appear already-filled with nothing to animate from.
  const [progressBarReady, setProgressBarReady] = useState(false);
  const progressBarSeenRef = useRef(false);
  useEffect(() => {
    if (!seasonRecord?.matchProgress || seasonRecord.matchProgress.total <= 0) return;
    if (progressBarSeenRef.current) return; // only animate the very first time it loads
    progressBarSeenRef.current = true;
    setProgressBarReady(false);
    const raf1 = requestAnimationFrame(() => {
      requestAnimationFrame(() => setProgressBarReady(true));
    });
    return () => cancelAnimationFrame(raf1);
  }, [seasonRecord]);

  const nextMatch = useLiveQuery(async () => {
    if (!defaultSeasonId) return null;
    const all = await db.matches.where('season_id').equals(defaultSeasonId).toArray();
    const upcoming = all
      .filter(m => m.status === MATCH_STATUS.SCHEDULED || m.status === MATCH_STATUS.SETUP)
      .sort(sortByDateTime);
    if (!upcoming.length) return null;
    const m = upcoming[0];
    const opp = await findMatchOpponent(db, m).catch(() => null);
    return { ...m, opponent_name: m.opponent_name || opp?.name || null, opp_logo: opp?.logo_data_url ?? null };
  }, [defaultSeasonId]);

  const setupState = useLiveQuery(async () => {
    const [allTeams, allSeasons, playerCount, matchCount] = await Promise.all([
      db.teams.toArray(),
      db.seasons.toArray(),
      db.players.count(),
      db.matches.count(),
    ]);

    // Self-heal Default Team/Season whenever the stored value is missing or
    // points at something that no longer exists — covers cloud restores,
    // imports, and settings resets, not just manual team/season creation.
    // Never leaves a default unset unless there's truly nothing to pick.
    let teamId = getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID);
    if (!allTeams.some(t => t.id === teamId)) {
      teamId = allTeams.length ? allTeams.reduce((a, b) => (b.id > a.id ? b : a)).id : null;
      setStorageItem(STORAGE_KEYS.DEFAULT_TEAM_ID, teamId);
    }
    // The dashboard always shows the remembered team's NEWEST season (ties on
    // year → most recently created), so a season added on another device or
    // pulled in by sync takes over without a trip to Settings. Older seasons
    // live in Teams / History / Records.
    const teamSeasons = allSeasons.filter(s => s.team_id === teamId);
    const newestSeasonId = teamSeasons.length
      ? teamSeasons.reduce((a, b) => {
          const ya = Number(a.year), yb = Number(b.year);
          return yb > ya || (yb === ya && b.id > a.id) ? b : a;
        }).id
      : null;
    if (getIntStorage(STORAGE_KEYS.DEFAULT_SEASON_ID) !== newestSeasonId) {
      setStorageItem(STORAGE_KEYS.DEFAULT_SEASON_ID, newestSeasonId);
    }
    const seasonId = newestSeasonId;
    const returning = teamSeasons.length > 1 && seasonId != null;
    const progress = returning
      ? returningProgress(
          teamSeasons.find(s => s.id === seasonId),
          await db.players.where('team_id').equals(teamId).toArray(),
          await db.matches.where('season_id').equals(seasonId).toArray(),
        )
      : null;

    return {
      hasTeam:     allTeams.length > 0,
      hasSeason:   allSeasons.length > 0,
      hasPlayers:  playerCount > 0,
      hasSchedule: matchCount > 0,
      firstTeamId:   allTeams[0]?.id ?? null,
      firstSeasonId: allSeasons[0]?.id ?? null,
      // A new season for a team that already had one (e.g. via Start New Season):
      // the team and season exist, so the checklist starts at the roster.
      returningSeason: returning,
      returningProgress: progress,
      currentTeamId:   teamId,
      currentSeasonId: seasonId,
    };
  }, []);

  const seasonLeaders = useLiveQuery(async () => {
    if (!defaultTeamId || !defaultSeasonId) return null;
    const allMatches = await db.matches
      .where('season_id').equals(defaultSeasonId)
      .filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
      .toArray();
    if (!allMatches.length) return null;
    const matches = [...allMatches].sort(sortByDateTime);
    const lastMatchId = matches[matches.length - 1].id;
    const matchIds = matches.map(m => m.id);
    const [contacts, players] = await Promise.all([
      getContactsForMatches(matchIds),
      db.players.where('team_id').equals(defaultTeamId).toArray(),
    ]);
    const nameMap = Object.fromEntries(players.map(p => [p.id, p.name ?? `#${p.jersey_number}`]));
    const stats = computePlayerStats(contacts);
    const findLeader = (getValue) => {
      let best = null;
      for (const [id, ps] of Object.entries(stats)) {
        const val = getValue(ps);
        if (val > 0 && (!best || val > best.val)) {
          best = { name: nameMap[id] ?? '—', val, id: Number(id) };
        }
      }
      return best;
    };
    const ts = computeTeamStats(contacts);
    // Only APR carries a minimum-attempts qualifier — it's a rate stat, so a
    // tiny sample can be misleadingly high/low. The counting stats below
    // (kills, aces, blocks, digs, assists, reception count) have no minimum:
    // whoever has the most, leads, from match one.
    const leaders = {
      kills:   findLeader(ps => ps.k   ?? 0),
      aces:    findLeader(ps => ps.ace  ?? 0),
      blocks:  findLeader(blockTotal),
      digs:    findLeader(ps => ps.dig  ?? 0),
      assists: findLeader(ps => ps.ast ?? 0),
      rec:     findLeader(ps => ps.pa   ?? 0),
      apr:     findLeader(ps => ratedPasses(ps) >= 10 ? (ps.apr  ?? 0) : 0),
    };

    // Deltas: compare current totals against all-except-last-match
    const hasMultiple = matches.length > 1;
    let leaderDeltas = {};
    let teamDeltas = null;
    if (hasMultiple) {
      const prevContacts = contacts.filter(c => c.match_id !== lastMatchId);
      const prevStats = computePlayerStats(prevContacts);
      const prevTs    = computeTeamStats(prevContacts);
      const ld = (key, leaderId, getField) => {
        if (!leaderId) return null;
        const before = getField(prevStats[leaderId] ?? {});
        return before == null ? null : (leaders[key]?.val ?? 0) - before;
      };
      leaderDeltas = {
        kills:   ld('kills',   leaders.kills?.id,   ps => ps.k   ?? 0),
        aces:    ld('aces',    leaders.aces?.id,    ps => ps.ace  ?? 0),
        blocks:  ld('blocks',  leaders.blocks?.id,  blockTotal),
        digs:    ld('digs',    leaders.digs?.id,    ps => ps.dig  ?? 0),
        assists: ld('assists', leaders.assists?.id, ps => ps.ast  ?? 0),
        rec:     ld('rec',     leaders.rec?.id,     ps => ps.pa   ?? 0),
        apr:     ld('apr',     leaders.apr?.id,     ps => ps.apr), // no rated passes before = nothing to compare
      };
      teamDeltas = {
        k:       (ts.k   ?? 0) - (prevTs.k   ?? 0),
        ace:     (ts.ace  ?? 0) - (prevTs.ace  ?? 0),
        blk:     blockTotal(ts) - blockTotal(prevTs),
        dig:     (ts.dig  ?? 0) - (prevTs.dig  ?? 0),
        ast:     (ts.ast  ?? 0) - (prevTs.ast  ?? 0),
        rec:     (ts.pa   ?? 0) - (prevTs.pa   ?? 0),
        apr:     (ts.apr     != null && prevTs.apr     != null) ? ts.apr     - prevTs.apr     : null,
        hit_pct: (ts.hit_pct != null && prevTs.hit_pct != null) ? ts.hit_pct - prevTs.hit_pct : null,
        si_pct:  (ts.si_pct  != null && prevTs.si_pct  != null) ? ts.si_pct  - prevTs.si_pct  : null,
        ace_pct: (ts.ace_pct != null && prevTs.ace_pct != null) ? ts.ace_pct - prevTs.ace_pct : null,
      };
    }

    return {
      ...leaders,
      leaderDeltas,
      matchCount: matches.length,
      teamTotals: {
        k:   ts.k,
        ace: ts.ace,
        blk: blockTotal(ts), // same rule as the leaders, team page and Records
        dig: ts.dig,
        ast: ts.ast,
        rec: ts.pa,
        apr: ts.apr,
      },
      teamDeltas,
      teamStats: {
        hit_pct: ts.hit_pct,
        si_pct:  ts.si_pct,
        ace_pct: ts.ace_pct,
      },
    };
  }, [defaultTeamId, defaultSeasonId]);

  // ── Ended seasons: all-time ranks replace the deltas ───────────────────────
  // Uses the Records page's own top-10 lists so the two pages agree. REC and APR
  // aren't tracked as records, so they have no rank.
  const seasonEnded = !!seasonRecord?.seasonEnded;
  const seasonYear  = seasonRecord?.seasonYear;
  const [allTimeRanks, setAllTimeRanks] = useState(null);
  useEffect(() => {
    if (!seasonEnded || !seasonLeaders || !defaultTeamId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const { computeLeaderboards } = await import('./RecordsPage');
        const [playerBoards, teamBoards] = await Promise.all([
          computeLeaderboards('season', defaultTeamId),
          computeLeaderboards('team_season', defaultTeamId),
        ]);
        const thisYear = (r) => String(r.year) === String(seasonYear);
        const playerRank = (statKey, leader) =>
          leader ? allTimeRank(playerBoards[statKey], r => thisYear(r) && r.player_id === leader.id) : null;
        const teamRank = (statKey) => allTimeRank(teamBoards[statKey], thisYear);
        if (cancelled) return;
        setAllTimeRanks({
          players: {
            kills:   playerRank('k',   seasonLeaders.kills),
            aces:    playerRank('ace', seasonLeaders.aces),
            blocks:  playerRank('blk', seasonLeaders.blocks),
            digs:    playerRank('dig', seasonLeaders.digs),
            assists: playerRank('ast', seasonLeaders.assists),
          },
          team: Object.fromEntries(
            ['k', 'ace', 'blk', 'dig', 'ast', 'hit_pct', 'si_pct', 'ace_pct'].map(key => [key, teamRank(key)])
          ),
        });
      } catch {
        if (!cancelled) setAllTimeRanks(null); // no ranks is better than a broken dashboard
      }
    })();
    return () => { cancelled = true; setAllTimeRanks(null); };
  }, [seasonEnded, seasonYear, seasonLeaders, defaultTeamId]);

  const allTimeLabel = (rank) => rank != null && (
    <span className="text-[9px] md:text-[12px] font-bold leading-tight text-amber-400 text-center">#{rank} All Time</span>
  );

  const [displaySeasonRecord, setDisplaySeasonRecord] = useState({ wins: 0, losses: 0 });
  const seasonRecordAnimated = useRef(false);

  useEffect(() => {
    if (!seasonRecord) return;
    if (seasonRecordAnimated.current) {
      setDisplaySeasonRecord({ wins: seasonRecord.wins, losses: seasonRecord.losses });
      return;
    }
    seasonRecordAnimated.current = true;
    const { wins, losses } = seasonRecord;
    const steps = 30;
    let step = 0;
    let cancelled = false;

    // 0–75%: 18ms · 75–95%: 55ms · 95–100%: 130ms
    function tick() {
      if (cancelled) return;
      step++;
      const t = step / steps;
      setDisplaySeasonRecord({ wins: Math.round(wins * t), losses: Math.round(losses * t) });
      if (step >= steps) { setDisplaySeasonRecord({ wins, losses }); return; }
      const delay = t >= 0.95 ? 260 : t >= 0.75 ? 110 : 36;
      setTimeout(tick, delay);
    }

    setTimeout(tick, 18);
    return () => { cancelled = true; };
  }, [seasonRecord]);


  const inProgress    = recentMatches?.find((m) => m.status === MATCH_STATUS.IN_PROGRESS);
  const nextMatchDayLabel = nextMatch ? getMatchDayLabel(nextMatch.date) : null;
  const gameDayMatch = nextMatchDayLabel === 'TODAY' && !inProgress ? nextMatch : null;
  // Start New Season: always when there's no season yet or it has ended; otherwise
  // only when at least one game is played and nothing is left on the schedule.
  const showStartSeason = !seasonRecord || seasonRecord.seasonEnded
    || (nextMatch === null && seasonRecord.total > 0);
  // Awards reminder: season ended, nothing in History for that year yet, not dismissed.
  const awardsNudgeKey = defaultTeamId && seasonYear ? `vantage.awardsNudge.${defaultTeamId}.${seasonYear}` : null;
  const [awardsNudgeHidden, setAwardsNudgeHidden] = useState(false);
  const seasonAwardCount = useLiveQuery(async () => {
    if (!defaultTeamId || !seasonYear || !seasonRecord?.seasonEnded) return null;
    return db.accolade_winners.where('team_id').equals(defaultTeamId)
      .filter(w => String(w.year ?? '').trim() === String(seasonYear)).count();
  }, [defaultTeamId, seasonYear, seasonRecord?.seasonEnded]);
  const showAwardsNudge = seasonAwardCount === 0 && !!awardsNudgeKey && !awardsNudgeHidden
    && localStorage.getItem(awardsNudgeKey) !== '1';
  const dismissAwardsNudge = () => { if (awardsNudgeKey) localStorage.setItem(awardsNudgeKey, '1'); setAwardsNudgeHidden(true); };

  const storageEstimate = useStorageEstimate();
  const storageUsagePct = storageEstimate?.quota ? storageEstimate.usage / storageEstimate.quota : 0;
  const [guideVisible, setGuideVisible] = useState(() => !getBoolStorage(STORAGE_KEYS.HELP_GUIDE_SEEN));
  // Recent view: optional flip so the newest match is on top (remembered per device)
  const [recentNewestFirst, setRecentNewestFirst] = useState(() => getBoolStorage(STORAGE_KEYS.RECENT_NEWEST_FIRST));
  const displayMatches = useMemo(() => {
    const list = recentMatches ?? [];
    return matchView !== 'schedule' && recentNewestFirst ? [...list].reverse() : list;
  }, [recentMatches, matchView, recentNewestFirst]);
  // Set-score columns on the match cards: as many as the longest match shown,
  // so set 1 lines up under set 1 on every card.
  const maxSetCols = useMemo(
    () => displayMatches.reduce((n, m) => Math.max(n, m.sets?.length ?? 0), 0),
    [displayMatches]
  );

  function openEditMatch(match) {
    setEditingMatch(match);
  }

  return (
    <div>
      {showSyncDone && <SyncDoneModal onClose={() => setShowSyncDone(false)} />}
      <SchoolLogoPopup teamId={defaultTeamId} />
      {/* ── Header ── */}
      <DashboardHeader />

      <div className="p-4 md:p-6 space-y-4">

        {/* ── Storage quota warning ── */}
        {storageUsagePct >= 0.9 && (
          <div className="flex items-center gap-3 bg-amber-900/40 border border-amber-600/50 rounded-xl px-4 py-3">
            <span className="text-amber-400 text-lg shrink-0">⚠️</span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-amber-300">Storage almost full ({Math.round(storageUsagePct * 100)}%)</p>
              <p className="text-xs text-amber-500 mt-0.5">Export a backup now to avoid losing data. <button onClick={() => navigate('/settings', { state: { tab: 'data' } })} className="underline hover:text-amber-300 transition-colors">Go to Settings →</button></p>
            </div>
          </div>
        )}

        {/* ── Active match banner ── */}
        {inProgress && (
          <div className="sonar-ring card-top-glow bg-primary/20 border border-primary rounded-xl p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-primary font-semibold uppercase tracking-wide">Match In Progress</p>
              <p className="font-bold flex items-center gap-1.5"><TeamLogo src={inProgress.opp_logo} className="h-5 w-auto max-w-[1.75rem]" />{inProgress.opponent_name ?? 'Active Match'}</p>
              <div className="flex gap-3 mt-1 text-sm font-mono">
                <span>Sets&nbsp;{inProgress.live?.sets ?? '0–0'}</span>
                <span className="text-slate-400">·</span>
                <span>{inProgress.live?.current ?? 'Set 1 0–0'}</span>
              </div>
            </div>
            <button
              onClick={() => navigate(`/matches/${inProgress.id}/live`)}
              className="bg-primary text-white font-bold px-5 py-2.5 rounded-lg text-sm active:scale-95 transition-transform"
            >
              Resume
            </button>
          </div>
        )}

        {/* ── Quick start ── */}
        <div className="flex gap-3">
          {/* New Match — on game day it starts today's scheduled match in one tap */}
          <button
            data-tip="dash-start"
            onClick={() => navigate(gameDayMatch ? `/matches/new?season=${gameDayMatch.season_id}&match=${gameDayMatch.id}` : '/matches/new')}
            className="group flex-1 basis-0 min-w-0 card-top-glow btn-shimmer bg-primary/90 hover:bg-primary rounded-xl px-3 py-4 text-center flex items-center justify-center gap-3 transition-[transform,filter,background-color] duration-75 active:scale-[0.97] active:brightness-90 animate-slide-up-fade shadow-lg"
            style={{ animationDelay: '0ms' }}
          >
            {seasonRecord?.logoUrl
              ? <TeamLogo src={seasonRecord.logoUrl} className="h-[3.3rem] w-[3.3rem] !object-center shrink-0" />
              : <img src="/icons/volleyball.png" alt="" width="48" height="48" className="h-12 w-12 shrink-0 vb-ball-spin" />}
            <div>
              {gameDayMatch ? (
                <>
                  <div className="font-bold text-lg text-white leading-tight">Start {gameDayMatch.location === 'away' ? '@' : 'vs'}{' '}<TeamLogo src={gameDayMatch.opp_logo} className="h-6 w-auto max-w-[2rem] align-[-5px] mr-1.5" />{gameDayMatch.opponent_name ?? 'TBD'}</div>
                  <div className="text-sm text-orange-100/80">Today{gameDayMatch.match_time ? ` · ${fmtTime(gameDayMatch.match_time)}` : ''}</div>
                </>
              ) : (
                <>
                  <div className="font-bold text-lg text-white leading-tight">Start New Match</div>
                  <div className="text-sm text-orange-100/80">Start recording stats</div>
                </>
              )}
            </div>
          </button>

          {/* Schedule Match — opens the default season's add-game form */}
          <button
            data-tip="dash-schedule"
            onClick={() => navigate(defaultSeasonId ? `/seasons/${defaultSeasonId}?schedule=1` : '/teams')}
            className="group flex-1 basis-0 min-w-0 bg-primary/90 hover:bg-primary rounded-xl px-3 py-4 text-center flex items-center justify-center gap-3 transition-[transform,background-color] duration-75 active:scale-[0.97] animate-slide-up-fade"
            style={{ animationDelay: '60ms' }}
          >
            <span className="text-5xl inline-block">📅</span>
            <div>
              <div className="font-bold text-lg text-white leading-tight">Schedule Future Match</div>
              <div className="text-sm text-orange-100/80">Add a game to your calendar</div>
            </div>
          </button>
        </div>

        {gameDayMatch && (
          <div className="-mt-2 text-center">
            <button onClick={() => navigate('/matches/new')} className="text-xs text-slate-400 underline hover:text-white transition-colors">
              Start a different match
            </button>
          </div>
        )}

        {/* ── Team quick-switch pills (multi-team accounts only) ── */}
        {teamPillGroups && switchableTeams.length > 1 && (
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5">
            {teamPillGroups.map((group, gi) => {
              // Last group's label sits to the RIGHT of its pills (e.g.
              // "Girls […] | […] Boys"); every other group labels on the left.
              const labelAfter = gi === teamPillGroups.length - 1 && teamPillGroups.length > 1;
              const label = group.label && (
                <span className="text-[11px] font-bold uppercase tracking-wide text-white">{group.label}</span>
              );
              return (
                <div key={group.label ?? gi} className="flex flex-wrap items-center justify-center gap-2">
                  {gi > 0 && <span className="text-white font-bold px-0.5 select-none">|</span>}
                  {!labelAfter && label}
                  {group.teams.map((t) => {
                    const active = t.id === defaultTeamId;
                    return (
                      <button
                        key={t.id}
                        onClick={() => handleSwitchTeam(t)}
                        aria-pressed={active}
                        className={`shrink-0 px-3.5 py-1.5 rounded-full text-sm font-semibold transition-colors ${
                          active
                            ? 'bg-primary text-white'
                            : 'bg-surface text-slate-400 hover:text-white hover:bg-slate-700/60'
                        }`}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                  {labelAfter && label}
                </div>
              );
            })}
          </div>
        )}

        {/* ── Season record card (shown when default team + season set) ── */}
        {seasonRecord && (
          <div className="bg-surface rounded-xl overflow-hidden animate-slide-up-fade card-top-glow" style={{ animationDelay: '200ms' }}>
            {/* Header */}
            <div className="px-4 py-2 border-b border-slate-700/60 text-center">
              <div className="flex items-center justify-center gap-2">
                {seasonRecord.logoUrl && (
                  <img src={seasonRecord.logoUrl} alt="" className="h-7 w-7 rounded object-contain shrink-0" />
                )}
                <span
                  className="text-[17.5px] font-black tracking-widest text-white uppercase"
                  style={{ fontFamily: "'Orbitron', sans-serif" }}
                >
                  {/* NCAA-style seed: small number ahead of the team name */}
                  {seasonRecord.playoffSeed && (
                    <span className="text-[13px] font-bold text-amber-400 tracking-normal mr-1.5 align-middle" title="Playoff seed">
                      {seasonRecord.playoffSeed}
                    </span>
                  )}
                  {seasonRecord.teamName}
                </span>
                <span className="text-white font-black text-xl">·</span>
                <span className="text-[15px] text-white font-semibold uppercase">{seasonRecord.seasonName}</span>
              </div>
              {(() => {
                // Only rankings that have a value are shown; delta arrow when the
                // previous value is known and numeric.
                const ranks = [
                  { label: seasonRecord.classification ? `CLASS ${seasonRecord.classification}` : 'CLASS', cur: seasonRecord.classRank,    prev: seasonRecord.prevClassRank },
                  { label: seasonRecord.teamState ?? 'STATE', cur: seasonRecord.stateRank,    prev: seasonRecord.prevStateRank },
                  { label: 'NATIONAL',                      cur: seasonRecord.nationalRank, prev: seasonRecord.prevNationalRank },
                ].filter((r) => r.cur != null && r.cur !== '');
                if (!ranks.length) {
                  return (
                    <button
                      onClick={() => setRankModalOpen(true)}
                      className="mt-1 text-[12.5px] font-bold text-amber-400/80 tracking-wide hover:text-amber-300 active:opacity-60 transition-colors"
                    >
                      + Add rankings
                    </button>
                  );
                }
                return (
                  <button
                    onClick={() => setRankModalOpen(true)}
                    className="mt-0.5 w-full flex items-center justify-center flex-wrap gap-x-2 hover:opacity-80 active:opacity-60 transition-opacity"
                    title="Tap to update rankings"
                  >
                    {ranks.map((r, idx) => {
                      const cur = Number(r.cur), prev = Number(r.prev);
                      const delta = !seasonRecord.ranksFinal && r.prev != null && Number.isFinite(cur) && Number.isFinite(prev) ? prev - cur : 0;
                      return (
                        <span key={r.label} className="flex items-center">
                          {idx > 0 && <span className="text-slate-600 mr-2">·</span>}
                          <span className="text-[15px] font-black text-amber-400 tracking-wide">{r.label}: #{r.cur}</span>
                          {delta !== 0 && (
                            <span className={`text-[12.5px] font-bold ml-1 ${delta > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                              ({delta > 0 ? `▲${delta}` : `▼${Math.abs(delta)}`})
                            </span>
                          )}
                        </span>
                      );
                    })}
                    {seasonRecord.ranksFinal && (
                      <span className="ml-2 text-[10px] md:text-[12px] font-black tracking-widest text-amber-300 border border-amber-500/60 rounded px-1.5 py-0.5">FINAL</span>
                    )}
                    <svg aria-hidden="true" viewBox="0 0 20 20" className="w-3.5 h-3.5 fill-slate-400 ml-1">
                      <path d="M13.6 2.6a2 2 0 0 1 2.8 2.8l-9.5 9.5-3.7.9.9-3.7 9.5-9.5Z" />
                    </svg>
                  </button>
                );
              })()}
              {seasonRecord.titles.length > 0 && (
                <div className="mt-1 text-[12.5px] font-black tracking-wide text-amber-300">
                  🏆 {seasonRecord.titles.join(' · ')}
                </div>
              )}
            </div>

            {/* W / L numbers */}
            <div className="relative grid grid-cols-2 divide-x divide-slate-700/60">
              {seasonRecord.finish && (
                <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none w-[92px] px-2 py-1.5 rounded-2xl bg-slate-900 border border-amber-500/70 text-center shadow-lg">
                  <span className="block text-[9px] md:text-[12px] font-bold tracking-[0.15em] text-slate-400">FINISH</span>
                  <span className="block text-[12px] font-black leading-tight text-amber-300">{seasonRecord.finish}</span>
                </span>
              )}
              {seasonRecord.streak && (
                <span
                  className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none w-[55px] h-[55px] flex items-center justify-center rounded-full text-[14px] font-black tracking-[0.05em] tabular-nums border ${
                    seasonRecord.streak.win
                      ? 'bg-emerald-950 border-emerald-600/70 text-emerald-300 streak-glow'
                      : 'bg-red-950 border-red-600/70 text-red-300'}`}
                  title={`${seasonRecord.streak.count}-match ${seasonRecord.streak.win ? 'winning' : 'losing'} streak`}
                >
                  {seasonRecord.streak.win ? 'W' : 'L'}{seasonRecord.streak.count}
                  {seasonRecord.streak.win && <StreakSparkles />}
                </span>
              )}
              <button
                className="py-5 text-center hover:bg-emerald-900/20 active:bg-emerald-900/30 transition-colors"
                onClick={() => navigate('/reports?result=win')}
              >
                <div
                  className="text-[90px] font-black text-emerald-400 tabular-nums leading-none tracking-[0.15em] scoreboard-flicker"
                  style={{ fontFamily: "'Orbitron', sans-serif" }}
                >
                  {displaySeasonRecord.wins}
                </div>
                <div className="text-[15px] font-black tracking-[0.2em] text-emerald-700 mt-2">WINS</div>
              </button>
              <button
                className="py-5 text-center hover:bg-red-900/20 active:bg-red-900/30 transition-colors"
                onClick={() => navigate('/reports?result=loss')}
              >
                <div
                  className="text-[90px] font-black text-red-400 tabular-nums leading-none tracking-[0.15em] scoreboard-flicker"
                  style={{ fontFamily: "'Orbitron', sans-serif" }}
                >
                  {displaySeasonRecord.losses}
                </div>
                <div className="text-[15px] font-black tracking-[0.2em] text-red-800 mt-2">LOSSES</div>
              </button>
            </div>

            {/* Ties — only when there is one (e.g. two-set tourney matches split 1–1) */}
            {seasonRecord.ties > 0 && (
              <div className="px-4 py-2 border-t border-slate-700/60 flex items-center justify-center gap-2">
                <span className="text-[22px] font-black text-slate-200 tabular-nums leading-none" style={{ fontFamily: "'Orbitron', sans-serif" }}>{seasonRecord.ties}</span>
                <span className="text-[15px] font-black tracking-[0.2em] text-slate-400">{seasonRecord.ties === 1 ? 'TIE' : 'TIES'}</span>
              </div>
            )}

            {/* Sets row — season-total sets won / lost */}
            <div className="px-4 py-2 border-t border-slate-700/60 flex flex-col items-center justify-center gap-0.5 text-xs">
              <span className="font-black tracking-[0.2em] text-white">SETS</span>
              <span className="font-black tabular-nums tracking-[0.15em]">
                <span className="text-emerald-400">{seasonRecord.setsW}</span>
                <span className="text-slate-400">–</span>
                <span className="text-red-400">{seasonRecord.setsL}</span>
              </span>
            </div>

            {/* Before the first match: the season opener instead of a row of 0–0s */}
            {seasonRecord.total === 0 && seasonRecord.opener && (
              <div className="px-4 py-2.5 border-t border-slate-700/60 text-center text-xs">
                <span className="font-black tracking-[0.2em] text-primary">SEASON OPENER</span>
                <span className="text-slate-400 font-black mx-2">·</span>
                <span className="text-white font-semibold">
                  {seasonRecord.opener.location === 'away' ? '@' : 'vs'} {seasonRecord.opener.opponent}
                  {' · '}
                  {new Date(seasonRecord.opener.date).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' })}
                  {seasonRecord.opener.location && ` · ${seasonRecord.opener.location[0].toUpperCase()}${seasonRecord.opener.location.slice(1)}`}
                </span>
              </div>
            )}

            {/* Stats row — always shows every stat, even at 0-0 / no data, so the
                layout doesn't jump around as a season fills in. */}
            {!(seasonRecord.total === 0 && seasonRecord.opener) && (
            <div className="px-4 py-2.5 border-t border-slate-700/60 flex items-center justify-center gap-3 flex-wrap text-xs">
              <span className="font-black text-primary">
                {fmtPct(seasonRecord.winPct)} MATCH WIN
              </span>
              <span className="text-blue-400 font-black">·</span>
              <span className="text-white font-semibold">
                {fmtRecord(seasonRecord.homeW, seasonRecord.homeL, seasonRecord.homeT)} <span className="text-orange-500">HOME</span>
              </span>
              <span className="text-blue-400 font-black">·</span>
              <span className="text-white font-semibold">
                {fmtRecord(seasonRecord.awayW, seasonRecord.awayL, seasonRecord.awayT)} <span className="text-orange-500">AWAY</span>
              </span>
              <span className="text-blue-400 font-black">·</span>
              <span className="text-white font-semibold">
                {fmtRecord(seasonRecord.neutW, seasonRecord.neutL, seasonRecord.neutT)} <span className="text-orange-500">NEUT</span>
              </span>
              <span className="text-blue-400 font-black">·</span>
              <span className="text-white font-semibold">
                {fmtRecord(seasonRecord.confW, seasonRecord.confL, seasonRecord.confT)} <span className="text-orange-500">CONF</span>
              </span>
              <span className="text-blue-400 font-black">·</span>
              <span className="text-white font-semibold">
                {fmtRecord(seasonRecord.tourneyW, seasonRecord.tourneyL, seasonRecord.tourneyT)} <span className="text-orange-500">TOURN</span>
              </span>
              <span className="text-blue-400 font-black">·</span>
              <span className="text-white font-semibold">
                {fmtRecord(seasonRecord.last5W, seasonRecord.last5L, seasonRecord.last5T)} <span className="text-orange-500">LAST {seasonRecord.last5Count || 5}</span>
              </span>
            </div>
            )}

            {/* Season progress bar */}
            {!seasonRecord.seasonEnded && seasonRecord.matchProgress.total > 0 && (
              <div className="px-4 pt-2 pb-3 border-t border-slate-700/60">
                <div className="flex justify-between text-[10px] md:text-[12px] font-bold tracking-[0.15em] text-white mb-1.5">
                  <span>SEASON PROGRESS · {Math.round((seasonRecord.matchProgress.completed / seasonRecord.matchProgress.total) * 100)}%</span>
                  <span>{seasonRecord.matchProgress.completed} / {seasonRecord.matchProgress.total}</span>
                </div>
                <div className="h-1.5 bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-[2000ms] ease-out progress-fill-glow"
                    style={{ width: progressBarReady ? `${(seasonRecord.matchProgress.completed / seasonRecord.matchProgress.total) * 100}%` : '0%' }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Quick team stats strip ── */}
        {seasonLeaders?.teamStats && (
          <div className="grid grid-cols-3 gap-2 animate-slide-up-fade" style={{ animationDelay: '220ms' }}>
            {[
              { label: 'SRV%', val: fmtPct(seasonLeaders.teamStats.si_pct),      stat: 'si_pct',  deltaVal: seasonLeaders.teamDeltas?.si_pct,  fmt: v => fmtPct(Math.abs(v))     },
              { label: 'ACE%', val: fmtPct(seasonLeaders.teamStats.ace_pct),     stat: 'ace_pct', deltaVal: seasonLeaders.teamDeltas?.ace_pct, fmt: v => fmtPct(Math.abs(v))     },
              { label: 'HIT%', val: fmtHitting(seasonLeaders.teamStats.hit_pct), stat: 'hit_pct', deltaVal: seasonLeaders.teamDeltas?.hit_pct, fmt: v => fmtHitting(Math.abs(v)) },
            ].map(({ label, val, stat, deltaVal, fmt }) => (
              <button
                key={label}
                onClick={() => defaultSeasonId && navigate(`/seasons/${defaultSeasonId}/team?stat=${stat}`)}
                disabled={!defaultSeasonId}
                className="bg-surface rounded-xl p-3 text-center active:scale-95 transition-transform disabled:active:scale-100"
              >
                <div className="text-xs font-black uppercase tracking-wider text-white">{label}</div>
                <div className="text-2xl font-black text-primary tabular-nums mt-0.5">{val}</div>
                {seasonEnded && allTimeRanks?.team?.[stat] != null && (
                  <div className="leading-none mt-0.5">{allTimeLabel(allTimeRanks.team[stat])}</div>
                )}
                {!seasonEnded && deltaVal != null && deltaVal !== 0 && (
                  <span className={`flex items-center justify-center gap-px text-[9px] md:text-[12px] font-bold leading-none tabular-nums mt-0.5 ${deltaVal > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    {deltaVal > 0 ? '▲' : '▼'}{fmt(deltaVal)}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* ── Season Leaders ── */}
        {(seasonRecord || seasonLeaders) && (() => {
          const LEADERS = [
            { label: 'K',   key: 'kills',   ttKey: 'k'   },
            { label: 'ACE', key: 'aces',    ttKey: 'ace' },
            { label: 'BLK', key: 'blocks',  ttKey: 'blk', fmt: v => Number(v) % 1 === 0 ? String(Math.round(v)) : Number(v).toFixed(1) },
            { label: 'DIG', key: 'digs',    ttKey: 'dig' },
            { label: 'AST', key: 'assists', ttKey: 'ast' },
            { label: 'REC', key: 'rec',     ttKey: 'rec' },
            { label: 'APR', key: 'apr',     ttKey: 'apr', fmt: v => Number(v).toFixed(2), noAvg: true },
          ];
          const tt  = seasonLeaders?.teamTotals;
          const td  = seasonLeaders?.teamDeltas;
          const ld  = seasonLeaders?.leaderDeltas;
          const mc  = seasonLeaders?.matchCount ?? 0;
          const Delta = ({ val, fmt }) => {
            if (val == null) return null;
            const absFormatted = fmt ? fmt(Math.abs(val)) : String(Math.abs(val));
            if (val === 0 || parseFloat(absFormatted) === 0) return (
              <span className="text-[9px] md:text-[12px] font-bold leading-none tabular-nums text-slate-500">—</span>
            );
            const pos = val > 0;
            return (
              <span className={`flex items-center gap-px text-[9px] md:text-[12px] font-bold leading-none tabular-nums ${pos ? 'text-emerald-400' : 'text-red-400'}`}>
                {pos ? '▲' : '▼'}{absFormatted}
              </span>
            );
          };
          return (
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-[10px] md:text-[12px] font-bold uppercase tracking-[0.18em] text-white px-0.5 animate-slide-up-fade" style={{ animationDelay: '250ms' }}>
                  Season Leaders{seasonRecord?.seasonName ? <span className="ml-1.5 normal-case font-semibold tracking-normal text-white">· {seasonRecord.seasonName}</span> : ''}
                </p>
                {/* Explains the arrows in the boxes above and below */}
                {!seasonEnded && mc > 1 && (
                  <p className="text-[10px] md:text-[12px] font-semibold text-slate-300 px-0.5">
                    <span className="text-emerald-400">▲</span><span className="text-red-400">▼</span> change from last match
                  </p>
                )}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {LEADERS.map(({ label, key, ttKey, fmt }, i) => {
                  const leader = seasonLeaders?.[key];
                  const canNav = leader?.id && defaultTeamId;
                  return (
                    <button
                      key={key}
                      onClick={() => canNav && navigate(`/teams/${defaultTeamId}/players/${leader.id}?season=${defaultSeasonId}&stat=${ttKey}`)}
                      disabled={!canNav}
                      className="bg-surface rounded-xl p-1.5 text-center flex flex-col items-center gap-1 animate-slide-up-fade active:scale-95 transition-transform disabled:active:scale-100"
                      style={{ animationDelay: `${260 + i * 45}ms` }}
                    >
                      <span className="text-[10px] md:text-[12px] font-black uppercase tracking-wider text-white">{label}</span>
                      {leader ? (
                        <>
                          <span className="text-xl font-black text-primary tabular-nums leading-none">{fmt ? fmt(leader.val) : leader.val}</span>
                          {seasonEnded ? allTimeLabel(allTimeRanks?.players?.[key]) : <Delta val={ld?.[key]} fmt={fmt} />}
                          <span className="text-[10px] md:text-[12px] font-semibold text-white leading-tight text-center break-words w-full">{leader.name}</span>
                        </>
                      ) : (
                        <span className="text-xl font-black text-slate-600 leading-none">—</span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] md:text-[12px] font-bold uppercase tracking-[0.18em] text-white px-0.5 animate-slide-up-fade" style={{ animationDelay: `${260 + LEADERS.length * 45}ms` }}>Team Totals</p>
              <div className="grid grid-cols-7 gap-1">
                {LEADERS.map(({ label, ttKey, fmt, noAvg }, i) => {
                  const teamVal = tt?.[ttKey];
                  const canNav  = !!defaultSeasonId;
                  const perMatch = !noAvg && teamVal != null && mc > 0
                    ? (teamVal / mc)
                    : null;
                  const fmtPerMatch = perMatch != null
                    ? (perMatch % 1 === 0 ? String(Math.round(perMatch)) : perMatch.toFixed(1))
                    : null;
                  return (
                    <button
                      key={ttKey}
                      onClick={() => canNav && navigate(`/seasons/${defaultSeasonId}/team?stat=${ttKey}`)}
                      disabled={!canNav}
                      className="bg-surface rounded-xl p-1.5 text-center flex flex-col items-center gap-1 animate-slide-up-fade active:scale-95 transition-transform disabled:active:scale-100"
                      style={{ animationDelay: `${320 + LEADERS.length * 45 + i * 45}ms` }}
                    >
                      <span className="text-[10px] md:text-[12px] font-black uppercase tracking-wider text-white">{label}</span>
                      <span className="text-xl font-black text-primary tabular-nums leading-none">
                        {teamVal != null ? (fmt ? fmt(teamVal) : teamVal) : '—'}
                      </span>
                      {seasonEnded ? allTimeLabel(allTimeRanks?.team?.[ttKey]) : <Delta val={td?.[ttKey]} fmt={fmt} />}
                      {fmtPerMatch != null && (
                        <span className="text-[9px] md:text-[12px] font-semibold text-white leading-none tabular-nums">{fmtPerMatch}<span className="text-white">/MATCH</span></span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* ── Opponents + Next Match (side by side) ── */}
        <div className="flex justify-center gap-2 animate-slide-up-fade" style={{ animationDelay: '180ms' }}>
          <button
            onClick={() => navigate('/opponents')}
            className={`group card-top-glow bg-primary/90 hover:bg-primary rounded-xl p-3 text-center flex items-center justify-center gap-2.5 active:scale-[0.97] transition-[transform,background-color] duration-75 ${nextMatch ? 'flex-1' : 'w-[calc(50%-0.25rem)]'}`}
          >
            <span className="text-2xl inline-block transition-transform duration-75 group-active:-translate-y-1 group-active:scale-125">🔍</span>
            <div className="min-w-0">
              <div className="font-bold text-base text-white leading-tight">Scouting & Opponents</div>
              <div className="text-xs text-orange-100/80 truncate">Historical opponent trends</div>
            </div>
            <span className="text-lg text-orange-100/70">›</span>
          </button>

          {nextMatch ? (
            <div
              className="group flex-1 min-w-0 card-top-glow bg-primary/90 hover:bg-primary rounded-xl p-3 text-center flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.97] transition-[transform,background-color] duration-75"
              onClick={() => navigate(`/matches/new?season=${nextMatch.season_id}&match=${nextMatch.id}`)}
            >
              <div className="min-w-0">
                <div className="flex items-center justify-center gap-1.5 min-w-0 -mt-1 mb-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-[0.15em] text-orange-100/80 leading-none shrink-0 underline underline-offset-4">Next Match</span>
                  {nextMatch.match_type === 'tourney' && nextMatch.tournament_name && (
                    <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-black/25 text-violet-200 uppercase tracking-wide leading-none truncate">{nextMatch.tournament_name}</span>
                  )}
                  {nextMatch.match_type === 'ihsa-playoffs' && (
                    <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-black/25 text-cyan-200 uppercase tracking-wide leading-none truncate">{nextMatch.playoff_round || playoffLabel}</span>
                  )}
                </div>
                {/* Big logo spanning the name + details rows (opponent's if uploaded, else ours) */}
                <div className="flex items-center justify-center gap-2 min-w-0">
                <TeamLogo src={nextMatch.opp_logo || seasonRecord?.logoUrl} className="h-11 w-auto max-w-[3rem] shrink-0" />
                <div className="min-w-0">
                <div className="font-bold text-base text-white truncate leading-tight text-left">
                  <PlayoffSeed match={nextMatch} />
                  {nextMatch.opponent_name ?? 'TBD'}
                  {nextMatch.opponent_maxpreps_rank != null && (
                    <span className="text-orange-100/80 font-normal"> #{nextMatch.opponent_maxpreps_rank}</span>
                  )}
                  {nextMatch.opponent_record && (
                    <span className="text-orange-100/80 font-normal"> ({nextMatch.opponent_record})</span>
                  )}
                </div>
                <div className="flex items-center justify-start gap-1 flex-wrap">
                  {nextMatch.location && (
                    <span className={`text-[10px] md:text-[12px] font-bold px-1 py-0.5 rounded uppercase ${
                      nextMatch.location === 'home' ? 'bg-black/25 text-emerald-300' :
                      nextMatch.location === 'away' ? 'bg-black/25 text-red-300' :
                                                      'bg-black/25 text-slate-200'
                    }`}>
                      {nextMatch.location === 'home' ? 'H' : nextMatch.location === 'away' ? 'A' : 'N'}
                    </span>
                  )}
                  {nextMatch.conference && (
                    <span className={`text-[10px] md:text-[12px] font-bold px-1 py-0.5 rounded uppercase ${
                      nextMatch.conference === 'conference' ? 'bg-black/25 text-blue-200' : 'bg-black/25 text-slate-200'
                    }`}>
                      {nextMatch.conference === 'conference' ? 'CON' : 'NC'}
                    </span>
                  )}
                  <span className={`text-xs truncate ${
                    nextMatchDayLabel === 'TODAY' ? 'font-black text-white' :
                    nextMatchDayLabel === 'TOMORROW' ? 'font-bold text-white' :
                    'text-orange-100/80'
                  }`}>
                    {nextMatchDayLabel === 'TODAY' ? '🏐 TODAY' : nextMatchDayLabel === 'TOMORROW' ? 'TOMORROW' : fmtDate(nextMatch.date)}
                    {nextMatch.match_time ? ` · ${fmtTime(nextMatch.match_time)}` : ''}
                  </span>
                </div>
                </div>
                </div>
              </div>
              {nextMatch.status === MATCH_STATUS.SCHEDULED ? (
                <button
                  onClick={(e) => { e.stopPropagation(); openEditMatch(nextMatch); }}
                  className="text-orange-100/70 hover:text-white px-1.5 py-1 rounded transition-colors text-base leading-none"
                  title="Edit match"
                >
                  ✎
                </button>
              ) : (
                <span className="text-lg text-orange-100/70">›</span>
              )}
            </div>
          ) : null}
        </div>

        <NetDivider />

        {/* ── Trial progress: matches used + what they've built so far ── */}
        {trialStats && (
          <div className="mx-4 mb-6 rounded-xl border border-orange-700/50 bg-orange-950/30 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-wider text-orange-300">Free Trial</p>
              <p className="text-xs text-slate-300 tabular-nums">
                <span className="font-black text-white">{trialStats.used}</span> of {trialStats.limit} matches used
              </p>
            </div>
            <div className="mt-2 h-2 rounded-full bg-slate-700 overflow-hidden">
              <div className="h-full bg-primary rounded-full" style={{ width: `${(trialStats.used / trialStats.limit) * 100}%` }} />
            </div>
            {trialStatsSentence(trialStats) && (
              <p className="mt-2 text-sm text-slate-300">
                So far you&apos;ve built <span className="font-semibold text-white">{trialStatsSentence(trialStats)}</span>.
              </p>
            )}
            <button onClick={() => navigate('/upgrade')} className="text-sm font-bold text-primary hover:text-orange-300 mt-1">
              Keep it all — see plans →
            </button>
          </div>
        )}

        {/* ── Recent matches ── */}
        <section className="relative">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-white uppercase tracking-wide flex items-center gap-1.5">
              Schedule
            </h2>
            <div className="flex items-center gap-2">
              {matchView !== 'schedule' && (
                <button
                  onClick={() => { const next = !recentNewestFirst; setRecentNewestFirst(next); setBoolStorage(STORAGE_KEYS.RECENT_NEWEST_FIRST, next); }}
                  className={`flex items-center justify-center w-7 h-7 rounded-lg bg-slate-800 transition-colors ${recentNewestFirst ? 'text-primary' : 'text-slate-400 hover:text-slate-200'}`}
                  title={recentNewestFirst ? 'Newest on top — tap for oldest on top' : 'Oldest on top — tap for newest on top'}
                  aria-label="Flip match order"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 4v16" /><path d="M3 8l4-4 4 4" />
                    <path d="M17 20V4" /><path d="M13 16l4 4 4-4" />
                  </svg>
                </button>
              )}
              <div className="flex bg-slate-800 rounded-lg p-0.5">
                <button
                  onClick={() => { setMatchView('closest'); setStorageItem(STORAGE_KEYS.MATCH_VIEW_DEFAULT, 'closest'); }}
                  className={`text-[10px] md:text-[12px] font-semibold px-2 py-1 rounded-md transition-colors ${matchView === 'closest' ? 'bg-slate-600 text-white' : 'text-slate-500 hover:text-slate-300'}`}
                >
                  Recent
                </button>
                <button
                  onClick={() => { setMatchView('schedule'); setStorageItem(STORAGE_KEYS.MATCH_VIEW_DEFAULT, 'schedule'); }}
                  className={`text-[10px] md:text-[12px] font-semibold px-2 py-1 rounded-md transition-colors ${matchView === 'schedule' ? 'bg-slate-600 text-white' : 'text-slate-500 hover:text-slate-300'}`}
                >
                  Calendar
                </button>
              </div>
              {displayMatches.length > 0 && (
                <button onClick={() => navigate(defaultSeasonId ? `/seasons/${defaultSeasonId}` : '/seasons')} className="text-xs text-primary hover:text-orange-300 transition-colors">
                  See all →
                </button>
              )}
            </div>
          </div>

          {recentMatches === undefined && (
            <div className="flex justify-center py-8"><Spinner /></div>
          )}

          {recentMatches !== undefined && displayMatches.length === 0 && (() => {
            const { hasTeam, hasSeason, hasPlayers, hasSchedule, firstTeamId, firstSeasonId, returningSeason, returningProgress: rp, currentTeamId, currentSeasonId } = setupState ?? {};
            const teamRoute   = firstTeamId   ? `/teams/${firstTeamId}`     : '/teams';
            const seasonRoute = firstSeasonId ? `/seasons/${firstSeasonId}` : teamRoute;
            const steps = returningSeason ? [
              { label: 'Add Remaining Roster', done: !!rp?.roster, action: () => navigate(`/teams/${currentTeamId}`),     hint: 'Add new players to your returning roster' },
              { label: 'Add Your Schedule',    done: !!rp?.schedule, action: () => navigate(`/seasons/${currentSeasonId}`), hint: 'Add opponents and match dates'            },
              { label: 'Start a Match',        done: !!rp?.match, action: () => navigate('/matches/new'),          hint: 'Record your first live stats'             },
            ] : [
              { label: 'Create Your Account', done: true,      action: () => {},                           hint: ''                                },
              { label: 'Create a Team',     done: !!hasTeam,     action: () => navigate('/teams'),           hint: 'School, club, or program name'   },
              { label: 'Create a Season',   done: !!hasSeason,   action: () => navigate(teamRoute),          hint: 'Year and season name'             },
              { label: 'Add a Roster',      done: !!hasPlayers,  action: () => navigate(teamRoute),          hint: 'Add players and jersey numbers'   },
              { label: 'Add Your Schedule', done: !!hasSchedule, action: () => navigate(seasonRoute),        hint: 'Add opponents and match dates'    },
              { label: 'Start a Match',     done: false,         action: () => navigate('/matches/new'),     hint: 'Record your first live stats'     },
            ];
            const nextIdx = steps.findIndex(s => !s.done);
            return (
                <div data-tip="dash-getting-started" className="bg-surface rounded-xl p-4 space-y-1">
                  <p className="text-xs font-black uppercase tracking-widest text-slate-500 mb-3">Getting started</p>

                  {/* Empty account: a returning coach may be on the wrong email (e.g. old trial vs paid). */}
                  {setupState && !hasTeam && !returningSeason && session?.user?.email && (
                    <div className="px-3 py-2.5 mb-3 rounded-xl bg-slate-800/60 border border-slate-700">
                      <p className="text-xs text-slate-400 leading-relaxed">
                        <span className="font-bold text-slate-300">Already use Vantage?</span> This account
                        (<span className="text-slate-300 break-all">{session.user.email}</span>) has no teams yet. If you
                        expected to see your data, you may be signed in with a different email.
                      </p>
                      <button
                        onClick={() => setConfirmLogout(true)}
                        className="mt-2 text-xs font-bold text-primary hover:underline"
                      >
                        Switch account
                      </button>
                    </div>
                  )}

                  {guideVisible && (
                    <div className="flex items-start gap-3 px-3 py-3 mb-3 rounded-xl bg-blue-900/30 border border-blue-700/40">
                      <span className="text-xl shrink-0">📖</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-white">New to Vantage?</p>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">Follow the steps below to get started!</p>
                      </div>
                      <button
                        onClick={() => { setBoolStorage(STORAGE_KEYS.HELP_GUIDE_SEEN, true); setGuideVisible(false); }}
                        className="text-slate-600 hover:text-slate-400 text-xl leading-none shrink-0 px-1"
                        aria-label="Dismiss"
                      >×</button>
                    </div>
                  )}

                  {steps.map((step, i) => {
                    const isNext = i === nextIdx;
                    const isPast = step.done;
                    return (
                      <button
                        key={step.label}
                        onClick={step.action}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors
                          ${isPast ? 'opacity-50' : isNext ? 'bg-primary/10 hover:bg-primary/20 active:scale-[0.98]' : 'hover:bg-slate-700/50 active:scale-[0.98]'}`}
                      >
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs font-black
                          ${isPast ? 'bg-emerald-600 text-white' : isNext ? 'bg-primary text-white' : 'bg-slate-700 text-slate-400'}`}>
                          {i + 1}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-bold ${isPast ? 'line-through text-slate-500' : isNext ? 'text-white' : 'text-slate-400'}`}>
                            {step.label}
                          </p>
                          {!isPast && <p className="text-xs text-slate-500">{step.hint}</p>}
                        </div>
                        {isPast ? (
                          <div className="w-5 h-5 rounded border-2 border-emerald-600 bg-emerald-600 flex items-center justify-center shrink-0">
                            <svg className="w-3 h-3 text-white" viewBox="0 0 12 12" fill="none">
                              <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          </div>
                        ) : (
                          <div className={`w-5 h-5 rounded border-2 shrink-0 ${isNext ? 'border-primary' : 'border-slate-600'}`} />
                        )}
                      </button>
                    );
                  })}
                </div>
            );
          })()}

          {recentMatches !== undefined && matchView === 'schedule' && displayMatches.length > 0 && (
            <ScheduleCalendar
              matches={displayMatches}
              navigate={navigate}
              scoreDetail={scoreDetail}
              onDeleteConfirm={m => setConfirmDelete(m)}
              openEditMatch={openEditMatch}
              playoffLabel={playoffLabel}
            />
          )}

          {recentMatches !== undefined && matchView !== 'schedule' && displayMatches.map((match, idx, list) => (
            <Fragment key={match.id}>
            {postseasonSide(list, idx) && <PostseasonDivider below={postseasonSide(list, idx) === 'below'} />}
            <SwipeableMatchCard
              key={match.id}
              onDeleteConfirm={() => setConfirmDelete(match)}
              animDelay={`${idx * 40}ms`}
            >
              {match.status === MATCH_STATUS.SCHEDULED ? (
                <div onClick={() => navigate(`/matches/${match.id}/preview`)} className="w-full bg-surface rounded-xl px-4 py-3 flex items-center justify-between border-l-4 border-transparent cursor-pointer hover:bg-slate-700 transition-colors">
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    {/* Logo spans both rows; details line sits right under the name */}
                    <TeamLogo src={match.opp_logo} className="h-9 w-9 sm:h-11 sm:w-12 !object-center shrink-0" keepSpace />
                    <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                      <span>
                        <span className="whitespace-nowrap">
                          <PlayoffSeed match={match} />
                          {match.opponent_name ?? 'vs. Unknown'}
                        </span>
                        {match.opponent_maxpreps_rank != null && (
                          <span className="text-slate-400 font-normal"> #{match.opponent_maxpreps_rank}</span>
                        )}
                        {match.opponent_record && (
                          <span className="text-slate-400 font-normal"> ({match.opponent_record})</span>
                        )}
                      </span>
                      {match.match_type === 'tourney' && match.tournament_name && (
                        <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-violet-900/50 text-violet-300 uppercase tracking-wide">{match.tournament_name}</span>
                      )}
                      {match.match_type === 'ihsa-playoffs' && (
                        <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-cyan-900/50 text-cyan-400 uppercase tracking-wide">{match.playoff_round || playoffLabel}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      {match.location && (
                        <span className={`text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          match.location === 'home'    ? 'bg-emerald-900/50 text-emerald-400' :
                          match.location === 'away'    ? 'bg-red-900/50 text-red-400' :
                                                         'bg-slate-700 text-slate-400'
                        }`}>
                          {match.location === 'home' ? 'H' : match.location === 'away' ? 'A' : 'N'}
                        </span>
                      )}
                      {match.conference && (
                        <span className={`text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          match.conference === 'conference' ? 'bg-blue-900/50 text-blue-400' : 'bg-slate-700 text-slate-400'
                        }`}>
                          {match.conference === 'conference' ? 'CON' : 'NC'}
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        {match.season ? `${match.season.name ?? match.season.year} · ` : ''}{fmtDate(match.date)}{match.match_time ? ` · ${fmtTime(match.match_time)}` : ''}
                      </span>
                    </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={(e) => { e.stopPropagation(); openEditMatch(match); }}
                      className="text-xs font-semibold px-2.5 py-1 rounded bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
                    >
                      Edit
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); navigate(`/matches/new?season=${match.season_id}&match=${match.id}`); }}
                      className="text-xs font-semibold px-2.5 py-1 rounded bg-amber-900/40 text-amber-400 hover:bg-amber-900/60 transition-colors"
                    >
                      ▶ Start
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setConfirmDelete(match); }}
                      className="p-1.5 text-slate-500 hover:text-red-400 transition-colors"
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
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => navigate(
                    match.status === MATCH_STATUS.COMPLETE
                      ? `/matches/${match.id}/summary`
                      : `/matches/${match.id}/live`
                  )}
                  className={`group w-full bg-surface p-4 text-left flex items-center justify-between hover:bg-slate-700 rounded-xl transition-colors border-l-4 cursor-pointer ${
                    match.status === MATCH_STATUS.COMPLETE
                      ? RESULT_EDGE[matchResult(match).label]
                      : match.status === MATCH_STATUS.IN_PROGRESS
                      ? 'border-primary'
                      : 'border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    {/* Logo spans both rows; details line sits right under the name */}
                    <TeamLogo src={match.opp_logo} className="h-9 w-9 sm:h-11 sm:w-12 !object-center shrink-0" keepSpace />
                    <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                      <span>
                        <span className="whitespace-nowrap">
                          <PlayoffSeed match={match} />
                          {match.opponent_name ?? 'vs. Unknown'}
                        </span>
                        {match.opponent_maxpreps_rank != null && (
                          <span className="text-slate-400 font-normal"> #{match.opponent_maxpreps_rank}</span>
                        )}
                        {match.opponent_record && (
                          <span className="text-slate-400 font-normal"> ({match.opponent_record})</span>
                        )}
                      </span>
                      {match.match_type === 'tourney' && match.tournament_name && (
                        <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-violet-900/50 text-violet-300 uppercase tracking-wide">{match.tournament_name}</span>
                      )}
                      {match.match_type === 'ihsa-playoffs' && (
                        <span className="text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded bg-cyan-900/50 text-cyan-400 uppercase tracking-wide">{match.playoff_round || playoffLabel}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      {match.location && (
                        <span className={`text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          match.location === 'home'    ? 'bg-emerald-900/50 text-emerald-400' :
                          match.location === 'away'    ? 'bg-red-900/50 text-red-400' :
                                                         'bg-slate-700 text-slate-400'
                        }`}>
                          {match.location === 'home' ? 'H' : match.location === 'away' ? 'A' : 'N'}
                        </span>
                      )}
                      {match.conference && (
                        <span className={`text-[10px] md:text-[12px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          match.conference === 'conference' ? 'bg-blue-900/50 text-blue-400' : 'bg-slate-700 text-slate-400'
                        }`}>
                          {match.conference === 'conference' ? 'CON' : 'NC'}
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        {match.season ? `${match.season.name ?? match.season.year} · ` : ''}{fmtDate(match.date)}{match.match_time ? ` · ${fmtTime(match.match_time)}` : ''}
                      </span>
                    </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={(e) => { e.stopPropagation(); setConfirmDelete(match); }}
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
                    <div className="text-right flex flex-col items-end gap-1">
                      <div className="flex items-center gap-1.5">
                        {/* Fixed-width W/L and (sets) columns so every card lines up. */}
                        {match.status === MATCH_STATUS.COMPLETE ? (() => {
                          const { label, badge } = matchResult(match);
                          return (
                            <>
                              <span className={`w-7 text-center text-sm font-black py-0.5 rounded ${badge}`}>
                                {label}
                              </span>
                              <span className="w-12 text-center text-sm font-semibold text-slate-400 tabular-nums">({match.our_sets_won ?? 0}-{match.opp_sets_won ?? 0})</span>
                            </>
                          );
                        })() : scoreDetail === 'scores' && match.sets?.length ? (
                          <><span className="w-7" /><span className="w-12" /></>
                        ) : null}
                        {scoreDetail === 'scores' && match.sets?.length
                          ? (
                            <>
                              <span className={`text-sm text-slate-500 ${match.status === MATCH_STATUS.COMPLETE ? '' : 'invisible'}`}>|</span>
                              {/* Same width on every card (room for the longest match); this match's
                                  sets are centered between the two | lines. */}
                              <span className="font-mono text-slate-300 inline-flex items-center justify-center text-sm"
                                style={{ width: `${maxSetCols * 3 + Math.max(0, maxSetCols - 1) * 0.75}rem` }}>
                                {match.sets.map((s, i) => (
                                  <Fragment key={i}>
                                  {i > 0 && <span className="w-3 text-center text-slate-500">·</span>}
                                  <span className="w-12 inline-flex justify-center">
                                    <span className="flex flex-col items-center">
                                      <span>{s.our_score ?? 0}-{s.opp_score ?? 0}</span>
                                      <span className={`w-3 h-px mt-0.5 rounded-full ${(s.our_score ?? 0) > (s.opp_score ?? 0) ? 'bg-emerald-500' : 'bg-red-500'}`} />
                                    </span>
                                  </span>
                                  </Fragment>
                                ))}
                              </span>
                              <span className={`text-sm text-slate-500 ${match.status === MATCH_STATUS.COMPLETE ? '' : 'invisible'}`}>|</span>
                            </>
                          )
                          : <SetPips ourSets={match.our_sets_won} oppSets={match.opp_sets_won} big={match.status === MATCH_STATUS.COMPLETE} />
                        }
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
                </div>
              )}
            </SwipeableMatchCard>
            </Fragment>
          ))}
        </section>

        <NetDivider />

        {/* ── Whiteboard ── */}
        <div className="flex gap-2 animate-slide-up-fade" style={{ animationDelay: '200ms' }}>
          <button
            onClick={() => setShowWhiteboard(true)}
            className="group flex-1 card-top-glow bg-surface hover:bg-slate-700 rounded-xl p-3 text-center flex items-center justify-center gap-2.5 active:scale-[0.97] transition-[transform,background-color] duration-75"
          >
            <span className="text-2xl inline-block transition-transform duration-75 group-active:-translate-y-1 group-active:scale-125">📋</span>
            <div className="min-w-0">
              <div className="font-bold text-base text-white leading-tight">Whiteboard</div>
              <div className="text-xs text-slate-400 truncate">Timeout draw & diagram</div>
            </div>
            <span className="text-lg text-slate-500">›</span>
          </button>
          <button
            onClick={() => navigate('/tools')}
            className="group flex-1 card-top-glow bg-surface hover:bg-slate-700 rounded-xl p-3 text-center flex items-center justify-center gap-2.5 active:scale-[0.97] transition-[transform,background-color] duration-75"
          >
            <span className="text-2xl inline-block transition-transform duration-75 group-active:-translate-y-1 group-active:scale-125">🛠️</span>
            <div className="min-w-0">
              <div className="font-bold text-base text-white leading-tight">Practice Tools</div>
              <div className="text-xs text-slate-400 truncate">Features for Practice!</div>
            </div>
            <span className="text-lg text-slate-500">›</span>
          </button>
        </div>

        {/* ── Awards reminder — after the season ends, until an award is added ── */}
        {showAwardsNudge && (
          <div className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 animate-slide-up-fade">
            <span className="text-2xl">🏅</span>
            <button onClick={() => navigate('/history')} className="min-w-0 flex-1 text-left">
              <div className="font-bold text-sm text-white leading-tight">Awards announced?</div>
              <div className="text-xs text-amber-100/80">Add All-Conference, All-State & stat leaders to History ›</div>
            </button>
            <button onClick={dismissAwardsNudge} aria-label="Hide awards reminder" className="text-slate-400 hover:text-white text-lg leading-none px-1">✕</button>
          </div>
        )}

        {/* ── Start New Season — only once the season is over (or has nothing left
             scheduled) so it can't be tapped by accident mid-season ── */}
        {showStartSeason && <div className="flex justify-center animate-slide-up-fade" style={{ animationDelay: '220ms' }}>
          <button
            onClick={handleStartNewSeason}
            className="group w-[calc(50%-0.25rem)] card-top-glow bg-primary/90 hover:bg-primary rounded-xl p-3 text-center flex items-center justify-center gap-2.5 active:scale-[0.97] transition-[transform,background-color] duration-75"
          >
            <span className="text-2xl inline-block transition-transform duration-75 group-active:-translate-y-1 group-active:scale-125">🏁</span>
            <div className="min-w-0">
              <div className="font-bold text-base text-white leading-tight">Start New Season</div>
              <div className="text-xs text-orange-100/80 truncate">Close out & begin next</div>
            </div>
            <span className="text-lg text-orange-100/70">›</span>
          </button>
        </div>}

        <div
          className="text-[11px] font-semibold tracking-[0.18em] text-slate-600 text-center pt-2 pb-1"
          style={{ fontFamily: "'Orbitron', sans-serif" }}
        >
          {todayDisplay}
        </div>

        {session && (
          <div className="px-4">
            <Button
              data-tip="dash-sync"
              className="w-full fab-glow"
              disabled={cloudSaving}
              onClick={handleSaveToCloud}
            >
              {cloudSaving ? (SYNC_STEP_LABELS[syncStep] ?? 'Syncing…') : 'Sync Now'}
            </Button>
            <p className="text-[11px] text-slate-500 text-center mt-5">
              {cloudSaveLine(cloudSave, lastSyncedAt, fmtRelativeTime)}
            </p>
            <TeamEndLine teamId={defaultTeamId} />
          </div>
        )}

        <div className="border-t border-slate-800 mx-4 mb-6 pt-6">
          <button
            onClick={() => setConfirmLogout(true)}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 active:scale-95 border border-red-500/30 hover:border-red-500/50 text-red-400 hover:text-red-300 font-semibold text-sm transition-all duration-150"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            Sign Out
          </button>
        </div>

        {PASSES_ENABLED && <PassReminderCard />}
        {renewalDays != null && (
          <div className="mx-4 mb-6 rounded-xl border border-amber-700/50 bg-amber-900/20 px-4 py-3 text-center">
            <p className="text-sm text-amber-300">
              Your plan expires in <span className="font-black">{renewalDays} day{renewalDays === 1 ? '' : 's'}</span>
              {' '}({packageEndLabel(expiresAt)}).
              {' '}After that, you won&apos;t be able to add or start matches.
            </p>
            <button onClick={() => navigate('/upgrade')} className="text-sm font-bold text-primary hover:text-orange-300 mt-1">
              {PASSES_ENABLED ? 'See Season Passes →' : 'See plans →'}
            </button>
          </div>
        )}
      </div>

      {showNewSeason && (
        <Suspense fallback={null}><StartSeasonWizard
          onClose={() => setShowNewSeason(false)}
          onDone={() => { setShowNewSeason(false); bumpTeamSwitch((n) => n + 1); }}
        /></Suspense>
      )}

      {showKickoffPopup && (
        <SeasonKickoffModal onClose={() => setShowKickoffPopup(false)} />
      )}

      {confirmLogout && (
        <ConfirmDialog
          title="Sign Out"
          message="Are you sure you want to sign out?"
          confirmLabel="Sign Out"
          danger
          onConfirm={async () => {
            try {
              const { error } = await supabase.auth.signOut({ scope: 'local' });
              if (error) showToast('Sign out failed. Try again.', 'error');
            } catch {
              showToast('Sign out failed. Try again.', 'error');
            }
            setConfirmLogout(false);
          }}
          onCancel={() => setConfirmLogout(false)}
        />
      )}

      {showWhiteboard && (
        <CourtWhiteboard onClose={() => setShowWhiteboard(false)} />
      )}

      {/* ── Rank-edit popup ── */}
      {rankModalOpen && (
        <RankEditModal
          seasonRecord={seasonRecord}
          defaultTeamId={defaultTeamId}
          onClose={() => setRankModalOpen(false)}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Delete Match?"
          message={`Delete match vs. ${confirmDelete.opponent_name ?? 'Unknown'}? This will permanently remove all sets, contacts, and stats for this match.`}
          confirmLabel="Delete"
          danger
          onConfirm={async () => {
            await deleteMatch(confirmDelete.id);
            setConfirmDelete(null);
          }}
          onCancel={() => setConfirmDelete(null)}
        />
      )}

      {editingMatch && (
        <Suspense fallback={null}><EditScheduledMatchModal
          match={editingMatch}
          onClose={() => setEditingMatch(null)}
          onDeleteRequested={(m) => { setEditingMatch(null); setConfirmDelete(m); }}
        /></Suspense>
      )}
    </div>
  );
}
