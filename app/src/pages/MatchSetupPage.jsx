import { useState, useEffect, useMemo } from 'react';
import { OppLogo } from '../components/shared/OppLogo';
import { getStorageItem, getIntStorage, STORAGE_KEYS, getPlayoffLabel } from '../utils/storage';
import { useUiStore, selectShowToast, selectShowUpgradeNudge } from '../store/uiStore';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useMatchStore } from '../store/matchStore';
import { MATCH_STATUS, SET_STATUS, FORMAT, SIDE, PASSES_ENABLED } from '../constants';
import { serveOrderToZone, rotationFromStartZone } from '../components/court/courtZones';
import { matchDateISO, todayLocalDateStr, todayMatchDateISO, matchDay } from '../utils/matchDate';
import { pickMatchSeasonId, matchTeamLabel } from '../utils/matchTeam';
import { LineupForm } from '../components/match/LineupForm';
import { usePlan } from '../hooks/usePlan';
import { useMatchAccess } from '../hooks/usePasses';
import { requestMatchSlot, consumeMatchSlotStrict } from '../utils/supabase';
import { useAuth } from '../contexts/AuthContext';
import { autoSaveBackup } from '../stats/backup';
import { clearMatchTombstone } from '../stats/merge';
import { readTrialCreated, noteTrialMatchCreated, raiseTrialCreatedFloor } from '../utils/trialMatchCount';


