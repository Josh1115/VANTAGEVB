import { useState, useEffect, useRef } from 'react';
import { PlayoffSeed } from '../components/ui/PlayoffSeed';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import OpponentSuggestions, { OPPONENT_LIST_ID } from '../components/shared/OpponentSuggestions';
import { MATCH_STATUS } from '../constants';
import { fmtDate, fmtHitting, fmtPct } from '../stats/formatters';
import { computeMatchStats, computeTeamStats, computePlayerStats } from '../stats/engine';
import { exportMaxPrepsCSV, maxPrepsFilename } from '../stats/export';
import { STORAGE_KEYS, getPlayoffLabel } from '../utils/storage';
import { getMaxPrepsTeamId, maxPrepsProblems } from '../utils/maxPreps';
import { matchDateISO } from '../utils/matchDate';
import { deleteMatch, deleteSeason } from '../stats/queries';
import { DeleteSeasonDialog } from '../components/shared/DeleteSeasonDialog';
import { clearMatchTombstone } from '../stats/merge';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { SwipeableMatchCard } from '../components/ui/SwipeableMatchCard';
import { PostSeasonModal } from '../components/shared/PostSeasonModal';
import { applyInferredSeasonFinish, snapshotSeasonRoster, allTimeRank } from '../utils/seasonUtils';
import { useOurSeed } from '../hooks/useOurSeed';
import { ScheduleImportModal } from '../components/match/ScheduleImportModal';
import { usePlan } from '../hooks/usePlan';
import { MATCHES_LOCKED_MESSAGE } from '../utils/planLimits';
import { consumeMatchSlotStrict } from '../utils/supabase';
import { readTrialCreated, noteTrialMatchCreated, raiseTrialCreatedFloor } from '../utils/trialMatchCount';
import { ShotChartPanel } from '../components/stats/AttackShotChart';
import { ServeReticlePlot } from '../components/stats/ServeReticlePlot';
import { useUiStore, selectShowToast, selectShowUpgradeNudge } from '../store/uiStore';


