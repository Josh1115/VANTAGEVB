import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findMatchOpponent } from '../utils/shrinkLogo';
import { findLineupProblem } from '../utils/lineupCheck';
import { isRedoingSet } from '../utils/liveMatchLine';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db } from '../db/schema';
import { useMatchStore, reconstructSetState } from '../store/matchStore';
import { useShallow } from 'zustand/react/shallow';
import { computePlayerStats, computeTeamStats, computeSeasonStats } from '../stats/engine';
import { SET_STATUS, FORMAT, SIDE, MATCH_STATUS } from '../constants';
import { useRecordAlerts } from '../hooks/useRecordAlerts';
import { useWakeLock } from '../hooks/useWakeLock';
import { useUiStore } from '../store/uiStore';
import { useAuth } from '../contexts/AuthContext';
import { usePlan } from '../hooks/usePlan';
import { haptic } from '../utils/haptic';
import { STORAGE_KEYS, getBoolStorage, setBoolStorage, getStorageItem, setStorageItem } from '../utils/storage';
import { autoSaveBackup, exportBackup } from '../stats/backup';
import { ScoreHeader } from '../components/match/ScoreHeader';
import { CourtGrid } from '../components/court/CourtGrid';
import { rotationFromStartZone } from '../components/court/courtZones';
import { ActionBar } from '../components/match/ActionBar';
import { SubstitutionModal } from '../components/match/SubstitutionModal';
import { LiberoPickerModal } from '../components/match/LiberoPickerModal';
import { LiberoSwapModal } from '../components/match/LiberoSwapModal';
import { MenuDrawer } from '../components/match/MenuDrawer';
import { LiveStatsModal } from '../components/stats/LiveStatsModal';
import { ScoringSummaryModal } from '../components/stats/ScoringSummaryModal';
import { TimeoutOverlay } from '../components/match/TimeoutOverlay';
import { OppScoringColumn } from '../components/match/OppScoringColumn';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Confetti } from '../components/ui/Confetti';
import { SetSummaryModal } from '../components/match/SetSummaryModal';
import { ServeZoneModal } from '../components/match/ServeZoneModal';
import { AttackShotModal } from '../components/match/AttackShotModal';
import { shotContacts } from '../utils/attackShot';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { PopupErrorFallback } from '../components/ui/PopupErrorFallback';

// 100dvh reports the browser's own dynamic-viewport-height calculation, which
// is more reliable than measuring window.innerHeight by hand — but only on
// Safari 15.4+ (early 2022). Older iOS doesn't support it and, per the note
// below, mishandles it anyway (browser chrome ends up covering the
// ActionBar). Feature-detect once and keep the JS measurement as a fallback
// for those older devices only.
const SUPPORTS_DVH = typeof CSS !== 'undefined' && CSS.supports('height', '100dvh');