export function MatchSetupPage() {
  const navigate     = useNavigate();
  const showToast    = useUiStore(selectShowToast);
  const showUpgradeNudge = useUiStore(selectShowUpgradeNudge);
  const resetMatch   = useMatchStore((s) => s.resetMatch);
  const playoffLabel = getPlayoffLabel();
  const [searchParams] = useSearchParams();

  const rawMatchId = searchParams.get('match');
  const scheduledMatchId = rawMatchId ? parseInt(rawMatchId, 10) || null : null;
  // Reached via a scheduled game's "Start" button: this match already had its
  // slot confirmed when it was scheduled, so the create-a-new-match limit must
  // not block starting it (the button gate / warning banners below).
  const startingScheduled = scheduledMatchId != null;

  const { isMaster, teamsAllowed } = usePlan();
  const { session } = useAuth();
  const [endedSeasonAction, setEndedSeasonAction] = useState(null); // the save waiting on "add anyway"

  const [pickedSeasonId, setPickedSeasonId] = useState(null); // only when the coach changes the team here
  const [changingTeam,   setChangingTeam]   = useState(false);
  const [opponent,           setOpponent]           = useState('');
  const [opponentAbbr,       setOpponentAbbr]       = useState('');
  const [opponentRecord,     setOpponentRecord]     = useState('');
  const [opponentMaxprepsRank, setOpponentMaxprepsRank] = useState('');
  const [conference,    setConference]    = useState('non-con');
  const [location,      setLocation]      = useState('home');
  const [matchType,     setMatchType]     = useState('reg-season');
  const [tournamentName, setTournamentName] = useState('');
  const [tournamentRound, setTournamentRound] = useState('pool');
  const [tourneySet3, setTourneySet3] = useState(25);
  const [playoffRound, setPlayoffRound] = useState('');
  const [oppPlayoffSeed, setOppPlayoffSeed] = useState('');
  const format = useMemo(() => {
    const saved = getStorageItem(STORAGE_KEYS.DEFAULT_FORMAT);
    return saved === FORMAT.BEST_OF_5 ? FORMAT.BEST_OF_5 : FORMAT.BEST_OF_3;
  }, []);
  const lastSetScore = useMemo(() => getIntStorage(STORAGE_KEYS.LAST_SET_SCORE, 15), []);
  // lineup[i] = playerId for serve order i+1 (I=0 … VI=5)
  const [lineup,         setLineupState]    = useState(Array(6).fill(''));
  // slotPositions[i] = position label override for serve slot i (e.g. 'OH', 'MB')
  const [slotPositions,  setSlotPositions]  = useState(Array(6).fill(''));
  // startZone = court zone (1-6) where Player I starts; default 1 = back right.
  // The rotation number is derived from this — see rotationFromStartZone.
  const [startZone, setStartZone]  = useState(1);
  // liberoId = player designated as libero (optional)
  const [liberoId,  setLiberoId]   = useState('');
  // libero2Id = second dressed libero (optional) — IHSA two-libero rule; only one on court at a time
  const [libero2Id, setLibero2Id]  = useState('');
  const [startFormations, setStartFormations] = useState(null);
  const [servingSide, setServingSide] = useState(SIDE.US);
  const [teamJerseyColor,   setTeamJerseyColor]   = useState('black');
  const [liberoJerseyColor, setLiberoJerseyColor] = useState('black');
  const [matchDate, setMatchDate] = useState(() => todayLocalDateStr());
  const [matchTime, setMatchTime] = useState('');
  const [saving,         setSaving]         = useState(false);
  const [error,          setError]          = useState('');
  const [loadPickerOpen, setLoadPickerOpen] = useState(false);
  const [manualEntry,    setManualEntry]    = useState(false);
  const [manualSets,     setManualSets]     = useState([{ ourScore: '', oppScore: '' }]);

  // Load all seasons with their team + org name for the picker
  const seasons = useLiveQuery(async () => {
    const allSeasons = await db.seasons.toArray();
    const teams      = await db.teams.bulkGet(allSeasons.map((s) => s.team_id));
    const orgs       = await db.organizations.toArray();
    const orgName    = (t) => (orgs.length > 1 ? orgs.find((o) => o.id === t?.org_id)?.name : null);
    return allSeasons
      .map((s, i) => ({ ...s, hasTeam: !!teams[i], teamLabel: matchTeamLabel(teams[i], orgName(teams[i])) }))
      .filter((s) => s.hasTeam)
      .sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || a.teamLabel.localeCompare(b.teamLabel) || b.id - a.id);
  }, []);

  const scheduledMatch = useLiveQuery(
    async () => (scheduledMatchId ? (await db.matches.get(scheduledMatchId)) ?? null : null),
    [scheduledMatchId]
  );
  const teamLoading  = !seasons || (startingScheduled && scheduledMatch === undefined);
  const keepsOwnTeam = startingScheduled && !!scheduledMatch; // false if the link points at a deleted match

  // Starts on the team selected on the dashboard. A scheduled or resumed match always
  // keeps its own team, so its lineup can't come from another roster.
  const autoSeasonId = teamLoading ? null : pickMatchSeasonId({
    seasons,
    startingMatch:     keepsOwnTeam ? scheduledMatch : null,
    requestedSeasonId: searchParams.get('season'),
    selectedTeamId:    getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID),
  });
  const seasonId = String((keepsOwnTeam ? null : pickedSeasonId) ?? autoSeasonId ?? '');

  const selectedSeason = (seasons ?? []).find((s) => s.id === Number(seasonId));
  const access = useMatchAccess(selectedSeason?.team_id);
  const { plan, matchLimit } = access;

  const seasonMatchCount = useLiveQuery(async () => {
    if (!selectedSeason?.id) return undefined;
    if (plan === 'trial') {
      return db.matches.count(); // trial: enforce against total across all seasons
    }
    const [liveCount, season] = await Promise.all([
      db.matches.where('season_id').equals(selectedSeason.id).count(),
      db.seasons.get(selectedSeason.id),
    ]);
    return Math.max(liveCount, season?.peak_match_count ?? 0);
  }, [selectedSeason?.id, matchLimit]);

  const selectedTeam = useLiveQuery(
    () => selectedSeason?.team_id ? db.teams.get(selectedSeason.team_id) : Promise.resolve(null),
    [selectedSeason?.team_id]
  );


  const players = useLiveQuery(
    () => selectedSeason
      ? db.players.where('team_id').equals(selectedSeason.team_id).filter((p) => p.is_active).toArray()
      : [],
    [selectedSeason?.team_id]
  );

  const savedLineups = useLiveQuery(
    () => selectedSeason
      ? db.saved_lineups.where('team_id').equals(selectedSeason.team_id).filter((l) => !l.archived).toArray()
      : [],
    [selectedSeason?.team_id]
  );

  // A match already being played can always be finished, on any plan and in any season.
  const continuingMatch = scheduledMatch?.status === MATCH_STATUS.IN_PROGRESS;
  const blockedByPlan = access.locked && !continuingMatch;
  // With passes on, the button stays live: tapping it re-checks with the server first.
  const startDisabled = blockedByPlan && !PASSES_ENABLED;
  const seasonHasEnded = selectedSeason?.status === 'ended' && !continuingMatch;

  const allOpponents = useLiveQuery(() => db.opponents.toArray(), []);

  // lockedOppId is set when the user picks an existing opponent from the autocomplete.
  // It is cleared whenever the text field changes after a selection.
  const [lockedOppId, setLockedOppId] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const opponentSuggestions = useMemo(() => {
    const q = opponent.trim().toLowerCase();
    if (!q || !allOpponents) return [];
    return allOpponents
      .filter(o => o.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [opponent, allOpponents]);

  const lockedOpponent = lockedOppId != null
    ? (allOpponents ?? []).find(o => o.id === lockedOppId) ?? null
    : null;

  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (scheduledMatch && !prefilled) {
      setOpponent(scheduledMatch.opponent_name ?? '');
      if (scheduledMatch.opponent_id) setLockedOppId(scheduledMatch.opponent_id);
      setOpponentAbbr(scheduledMatch.opponent_abbr ?? '');
      setConference(scheduledMatch.conference ?? 'non-con');
      setLocation(scheduledMatch.location ?? 'home');
      setMatchType(scheduledMatch.match_type ?? 'reg-season');
      setTournamentName(scheduledMatch.tournament_name ?? '');
      setTournamentRound(scheduledMatch.tournament_round ?? 'pool');
      if (scheduledMatch.match_type === 'tourney') setTourneySet3(scheduledMatch.last_set_score ?? 25);
      setPlayoffRound(scheduledMatch.playoff_round ?? '');
      setOppPlayoffSeed(scheduledMatch.opponent_playoff_seed != null ? String(scheduledMatch.opponent_playoff_seed) : '');
      setOpponentRecord(scheduledMatch.opponent_record ?? '');
      setOpponentMaxprepsRank(scheduledMatch.opponent_maxpreps_rank != null ? String(scheduledMatch.opponent_maxpreps_rank) : '');
      setPrefilled(true);
    }
  }, [scheduledMatch, prefilled]);

  // Normalize a jersey-color field that may be stored as a single string or an array of strings
  const toIds = (v) => Array.isArray(v) ? v : (v ? [v] : []);

  // When the selected team changes, reset jersey colors to first available if current pick isn't in the team's palette
  useEffect(() => {
    if (!selectedTeam) return;
    const teamIds   = toIds(selectedTeam.team_jersey_color);
    const liberoIds = toIds(selectedTeam.libero_jersey_color);
    if (teamIds.length   && !teamIds.includes(teamJerseyColor))     setTeamJerseyColor(teamIds[0]);
    if (liberoIds.length && !liberoIds.includes(liberoJerseyColor)) setLiberoJerseyColor(liberoIds[0]);
  }, [selectedTeam]); // eslint-disable-line react-hooks/exhaustive-deps -- intentional: only reset jersey colors when team changes, not on every color state update

  const applyLoadedLineup = (sl) => {
    setLineupState(sl.serve_order.map(String));
    setStartZone(sl.start_zone ?? 1);
    setLiberoId(sl.libero_player_id ? String(sl.libero_player_id) : '');
    setLibero2Id(sl.libero2_player_id ? String(sl.libero2_player_id) : '');
    setSlotPositions(sl.slot_positions ?? Array(6).fill(''));
    setStartFormations(sl.serve_receive_formations ?? null);
    setLoadPickerOpen(false);
  };

  // Upsert opponent — prefer the locked id from autocomplete selection,
  // fall back to case-insensitive name match, then create new.
  const resolveOpponent = async (name) => {
    let oppRecord = lockedOppId != null ? await db.opponents.get(lockedOppId) : null;
    if (!oppRecord) {
      const nameLower = name.trim().toLowerCase();
      const all = await db.opponents.toArray();
      oppRecord = all.find((o) => o.name.toLowerCase() === nameLower) ?? null;
    }
    if (!oppRecord) {
      const oppId = await db.opponents.add({ name: name.trim() });
      oppRecord = { id: oppId, name: name.trim() };
    }
    return oppRecord;
  };

  const handleManualSave = async (endedConfirmed = false) => {
    setError('');
    if (startDisabled) { setError(access.message); return; }
    if (!seasonId) { setError('Pick a team.'); return; }
    if (!opponent.trim()) { setError('Enter opponent name.'); return; }
    const parsedSets = manualSets.map((s) => ({
      ourScore: parseInt(s.ourScore, 10),
      oppScore: parseInt(s.oppScore, 10),
    }));
    if (parsedSets.some((s) => isNaN(s.ourScore) || isNaN(s.oppScore) || s.ourScore < 0 || s.oppScore < 0)) {
      setError('Enter valid scores for every set.');
      return;
    }
    if (seasonHasEnded && !endedConfirmed) { setEndedSeasonAction(() => () => handleManualSave(true)); return; }
    setSaving(true);
    const gate = await access.check();
    if (!gate.ok) { setError(gate.message); setSaving(false); return; }
    const { plan, matchLimit, passId } = gate;
    let trialServerConfirmed = false;
    try {
      if (!isMaster) {
        try {
          const { data, error } = await requestMatchSlot(passId);
          if (!error && data?.allowed === false) {
            setError(
              data.reason === 'inactive'
                ? 'Your plan is inactive. Upgrade to record matches.'
                : `Trial limit reached (${data.used}/${data.limit} matches). Upgrade to continue.`
            );
            setSaving(false);
            return;
          }
          if (!error && data?.used != null && plan === 'trial') {
            trialServerConfirmed = true;
            raiseTrialCreatedFloor(data.used);
            if (data.used === 4 || data.used >= data.limit) showUpgradeNudge(data.used, data.limit);
            else showToast(`Trial match ${data.used} of ${data.limit} used`, 'info');
          }
        } catch { /* offline — local check below will catch it */ }
      }

      const oppRecord = await resolveOpponent(opponent);

      const ourSetsWon = parsedSets.filter((s) => s.ourScore > s.oppScore).length;
      const oppSetsWon = parsedSets.filter((s) => s.oppScore > s.ourScore).length;

      const trialFloor = plan === 'trial' ? readTrialCreated() : 0;
      const matchId = await db.transaction('rw', [db.matches, db.seasons], async () => {
        const [liveCount, season, totalCount] = await Promise.all([
          db.matches.where('season_id').equals(Number(seasonId)).count(),
          db.seasons.get(Number(seasonId)),
          plan === 'trial' ? db.matches.count() : Promise.resolve(0),
        ]);
        const perSeasonPeak = Math.max(liveCount, season?.peak_match_count ?? 0);
        const effective = plan === 'trial'
          ? Math.max(totalCount, trialFloor)
          : perSeasonPeak;
        if (!isMaster && effective >= matchLimit) {
          const e = new Error('Match limit reached.');
          e.code = 'MATCH_LIMIT';
          throw e;
        }
        const id = await db.matches.add({
          season_id:              Number(seasonId),
          opponent_id:            oppRecord.id,
          opponent_name:          oppRecord.name,
          opponent_abbr:          opponentAbbr.trim().toUpperCase() || null,
          opponent_record:        opponentRecord.trim() || null,
          opponent_maxpreps_rank: opponentMaxprepsRank !== '' ? parseInt(opponentMaxprepsRank, 10) : null,
          status:                 MATCH_STATUS.COMPLETE,
          pv_token:               crypto.randomUUID(),
          format,
          last_set_score:         matchType === 'tourney' ? tourneySet3 : lastSetScore,
          location,
          conference,
          match_type:             matchType,
          tournament_name:        matchType === 'tourney' ? tournamentName.trim() || null : null,
          tournament_round:       matchType === 'tourney' ? tournamentRound : null,
          playoff_round:          matchType === 'ihsa-playoffs' ? playoffRound.trim() || null : null,
          opponent_playoff_seed:  matchType === 'ihsa-playoffs' && oppPlayoffSeed !== '' ? parseInt(oppPlayoffSeed, 10) : null,
          date:                   matchDateISO(matchDate),
          match_time:             matchTime || null,
          our_sets_won:           ourSetsWon,
          opp_sets_won:           oppSetsWon,
        });
        await db.seasons.update(Number(seasonId), { peak_match_count: perSeasonPeak + 1 });
        return id;
      });
      // Offline trial create the server didn't count — bump the local tally so a
      // later delete can't win the slot back.
      if (plan === 'trial' && !trialServerConfirmed) noteTrialMatchCreated();

      await db.sets.bulkAdd(
        parsedSets.map((s, i) => ({
          match_id:   matchId,
          set_number: i + 1,
          status:     'complete',
          our_score:  s.ourScore,
          opp_score:  s.oppScore,
        }))
      );

      const savedMatch = await db.matches.get(matchId);
      // Undo any "deleted" marker for this same game so the next sync keeps it.
      if (savedMatch) await clearMatchTombstone(savedMatch);
      navigate(`/matches/${matchId}/summary`);
      // Push right away instead of waiting for the next app-open/manual sync —
      // fire-and-forget, same pattern as the live-scoring finish flow.
      autoSaveBackup('match_end', { session, teamsAllowed, matchLimit, isMaster }).catch(() => {});
    } catch (err) {
      if (err.code === 'MATCH_LIMIT') { setError('This season has reached its match limit.'); return; }
      showToast('Failed to save match. Try again.', 'error');
      setError('Failed to save match. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleStart = async (endedConfirmed = false) => {
    setError('');
    if (startDisabled) { setError(access.message); return; }
    if (!seasonId) { setError('Pick a team.'); return; }
    if (!opponent.trim()) { setError('Enter opponent name.'); return; }
    if (lineup.some((id) => !id)) { setError('Assign a player to every position.'); return; }
    if (new Set(lineup).size !== lineup.length) { setError('Each player can only appear once in the lineup.'); return; }
    if (seasonHasEnded && !endedConfirmed) { setEndedSeasonAction(() => () => handleStart(true)); return; }

    setSaving(true);
    const gate = continuingMatch ? { ok: true, plan, matchLimit, passId: null } : await access.check();
    if (!gate.ok) { setError(gate.message); setSaving(false); return; }
    try {
      resetMatch();
      useMatchStore.setState({ serveSide: servingSide, teamJerseyColor, liberoJerseyColor });

      const oppRecord = await resolveOpponent(opponent);

      // If this wasn't reached via its own scheduled-match link (e.g. a
      // quick-start button instead of tapping the schedule card), check
      // whether a still-scheduled match already exists for this same
      // team/opponent/date and continue that record instead of creating a
      // fresh one. Keeps one real-world game as one match ID through its
      // whole scheduled → in-progress → complete lifecycle, so cross-device
      // sync recognizes it as the same game instead of two disconnected
      // records that can never reconcile with each other.
      let linkedMatchId     = keepsOwnTeam ? scheduledMatchId : null;
      let linkedMatchRecord = scheduledMatch;
      if (!linkedMatchId) {
        const existing = await db.matches
          .where('season_id').equals(Number(seasonId))
          .filter((m) => m.opponent_id === oppRecord.id
            && m.status === MATCH_STATUS.SCHEDULED
            && matchDay(m.date) === matchDate)
          .first();
        if (existing) {
          linkedMatchId     = existing.id;
          linkedMatchRecord = existing;
        }
      }

      // Shared fields for both the update (scheduled) and add (new) paths
      const matchPayload = {
        opponent_id:            oppRecord.id,
        opponent_name:          oppRecord.name,
        opponent_abbr:          opponentAbbr.trim().toUpperCase() || null,
        opponent_record:        opponentRecord.trim() || null,
        opponent_maxpreps_rank: opponentMaxprepsRank !== '' ? parseInt(opponentMaxprepsRank, 10) : null,
        status:                 MATCH_STATUS.IN_PROGRESS,
        format,
        last_set_score:         matchType === 'tourney' ? tourneySet3 : lastSetScore,
        location,
        conference,
        match_type:             matchType,
        tournament_name:        matchType === 'tourney' ? tournamentName.trim() || null : null,
        tournament_round:       matchType === 'tourney' ? tournamentRound : null,
        playoff_round:          matchType === 'ihsa-playoffs' ? playoffRound.trim() || null : null,
        opponent_playoff_seed:  matchType === 'ihsa-playoffs' && oppPlayoffSeed !== '' ? parseInt(oppPlayoffSeed, 10) : null,
        // Single chosen color per match (team rows store arrays of options) —
        // persisted so the live page can restore them after remount/reload
        team_jersey_color:      teamJerseyColor,
        libero_jersey_color:    liberoJerseyColor,
      };

      // Create or update match.
      // A slot was already confirmed with the server when this match was
      // scheduled, so starting it doesn't check again (that would double-charge
      // the trial counter for one match). Only a brand-new, unscheduled match
      // needs a check here. For trial the server check is best-effort: online it
      // confirms the slot, offline we fall through to the local "matches ever
      // created" tally below (which never drops when a match is deleted).
      let effectiveMatchId;
      let trialServerConfirmed = false;
      if (!isMaster && !linkedMatchId) {
        if (gate.plan === 'trial') {
          try {
            const slot = await consumeMatchSlotStrict();
            trialServerConfirmed = true;
            if (slot?.used != null) {
              raiseTrialCreatedFloor(slot.used);
              if (slot.used === 4 || slot.used >= slot.limit) showUpgradeNudge(slot.used, slot.limit);
              else showToast(`Trial match ${slot.used} of ${slot.limit} used`, 'info');
            }
          } catch (slotErr) {
            // Offline: fall through to the local tally check below, which caps a
            // trial at matchLimit (TRIAL_MATCH_LIMIT). A real server-confirmed
            // "limit reached" still blocks here.
            if (!slotErr.offline) throw slotErr;
          }
        } else {
          try {
            const { data, error } = await requestMatchSlot(gate.passId);
            if (!error && data?.allowed === false) {
              const e = new Error(
                data.reason === 'inactive'
                  ? 'Your plan is inactive. Upgrade to record matches.'
                  : `Match limit reached (${data.used}/${data.limit} matches). Upgrade to continue.`
              );
              e.code = 'MATCH_LIMIT';
              throw e;
            }
          } catch (rpcErr) {
            if (rpcErr.code === 'MATCH_LIMIT') throw rpcErr;
            // offline — local check below will catch it
          }
        }
      }
      if (linkedMatchId) {
        await db.matches.update(linkedMatchId, {
          ...matchPayload,
          pv_token: linkedMatchRecord?.pv_token ?? crypto.randomUUID(),
          date:     linkedMatchRecord?.date ?? todayMatchDateISO(),
        });
        effectiveMatchId = linkedMatchId;
      } else {
        const trialFloor = gate.plan === 'trial' ? readTrialCreated() : 0;
        effectiveMatchId = await db.transaction('rw', [db.matches, db.seasons], async () => {
          const [liveCount, season, totalCount] = await Promise.all([
            db.matches.where('season_id').equals(Number(seasonId)).count(),
            db.seasons.get(Number(seasonId)),
            gate.plan === 'trial' ? db.matches.count() : Promise.resolve(0),
          ]);
          const perSeasonPeak = Math.max(liveCount, season?.peak_match_count ?? 0);
          const effective = gate.plan === 'trial'
            ? Math.max(totalCount, trialFloor)
            : perSeasonPeak;
          if (!isMaster && effective >= gate.matchLimit) {
            const e = new Error('Match limit reached.');
            e.code = 'MATCH_LIMIT';
            throw e;
          }
          const id = await db.matches.add({
            ...matchPayload,
            season_id:  Number(seasonId),
            pv_token:   crypto.randomUUID(),
            date:       matchDateISO(matchDate),
            match_time: matchTime || null,
          });
          await db.seasons.update(Number(seasonId), { peak_match_count: perSeasonPeak + 1 });
          return id;
        });
        // Offline trial create the server didn't count — bump the local tally so
        // a later delete can't win the slot back.
        if (gate.plan === 'trial' && !trialServerConfirmed) noteTrialMatchCreated();
      }

      // Remove any orphaned in-progress sets from a previous back-and-restart cycle
      const orphanedSets = await db.sets
        .where('match_id').equals(effectiveMatchId)
        .filter((s) => s.status === SET_STATUS.IN_PROGRESS)
        .toArray();
      for (const orphan of orphanedSets) {
        const [hasContacts, hasRallies] = await Promise.all([
          db.contacts.where('set_id').equals(orphan.id).count(),
          db.rallies.where('set_id').equals(orphan.id).count(),
        ]);
        if (!hasContacts && !hasRallies) {
          await db.lineups.where('set_id').equals(orphan.id).delete();
          await db.sets.delete(orphan.id);
        }
      }

      // Create first set. Rotation number is derived purely from where Player I starts.
      const setId = await db.sets.add({
        match_id:         effectiveMatchId,
        set_number:       1,
        status:           SET_STATUS.IN_PROGRESS,
        our_score:        0,
        opp_score:        0,
        libero_player_id:  liberoId  ? Number(liberoId)  : null,
        libero2_player_id: libero2Id ? Number(libero2Id) : null,
        start_rotation:   rotationFromStartZone(startZone),
        serving_first:    servingSide, // persisted so the live page survives remount/reload
        ...(startFormations ? { serve_receive_formations: startFormations } : {}),
      });

      // Write lineup rows: position = court zone based on where Player I starts
      await db.lineups.bulkAdd(
        lineup.map((playerId, i) => ({
          set_id:         setId,
          player_id:      Number(playerId),
          position:       serveOrderToZone(i, startZone),  // court zone 1-6
          serve_order:    i + 1,                           // serve order 1-6 (I=1 … VI=6)
          position_label: slotPositions[i] || '',
        }))
      );

      const savedMatch = await db.matches.get(effectiveMatchId);
      // Undo any "deleted" marker for this same game so the next sync keeps it.
      if (savedMatch) await clearMatchTombstone(savedMatch);
      navigate(`/matches/${effectiveMatchId}/live`);
    } catch (err) {
      if (err.code === 'MATCH_LIMIT') { setError(err.message || 'This season has reached its match limit.'); return; }
      showToast('Failed to create match. Try again.', 'error');
      setError('Failed to create match. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pb-8">
      <PageHeader title="New Match" backTo="/" />

      <div className="p-4 md:p-6 space-y-5 max-w-lg mx-auto">

        {blockedByPlan && (
          <div className="rounded-xl border border-red-700/50 bg-red-900/20 px-4 py-3">
            <p className="text-sm text-red-300">
              {access.message}{' '}
              <a href="/upgrade" className="underline font-semibold">{PASSES_ENABLED ? 'See Season Passes.' : 'See plans.'}</a>
            </p>
          </div>
        )}
        {seasonHasEnded && !blockedByPlan && (
          <div className="rounded-xl border border-amber-700/50 bg-amber-900/20 px-4 py-3">
            <p className="text-sm text-amber-300">This season has ended. Any game you add will count toward it.</p>
          </div>
        )}

        {/* Season match limit warning — skipped when starting an already-scheduled
            match, since that match's slot was already accounted for. */}
        {!isMaster && !startingScheduled && selectedSeason && seasonMatchCount !== undefined && seasonMatchCount >= matchLimit && (
          <div className="rounded-xl border border-red-700/50 bg-red-900/20 px-4 py-3">
            <p className="text-sm text-red-300">
              {plan === 'trial' ? (
                <>
                  Your trial has reached the <span className="font-black">{matchLimit}-match</span> limit.{' '}
                  <a href="/upgrade" className="underline font-semibold">{PASSES_ENABLED ? 'Get a Season Pass to continue.' : 'Upgrade to continue.'}</a>
                </>
              ) : (
                <>This season has reached its <span className="font-black">{matchLimit}-match</span> limit.</>
              )}
            </p>
          </div>
        )}
        {!isMaster && !startingScheduled && selectedSeason && seasonMatchCount !== undefined && seasonMatchCount >= Math.floor(matchLimit * 0.9) && seasonMatchCount < matchLimit && (
          <div className="rounded-xl border border-amber-700/50 bg-amber-900/20 px-4 py-3">
            <p className="text-sm text-amber-300">
              {plan === 'trial'
                ? <>Trial match <span className="font-black">{seasonMatchCount + 1} of {matchLimit}</span>.</>
                : <>Match <span className="font-black">{seasonMatchCount + 1} of {matchLimit}</span> this season.</>}
            </p>
          </div>
        )}

        {/* Team — filled in from the dashboard, always shown so a wrong team is easy to spot */}
        <div>
          <div className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
            {teamLoading || (selectedSeason && !changingTeam) ? 'Recording for' : 'Which team is this for?'}
          </div>
          {teamLoading ? <div className="h-[56px] bg-surface rounded-lg" /> : selectedSeason && !changingTeam ? (
            <div className="flex items-center gap-3 bg-surface border-2 border-primary rounded-lg px-3 py-2">
              <div className="flex-1 min-w-0">
                <div className="text-lg font-black text-white leading-tight">{selectedSeason.teamLabel}</div>
                <div className="text-xs text-slate-400">{selectedSeason.name ?? selectedSeason.year} season</div>
              </div>
              {!keepsOwnTeam && seasons.length > 1 && (
                <button
                  type="button"
                  onClick={() => setChangingTeam(true)}
                  className="shrink-0 px-3 py-2 text-sm font-semibold text-primary hover:text-orange-300 transition-colors"
                >
                  Change
                </button>
              )}
            </div>
          ) : (
            <select
              aria-label="Which team is this for?"
              value={seasonId}
              onChange={(e) => {
                setChangingTeam(false);
                if (!e.target.value || e.target.value === seasonId) return;
                setPickedSeasonId(e.target.value);
                setLineupState(Array(6).fill('')); setSlotPositions(Array(6).fill('')); setLiberoId(''); setLibero2Id(''); setStartFormations(null);
              }}
              onBlur={() => setChangingTeam(false)}
              className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
            >
              <option value="">Pick a team…</option>
              {seasons.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.teamLabel} — {s.name ?? s.year}{s.status === 'ended' ? ' (ended)' : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Opponent */}
        <div>
          <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
            Opponent
          </label>
          <div className="relative flex gap-2 items-start">
            <div className="flex-1 relative">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={opponent}
                  onChange={(e) => {
                    setOpponent(e.target.value);
                    setLockedOppId(null);
                    setShowSuggestions(true);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  placeholder="Opponent team name"
                  className={`w-full bg-surface border text-white rounded-lg px-3 py-2 text-sm focus:outline-none placeholder:text-slate-600
                    ${lockedOppId != null ? 'border-emerald-500' : 'border-slate-600 focus:border-primary'}`}
                />
                <OppLogo name={opponent} className="h-7 w-auto max-w-[2.25rem] shrink-0" />
                {lockedOppId != null && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-400 text-sm">✓</span>
                )}
              </div>
              {lockedOppId != null && (
                <p className="text-[10px] text-emerald-400 mt-0.5 px-1">Linked to existing opponent — stats will merge.</p>
              )}
              {showSuggestions && opponentSuggestions.length > 0 && (
                <div className="absolute z-20 top-full left-0 right-0 mt-1 bg-slate-800 border border-slate-600 rounded-lg overflow-hidden shadow-xl">
                  {opponentSuggestions.map(opp => (
                    <button
                      key={opp.id}
                      type="button"
                      onMouseDown={() => {
                        setOpponent(opp.name);
                        setLockedOppId(opp.id);
                        setShowSuggestions(false);
                      }}
                      className="w-full text-left px-3 py-2 text-sm text-white hover:bg-slate-700 border-b border-slate-700/50 last:border-0"
                    >
                      {opp.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {lockedOpponent && (
              <button
                type="button"
                onClick={() => navigate(`/opponents/${lockedOpponent.id}`)}
                className="text-xs font-semibold text-primary hover:text-orange-300 whitespace-nowrap transition-colors pt-2.5"
              >
                Scout ›
              </button>
            )}
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-[10px] text-slate-500 uppercase tracking-wide leading-none">Abbr</span>
              <input
                type="text"
                value={opponentAbbr}
                onChange={(e) => setOpponentAbbr(e.target.value.toUpperCase().slice(0, 3))}
                placeholder="OPP"
                maxLength={3}
                className="w-[56px] bg-surface border border-slate-600 text-white rounded-lg px-2 py-2 text-sm text-center font-bold uppercase tracking-widest focus:outline-none focus:border-primary placeholder:text-slate-600"
              />
            </div>
          </div>
        </div>

        {/* Opponent record + MaxPreps rank */}
        <div className="flex gap-2">
          <div className="flex-1 min-w-0">
            <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
              Record <span className="normal-case font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={opponentRecord}
              onChange={(e) => setOpponentRecord(e.target.value)}
              placeholder="ex: 12-3"
              className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder:text-slate-600"
            />
          </div>
          <div className="flex-1 min-w-0">
            <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
              MaxPreps Rank <span className="normal-case font-normal">(opt)</span>
            </label>
            <input
              type="number"
              min={1}
              value={opponentMaxprepsRank}
              onChange={(e) => setOpponentMaxprepsRank(e.target.value)}
              placeholder="ex: 42"
              className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder:text-slate-600"
            />
          </div>
        </div>

        {/* Conference */}
        <div>
          <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
            Opponent Type
          </label>
          <div className="flex gap-2">
            {[['conference', 'Conference'], ['non-con', 'Non-Con']].map(([val, label]) => (
              <button
                key={val}
                onClick={() => setConference(val)}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                  ${conference === val
                    ? 'bg-primary text-white border-primary'
                    : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Location */}
        <div>
          <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
            Location
          </label>
          <div className="flex gap-2">
            {['home', 'away', 'neutral'].map((loc) => (
              <button
                key={loc}
                onClick={() => setLocation(loc)}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                  ${location === loc
                    ? 'bg-primary text-white border-primary'
                    : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                  }`}
              >
                {loc.charAt(0).toUpperCase() + loc.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* Match Type */}
        <div>
          <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
            Match Type
          </label>
          <div className="flex gap-2">
            {[['reg-season', 'Reg Season'], ['tourney', 'Tourney'], ['ihsa-playoffs', playoffLabel], ['exhibition', 'Exhibition']].map(([val, label]) => (
              <button
                key={val}
                onClick={() => setMatchType(val)}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                  ${matchType === val
                    ? 'bg-primary text-white border-primary'
                    : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Tournament Name + Round — only shown when match type is Tourney */}
        {matchType === 'tourney' && (
          <>
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                Tournament Name <span className="text-slate-500 normal-case font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={tournamentName}
                onChange={(e) => setTournamentName(e.target.value)}
                placeholder="ex: Holiday Classic, IHSA Sectional…"
                className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                Round
              </label>
              <div className="flex gap-2">
                {[['pool', 'Pool Play'], ['bracket', 'Bracket / Playoffs']].map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setTournamentRound(val)}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                      ${tournamentRound === val
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                      }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                Set 3 Score To
              </label>
              <div className="flex gap-2">
                {[25, 15].map((pts) => (
                  <button
                    key={pts}
                    onClick={() => setTourneySet3(pts)}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                      ${tourneySet3 === pts
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                      }`}
                  >
                    {pts}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Playoff Round — only shown when match type is IHSA Playoffs */}
        {matchType === 'ihsa-playoffs' && (
          <div>
            <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
              Playoff Round
            </label>
            <input
              type="text"
              value={playoffRound}
              onChange={(e) => setPlayoffRound(e.target.value)}
              placeholder="ex: Regional, Sectional, Super-Sectional, State…"
              className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
            />
          </div>
        )}

        {matchType === 'ihsa-playoffs' && (
          <div>
            <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
              Opponent Playoff Seed
            </label>
            <input
              type="number"
              min="1"
              value={oppPlayoffSeed}
              onChange={(e) => setOppPlayoffSeed(e.target.value)}
              placeholder="ex: 3"
              className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary placeholder-slate-500"
            />
          </div>
        )}

        {/* Date & Time — only shown when creating a brand-new match, not from a pre-scheduled one */}
        {!scheduledMatchId && (
          <div>
            <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
              Match Date & Time
            </label>
            <div className="flex gap-2">
              <input
                type="date"
                value={matchDate}
                onChange={(e) => setMatchDate(e.target.value)}
                className="flex-1 bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
              />
              <input
                type="time"
                value={matchTime}
                onChange={(e) => setMatchTime(e.target.value)}
                className="w-32 bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>
        )}

        {/* Serve / Serve-Rec */}
        <div>
          <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
            Set 1 Start
          </label>
          <div className="flex gap-2">
            {[SIDE.US, SIDE.THEM].map((side) => (
              <button
                key={side}
                onClick={() => setServingSide(side)}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                  ${servingSide === side
                    ? 'bg-primary text-white border-primary'
                    : 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                  }`}
              >
                {side === SIDE.US ? 'Serving' : 'Serve Rec'}
              </button>
            ))}
          </div>
        </div>

        {/* Jersey colors — options filtered to team's saved palette, fallback to all */}
        {(() => {
          const ALL_COLORS = [
            { id: 'black',  label: 'Black',  bg: '#111827', border: '#374151' },
            { id: 'white',  label: 'White',  bg: '#f8fafc', border: '#94a3b8' },
            { id: 'gray',   label: 'Gray',   bg: '#94a3b8', border: '#64748b' },
            { id: 'red',    label: 'Red',    bg: '#dc2626', border: '#ef4444' },
            { id: 'orange', label: 'Orange', bg: '#ea580c', border: '#e8530b' },
            { id: 'yellow', label: 'Yellow', bg: '#ca8a04', border: '#eab308' },
            { id: 'green',  label: 'Green',  bg: '#16a34a', border: '#22c55e' },
            { id: 'blue',   label: 'Blue',   bg: '#1d4ed8', border: '#3b82f6' },
            { id: 'purple', label: 'Purple', bg: '#7c3aed', border: '#a855f7' },
            { id: 'pink',   label: 'Pink',   bg: '#db2777', border: '#ec4899' },
          ];
          const teamIds   = toIds(selectedTeam?.team_jersey_color);
          const liberoIds = toIds(selectedTeam?.libero_jersey_color);
          const teamColors   = teamIds.length   ? ALL_COLORS.filter(c => teamIds.includes(c.id))   : ALL_COLORS;
          const liberoColors = liberoIds.length ? ALL_COLORS.filter(c => liberoIds.includes(c.id)) : ALL_COLORS;
          const Picker = ({ label, value, onChange, colors }) => (
            <div>
              <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">{label}</label>
              <div className="flex flex-wrap gap-2">
                {colors.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onChange(c.id)}
                    className="flex flex-col items-center gap-1 py-2 px-3 rounded-lg border transition-colors"
                    style={{
                      borderColor: value === c.id ? 'var(--color-primary)' : c.border,
                      boxShadow:   value === c.id ? '0 0 0 2px var(--color-primary)' : 'none',
                    }}
                  >
                    <span className="w-6 h-6 rounded-full block" style={{ background: c.bg, border: `1px solid ${c.border}` }} />
                    <span className="text-[11px] text-slate-400 leading-none">{c.label}</span>
                  </button>
                ))}
              </div>
            </div>
          );
          return (
            <>
              <Picker label="Team Jersey Color"  value={teamJerseyColor}   onChange={setTeamJerseyColor}   colors={teamColors} />
              <Picker label="Libero Jersey Color" value={liberoJerseyColor} onChange={setLiberoJerseyColor} colors={liberoColors} />
            </>
          );
        })()}

        {!manualEntry && (
          <>
            {/* Load saved lineup */}
            {selectedSeason && (savedLineups ?? []).length > 0 && (
              <div>
                <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
                  Saved Lineups
                </label>
                {loadPickerOpen ? (
                  <div className="space-y-2">
                    {savedLineups.map((sl) => (
                      <button
                        key={sl.id}
                        onClick={() => applyLoadedLineup(sl)}
                        className="w-full text-left bg-surface border border-slate-600 hover:border-primary rounded-lg px-4 py-3 transition-colors"
                      >
                        <span className="font-semibold text-white">{sl.name}</span>
                        <span className="block text-xs text-slate-400 mt-0.5">
                          {sl.serve_order.map((pid) => {
                            const p = (players ?? []).find((pl) => String(pl.id) === String(pid));
                            return p ? `#${p.jersey_number} ${p.name}` : '?';
                          }).join(' · ')}
                        </span>
                      </button>
                    ))}
                    <button
                      onClick={() => setLoadPickerOpen(false)}
                      className="w-full py-2 text-sm text-slate-500 hover:text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setLoadPickerOpen(true)}
                    className="w-full py-2 rounded-lg text-sm font-semibold border border-slate-600 text-slate-300 hover:border-slate-400 bg-surface transition-colors"
                  >
                    Load Saved Lineup
                  </button>
                )}
              </div>
            )}

            {/* Lineup builder */}
            {selectedSeason && (players ?? []).length === 0 && (
              <p className="text-sm text-slate-500 text-center py-4">
                No players on this roster yet — add players to the team before setting a lineup.
              </p>
            )}
            {selectedSeason && (players ?? []).length > 0 && (
              <LineupForm
                lineup={lineup}
                setLineup={setLineupState}
                slotPositions={slotPositions}
                setSlotPositions={setSlotPositions}
                startZone={startZone}
                setStartZone={setStartZone}
                liberoId={liberoId}
                setLiberoId={setLiberoId}
                libero2Id={libero2Id}
                setLibero2Id={setLibero2Id}
                players={players}
              />
            )}
          </>
        )}

        {/* Divider + Manual Entry toggle */}
        <div className="border-t border-slate-700 pt-4">
          <button
            type="button"
            onClick={() => { setManualEntry((v) => !v); setError(''); }}
            className="w-full py-2 rounded-lg text-sm font-semibold border border-slate-600 text-slate-400 hover:text-slate-200 hover:border-slate-400 bg-surface transition-colors"
          >
            {manualEntry ? '← Back to stat tracking' : 'Log result only (no stats)'}
          </button>
        </div>

        {/* Manual set score entry */}
        {manualEntry && (
          <div className="space-y-3">
            <label className="block text-xs text-slate-400 font-semibold uppercase tracking-wide">
              Set Scores
            </label>
            {manualSets.map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500 w-5 shrink-0">S{i + 1}</span>
                <input
                  type="number" min="0" value={s.ourScore} placeholder="Us"
                  onChange={(e) => {
                    const next = [...manualSets];
                    next[i] = { ...next[i], ourScore: e.target.value };
                    setManualSets(next);
                  }}
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm text-center font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-slate-500 font-black shrink-0">–</span>
                <input
                  type="number" min="0" value={s.oppScore} placeholder="Them"
                  onChange={(e) => {
                    const next = [...manualSets];
                    next[i] = { ...next[i], oppScore: e.target.value };
                    setManualSets(next);
                  }}
                  className="w-full bg-surface border border-slate-600 text-white rounded-lg px-3 py-2 text-sm text-center font-bold focus:outline-none focus:border-primary"
                />
                {manualSets.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setManualSets((prev) => prev.filter((_, j) => j !== i))}
                    className="text-slate-600 hover:text-red-400 text-lg leading-none shrink-0 transition-colors"
                    title="Remove set"
                  >×</button>
                )}
              </div>
            ))}
            {manualSets.length < (format === FORMAT.BEST_OF_5 ? 5 : 3) && (
              <button
                type="button"
                onClick={() => setManualSets((prev) => [...prev, { ourScore: '', oppScore: '' }])}
                className="w-full py-2 rounded-lg text-sm font-semibold border border-dashed border-slate-600 text-slate-500 hover:text-slate-300 hover:border-slate-400 transition-colors"
              >
                + Add Set
              </button>
            )}
          </div>
        )}

        {/* Error */}
        {error && <p className="text-red-400 text-sm">{error}</p>}

        {/* Primary action */}
        {manualEntry ? (
          <Button size="lg" className="w-full" disabled={saving || startDisabled || (!isMaster && seasonMatchCount >= matchLimit)} onClick={() => handleManualSave()}>
            {saving ? 'Saving…' : 'Save Match'}
          </Button>
        ) : (
          <Button size="lg" className="w-full" disabled={saving || startDisabled || (!isMaster && !startingScheduled && seasonMatchCount >= matchLimit)} onClick={() => handleStart()}>
            {saving ? 'Creating…' : 'Start Match'}
          </Button>
        )}
      </div>

      {endedSeasonAction && (
        <ConfirmDialog
          title="Season Has Ended"
          message={startingScheduled ? 'This season has ended. Start this game anyway?' : 'This season has ended. Add a game anyway?'}
          confirmLabel={startingScheduled ? 'Start Game' : 'Add Game'}
          onConfirm={() => { const run = endedSeasonAction; setEndedSeasonAction(null); run(); }}
          onCancel={() => setEndedSeasonAction(null)}
        />
      )}
    </div>
  );
}