export function SeasonDetailPage() {
  const { seasonId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const id = Number(seasonId);
  const playoffLabel = getPlayoffLabel();
  const { isMaster, plan, matchLimit, matchesLocked } = usePlan();
  const [confirmEndedGame, setConfirmEndedGame] = useState(false);
  const showToast = useUiStore(selectShowToast);
  const oppInputRef = useRef(null);
  const showUpgradeNudge = useUiStore(selectShowUpgradeNudge);

  const data = useLiveQuery(async () => {
    const season = await db.seasons.get(id);
    if (!season) return null;
    const team = await db.teams.get(season.team_id);
    const rawMatches = (await db.matches.where('season_id').equals(id).toArray())
      .sort((a, b) => new Date(b.date) - new Date(a.date));

    // Join opponent names
    const oppIds = [...new Set(rawMatches.map((m) => m.opponent_id).filter(Boolean))];
    const opps = oppIds.length ? await db.opponents.bulkGet(oppIds) : [];
    const oppMap = Object.fromEntries(opps.filter(Boolean).map((o) => [o.id, o.name]));

    // Set scores for finished/live matches (shown on the match bars, like the dashboard)
    const playedIds = rawMatches.filter((m) => m.status !== MATCH_STATUS.SCHEDULED).map((m) => m.id);
    const allSets = playedIds.length ? await db.sets.where('match_id').anyOf(playedIds).sortBy('set_number') : [];
    const setsById = {};
    for (const st of allSets) (setsById[st.match_id] ??= []).push(st);

    const matches = rawMatches.map((m) => ({
      ...m,
      opponent_name: m.opponent_name ?? oppMap[m.opponent_id] ?? 'Opponent',
      sets: setsById[m.id] ?? [],
    }));

    const players = await db.players.where('team_id').equals(season.team_id).toArray();
    const playerNames   = Object.fromEntries(players.map((p) => [p.id, p.name]));
    const playerJerseys = Object.fromEntries(players.map((p) => [p.id, p.jersey_number ?? '']));

    return { season, team, matches, playerNames, playerJerseys };
  }, [id]);


  const historyEntry = useLiveQuery(
    () => data?.season
      ? db.season_history
          .where({ team_id: data.season.team_id, year: String(data.season.year) })
          .first()
      : undefined,
    [data?.season?.team_id, data?.season?.year]
  );

  const seasonStats = useLiveQuery(async () => {
    const season = await db.seasons.get(id);
    if (!season) return null;
    const completedMatches = await db.matches.where('season_id').equals(id)
      .filter((m) => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
      .toArray();
    if (!completedMatches.length) return null;
    const matchIds = completedMatches.map((m) => m.id);
    const [contacts, players] = await Promise.all([
      db.contacts.where('match_id').anyOf(matchIds).toArray(),
      db.players.where('team_id').equals(season.team_id).toArray(),
    ]);
    const nameMap = Object.fromEntries(players.map((p) => [p.id, p.name ?? `#${p.jersey_number}`]));
    const ts = computeTeamStats(contacts);
    const ps = computePlayerStats(contacts);
    function findLeader(getValue) {
      let best = null;
      for (const [pid, stat] of Object.entries(ps)) {
        const val = getValue(stat);
        if (val > 0 && (!best || val > best.val))
          best = { name: nameMap[pid] ?? '—', val, id: Number(pid) };
      }
      return best;
    }
    const shotNames = Object.fromEntries(players.map((p) =>
      [p.id, `${p.jersey_number ? `#${p.jersey_number} ` : ''}${p.name?.split(' ').pop() ?? ''}`.trim()]));
    return {
      team: ts,
      teamId: season.team_id,
      contacts,
      shotNames,
      // Only APR carries a minimum-attempts qualifier — it's a rate stat, so a
      // tiny sample can be misleadingly high/low. The counting stats below
      // (kills, aces, blocks, digs, assists, reception count) have no minimum:
      // whoever has the most, leads, from match one.
      leaders: {
        kills:   findLeader(s => s.k   ?? 0),
        aces:    findLeader(s => s.ace  ?? 0),
        blocks:  findLeader(s => (s.bs ?? 0) + (s.ba ?? 0)),
        digs:    findLeader(s => s.dig  ?? 0),
        assists: findLeader(s => s.ast ?? 0),
        rec:     findLeader(s => s.pa   ?? 0),
        apr:     findLeader(s => (s.pa  ?? 0) >= 10 ? (s.apr  ?? 0) : 0),
      },
    };
  }, [id]);

  // "#N All Time" tags: where this season's leaders and team totals sit on the
  // Records page's own Season / Team Season top-10 lists (same as the dashboard).
  const [allTimeRanks, setAllTimeRanks] = useState(null);
  useEffect(() => {
    if (!seasonStats?.teamId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const season = await db.seasons.get(id);
        const { computeLeaderboards } = await import('./RecordsPage');
        const [playerBoards, teamBoards] = await Promise.all([
          computeLeaderboards('season', seasonStats.teamId),
          computeLeaderboards('team_season', seasonStats.teamId),
        ]);
        const thisYear = (r) => String(r.year) === String(season?.year);
        const playerRank = (statKey, leader) =>
          leader?.id ? allTimeRank(playerBoards[statKey], r => thisYear(r) && r.player_id === leader.id) : null;
        const L = seasonStats.leaders;
        if (cancelled) return;
        setAllTimeRanks({
          players: {
            kills: playerRank('k', L.kills), aces: playerRank('ace', L.aces), blocks: playerRank('blk', L.blocks),
            digs: playerRank('dig', L.digs), assists: playerRank('ast', L.assists),
          },
          team: Object.fromEntries(
            ['k', 'ace', 'blk', 'dig', 'ast', 'hit_pct', 'si_pct', 'ace_pct'].map(k => [k, allTimeRank(teamBoards[k], thisYear)])
          ),
        });
      } catch {
        if (!cancelled) setAllTimeRanks(null); // no tags is better than a broken page
      }
    })();
    return () => { cancelled = true; };
  }, [seasonStats, id]);
  const allTimeLabel = (rank) => rank != null && (
    <span className="text-[8px] font-bold leading-tight text-amber-400 text-center">#{rank} All Time</span>
  );

  // Schedule-game modal state (must be before early return)
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [maxPrepsWarn, setMaxPrepsWarn] = useState(null); // { message, download }
  const [confirmEndSeason, setConfirmEndSeason] = useState(false);
  const [confirmDeleteSeason, setConfirmDeleteSeason] = useState(false);
  const [showPostSeason,   setShowPostSeason]   = useState(false);

  const [showImport, setShowImport] = useState(false);
  const [schedOpen,      setSchedOpen]      = useState(false);

  // Dashboard "Schedule Match" button lands here with ?schedule=1 — open the add-game form
  // once, then drop the param so Back/refresh doesn't reopen it.
  useEffect(() => {
    if (searchParams.get('schedule') !== '1') return;
    setSchedOpen(true);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);
  const [editMatchId,    setEditMatchId]    = useState(null);
  const [schedOpp,       setSchedOpp]       = useState('');
  const [schedOppAbbr,   setSchedOppAbbr]   = useState('');
  const [schedDate,      setSchedDate]      = useState(() => new Date().toISOString().slice(0, 10));
  const [schedLoc,       setSchedLoc]       = useState('home');
  const [schedConf,      setSchedConf]      = useState('non-con');
  const [schedMatchType,    setSchedMatchType]    = useState('reg-season');
  const [schedTourneyName,  setSchedTourneyName]  = useState('');
  const [schedTourneyRound, setSchedTourneyRound] = useState('pool');
  const [schedPlayoffRound, setSchedPlayoffRound] = useState('');
  const [schedOppRecord,    setSchedOppRecord]    = useState('');
  const [schedOppRank,      setSchedOppRank]      = useState('');
  const [schedOppSeed,      setSchedOppSeed]      = useState('');
  const ourSeed = useOurSeed(id);
  const [schedTime,         setSchedTime]         = useState('');
  const [schedSaving,    setSchedSaving]    = useState(false);
  const [schedError,     setSchedError]     = useState('');

  if (data === undefined) return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (data === null) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-2xl">🏐</p>
      <p className="text-base font-bold text-white">Season not found</p>
      <p className="text-sm text-slate-400">This season may have been deleted.</p>
      <button
        onClick={() => navigate('/seasons')}
        className="mt-2 text-sm text-primary font-semibold hover:underline"
      >
        Back to seasons
      </button>
    </div>
  );
  const { season, team, matches, playerNames, playerJerseys } = data;

  const classification = season.classification ?? null;
  const classRank      = historyEntry?.class_rank   ?? null;
  const stateRank      = historyEntry?.state_rank    ?? null;
  const nationalRank   = historyEntry?.national_rank ?? null;

  async function handleMaxPreps(e, matchId) {
    e.stopPropagation();
    const uuid = getMaxPrepsTeamId(data.team);
    const stats = await computeMatchStats(matchId);
    const match = matches.find((m) => m.id === matchId);
    const download = () => exportMaxPrepsCSV(stats.players, playerNames, playerJerseys, stats.setsPlayed, uuid, maxPrepsFilename(match));
    const problems = maxPrepsProblems(uuid, Object.keys(stats.players), playerNames, playerJerseys);
    if (problems.length) { setMaxPrepsWarn({ message: `${problems.join(' ')} MaxPreps may reject this file.`, download }); return; }
    download();
  }

  // Save & Add Another: keep date/time/location/match type/tournament so a
  // whole tourney or week can be entered back to back; clear the opponent.
  function keepForNextGame() {
    setSchedOpp('');
    setSchedOppAbbr('');
    setSchedOppRecord('');
    setSchedOppRank('');
    setSchedOppSeed('');
    setSchedError('');
    setTimeout(() => oppInputRef.current?.focus(), 0);
  }

  function resetSchedForm() {
    ourSeed.reset();
    setEditMatchId(null);
    setSchedOpp('');
    setSchedOppAbbr('');
    setSchedDate(new Date().toISOString().slice(0, 10));
    setSchedLoc('home');
    setSchedConf('non-con');
    setSchedMatchType('reg-season');
    setSchedTourneyName('');
    setSchedTourneyRound('pool');
    setSchedPlayoffRound('');
    setSchedOppRecord('');
    setSchedOppRank('');
    setSchedOppSeed('');
    setSchedTime('');
    setSchedOpen(false);
  }

  function openEditMatch(match) {
    setEditMatchId(match.id);
    setSchedOpp(match.opponent_name ?? '');
    setSchedOppAbbr(match.opponent_abbr ?? '');
    setSchedDate(match.date ? match.date.slice(0, 10) : new Date().toISOString().slice(0, 10));
    setSchedLoc(match.location ?? 'home');
    setSchedConf(match.conference ?? 'non-con');
    setSchedMatchType(match.match_type ?? 'reg-season');
    setSchedTourneyName(match.tournament_name ?? '');
    setSchedTourneyRound(match.tournament_round ?? 'pool');
    setSchedPlayoffRound(match.playoff_round ?? '');
    setSchedOppRecord(match.opponent_record ?? '');
    setSchedOppRank(match.opponent_maxpreps_rank != null ? String(match.opponent_maxpreps_rank) : '');
    setSchedOppSeed(match.opponent_playoff_seed != null ? String(match.opponent_playoff_seed) : '');
    setSchedTime(match.match_time ?? '');
    setSchedOpen(true);
  }

  async function handleScheduleGame(endedConfirmed = false, addAnother = false) {
    if (!schedOpp.trim()) return;
    if (!editMatchId) {
      if (matchesLocked) { setSchedError(MATCHES_LOCKED_MESSAGE); return; }
      if (season?.status === 'ended' && !endedConfirmed) { setConfirmEndedGame({ addAnother }); return; }
    }
    setSchedSaving(true);
    try {
      let oppRecord = await db.opponents.where('name').equals(schedOpp.trim()).first();
      if (!oppRecord) {
        const oppId = await db.opponents.add({ name: schedOpp.trim() });
        oppRecord = { id: oppId, name: schedOpp.trim() };
      }
      const fields = {
        opponent_id:   oppRecord.id,
        opponent_name: oppRecord.name,
        opponent_abbr:          schedOppAbbr.trim().toUpperCase() || null,
        opponent_record:        schedOppRecord.trim() || null,
        opponent_maxpreps_rank: schedOppRank !== '' ? parseInt(schedOppRank, 10) : null,
        date:          matchDateISO(schedDate),
        match_time:    schedTime || null,
        location:      schedLoc,
        conference:    schedConf,
        match_type:       schedMatchType,
        tournament_name:  schedMatchType === 'tourney' ? schedTourneyName.trim() || null : null,
        tournament_round: schedMatchType === 'tourney' ? schedTourneyRound : null,
        playoff_round:         schedMatchType === 'ihsa-playoffs' ? schedPlayoffRound.trim() || null : null,
        opponent_playoff_seed: schedMatchType === 'ihsa-playoffs' && schedOppSeed !== '' ? parseInt(schedOppSeed, 10) : null,
      };
      if (editMatchId) {
        const existing = await db.matches.get(editMatchId);
        await db.matches.update(editMatchId, {
          ...fields,
          pv_token: existing?.pv_token ?? crypto.randomUUID(),
        });
      } else {
        // Trial slot is confirmed with the server when there's a connection.
        // Offline, we fall through to the local count check below (which caps a
        // trial at matchLimit total) so a coach can still schedule their whole
        // slate ahead of time — every scheduled match counts toward the trial.
        let trialServerConfirmed = false;
        if (!isMaster && plan === 'trial') {
          try {
            const slot = await consumeMatchSlotStrict();
            trialServerConfirmed = true;
            if (slot) {
              raiseTrialCreatedFloor(slot.used);
              if (slot.used === 4 || slot.used >= slot.limit) showUpgradeNudge(slot.used, slot.limit);
              else showToast(`Trial match ${slot.used} of ${slot.limit} used`, 'info');
            }
          } catch (slotErr) {
            if (!slotErr.offline) throw slotErr;
          }
        }
        const trialFloor = plan === 'trial' ? readTrialCreated() : 0;
        await db.transaction('rw', [db.matches, db.seasons], async () => {
          const [liveCount, season, totalCount] = await Promise.all([
            db.matches.where('season_id').equals(id).count(),
            db.seasons.get(id),
            plan === 'trial' ? db.matches.count() : Promise.resolve(0),
          ]);
          const perSeasonPeak = Math.max(liveCount, season?.peak_match_count ?? 0);
          const effective = plan === 'trial'
            ? Math.max(totalCount, trialFloor)
            : perSeasonPeak;
          if (!isMaster && effective >= matchLimit) {
            const e = new Error('limit');
            e.code = 'MATCH_LIMIT';
            throw e;
          }
          await db.matches.add({ season_id: id, status: MATCH_STATUS.SCHEDULED, pv_token: crypto.randomUUID(), ...fields });
          await db.seasons.update(id, { peak_match_count: perSeasonPeak + 1 });
        });
        // Offline trial schedule the server didn't count — bump the local tally
        // so a later delete can't win the slot back.
        if (plan === 'trial' && !trialServerConfirmed) noteTrialMatchCreated();
        // Undo any "deleted" marker for this same game so the next sync keeps it.
        await clearMatchTombstone({ season_id: id, opponent_name: fields.opponent_name, date: fields.date });
      }
      if (schedMatchType === 'ihsa-playoffs') await ourSeed.save();
      if (addAnother && !editMatchId) {
        keepForNextGame();
        showToast(`${fields.opponent_name} saved — add the next game`, 'success');
      } else {
        resetSchedForm();
      }
    } catch (e) {
      if (e.code === 'MATCH_LIMIT') {
        setSchedError(e.message === 'limit' ? 'Match limit reached for this season. Upgrade your plan to add more.' : e.message);
      } else {
        throw e;
      }
    } finally {
      setSchedSaving(false);
    }
  }

  const completedNonExhib = matches.filter(
    (m) => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition'
  );
  const wins   = completedNonExhib.filter((m) => (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0)).length;
  const losses = completedNonExhib.filter((m) => (m.our_sets_won ?? 0) < (m.opp_sets_won ?? 0)).length;

  function splitRecord(arr) {
    const w = arr.filter((m) => (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0)).length;
    const l = arr.filter((m) => (m.our_sets_won ?? 0) < (m.opp_sets_won ?? 0)).length;
    return { w, l, any: w + l > 0 };
  }
  const homeRec    = splitRecord(completedNonExhib.filter((m) => m.location === 'home'));
  const awayRec    = splitRecord(completedNonExhib.filter((m) => m.location === 'away'));
  const neutRec    = splitRecord(completedNonExhib.filter((m) => m.location === 'neutral'));
  const confRec    = splitRecord(completedNonExhib.filter((m) => m.conference === 'conference'));
  const tourneyRec = splitRecord(completedNonExhib.filter((m) => m.match_type === 'tourney'));
  const last5      = completedNonExhib.slice(0, 5);

  return (
    <div>
      <PageHeader title={season.name ?? String(season.year)} backTo="/seasons" />

      <div className="p-4 md:p-6 space-y-4">
        {/* Season info card — same layout as the dashboard's season box, without its animations */}
        {(() => {
          const setsW = completedNonExhib.reduce((a, m) => a + (m.our_sets_won ?? 0), 0);
          const setsL = completedNonExhib.reduce((a, m) => a + (m.opp_sets_won ?? 0), 0);
          const winPct = completedNonExhib.length ? wins / completedNonExhib.length : null;
          const last5W = last5.filter((m) => (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0)).length;
          const ranks = [
            { label: classification ? `CLASS ${classification}` : 'CLASS', cur: classRank },
            { label: team.state ?? 'STATE', cur: stateRank },
            { label: 'NATIONAL', cur: nationalRank },
          ].filter((r) => r.cur != null && r.cur !== '');
          const doneCount = matches.filter((m) => m.status === MATCH_STATUS.COMPLETE).length;
          const rec = (r, label) => (
            <span className="text-white font-semibold">
              {r.w}–{r.l} <span className="text-orange-500">{label}</span>
            </span>
          );
          const dot = <span className="text-blue-400 font-black">·</span>;
          return (
            <div className="bg-surface rounded-xl overflow-hidden">
              {/* Header: team · season, then rankings */}
              <div className="px-4 py-2 border-b border-slate-700/60 text-center">
                <div className="flex items-center justify-center gap-2 flex-wrap">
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
              </div>

              {/* W / L numbers */}
              <div className="grid grid-cols-2 divide-x divide-slate-700/60">
                <div className="py-5 text-center">
                  <div className="text-[72px] font-black text-emerald-400 tabular-nums leading-none tracking-[0.15em]" style={{ fontFamily: "'Orbitron', sans-serif" }}>{wins}</div>
                  <div className="text-[15px] font-black tracking-[0.2em] text-emerald-700 mt-2">WINS</div>
                </div>
                <div className="py-5 text-center">
                  <div className="text-[72px] font-black text-red-400 tabular-nums leading-none tracking-[0.15em]" style={{ fontFamily: "'Orbitron', sans-serif" }}>{losses}</div>
                  <div className="text-[15px] font-black tracking-[0.2em] text-red-800 mt-2">LOSSES</div>
                </div>
              </div>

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
                {dot}{rec({ w: last5W, l: last5.length - last5W }, `LAST ${last5.length || 5}`)}
              </div>

              {/* Season progress (static) */}
              {season.status !== 'ended' && matches.length > 0 && (
                <div className="px-4 pt-2 pb-3 border-t border-slate-700/60">
                  <div className="flex justify-between text-[10px] font-bold tracking-[0.15em] text-white mb-1.5">
                    <span>SEASON PROGRESS · {Math.round((doneCount / matches.length) * 100)}%</span>
                    <span>{doneCount} / {matches.length}</span>
                  </div>
                  <div className="h-1.5 bg-slate-700 rounded-full overflow-hidden">
                    <div className="h-full bg-primary rounded-full" style={{ width: `${(doneCount / matches.length) * 100}%` }} />
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Season Leaders + Team stat boxes */}
        {seasonStats && (() => {
          const STATS = [
            { label: 'K',   leaderKey: 'kills',   ttKey: 'k',   navKey: 'k'   },
            { label: 'ACE', leaderKey: 'aces',    ttKey: 'ace', navKey: 'ace' },
            { label: 'BLK', leaderKey: 'blocks',  ttKey: 'blk', navKey: 'blk', fmt: v => Number(v) % 1 === 0 ? String(Math.round(v)) : Number(v).toFixed(1) },
            { label: 'DIG', leaderKey: 'digs',    ttKey: 'dig', navKey: 'dig' },
            { label: 'AST', leaderKey: 'assists', ttKey: 'ast', navKey: 'ast' },
            { label: 'REC', leaderKey: 'rec',     ttKey: 'pa',  navKey: 'pa'  },
            { label: 'APR', leaderKey: 'apr',     ttKey: 'apr', navKey: 'apr', fmt: v => Number(v).toFixed(2), noAvg: true },
          ];
          const mc = completedNonExhib.length;
          return (
            <div className="space-y-2">
              {/* Percentage boxes */}
              {(seasonStats.team.hit_pct != null || seasonStats.team.si_pct != null || seasonStats.team.ace_pct != null) && (
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: 'SRV%', val: fmtPct(seasonStats.team.si_pct),      stat: 'si_pct'  },
                    { label: 'ACE%', val: fmtPct(seasonStats.team.ace_pct),     stat: 'ace_pct' },
                    { label: 'HIT%', val: fmtHitting(seasonStats.team.hit_pct), stat: 'hit_pct' },
                  ].map(({ label, val, stat }) => (
                    <button
                      key={label}
                      onClick={() => navigate(`/seasons/${id}/team?stat=${stat}`)}
                      className="bg-surface rounded-xl p-3 text-center active:scale-95 transition-transform"
                    >
                      <div className="text-xs font-black uppercase tracking-wider text-white">{label}</div>
                      <div className="text-2xl font-black text-primary tabular-nums mt-0.5">{val}</div>
                      {allTimeRanks?.team?.[stat] != null && (
                        <div className="leading-none mt-0.5">{allTimeLabel(allTimeRanks.team[stat])}</div>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {/* Season Leaders */}
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white px-0.5">Season Leaders</p>
              <div className="grid grid-cols-7 gap-2">
                {STATS.map(({ label, leaderKey, navKey, fmt }) => {
                  const leader = seasonStats.leaders[leaderKey];
                  return (
                    <button
                      key={leaderKey}
                      onClick={() => leader?.id && navigate(`/teams/${seasonStats.teamId}/players/${leader.id}?season=${id}&stat=${navKey}`)}
                      disabled={!leader?.id}
                      className="bg-surface rounded-xl p-2 text-center flex flex-col items-center gap-1 active:scale-95 transition-transform disabled:active:scale-100"
                    >
                      <span className="text-[10px] font-black uppercase tracking-wider text-white">{label}</span>
                      {leader ? (
                        <>
                          <span className="text-xl font-black text-primary tabular-nums leading-none">{fmt ? fmt(leader.val) : leader.val}</span>
                          <span className="text-[10px] font-semibold text-slate-300 leading-tight text-center break-words w-full">{leader.name}</span>
                          {allTimeLabel(allTimeRanks?.players?.[leaderKey])}
                        </>
                      ) : (
                        <span className="text-xl font-black text-slate-600 leading-none">—</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Team Totals */}
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white px-0.5">Team Totals</p>
              <div className="grid grid-cols-7 gap-2">
                {STATS.map(({ label, ttKey, fmt, noAvg }) => {
                  const val = seasonStats.team[ttKey];
                  const perMatch = !noAvg && val != null && mc > 0 ? val / mc : null;
                  const fmtPM = perMatch != null
                    ? (perMatch % 1 === 0 ? String(Math.round(perMatch)) : perMatch.toFixed(1))
                    : null;
                  return (
                    <button
                      key={ttKey}
                      onClick={() => navigate(`/seasons/${id}/team?stat=${ttKey}`)}
                      className="bg-surface rounded-xl p-2 text-center flex flex-col items-center gap-1 active:scale-95 transition-transform"
                    >
                      <span className="text-[10px] font-black uppercase tracking-wider text-white">{label}</span>
                      <span className="text-xl font-black text-primary tabular-nums leading-none">
                        {val != null ? (fmt ? fmt(val) : val) : '—'}
                      </span>
                      {fmtPM != null && (
                        <span className="text-[9px] font-semibold text-white leading-none tabular-nums">
                          {fmtPM}<span className="text-white">/M</span>
                        </span>
                      )}
                      {allTimeLabel(allTimeRanks?.team?.[ttKey])}
                    </button>
                  );
                })}
              </div>

              {/* Season shot chart + serve placement (whole team, player pills) */}
              {seasonStats.contacts.some((c) => c.action === 'attack' && c.from_x != null) && (
                <div data-tip="season-shot-chart" className="bg-slate-900/60 border border-slate-700/60 rounded-xl p-3">
                  <p className="text-xs font-black uppercase tracking-wider text-white text-center mb-2">Shot Chart</p>
                  <ShotChartPanel contacts={seasonStats.contacts} playerNames={seasonStats.shotNames} />
                </div>
              )}
              <ServeReticlePlot contacts={seasonStats.contacts} serveType="all" playerNames={seasonStats.shotNames} />

            </div>
          );
        })()}

        {/* Tournament Summary — only shown when there are tourney matches */}
        {(() => {
          const tourney = matches.filter(m => m.match_type === 'tourney');
          if (!tourney.length) return null;
          const grouped = {};
          for (const m of tourney) {
            const key = m.tournament_name?.trim() || 'Unnamed Tournament';
            if (!grouped[key]) grouped[key] = [];
            grouped[key].push(m);
          }
          const groups = Object.entries(grouped).sort((a, b) => {
            const aDate = a[1][0]?.date ?? '';
            const bDate = b[1][0]?.date ?? '';
            return aDate.localeCompare(bDate);
          });
          return (
            <section>
              <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-wide mb-2">
                Tournaments ({groups.length})
              </h2>
              <div className="space-y-3">
                {groups.map(([name, tMatches]) => {
                  const completed = tMatches.filter(m => m.status === MATCH_STATUS.COMPLETE);
                  const wins   = completed.filter(m => (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0)).length;
                  const losses = completed.filter(m => (m.our_sets_won ?? 0) < (m.opp_sets_won ?? 0)).length;
                  return (
                    <div key={name} className="bg-surface rounded-xl px-4 py-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-semibold text-white text-sm">{name}</span>
                        {completed.length > 0 && (
                          <span className="text-sm font-mono font-bold">{wins}–{losses}</span>
                        )}
                      </div>
                      <div className="space-y-1">
                        {tMatches.map(m => {
                          const won  = (m.our_sets_won ?? 0) > (m.opp_sets_won ?? 0);
                          const lost = (m.our_sets_won ?? 0) < (m.opp_sets_won ?? 0);
                          return (
                            <button
                              key={m.id}
                              onClick={() => m.status === MATCH_STATUS.COMPLETE
                                ? navigate(`/matches/${m.id}/summary`)
                                : m.status === MATCH_STATUS.IN_PROGRESS
                                ? navigate(`/matches/${m.id}/live`)
                                : null
                              }
                              disabled={m.status === MATCH_STATUS.SCHEDULED}
                              className="w-full flex items-center justify-between text-sm px-2 py-1.5 rounded-lg bg-slate-800/50 hover:bg-slate-700/50 transition-colors disabled:cursor-default disabled:hover:bg-slate-800/50"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {m.status === MATCH_STATUS.COMPLETE && (
                                  <span className={`text-[10px] font-black px-1.5 py-0.5 rounded shrink-0 ${won ? 'bg-emerald-900/60 text-emerald-400' : lost ? 'bg-red-900/60 text-red-400' : 'bg-slate-700 text-slate-400'}`}>
                                    {won ? 'W' : 'L'}
                                  </span>
                                )}
                                <span className="text-slate-200 truncate">{m.opponent_name}</span>
                                {m.tournament_round && (
                                  <span className="text-[10px] text-slate-500 capitalize shrink-0">{m.tournament_round}</span>
                                )}
                              </div>
                              <div className="shrink-0 ml-2">
                                {m.status === MATCH_STATUS.COMPLETE && (
                                  <span className="text-xs font-mono text-slate-400">{m.our_sets_won ?? 0}–{m.opp_sets_won ?? 0}</span>
                                )}
                                {m.status === MATCH_STATUS.SCHEDULED && (
                                  <span className="text-[10px] font-semibold text-amber-400">Scheduled</span>
                                )}
                                {m.status === MATCH_STATUS.IN_PROGRESS && (
                                  <span className="text-[10px] font-semibold text-primary">Live</span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* Matches */}
        <section>
          <div className="flex justify-between items-center mb-2">
            <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-wide">
              Matches ({matches.length})
            </h2>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setShowImport(true)}>Import CSV</Button>
              <Button size="sm" variant="secondary" className="bg-blue-600 border-blue-600 text-white hover:bg-blue-500 hover:border-blue-500" data-tip="season-schedule" onClick={() => setSchedOpen(true)}>+ Schedule</Button>
            </div>
          </div>

          {matches.length === 0 ? (
            <EmptyState
              icon="🏐"
              title="No matches yet"
              description="Schedule upcoming games ahead of time, or jump straight into recording a live match."
              action={
                <div className="flex gap-3 justify-center flex-wrap">
                  <Button variant="secondary" onClick={() => setSchedOpen(true)}>+ Schedule Game</Button>
                  <Button onClick={() => navigate(`/matches/new?season=${id}`)}>Start Match Now</Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-2">
              {matches.map((match) => {
                if (match.status === MATCH_STATUS.SCHEDULED) {
                  return (
                    <SwipeableMatchCard
                      key={match.id}
                      onDeleteConfirm={() => setConfirmDelete(match)}
                    >
                      <div className="w-full bg-surface rounded-xl px-4 py-3 flex items-center justify-between">
                        <div>
                          <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                            <span>
                              <PlayoffSeed match={match} />
                              {match.opponent_name}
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
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => openEditMatch(match)}
                            className="text-xs font-semibold px-2.5 py-1 rounded bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => navigate(`/matches/new?season=${id}&match=${match.id}`)}
                            className="text-xs font-semibold px-2.5 py-1 rounded bg-amber-900/40 text-amber-400 hover:bg-amber-900/60 transition-colors"
                          >
                            ▶ Start
                          </button>
                          <button
                            onClick={() => setConfirmDelete(match)}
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
                    </SwipeableMatchCard>
                  );
                }
                return (
                  <SwipeableMatchCard
                    key={match.id}
                    onDeleteConfirm={() => setConfirmDelete(match)}
                  >
                  <div
                    onClick={() => navigate(
                      match.status === MATCH_STATUS.COMPLETE
                        ? `/matches/${match.id}/summary`
                        : `/matches/${match.id}/live`
                    )}
                    className={`group w-full bg-surface rounded-xl px-4 py-3 text-left flex items-center justify-between hover:bg-slate-700 transition-colors cursor-pointer border-l-4 ${
                      match.status === MATCH_STATUS.COMPLETE
                        ? (match.our_sets_won ?? 0) > (match.opp_sets_won ?? 0) ? 'border-emerald-600' : 'border-red-700'
                        : match.status === MATCH_STATUS.IN_PROGRESS ? 'border-primary' : 'border-transparent'
                    }`}
                  >
                    <div>
                      <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                        <span>
                          <PlayoffSeed match={match} />
                          {match.opponent_name}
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
                    <div className="flex items-center gap-3">
                      {match.status === MATCH_STATUS.COMPLETE && (
                        <button
                          onClick={(e) => handleMaxPreps(e, match.id)}
                          className="text-xs font-bold px-2 py-1 rounded bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
                        >
                          MaxPreps
                        </button>
                      )}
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
                              {match.status === MATCH_STATUS.COMPLETE && <span className="text-sm text-slate-500">|</span>}
                              <span className={`font-mono text-slate-300 inline-flex items-center gap-1 ${match.status === MATCH_STATUS.COMPLETE ? 'text-sm' : 'text-xs'}`}>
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
                              {match.status === MATCH_STATUS.COMPLETE && <span className="text-sm text-slate-500">|</span>}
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
                  </div>
                  </SwipeableMatchCard>
                );
              })}
            </div>
          )}
        </section>

        {season.status !== 'ended' && (
          <button
            onClick={() => setConfirmEndSeason(true)}
            className="w-full py-2.5 rounded-xl border border-slate-600 text-slate-400 text-sm font-semibold hover:border-red-700/60 hover:text-red-400 hover:bg-red-900/10 transition-colors"
          >
            End Season
          </button>
        )}

        {/* Delete just this season (not the team) */}
        <button
          onClick={() => setConfirmDeleteSeason(true)}
          className="w-full py-2.5 rounded-xl text-slate-500 text-sm font-semibold hover:text-red-400 hover:bg-red-900/10 transition-colors"
        >
          Delete Season
        </button>
      </div>

      {confirmDeleteSeason && (
        <DeleteSeasonDialog
          season={season}
          teamName={team?.name}
          onConfirm={async () => {
            setConfirmDeleteSeason(false);
            try {
              await deleteSeason(season.id);
              showToast('Season deleted', 'success');
              navigate('/seasons', { replace: true });
            } catch (err) {
              showToast(`Delete failed: ${err.message}`, 'error');
            }
          }}
          onCancel={() => setConfirmDeleteSeason(false)}
        />
      )}

      {confirmEndSeason && (
        <ConfirmDialog
          title="End Season?"
          message="Mark this season as complete. Any unplayed scheduled matches will stay on the schedule but the season will show as Done."
          confirmLabel="End Season"
          danger
          onConfirm={async () => {
            await db.seasons.update(id, { status: 'ended' });
            await snapshotSeasonRoster(id, season.team_id);
            await applyInferredSeasonFinish(id, season.team_id, season.year);
            setConfirmEndSeason(false);
            setShowPostSeason(true);
          }}
          onCancel={() => setConfirmEndSeason(false)}
        />
      )}

      {maxPrepsWarn && (
        <ConfirmDialog
          title="MaxPreps file may not upload"
          message={maxPrepsWarn.message}
          confirmLabel="Download anyway"
          onCancel={() => setMaxPrepsWarn(null)}
          onConfirm={() => { const d = maxPrepsWarn.download; setMaxPrepsWarn(null); d(); }}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete Match?"
          message={
            confirmDelete.status === MATCH_STATUS.COMPLETE
              ? `Delete completed match vs. ${confirmDelete.opponent_name ?? 'Unknown'}? All recorded stats will be permanently lost.`
              : confirmDelete.status === MATCH_STATUS.IN_PROGRESS
              ? `Delete in-progress match vs. ${confirmDelete.opponent_name ?? 'Unknown'}? All recorded stats will be permanently lost.`
              : `Delete scheduled match vs. ${confirmDelete.opponent_name ?? 'Unknown'}? This cannot be undone.`
          }
          confirmLabel="Delete"
          danger
          onConfirm={async () => {
            await deleteMatch(confirmDelete.id);
            setConfirmDelete(null);
          }}
          onCancel={() => setConfirmDelete(null)}
        />
      )}

      {showPostSeason && (
        <PostSeasonModal
          teamId={season.team_id}
          year={season.year}
          onClose={() => setShowPostSeason(false)}
        />
      )}

      {showImport && (
        <ScheduleImportModal
          seasonId={id}
          onClose={() => setShowImport(false)}
        />
      )}

      {/* Schedule Game Modal */}
      {confirmEndedGame && (
        <ConfirmDialog
          title="Season Has Ended"
          message="This season has ended. Add a game anyway?"
          confirmLabel="Add Game"
          onConfirm={() => { const again = confirmEndedGame.addAnother; setConfirmEndedGame(false); handleScheduleGame(true, again); }}
          onCancel={() => setConfirmEndedGame(false)}
        />
      )}

      {schedOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm">
          <div className="flex min-h-full items-center justify-center p-4">
          <div className="bg-bg w-full max-w-md rounded-2xl p-6 space-y-4 shadow-2xl">
            <h2 className="text-lg font-bold">{editMatchId ? 'Edit Scheduled Game' : 'Schedule Game'}</h2>

            {/* Opponent */}
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Opponent</label>
              <div className="flex gap-2 items-center">
                <input
                  type="text"
                  value={schedOpp}
                  onChange={(e) => setSchedOpp(e.target.value)}
                  placeholder="Opponent team name"
                  list={OPPONENT_LIST_ID}
                  autoComplete="off"
                  ref={oppInputRef}
                  className="flex-1 bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder:text-slate-600"
                  autoFocus
                />
                <OpponentSuggestions />
                <div className="flex flex-col items-center gap-0.5">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wide leading-none">Abbr</span>
                  <input
                    type="text"
                    value={schedOppAbbr}
                    onChange={(e) => setSchedOppAbbr(e.target.value.toUpperCase().slice(0, 3))}
                    placeholder="OPP"
                    maxLength={3}
                    className="w-[56px] bg-surface border border-slate-600 text-white rounded-lg px-2 py-2 text-sm text-center font-bold uppercase tracking-widest focus:outline-none focus:border-primary placeholder:text-slate-600"
                  />
                </div>
              </div>
            </div>

            {/* Opponent record + rank */}
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                  Record <span className="normal-case font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  value={schedOppRecord}
                  onChange={(e) => setSchedOppRecord(e.target.value)}
                  placeholder="ex: 12-3"
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder:text-slate-600"
                />
              </div>
              <div className="flex-1 min-w-0">
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                  Rank <span className="normal-case font-normal">(optional)</span>
                </label>
                <input
                  type="number"
                  min={1}
                  value={schedOppRank}
                  onChange={(e) => setSchedOppRank(e.target.value)}
                  placeholder="ex: 42"
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder:text-slate-600"
                />
              </div>
            </div>

            {/* Date + Time */}
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Date</label>
                <input
                  type="date"
                  value={schedDate}
                  onChange={(e) => setSchedDate(e.target.value)}
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
                />
              </div>
              <div className="flex-1 min-w-0">
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                  Start Time <span className="normal-case font-normal text-slate-500">(optional)</span>
                </label>
                <input
                  type="time"
                  value={schedTime}
                  onChange={(e) => setSchedTime(e.target.value)}
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            {/* Location */}
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Location</label>
              <div className="flex gap-2">
                {['home', 'away', 'neutral'].map((loc) => (
                  <button
                    key={loc}
                    onClick={() => setSchedLoc(loc)}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                      ${schedLoc === loc
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                      }`}
                  >
                    {loc.charAt(0).toUpperCase() + loc.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            {/* Conference */}
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Opponent Type</label>
              <div className="flex gap-2">
                {[['conference', 'Conference'], ['non-con', 'Non-Con']].map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setSchedConf(val)}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                      ${schedConf === val
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                      }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Match Type */}
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Match Type</label>
              <div className="flex gap-2">
                {[['reg-season', 'Reg Season'], ['tourney', 'Tourney'], ['ihsa-playoffs', playoffLabel], ['exhibition', 'Exhibition']].map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setSchedMatchType(val)}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                      ${schedMatchType === val
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                      }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tournament Name + Round */}
            {schedMatchType === 'tourney' && (
              <>
                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                    Tournament Name <span className="text-slate-500 normal-case font-normal">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={schedTourneyName}
                    onChange={(e) => setSchedTourneyName(e.target.value)}
                    placeholder="ex: Holiday Classic, IHSA Sectional…"
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Round</label>
                  <div className="flex gap-2">
                    {[['pool', 'Pool Play'], ['bracket', 'Bracket / Playoffs']].map(([val, label]) => (
                      <button
                        key={val}
                        onClick={() => setSchedTourneyRound(val)}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                          ${schedTourneyRound === val
                            ? 'bg-primary text-white border-primary'
                            : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                          }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Playoff Round + Opponent Seed */}
            {schedMatchType === 'ihsa-playoffs' && (
              <div className="flex gap-2">
                <div className="flex-1 min-w-0">
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">Playoff Round</label>
                  <input
                    type="text"
                    value={schedPlayoffRound}
                    onChange={(e) => setSchedPlayoffRound(e.target.value)}
                    placeholder="ex: Regional, Sectional…"
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
                  />
                </div>
                <div className="w-24 shrink-0">
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                    Our Seed <span className="normal-case font-normal">(opt)</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    inputMode="numeric"
                    value={ourSeed.value}
                    onChange={ourSeed.onChange}
                    placeholder="ex: 2"
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder:text-slate-600"
                  />
                </div>
                <div className="w-28 shrink-0">
                  <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                    Opp Seed <span className="normal-case font-normal">(opt)</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={schedOppSeed}
                    onChange={(e) => setSchedOppSeed(e.target.value)}
                    placeholder="ex: 4"
                    className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder:text-slate-600"
                  />
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3 pt-2">
              <Button variant="secondary" className="flex-1" onClick={resetSchedForm}>
                Cancel
              </Button>
              {!editMatchId && (
              <Button
                variant="secondary"
                className="flex-1"
                disabled={!schedOpp.trim() || schedSaving}
                onClick={() => { setSchedError(''); handleScheduleGame(false, true); }}
              >
                Save &amp; Add Another
              </Button>
            )}
              <Button
                className="flex-1"
                disabled={!schedOpp.trim() || schedSaving}
                onClick={() => { setSchedError(''); handleScheduleGame(); }}
              >
                {schedSaving ? 'Saving…' : 'Save Game'}
              </Button>
            {schedError && (
              <p className="text-sm text-red-400 text-center -mt-1">{schedError}</p>
            )}
            </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
