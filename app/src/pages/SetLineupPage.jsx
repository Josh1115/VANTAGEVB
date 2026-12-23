import { useEffect, useRef, useState } from 'react';
import { useUiStore, selectShowToast } from '../store/uiStore';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { useMatchStore } from '../store/matchStore';
import { SET_STATUS, SIDE, FORMAT } from '../constants';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui/Button';
import { serveOrderToZone, rotationFromStartZone } from '../components/court/courtZones';
import { LineupForm } from '../components/match/LineupForm';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { LineupStatsBoard, LineupRotationBoard, LineupScoreLine, LineupSetRecap } from '../components/match/LineupStatsBoard';

export function SetLineupPage() {
  const { matchId: matchIdParam } = useParams();
  const navigate       = useNavigate();
  const [searchParams] = useSearchParams();
  const revisingSetId  = searchParams.get('setId') ? parseInt(searchParams.get('setId'), 10) : null;
  const isRevising     = searchParams.get('revise') === '1';
  const showToast      = useUiStore(selectShowToast);
  const setLineup     = useMatchStore((s) => s.setLineup);
  const setLibero     = useMatchStore((s) => s.setLibero);
  const setLibero2    = useMatchStore((s) => s.setLibero2);
  const storeServeSide = useMatchStore((s) => s.serveSide);

  const topRef = useRef(null); // the set picker, top of the form

  const [allSets,   setAllSets]   = useState([]);
  const [maxSets,   setMaxSets]   = useState(3);
  const [setId,     setSetId]     = useState(null);
  const [setNumber, setSetNumber] = useState(null);
  const [teamId,    setTeamId]    = useState(null);

  // lineup[i] = playerId string for serve order i+1 (I=0 … VI=5)
  const [lineup,        setLineupState]   = useState(Array(6).fill(''));
  // slotPositions[i] = position label override for serve slot i
  const [slotPositions, setSlotPositions] = useState(Array(6).fill(''));
  const [startZone, setStartZone]  = useState(1);
  const [liberoId,  setLiberoId]   = useState('');
  const [libero2Id, setLibero2Id]  = useState('');
  const [servingSide, setServingSide] = useState(storeServeSide ?? SIDE.US);
  const [saving,    setSaving]     = useState(false);
  const [error,     setError]      = useState('');
  const [loadPickerOpen, setLoadPickerOpen] = useState(false);
  const [pendingFormations,  setPendingFormations]  = useState(null);
  const [pendingPlannedSubs, setPendingPlannedSubs] = useState(null);
  const [useFormations,      setUseFormations]      = useState(true);

  const matchId = parseInt(matchIdParam, 10);

  useEffect(() => {
    if (!matchId) return;
    async function load() {
      try {
      const match = await db.matches.get(matchId);
      if (!match) { navigate('/', { replace: true }); return; } // deleted, or an old link

      const season = match.season_id ? await db.seasons.get(match.season_id) : null;
      const team   = season?.team_id  ? await db.teams.get(season.team_id)   : null;
      if (team) setTeamId(team.id);
      setMaxSets(match.format === FORMAT.BEST_OF_5 ? 5 : 3);

      const sets = await db.sets.where('match_id').equals(matchId).sortBy('set_number');
      setAllSets(sets);

      const currentSet = revisingSetId
        ? sets.find((s) => s.id === revisingSetId)
        : (sets.find((s) => s.status === SET_STATUS.IN_PROGRESS) ?? sets[sets.length - 1]);
      if (!currentSet) { // this set was deleted, or the match isn't set up yet
        navigate(sets.length ? `/matches/${matchId}/summary` : `/matches/new?match=${matchId}`, { replace: true });
        return;
      }

      await loadSetData(currentSet);
      } catch (err) {
        void err;
        setError('Failed to load lineup data. Please go back and try again.');
      }
    }
    load();
  }, [matchId, revisingSetId, navigate]);

  async function loadSetData(set) {
    setSetId(set.id);
    setSetNumber(set.set_number);

    // Reset form state
    setLineupState(Array(6).fill(''));
    setSlotPositions(Array(6).fill(''));
    setStartZone(1);
    setLiberoId('');
    setLibero2Id('');

    // Pre-populate form with the existing lineup for this set
    const existingRows = await db.lineups.where('set_id').equals(set.id).toArray();
    if (existingRows.length > 0) {
      const preLineup = Array(6).fill('');
      const prePositions = Array(6).fill('');
      existingRows.forEach((row) => {
        preLineup[row.serve_order - 1] = String(row.player_id);
        prePositions[row.serve_order - 1] = row.position_label ?? '';
      });
      setLineupState(preLineup);
      setSlotPositions(prePositions);
      const firstRow = existingRows.find((r) => r.serve_order === 1);
      if (firstRow) setStartZone(firstRow.position);
    }

    // Who served first: what this set has on record. A new set starts from the live
    // page's side; a finished set with nothing on record stays unanswered.
    setServingSide(set.serving_first
      ?? (set.status === SET_STATUS.COMPLETE ? null : useMatchStore.getState().serveSide ?? SIDE.US));

    // Pre-populate libero(s) if set
    if (set.libero_player_id) {
      setLiberoId(String(set.libero_player_id));
    }
    if (set.libero2_player_id) {
      setLibero2Id(String(set.libero2_player_id));
    }
  }

  const players = useLiveQuery(
    () => teamId
      ? db.players.where('team_id').equals(teamId).filter((p) => p.is_active).toArray()
      : [],
    [teamId]
  );

  const savedLineups = useLiveQuery(
    () => teamId ? db.saved_lineups.where('team_id').equals(teamId).filter((l) => !l.archived).toArray() : [],
    [teamId]
  );

  const applySavedLineup = (sl) => {
    setLineupState(sl.serve_order.map(String));
    setStartZone(sl.start_zone ?? 1);
    setLiberoId(sl.libero_player_id ? String(sl.libero_player_id) : '');
    setLibero2Id(sl.libero2_player_id ? String(sl.libero2_player_id) : '');
    setSlotPositions(sl.slot_positions ?? Array(6).fill(''));
    setPendingFormations(sl.serve_receive_formations ?? null);
    setPendingPlannedSubs(sl.planned_subs ?? null);
    setUseFormations(true);
    setLoadPickerOpen(false);
  };

  const handleConfirm = async () => {
    setError('');
    if (lineup.some((id) => !id)) { setError('Assign a player to every position.'); return; }
    const filled = lineup.filter(Boolean);
    if (new Set(filled).size !== filled.length) { setError('Each player can only appear once in the lineup.'); return; }
    if (!setId) return;

    // Fixing a finished set while the next one waits for its lineup: save it, then
    // come back for the next set. Going live from here would open an empty court.
    const finished = !isRevising && allSets.find((s) => s.id === setId)?.status === SET_STATUS.COMPLETE;
    const nextSet  = finished ? allSets.find((s) => s.status === SET_STATUS.IN_PROGRESS) : null;

    setSaving(true);
    // Rotation number is derived purely from where Player I starts.
    const startRotation = rotationFromStartZone(startZone);
    try {
      // Update set with libero designation + optional formation/sub data
      await db.sets.update(setId, {
        libero_player_id:         liberoId  ? Number(liberoId)  : null,
        libero2_player_id:        libero2Id ? Number(libero2Id) : null,
        // A finished set keeps the ones it was played with unless a saved lineup was loaded.
        ...(finished && !pendingFormations  ? {} : { serve_receive_formations: (useFormations && pendingFormations) ? pendingFormations : null }),
        ...(finished && !pendingPlannedSubs ? {} : { planned_subs: pendingPlannedSubs }),
        start_rotation:           startRotation,
        ...(servingSide ? { serving_first: servingSide } : {}), // persisted so the live page survives remount/reload
      });

      // Replace existing lineup rows for this set
      await db.lineups.where('set_id').equals(setId).delete();
      await db.lineups.bulkAdd(
        lineup.map((playerId, i) => ({
          set_id:         setId,
          player_id:      Number(playerId),
          position:       serveOrderToZone(i, startZone),
          serve_order:    i + 1,
          position_label: slotPositions[i] || '',
        }))
      );

      if (nextSet) {
        const sets = await db.sets.where('match_id').equals(matchId).sortBy('set_number');
        setAllSets(sets);
        setPendingFormations(null);
        setPendingPlannedSubs(null);
        await loadSetData(sets.find((s) => s.id === nextSet.id) ?? nextSet);
        showToast(`Set ${setNumber} lineup saved. Now set the lineup for Set ${nextSet.set_number}.`, 'success');
        topRef.current?.scrollIntoView({ block: 'center' });
        return;
      }

      // Update store so live page has the corrected lineup immediately
      const playerObjs = await db.players.bulkGet(lineup.map(Number));
      const storeLineup = lineup
        .map((pid, i) => {
          const p = playerObjs[i];
          return {
            position:      serveOrderToZone(i, startZone),
            serveOrder:    i + 1,
            playerId:      Number(pid),
            playerName:    p?.name ?? '',
            jersey:        p?.jersey_number ?? '',
            positionLabel: slotPositions[i] || p?.position || '',
            year:          p?.year ?? '',
          };
        })
        .sort((a, b) => a.position - b.position);

      setLineup(storeLineup, startRotation);
      if (liberoId) {
        const liberoPlayer = await db.players.get(Number(liberoId));
        setLibero(Number(liberoId), liberoPlayer?.name ?? '', liberoPlayer?.jersey_number ?? '');
      }
      if (libero2Id) {
        const libero2Player = await db.players.get(Number(libero2Id));
        setLibero2(Number(libero2Id), libero2Player?.name ?? '', libero2Player?.jersey_number ?? '');
      }
      useMatchStore.setState({ serveSide: servingSide });

      if (isRevising && revisingSetId) {
        navigate(`/matches/${matchId}/live?revise=1&setId=${revisingSetId}`);
      } else {
        navigate(`/matches/${matchId}/live`);
      }
    } catch {
      showToast('Failed to save lineup. Try again.', 'error');
      setError('Failed to save lineup. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const showBoard = setNumber >= 2;
  // If a stat box ever fails, show this instead — the lineup + Save keep working.
  const boxFallback = (
    <p className="bg-surface rounded-xl border border-slate-700 px-4 py-3 text-xs text-slate-400">
      Couldn't load these stats. Your lineup still works.
    </p>
  );

  if (!setNumber) {
    return (
      <div className="h-screen bg-bg flex items-center justify-center">
        <span className="text-slate-400 text-sm">Loading set…</span>
      </div>
    );
  }

  return (
    <div className={showBoard ? 'pb-8 lg:pb-0 lg:h-dvh lg:flex lg:flex-col' : 'pb-8'}>
      <PageHeader title={`Set ${setNumber} Lineup`} />

      <div className={showBoard
        ? 'p-4 md:p-6 lg:py-0 max-w-lg lg:max-w-6xl lg:w-full mx-auto lg:flex-1 lg:min-h-0 lg:grid lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-6'
        : 'p-4 md:p-6 max-w-lg mx-auto'}>
      {showBoard && (
        <div className="mb-5 lg:mb-0 lg:order-2 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:py-6 space-y-4">
          <ErrorBoundary fallback={boxFallback}><LineupScoreLine matchId={matchId} setNumber={setNumber} /></ErrorBoundary>
          <ErrorBoundary fallback={boxFallback}><LineupStatsBoard matchId={matchId} setNumber={setNumber} players={players} /></ErrorBoundary>
          <ErrorBoundary fallback={boxFallback}><LineupRotationBoard matchId={matchId} setNumber={setNumber} players={players} /></ErrorBoundary>
          <ErrorBoundary fallback={boxFallback}><LineupSetRecap matchId={matchId} setNumber={setNumber} players={players} /></ErrorBoundary>
        </div>
      )}
      <div className={showBoard ? 'space-y-5 lg:order-1 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:py-6' : 'space-y-5'}>

        {/* Set selector — always 3 fixed buttons */}
        <div ref={topRef}>
          <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
            Set
          </label>
          <div className="flex gap-2">
            {Array.from({ length: maxSets }, (_, i) => i + 1).map((num) => {
              const s = allSets.find((x) => x.set_number === num);
              const isActive = setId === s?.id;
              const exists   = !!s;
              return (
                <button
                  key={num}
                  onClick={() => exists && loadSetData(s)}
                  disabled={!exists}
                  className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors
                    ${isActive
                      ? 'bg-primary text-white border-primary'
                      : exists
                        ? 'bg-surface text-slate-300 border-slate-600 hover:border-slate-400'
                        : 'bg-surface text-slate-600 border-slate-700 cursor-not-allowed'
                    }`}
                >
                  Set {num}
                  {s?.status === SET_STATUS.IN_PROGRESS && (
                    <span className="ml-1 text-[10px] text-emerald-400">●</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Load saved lineup */}
        {(savedLineups ?? []).length > 0 && (
          <div>
            <label className="block text-xs text-slate-400 mb-1 font-semibold uppercase tracking-wide">
              Saved Lineups
            </label>
            {loadPickerOpen ? (
              <div className="space-y-2">
                {savedLineups.map((sl) => (
                  <button
                    key={sl.id}
                    onClick={() => applySavedLineup(sl)}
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

        {/* Opt-in toggle for saved formation data */}
        {pendingFormations && (
          <div className="bg-surface rounded-xl px-4 py-3 space-y-2">
            <p className="text-xs text-slate-400 font-semibold uppercase tracking-wide">
              Use data from saved lineup?
            </p>
            <label className="flex items-center justify-between gap-2">
              <span className="text-sm text-slate-300">Serve receive formations</span>
              <input
                type="checkbox"
                checked={useFormations}
                onChange={(e) => setUseFormations(e.target.checked)}
                className="w-4 h-4 rounded accent-primary"
              />
            </label>
          </div>
        )}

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
          setNumber={setNumber}
          servingSide={servingSide}
          setServingSide={setServingSide}
        />

        {error && <p className="text-red-400 text-sm">{error}</p>}

        <Button
          size="lg"
          className="w-full"
          disabled={saving}
          onClick={handleConfirm}
        >
          {saving ? 'Saving…' : 'Save Lineup'}
        </Button>

      </div>
      </div>
    </div>
  );
}