export function LiveMatchPage() {
  const { matchId: matchIdParam } = useParams();
  const { session } = useAuth();
  const { teamsAllowed, matchLimit, isMaster } = usePlan();
  const navigate       = useNavigate();
  const [searchParams] = useSearchParams();
  const isRevising     = searchParams.get('revise') === '1';
  const revisingSetId  = searchParams.get('setId') ? parseInt(searchParams.get('setId'), 10) : null;
  const [ready,        setReady]        = useState(false);
  const [initError,    setInitError]    = useState(false);
  const [retryToken,   setRetryToken]   = useState(0);
  const [screenH,      setScreenH]      = useState(() => window.innerHeight);
  const [subOpen,      setSubOpen]      = useState(false);
  const [subFixOpen,   setSubFixOpen]   = useState(false);
  const [menuOpen,     setMenuOpen]     = useState(false);
  const [statsOpen,    setStatsOpen]    = useState(false);
  const [summaryOpen,  setSummaryOpen]  = useState(false);
  const [timeoutOpen,      setTimeoutOpen]      = useState(false);
  const [scoreAtTimeoutClose, setScoreAtTimeoutClose] = useState(null);
  const [liberoPickerOpen, setLiberoPickerOpen] = useState(false);
  const [liberoPickerSlot, setLiberoPickerSlot] = useState(1); // which slot (1 or 2) the picker is assigning
  const [liberoSwapOpen,   setLiberoSwapOpen]   = useState(false);
  const [rotErrOpen,       setRotErrOpen]       = useState(false);
  // Bumped when the stats pop-up's safety net trips, so the next open retries fresh.
  const [statsSafeKey,     setStatsSafeKey]     = useState(0);

  const [liberoPlayer,        setLiberoPlayer]        = useState(null);
  const [liberoPlayer2,       setLiberoPlayer2]        = useState(null);
  const [confettiNav,         setConfettiNav]         = useState(null); // { path, matchWin } | null
  const [summaryModalData,     setSummaryModalData]     = useState(null); // { winner } | null
  const [exportPromptNav,     setExportPromptNav]     = useState(null); // fn to call after export prompt
  const [teamName,            setTeamName]            = useState('');
  const [teamLogo,            setTeamLogo]            = useState(null);
  const [opponentLogo,        setOpponentLogo]        = useState(null);
  const [opponentName,        setOpponentName]        = useState('');
  // Full (not abbreviated) names — the menu drawer's Adjust Score shows these.
  const [fullNames,           setFullNames]           = useState({ team: '', opp: '' });
  const [aceZoneHints,        setAceZoneHints]        = useState({}); // { [playerId]: { [zone]: count } }
  const [seasonRotation,      setSeasonRotation]      = useState(null);
  const [seasonId,            setSeasonId]            = useState(null);
  const [flipLayout,          setFlipLayout]          = useState(() => getBoolStorage(STORAGE_KEYS.FLIP_LAYOUT));
  const [courtViewMode,       setCourtViewMode]       = useState(() => {
    const saved = getStorageItem(STORAGE_KEYS.COURT_VIEW_MODE);
    if (saved === 'smart' || saved === 'base' || saved === 'simple') return saved;
    // migrate the old on/off "Simple Rotation View" toggle
    return getBoolStorage(STORAGE_KEYS.SIMPLE_ROTATION_VIEW) ? 'simple' : 'smart';
  });

  const handleToggleFlip = useCallback(() => {
    setFlipLayout((prev) => {
      const next = !prev;
      setBoolStorage(STORAGE_KEYS.FLIP_LAYOUT, next);
      return next;
    });
  }, []);

  const handleCourtViewMode = useCallback((mode) => {
    setCourtViewMode(mode);
    setStorageItem(STORAGE_KEYS.COURT_VIEW_MODE, mode);
  }, []);

  const {
    recordHomeRotError,
    resetMatch,
    setMatch, setLineup, setPlayerNicknames, setLibero, setLibero2, swapLibero,
    endSet, endMatch, finishRevisedSet, clearPendingSetWin,
    confirmServeZone, dismissServeZoneModal, loadServeReticles, loadSetFormationData,
    pendingSetWin, ourScore, oppScore, ourSetsWon, oppSetsWon, ourTimeouts, oppTimeouts, format,
    pendingServeContact, serveReticles, pendingAttackContact, confirmAttackShot, dismissAttackShot, finishKill, finishAttackError,
    teamId, lineup, setNumber, currentRun,
  } = useMatchStore(useShallow((s) => ({
    recordHomeRotError:   s.recordHomeRotError,
    resetMatch:           s.resetMatch,
    setMatch:             s.setMatch,
    setLineup:            s.setLineup,
    setPlayerNicknames:   s.setPlayerNicknames,
    setLibero:            s.setLibero,
    setLibero2:           s.setLibero2,
    swapLibero:           s.swapLibero,
    endSet:               s.endSet,
    endMatch:             s.endMatch,
    finishRevisedSet:     s.finishRevisedSet,
    clearPendingSetWin:   s.clearPendingSetWin,
    confirmServeZone:     s.confirmServeZone,
    dismissServeZoneModal: s.dismissServeZoneModal,
    loadServeReticles:    s.loadServeReticles,
    loadSetFormationData: s.loadSetFormationData,
    pendingSetWin:        s.pendingSetWin,
    ourScore:             s.ourScore,
    oppScore:             s.oppScore,
    ourSetsWon:           s.ourSetsWon,
    oppSetsWon:           s.oppSetsWon,
    ourTimeouts:          s.ourTimeouts,
    oppTimeouts:          s.oppTimeouts,
    format:               s.format,
    pendingServeContact:  s.pendingServeContact,
    pendingAttackContact: s.pendingAttackContact,
    confirmAttackShot:    s.confirmAttackShot,
    dismissAttackShot:    s.dismissAttackShot,
    finishKill:           s.finishKill,
    finishAttackError:    s.finishAttackError,
    serveReticles:        s.serveReticles,
    teamId:               s.teamId,
    lineup:               s.lineup,
    setNumber:            s.setNumber,
    currentRun:           s.currentRun,
  })));
  const lineupProblem = useMemo(() => findLineupProblem(lineup), [lineup]);
  const teamPlayers = useLiveQuery(
    () => teamId ? db.players.where('team_id').equals(teamId).toArray() : [],
    [teamId], []
  );

  // Full-match contacts for accurate cross-set record tracking.
  // Loaded once per set (not a live subscription) to avoid re-rendering on every tap.
  // committedContacts (Zustand) provides real-time current-set data.
  const matchId = parseInt(matchIdParam, 10);
  const { currentSetId, committedContacts } = useMatchStore(useShallow((s) => ({
    currentSetId:      s.currentSetId,
    committedContacts: s.committedContacts,
  })));

  const [priorContacts, setPriorContacts] = useState([]);
  useEffect(() => {
    if (!matchId) return;
    db.contacts.where('match_id').equals(matchId).toArray()
      .then(setPriorContacts)
      .catch(() => setPriorContacts([]));
  }, [matchId, currentSetId]);

  // Merge: prior-set contacts from DB + current-set contacts from Zustand.
  // Deduplication by id handles the brief window after a set transition where
  // the completed set's contacts appear in both arrays.
  const allMatchContacts = useMemo(() => {
    const currentIds = new Set(committedContacts.map((c) => c.id));
    return [...priorContacts.filter((c) => !currentIds.has(c.id)), ...committedContacts];
  }, [priorContacts, committedContacts]);

  const matchPositionMap = useMemo(() =>
    Object.fromEntries(lineup.filter((sl) => sl.playerId).map((sl) => [sl.playerId, sl.positionLabel])),
    [lineup]
  );

  const matchPlayerStats = useMemo(
    () => computePlayerStats(allMatchContacts, setNumber, matchPositionMap),
    [allMatchContacts, setNumber, matchPositionMap]
  );
  const matchTeamStats = useMemo(
    () => computeTeamStats(allMatchContacts, setNumber),
    [allMatchContacts, setNumber]
  );

  const { records, activeAlerts } = useRecordAlerts(teamId, matchId, matchPlayerStats, matchTeamStats, teamPlayers);

  const pendingSetConfirmRef = useRef(false);

  // Keep screen awake during live match if setting is on
  const wakeLockEnabled = useMemo(() => {
    try { return localStorage.getItem(STORAGE_KEYS.WAKE_LOCK) === '1'; } catch { return false; }
  }, []);
  useWakeLock(wakeLockEnabled);

  // Haptic feedback on score change
  const prevScoreRef = useRef({ our: ourScore, opp: oppScore });
  useEffect(() => {
    const prev = prevScoreRef.current;
    if (ourScore !== prev.our || oppScore !== prev.opp) {
      haptic(28);
      prevScoreRef.current = { our: ourScore, opp: oppScore };
    }
  }, [ourScore, oppScore]);


  const handleTimeoutClose = useCallback(() => {
    const { ourScore, oppScore } = useMatchStore.getState();
    setScoreAtTimeoutClose({ us: ourScore, them: oppScore });
    setTimeoutOpen(false);
  }, []);
  const handleLiberoPick   = useCallback((player) => {
    let saved = { libero_player_id: player.id };
    if (liberoPickerSlot === 2) {
      setLibero2(player.id, player.name, player.jersey_number);
      setLiberoPlayer2(player);
      saved = { libero_player_id: liberoPlayer?.id ?? null, libero2_player_id: player.id };
    } else {
      setLibero(player.id, player.name, player.jersey_number);
      setLiberoPlayer(player);
    }
    setLiberoPickerOpen(false);
    // Saved on the set too, so the libero survives a reload mid-set.
    db.sets.update(useMatchStore.getState().currentSetId, saved)
      .catch(() => useUiStore.getState().showToast('Libero not saved. Check device storage.', 'error'));
  }, [setLibero, setLibero2, liberoPickerSlot, liberoPlayer]);

  useEffect(() => {
    // Lock to landscape; release on unmount
    screen.orientation?.lock?.('landscape').catch(() => {});
    return () => screen.orientation?.unlock?.();
  }, []);

  // Only needed as a fallback on older iOS that doesn't support 100dvh —
  // see SUPPORTS_DVH above. Modern browsers size via CSS instead.
  useEffect(() => {
    if (SUPPORTS_DVH) return;
    const update = () => setScreenH(window.innerHeight);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Detect portrait orientation (Safari on iPad ignores orientation lock)
  const [isPortrait, setIsPortrait] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: portrait)');
    setIsPortrait(mq.matches);
    const handler = (e) => setIsPortrait(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    if (!matchId) return;

    async function init() {
      resetMatch();
      try {
      // Level 1: match + target set in parallel
      const [match, currentSetOrNull] = await Promise.all([
        db.matches.get(matchId),
        isRevising && revisingSetId
          ? db.sets.get(revisingSetId)
          : db.sets.where('match_id').equals(matchId).filter((s) => s.status === SET_STATUS.IN_PROGRESS).first(),
      ]);
      if (!match) { navigate('/', { replace: true }); return; } // deleted, or an old link
      if (match.status === MATCH_STATUS.COMPLETE) {
        navigate(`/matches/${matchId}/summary`);
        return;
      }

      // If no in-progress set, fall back to last set
      let currentSet = currentSetOrNull;
      if (!currentSet && !isRevising) {
        const allSets = await db.sets.where('match_id').equals(matchId).sortBy('set_number');
        currentSet = allSets[allSets.length - 1];
      }
      if (!currentSet) {
        // Scheduled match with no sets yet — send to setup to configure lineup
        navigate(`/matches/new?match=${matchId}`);
        return;
      }

      // Every set is finished: never reopen one. The summary asks what's next.
      if (currentSet.status === SET_STATUS.COMPLETE) {
        navigate(`/matches/${matchId}/summary`, { replace: true });
        return;
      }

      // Resumed in the middle of redoing a finished set (it's marked, or a later set
      // is already done): go back into the redo, or finishing it would start a
      // duplicate of the next set.
      if (isRedoingSet(currentSet, await db.sets.where('match_id').equals(matchId).toArray())) {
        const hasLineup = await db.lineups.where('set_id').equals(currentSet.id).count();
        const query = `?revise=1&setId=${currentSet.id}`;
        if (!hasLineup)   { navigate(`/matches/${matchId}/set-lineup${query}`, { replace: true }); return; }
        if (!isRevising)  { navigate(`/matches/${matchId}/live${query}`, { replace: true }); return; }
      }

      // Level 2: season + lineup rows in parallel
      const [season, lineupRows] = await Promise.all([
        match.season_id ? db.seasons.get(match.season_id) : null,
        db.lineups.where('set_id').equals(currentSet.id).toArray(),
      ]);

      // New set, no lineup yet (app closed between sets, then Resume): go pick one
      // instead of opening an empty court.
      if (!lineupRows.length && !(await db.rallies.where('set_id').equals(currentSet.id).count())) {
        navigate(`/matches/${matchId}/set-lineup${isRevising ? `?revise=1&setId=${currentSet.id}` : ''}`, { replace: true });
        return;
      }

      // Level 3: team + lineup players + explicit libero(s) in parallel
      const playerIds = lineupRows.map((r) => r.player_id);
      const [team, players, explicitLibero, explicitLibero2] = await Promise.all([
        season?.team_id ? db.teams.get(season.team_id) : null,
        playerIds.length ? db.players.bulkGet(playerIds) : [],
        currentSet.libero_player_id  ? db.players.get(currentSet.libero_player_id)  : null,
        currentSet.libero2_player_id ? db.players.get(currentSet.libero2_player_id) : null,
      ]);

      const so1Row = lineupRows.find(r => r.serve_order === 1);
      const sz = so1Row?.position ?? 1;
      // Rotation number is derived purely from where Player I starts (the court
      // zone on the lineup's serve-order-1 row), not the stored start_rotation —
      // so the live pill always matches the lineup the coach actually built.
      const baseRotation = rotationFromStartZone(sz);
      let baseLineup = useMatchStore.getState().lineup; // empty-slot default from resetMatch()
      if (lineupRows.length > 0) {
        baseLineup = lineupRows
          .map((row, i) => ({
            position:      row.position,
            serveOrder:    row.serve_order ?? row.position,
            playerId:      row.player_id,
            playerName:    players[i]?.name ?? '',
            jersey:        players[i]?.jersey_number ?? '',
            positionLabel: row.position_label || players[i]?.position || '',
            year:          players[i]?.year ?? '',
          }))
          .sort((a, b) => a.position - b.position);
        setLineup(baseLineup, baseRotation);
      }

      // Resolve libero(s): explicit set designation(s) → full-roster 'L' scan → nothing.
      // The roster scan only ever finds one, so it's the fallback for libero #1 only;
      // a second dressed libero must be explicitly designated at match setup.
      let libero = explicitLibero;
      if (!libero && season?.team_id) {
        libero = await db.players
          .where('team_id').equals(season.team_id)
          .filter((p) => p.position === 'L' && p.is_active)
          .first();
      }
      const libero2 = explicitLibero2;
      if (libero) {
        setLibero(libero.id, libero.name, libero.jersey_number);
        setLiberoPlayer(libero);
      }
      if (libero2) {
        setLibero2(libero2.id, libero2.name, libero2.jersey_number);
        setLiberoPlayer2(libero2);
      }

      // Build nickname map for all players including the libero(s) so they
      // respect the same name-display setting as the rest of the court.
      setPlayerNicknames(
        Object.fromEntries(
          [...players, libero, libero2].filter(Boolean).map((p) => [p.id, p.nickname ?? ''])
        )
      );

      // Resolve opponent name: stored on match, or look up from opponents table
      let resolvedOpponentName = match.opponent_name ?? '';
      if (!resolvedOpponentName && match.opponent_id) {
        const opp = await db.opponents.get(match.opponent_id);
        resolvedOpponentName = opp?.name ?? '';
      }

      // Use stored abbreviation; fall back to first 3 chars of full name
      const teamDisplayName = team?.abbreviation
        || (team?.name ? team.name.slice(0, 3).toUpperCase() : '');
      const oppDisplayName = match.opponent_abbr
        || (resolvedOpponentName ? resolvedOpponentName.slice(0, 3).toUpperCase() : '');

      setTeamName(teamDisplayName);
      const org = team?.org_id ? await db.organizations.get(team.org_id).catch(() => null) : null;
      setTeamLogo(org?.logo_data_url ?? null);
      const oppRec = await findMatchOpponent(db, match, resolvedOpponentName).catch(() => null);
      setOpponentLogo(oppRec?.logo_data_url ?? null);
      setOpponentName(oppDisplayName);
      // School name (not team name), both in all caps.
      setFullNames({ team: (org?.name || team?.name || '').toUpperCase(), opp: resolvedOpponentName.toUpperCase() });
      setMatch(matchId, currentSet.id, season?.team_id ?? null, match.format ?? null, match.last_set_score ?? 15);

      // Rebuild live state (score, set number, sets won, serve side, rotation,
      // subs, timeouts) from persisted rows — resetMatch() wiped the store.
      // Covers both the between-sets round trip and a mid-set app reload.
      const [allSets, rallyRows, timeoutRows, subRows, currentSetContacts] = await Promise.all([
        db.sets.where('match_id').equals(matchId).toArray(),
        db.rallies.where('set_id').equals(currentSet.id).toArray(),
        db.timeouts.where('set_id').equals(currentSet.id).toArray(),
        db.substitutions.where('set_id').equals(currentSet.id).toArray(),
        db.contacts.where('set_id').equals(currentSet.id).toArray(),
      ]);
      const subInIds   = [...new Set(subRows.map(r => r.player_in))];
      const subPlayers = subInIds.length ? await db.players.bulkGet(subInIds) : [];
      const playersById = Object.fromEntries(
        [...players, ...subPlayers, libero, libero2].filter(Boolean).map(p => [p.id, p])
      );
      useMatchStore.setState({
        ...reconstructSetState({
          setRow:       currentSet,
          allSets,
          rallies:      rallyRows,
          timeoutRows,
          subRows,
          baseLineup,
          baseRotation,
          playersById,
          format:       match.format ?? null,
          lastSetScore: match.last_set_score ?? 15,
          libero1Id:    libero?.id ?? null,
          libero2Id:    libero2?.id ?? null,
        }),
        committedContacts: currentSetContacts,
        ...(subPlayers.length ? {
          playerNicknames: {
            ...useMatchStore.getState().playerNicknames,
            ...Object.fromEntries(subPlayers.filter(Boolean).map(p => [p.id, p.nickname ?? ''])),
          },
        } : {}),
        ...(match.team_jersey_color   ? { teamJerseyColor:   match.team_jersey_color }   : {}),
        ...(match.libero_jersey_color ? { liberoJerseyColor: match.libero_jersey_color } : {}),
      });

      // The replay above may have found that a direct libero-for-libero swap
      // happened before this reload, flipping which dressed player is
      // currently active — sync the local display objects to match.
      if (libero || libero2) {
        const { liberoId: replayedLiberoId, libero2Id: replayedLibero2Id } = useMatchStore.getState();
        setLiberoPlayer(playersById[replayedLiberoId] ?? null);
        setLiberoPlayer2(playersById[replayedLibero2Id] ?? null);
      }

      if (match.season_id) setSeasonId(match.season_id);
      loadSetFormationData(currentSet);
      setReady(true);
      await loadServeReticles(currentSet.id);

      // Load ace zone hints + season rotation baseline (non-critical, fires after UI is ready)
      if (match.season_id) {
        try {
          const seasonMatches = await db.matches.where('season_id').equals(match.season_id).toArray();
          const seasonMatchIds = seasonMatches.map((m) => m.id);
          if (seasonMatchIds.length) {
            const aces = await db.contacts
              .where('match_id').anyOf(seasonMatchIds)
              .filter((c) => c.action === 'serve' && c.result === 'ace' && c.zone != null)
              .toArray();
            const hints = {};
            for (const c of aces) {
              if (!hints[c.player_id]) hints[c.player_id] = {};
              hints[c.player_id][c.zone] = (hints[c.player_id][c.zone] ?? 0) + 1;
            }
            setAceZoneHints(hints);
          }
        } catch {
          // hints are non-critical — silent fail
        }

        // Season rotation baseline for red-flag alerts in LiveStatsModal
        try {
          const seasonData = await computeSeasonStats(match.season_id, {});
          if (seasonData && !seasonData.empty) setSeasonRotation(seasonData.rotation);
        } catch {
          // non-critical — silent fail
        }
      }
      } catch (err) {
        void err;
        setInitError(true);
      }
    }

    init();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional (reviewed 2026-12-20): deps chosen on purpose; adding the rest would re-run too often
  }, [matchIdParam, isRevising, revisingSetId, retryToken]);

  if (initError) {
    return (
      <div className="h-screen bg-bg flex flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-4xl">⚠️</p>
        <p className="text-white font-bold text-lg">Failed to load match</p>
        <p className="text-slate-400 text-sm">There was a problem reading match data. Check available storage and try again.</p>
        <button
          className="mt-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-semibold"
          onClick={() => { setInitError(false); setReady(false); setRetryToken((t) => t + 1); }}
        >
          Retry
        </button>
        <button
          className="px-4 py-2 text-slate-400 text-sm"
          onClick={() => navigate('/')}
        >
          Go Home
        </button>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="h-screen bg-bg flex items-center justify-center">
        <span className="text-slate-400 text-sm">Loading match…</span>
      </div>
    );
  }

  const finishRedo = async (winner) => {
    const { nextSetId } = await finishRevisedSet(winner);
    autoSaveBackup('match_end', { session, teamsAllowed, matchLimit, isMaster }).catch(() => {});
    clearPendingSetWin();
    if (nextSetId) {
      // Another set was being played: go back to it, right where it was left.
      const hasLineup = await db.lineups.where('set_id').equals(nextSetId).count();
      setReady(false);
      navigate(`/matches/${matchIdParam}/${hasLineup ? 'live' : 'set-lineup'}`, { replace: true });
      return;
    }
    // Ended, or the summary asks whether there's another set (NextSetPrompt).
    navigate(`/matches/${matchIdParam}/summary`);
  };

  const scanlineAlpha = currentRun.count >= 7 ? 0.06
    : currentRun.count >= 5 ? 0.045
    : currentRun.count >= 3 ? 0.03
    : 0.015;

  return (
    // Full viewport, no scroll, column layout.
    // 100dvh (accounts for iOS Safari browser chrome) where supported,
    // falling back to the hand-measured height on older iOS — see SUPPORTS_DVH.
    <div className="w-screen flex flex-col bg-court overflow-hidden" style={{ height: SUPPORTS_DVH ? '100dvh' : screenH }}>

      {/* CRT scanline overlay — intensity scales with run count */}
      <div
        className="absolute inset-0 crt-scanlines-live pointer-events-none z-[5]"
        aria-hidden="true"
        style={{ '--scanline-alpha': scanlineAlpha }}
      />


      {/* Portrait fallback — shows live score + timeout button; stat tiles require landscape */}
      {isPortrait && (
        <div className="fixed inset-0 z-[100] bg-slate-950 flex flex-col safe-area-inset">
          {/* Live score area */}
          <div className="flex-1 flex flex-col items-center justify-center gap-5 px-8">
            {/* Team name strip */}
            <div className="flex w-full justify-between items-baseline">
              <span className="text-sm font-black text-white truncate max-w-[40%]">{teamName || 'Us'}</span>
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Set {setNumber}</span>
              <span className="text-sm font-black text-slate-400 truncate max-w-[40%] text-right">{opponentName || 'Them'}</span>
            </div>

            {/* Big score */}
            <div className="flex items-center justify-center gap-6">
              <span className="text-8xl font-black tabular-nums text-white leading-none">{ourScore}</span>
              <span className="text-4xl font-black text-slate-700">–</span>
              <span className="text-8xl font-black tabular-nums text-slate-400 leading-none">{oppScore}</span>
            </div>

            {/* Set tally */}
            <div className="flex gap-6 text-sm font-bold text-slate-500">
              <span>{ourSetsWon} set{ourSetsWon !== 1 ? 's' : ''}</span>
              <span className="text-slate-700">·</span>
              <span>{oppSetsWon} set{oppSetsWon !== 1 ? 's' : ''}</span>
            </div>

            {/* Timeout dots */}
            <div className="flex w-full justify-between px-4">
              <div className="flex gap-2">
                {[0, 1].map(i => (
                  <span key={i} className={`text-xl leading-none ${i < ourTimeouts ? 'text-slate-700' : 'text-slate-400'}`}>
                    {i < ourTimeouts ? '✕' : '○'}
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                {[0, 1].map(i => (
                  <span key={i} className={`text-xl leading-none ${i < oppTimeouts ? 'text-slate-700' : 'text-slate-400'}`}>
                    {i < oppTimeouts ? '✕' : '○'}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Action footer */}
          <div className="px-6 pb-10 space-y-3">
            <button
              onClick={() => setTimeoutOpen(true)}
              className="w-full py-4 rounded-2xl bg-primary text-white font-black tracking-wide text-base active:scale-[0.98] transition-transform"
            >
              Call Timeout
            </button>
            <p className="text-center text-xs text-slate-600">
              Rotate to landscape for full stat tracking
            </p>
          </div>
        </div>
      )}

      {/* Middle section: score header + court/scoring row */}
      <div className="flex flex-col flex-1 min-h-0">
        <ScoreHeader
          liberoPlayer={liberoPlayer}
          liberoPlayer2={liberoPlayer2}
          teamName={teamName}
          teamLogo={teamLogo}
          opponentLogo={opponentLogo}
          opponentName={opponentName}
          onTimeoutCalled={() => setTimeoutOpen(true)}
          onAssignLibero={!liberoPlayer ? () => { setLiberoPickerSlot(1); setLiberoPickerOpen(true); } : undefined}
          onAssignLibero2={liberoPlayer && !liberoPlayer2 ? () => { setLiberoPickerSlot(2); setLiberoPickerOpen(true); } : undefined}
          flipLayout={flipLayout}
        />
        {lineupProblem && (
          <div role="alert" className="flex items-center justify-between gap-3 px-3 py-1.5 bg-red-950/80 border-y border-red-600/70 text-red-200 text-sm font-semibold">
            <span>
              {lineupProblem.type === 'duplicate'
                ? `Lineup problem: ${lineupProblem.name || 'a player'}${lineupProblem.jersey !== '' ? ` (#${lineupProblem.jersey})` : ''} is on the court twice.`
                : `Lineup problem: the court has ${lineupProblem.count} spots instead of 6.`}
            </span>
            {lineupProblem.type === 'duplicate' && (
              <button
                onClick={() => setSubFixOpen(true)}
                className="shrink-0 px-3 py-1 rounded-md bg-red-600 text-white text-xs font-bold hover:brightness-110"
              >
                Fix with correction sub
              </button>
            )}
          </div>
        )}
        <div className="flex flex-row flex-1 min-h-0">
          <CourtGrid aceZoneHints={aceZoneHints} courtViewMode={courtViewMode} />
          <OppScoringColumn />
        </div>
      </div>

      <ActionBar
        onSubOpen={() => setSubOpen(true)}
        onMenuOpen={() => setMenuOpen(true)}
        onStatsOpen={() => setStatsOpen(true)}
        onSummaryOpen={() => setSummaryOpen(true)}
        onLiberoIn={() => setLiberoSwapOpen(true)}
        onRotErrOpen={() => setRotErrOpen(true)}
        liberoPlayer={liberoPlayer}
        alertCount={activeAlerts.length}
      />

      {rotErrOpen && (
        <ConfirmDialog
          title="Rotation Violation / Overlapping?"
          message="Award 1 point to the opposing team for a home team rotation error."
          confirmLabel="Confirm ROT Error"
          onConfirm={() => { recordHomeRotError(); setRotErrOpen(false); }}
          onCancel={() => setRotErrOpen(false)}
        />
      )}

      {subOpen && (
        <ErrorBoundary fallback={<PopupErrorFallback onClose={() => setSubOpen(false)} />}>
          <SubstitutionModal onClose={() => setSubOpen(false)} />
        </ErrorBoundary>
      )}
      {subFixOpen && (
        <ErrorBoundary fallback={<PopupErrorFallback onClose={() => setSubFixOpen(false)} />}>
          <SubstitutionModal initialCorrection onClose={() => setSubFixOpen(false)} />
        </ErrorBoundary>
      )}
      {liberoPickerOpen && (
        <ErrorBoundary fallback={<PopupErrorFallback onClose={() => setLiberoPickerOpen(false)} />}>
          <LiberoPickerModal
            slot={liberoPickerSlot}
            excludeId={liberoPickerSlot === 2 ? liberoPlayer?.id : liberoPlayer2?.id}
            onClose={() => setLiberoPickerOpen(false)}
            onPick={handleLiberoPick}
          />
        </ErrorBoundary>
      )}
      {liberoSwapOpen && liberoPlayer && (
        <ErrorBoundary fallback={<PopupErrorFallback onClose={() => setLiberoSwapOpen(false)} />}>
          <LiberoSwapModal
            liberoPlayer={liberoPlayer}
            liberoPlayer2={liberoPlayer2}
            onClose={() => setLiberoSwapOpen(false)}
            onConfirm={(player, idx) => { swapLibero(player, idx); setLiberoSwapOpen(false); }}
          />
        </ErrorBoundary>
      )}
      {menuOpen && (
        <ErrorBoundary fallback={<PopupErrorFallback onClose={() => setMenuOpen(false)} />}>
        <MenuDrawer
          teamLogo={teamLogo}
          opponentLogo={opponentLogo}
          onClose={() => setMenuOpen(false)}
          flipLayout={flipLayout}
          onFlipLayout={handleToggleFlip}
          courtViewMode={courtViewMode}
          onCourtViewMode={handleCourtViewMode}
          teamName={teamName}
          opponentName={opponentName}
          teamFullName={fullNames.team}
          opponentFullName={fullNames.opp}
          onFinishRedo={isRevising ? finishRedo : undefined}
          onEndMatch={async (winner) => {
            await endMatch(winner);
            autoSaveBackup('match_end', { session, teamsAllowed, matchLimit, isMaster }).catch(() => {});
            setExportPromptNav(() => () => {
              if (winner === SIDE.US) {
                setConfettiNav({ path: `/matches/${matchIdParam}/summary`, matchWin: true });
              } else {
                navigate(`/matches/${matchIdParam}/summary`);
              }
            });
          }}
        />
        </ErrorBoundary>
      )}
      <ErrorBoundary
        key={statsSafeKey}
        fallback={statsOpen
          ? <PopupErrorFallback onClose={() => { setStatsOpen(false); setStatsSafeKey((k) => k + 1); }} />
          : null}
      >
        <LiveStatsModal
          open={statsOpen}
          onClose={() => setStatsOpen(false)}
          teamName={teamName}
          opponentName={opponentName}
          recordAlerts={activeAlerts}
          records={records}
          seasonRotation={seasonRotation}
        />
      </ErrorBoundary>
      {summaryOpen && (
        <ErrorBoundary fallback={<PopupErrorFallback onClose={() => setSummaryOpen(false)} />}>
          <ScoringSummaryModal onClose={() => setSummaryOpen(false)} />
        </ErrorBoundary>
      )}
      {timeoutOpen && (
        <ErrorBoundary fallback={<PopupErrorFallback onClose={handleTimeoutClose} />}>
          <TimeoutOverlay onClose={handleTimeoutClose} recordAlerts={activeAlerts} scoreAtLastTimeout={scoreAtTimeoutClose} seasonId={seasonId} />
        </ErrorBoundary>
      )}

      {confettiNav && (
        <Confetti
          matchWin={confettiNav.matchWin}
          teamName={teamName}
          winMessage={getStorageItem(STORAGE_KEYS.WIN_MESSAGE, '')}
          onDone={() => { const p = confettiNav.path; setConfettiNav(null); navigate(p); }}
        />
      )}

      {summaryModalData && (() => {
        const continueToNextSet = async () => {
          const { winner } = summaryModalData;
          setSummaryModalData(null);
          await endSet(winner);
          if (winner === SIDE.US) {
            setConfettiNav({ path: `/matches/${matchIdParam}/set-lineup`, matchWin: false });
          } else {
            navigate(`/matches/${matchIdParam}/set-lineup`);
          }
        };
        return (
          <ErrorBoundary fallback={<PopupErrorFallback onClose={continueToNextSet} label="Continue to Next Set" />}>
            <SetSummaryModal
              winner={summaryModalData.winner}
              teamName={teamName}
              opponentName={opponentName}
              onClose={() => setSummaryModalData(null)}
              onContinue={continueToNextSet}
            />
          </ErrorBoundary>
        );
      })()}

      {pendingServeContact && (() => {
        const pid = pendingServeContact.player_id;
        const hasMatchServes = committedContacts.some(
          (c) => c.player_id === pid && c.action === 'serve' && !c.opponent_contact
        );
        let serverAceZones;
        if (hasMatchServes) {
          serverAceZones = {};
          for (const c of committedContacts) {
            if (c.player_id === pid && c.action === 'serve' && c.result === 'ace' && c.zone != null && !c.opponent_contact) {
              serverAceZones[c.zone] = (serverAceZones[c.zone] ?? 0) + 1;
            }
          }
        } else {
          serverAceZones = aceZoneHints[pid] ?? {};
        }
        return (
          <ErrorBoundary fallback={<PopupErrorFallback onClose={dismissServeZoneModal} />}>
            <ServeZoneModal
              pendingContact={pendingServeContact}
              reticles={serveReticles}
              onConfirm={confirmServeZone}
              onDismiss={dismissServeZoneModal}
              serverAceZones={serverAceZones}
            />
          </ErrorBoundary>
        );
      })()}

      {pendingAttackContact && !pendingServeContact && (!pendingSetWin || pendingAttackContact.kill || pendingAttackContact.aerr) && (() => {
        const pid  = pendingAttackContact.player_id;
        const slot = lineup.find((sl) => sl.playerId === pid);
        const label = slot ? `${slot.jersey !== '' && slot.jersey != null ? `#${slot.jersey} ` : ''}${slot.playerName?.split(' ').pop() ?? ''}`.trim() : '';
        return (
          <ErrorBoundary fallback={<PopupErrorFallback onClose={dismissAttackShot} />}>
            <AttackShotModal
              key={pendingAttackContact.contactId}
              pending={pendingAttackContact}
              playerLabel={label}
              usLogo={teamLogo}
              themLogo={opponentLogo}
              priorShots={shotContacts(committedContacts, { playerId: pid }).filter((c) => c.id !== pendingAttackContact.contactId)}
              // "Place initial contact" hint for the team's first 3 attacks of the match
              showHint={allMatchContacts.filter((c) => c.action === 'attack' && !c.opponent_contact).length <= 3}
              onConfirm={(id, patch, extras) => (
                !extras ? confirmAttackShot(id, patch)
                : 'errorType' in extras ? finishAttackError(id, { ...extras, shot: patch })
                : finishKill(id, { ...extras, shot: patch }))}
              onDismiss={dismissAttackShot}
            />
          </ErrorBoundary>
        );
      })()}

      {pendingSetWin && !pendingAttackContact?.kill && !pendingAttackContact?.aerr && (() => {
        const setsNeeded  = format === FORMAT.BEST_OF_3 ? 2 : 3;
        const newSetsUs   = ourSetsWon + (pendingSetWin === SIDE.US   ? 1 : 0);
        const newSetsThem = oppSetsWon + (pendingSetWin === SIDE.THEM ? 1 : 0);
        const isMatchOver = isRevising || newSetsUs >= setsNeeded || newSetsThem >= setsNeeded;
        return (
          <ConfirmDialog
            title={isRevising ? 'Finish Revised Set?' : (isMatchOver ? 'End Match?' : 'End Set?')}
            message={`Final score: ${ourScore} – ${oppScore}. ${isRevising ? 'Save this set?' : (isMatchOver ? 'End the match with this score?' : 'End the set with this score?')}`}
            confirmLabel={isRevising ? 'Save Set' : (isMatchOver ? 'End Match' : 'End Set')}
            cancelLabel="Keep Playing"
            onConfirm={async () => {
              if (pendingSetConfirmRef.current) return;
              pendingSetConfirmRef.current = true;
              try {
              if (isRevising) {
                await finishRedo(pendingSetWin);
              } else if (isMatchOver) {
                await endMatch(pendingSetWin);
                autoSaveBackup('match_end', { session, teamsAllowed, matchLimit, isMaster }).catch(() => {});
                clearPendingSetWin();
                const winner = pendingSetWin;
                setExportPromptNav(() => () => {
                  if (winner === SIDE.US) {
                    setConfettiNav({ path: `/matches/${matchIdParam}/summary`, matchWin: true });
                  } else {
                    navigate(`/matches/${matchIdParam}/summary`);
                  }
                });
              } else {
                // Show set summary before transitioning to next set
                const winner = pendingSetWin;
                clearPendingSetWin();
                setSummaryModalData({ winner });
              }
              } finally {
                pendingSetConfirmRef.current = false;
              }
            }}
            onCancel={clearPendingSetWin}
          />
        );
      })()}

      {exportPromptNav && (
        <ConfirmDialog
          title="Export Backup?"
          message="Save a full JSON backup of all data to your device before leaving."
          confirmLabel="Export"
          cancelLabel="Skip"
          onConfirm={async () => {
            const nav = exportPromptNav;
            setExportPromptNav(null);
            try { await exportBackup(); } catch { /* ignore — user may have dismissed save dialog */ }
            nav();
          }}
          onCancel={() => {
            const nav = exportPromptNav;
            setExportPromptNav(null);
            nav();
          }}
        />
      )}
    </div>
  );
}
