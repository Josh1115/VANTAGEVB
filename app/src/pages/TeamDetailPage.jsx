import { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { useTeam, usePlayers, useSeasons } from '../hooks/useTeamData';
import { useUiStore, selectShowToast } from '../store/uiStore';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Modal';
import { deleteSeason, getContactsForMatches } from '../stats/queries';
import { DeleteSeasonDialog } from '../components/shared/DeleteSeasonDialog';
import { TabBar } from '../components/ui/Tab';
import { RotationFormationEditor } from '../components/match/RotationFormationEditor';
import { PlannedSubsEditor } from '../components/match/PlannedSubsEditor';
import { ROMAN } from '../components/court/CourtZonePicker';
import { SwipeableMatchCard } from '../components/ui/SwipeableMatchCard';
import { PracticeSessionDetailModal, SRRatingDistBar } from '../components/team/PracticeSessionDetailModal';
import { PlayerFormModal } from '../components/team/PlayerFormModal';
import { SeasonFormModal } from '../components/team/SeasonFormModal';
import { SavedLineupModal } from '../components/team/SavedLineupModal';
import { RosterImportModal } from '../components/team/RosterImportModal';
import { PostSeasonModal } from '../components/shared/PostSeasonModal';
import { applyInferredSeasonFinish, snapshotSeasonRoster, isFinalYear, leaverWords } from '../utils/seasonUtils';
import { SeasonScheduleTab } from '../components/team/SeasonScheduleTab';
import { groupRoster } from '../utils/rosterGroups';
import { CourtRoster } from '../components/team/CourtRoster';
import { TeamPhoto } from '../components/team/TeamPhoto';
import { RosterAvatar, PlayerPhotoEditor } from '../components/player/PlayerPhotoEditor';
import { useAuth } from '../contexts/AuthContext';

const POS_COLOR = { S: 'blue', OH: 'orange', OPP: 'orange', MB: 'green', L: 'gray', DS: 'gray', RS: 'orange' };

// ── Coach entry modal ─────────────────────────────────────────────────────────

function CoachModal({ season, onClose }) {
  const [headCoach,   setHeadCoach]   = useState(season.head_coach   ?? '');
  const [asstCoach,   setAsstCoach]   = useState(season.asst_coach   ?? '');
  const [tenureYear,  setTenureYear]  = useState(season.tenure_year  != null ? String(season.tenure_year) : '');
  const [asstTenure,  setAsstTenure]  = useState(season.asst_tenure_year != null ? String(season.asst_tenure_year) : '');
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState('');

  async function handleSave() {
    setSaving(true);
    setError('');
    try {
      await db.seasons.update(season.id, {
        head_coach:  headCoach.trim()  || null,
        asst_coach:  asstCoach.trim()  || null,
        tenure_year: tenureYear ? Number(tenureYear) : null,
        asst_tenure_year: asstTenure ? Number(asstTenure) : null,
      });
      onClose();
    } catch {
      setError('Failed to save. Please try again.');
      setSaving(false);
    }
  }

  const inp = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary';
  const lbl = 'block text-xs font-semibold text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">Coaching Staff</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={lbl}>Head Coach</label>
              <input className={inp} placeholder="Coach Smith" value={headCoach} onChange={e => setHeadCoach(e.target.value)} />
            </div>
            <div>
              <label className={lbl}>Tenure Year #</label>
              <input className={inp} type="number" min="1" placeholder="3" value={tenureYear} onChange={e => setTenureYear(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={lbl}>Assistant Coach</label>
              <input className={inp} placeholder="Coach Jones" value={asstCoach} onChange={e => setAsstCoach(e.target.value)} />
            </div>
            <div>
              <label className={lbl}>Tenure Year #</label>
              <input className={inp} type="number" min="1" placeholder="2" value={asstTenure} onChange={e => setAsstTenure(e.target.value)} />
            </div>
          </div>
        </div>

        {error && <p className="text-sm text-red-400 text-center -mt-1">{error}</p>}
        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full py-2.5 rounded-xl bg-primary text-white text-sm font-bold active:scale-95 disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}

const ROSTER_VIEWS = [
  { value: 'number',   label: '# Number' },
  { value: 'position', label: 'Position' },
  { value: 'grade',    label: 'Grade' },
];

function RosterViewToggle({ value, onChange }) {
  return (
    <div className="flex bg-slate-800 rounded-lg p-0.5 mb-3">
      {ROSTER_VIEWS.map(v => (
        <button
          key={v.value}
          onClick={() => onChange(v.value)}
          className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
            value === v.value ? 'bg-primary text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

function RosterGroupHeader({ label, count }) {
  return (
    <div className="text-xs font-bold uppercase tracking-wide text-slate-400 pt-1">
      {label} <span className="text-slate-500">({count})</span>
    </div>
  );
}

export function TeamDetailPage() {
  const { session: authSession } = useAuth() ?? {};
  const [photoPlayer, setPhotoPlayer] = useState(null);   // roster card → add photo
  const { teamId } = useParams();
  const navigate = useNavigate();
  const id = Number(teamId);
  const team    = useTeam(id);
  const players = usePlayers(id);
  const seasons = useSeasons(id);

  // Current-season roster shows only active players; removed players are
  // hidden here (but still counted below so "Reactivate Team" can bring them back).
  const activePlayers = useMemo(
    () => (players ?? []).filter(p => p.is_active !== false).sort((a, b) => Number(a.jersey_number) - Number(b.jersey_number)),
    [players]
  );

  const allLineups = useLiveQuery(
    () => db.saved_lineups.where('team_id').equals(id).toArray(),
    [id]
  );
  // Lineups from past seasons are filed away (archived) when a new season starts.
  const [showArchivedLineups, setShowArchivedLineups] = useState(false);
  const [archiveAll, setArchiveAll] = useState(null); // 'lineups' | 'practice': waiting on the confirm
  const activeLineups   = useMemo(() => (allLineups ?? []).filter((l) => !l.archived), [allLineups]);
  const archivedLineups = useMemo(() => (allLineups ?? []).filter((l) => l.archived), [allLineups]);
  const savedLineups = allLineups && (showArchivedLineups ? [...activeLineups, ...archivedLineups] : activeLineups);

  const practiceSessions = useLiveQuery(
    () => db.practice_sessions.where('team_id').equals(id).reverse().toArray(),
    [id]
  );
  const { activePracticeSessions, archivedPracticeSessions } = useMemo(() => ({
    activePracticeSessions:   (practiceSessions ?? []).filter(s => !s.archived),
    archivedPracticeSessions: (practiceSessions ?? []).filter(s => s.archived),
  }), [practiceSessions]);

  const [selectedSeasonId, setSelectedSeasonId] = useState(null);
  const [tab, setTab]             = useState('roster');
  const [rosterView, setRosterViewState] = useState(() => {
    try { return localStorage.getItem('vantage.rosterView') || 'number'; } catch { return 'number'; }
  });
  const setRosterView = (v) => {
    setRosterViewState(v);
    try { localStorage.setItem('vantage.rosterView', v); } catch { /* ignore */ }
  };
  const [selectedSession, setSelectedSession] = useState(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showPlayerModal, setShowPlayerModal] = useState(false);
  const [editPlayer, setEditPlayer]           = useState(null);
  const [showSeasonModal, setShowSeasonModal] = useState(false);
  const [editSeason, setEditSeason]           = useState(null);
  const [showCoachModal,     setShowCoachModal]     = useState(false);
  const [confirmEndSeasonId, setConfirmEndSeasonId] = useState(null);
  const [postSeasonInfo,     setPostSeasonInfo]     = useState(null); // { teamId, year }
  const [deletePlayer, setDeletePlayer]       = useState(null);
  const [confirmGraduate, setConfirmGraduate] = useState(false);
  const [showLineupModal, setShowLineupModal] = useState(false);
  const [editLineup, setEditLineup]           = useState(null);
  const [deleteLineup, setDeleteLineup]       = useState(null);
  const [expandedLineupId,    setExpandedLineupId]    = useState(null);
  const [expandedLineupTab,   setExpandedLineupTab]   = useState('formations'); // 'formations' | 'subs'
  const [draftFormations,     setDraftFormations]     = useState(null); // { [rotNum]: number[6] | null }
  const [draftPlannedSubs,    setDraftPlannedSubs]    = useState(null); // Array | null
  const [expandedRotation,    setExpandedRotation]    = useState(1);
  const [savingLineupConfig,  setSavingLineupConfig]  = useState(false);
  const [showArchivedPractice, setShowArchivedPractice] = useState(false);
  const showToast = useUiStore(selectShowToast);

  // Auto-select the most recent season when seasons first load
  useEffect(() => {
    if (!seasons?.length) return;
    const latest = [...seasons].sort((a, b) => b.year - a.year)[0];
    setSelectedSeasonId(prev => prev ?? latest.id);
  }, [seasons]);

  const [confirmDeleteSeason, setConfirmDeleteSeason] = useState(null);
  const selectedSeason = useMemo(
    () => (seasons ?? []).find(s => s.id === selectedSeasonId) ?? null,
    [seasons, selectedSeasonId]
  );

  // Coaches can be entered here (on the season) or on the History page (on the
  // season's history entry). Show whichever has them so an ended season keeps
  // its staff on the roster.
  const selectedHistoryEntry = useLiveQuery(
    () => selectedSeason
      ? db.season_history.where('team_id').equals(id).filter(h => String(h.year) === String(selectedSeason.year)).first()
      : null,
    [id, selectedSeason?.year]
  );
  const staffHead   = selectedSeason?.head_coach  || selectedHistoryEntry?.head_coach  || null;
  const staffAsst   = selectedSeason?.asst_coach  || selectedHistoryEntry?.asst_coach  || null;
  const staffTenure = selectedSeason?.tenure_year ?? selectedHistoryEntry?.tenure_year ?? null;
  const staffAsstTenure = selectedSeason?.asst_tenure_year ?? selectedHistoryEntry?.asst_tenure_year ?? null;

  // For past or ended seasons: the roster saved when the season was ended
  // (season.roster_uids), plus anyone who recorded a stat that season. Seasons
  // ended before roster snapshots existed fall back to all archived players.
  // Returns null for the current season (most recent and not yet ended).
  const historicalRoster = useLiveQuery(
    async () => {
      if (!selectedSeasonId) return null;
      // Check freshly whether this is the most recent season
      const allSeasons = await db.seasons.where('team_id').equals(id).toArray();
      const latest = allSeasons.sort((a, b) => b.year - a.year)[0];
      if (selectedSeasonId === latest?.id && latest.status !== 'ended') return null; // current season — skip
      const season = allSeasons.find(s => s.id === selectedSeasonId);
      const snapshot = Array.isArray(season?.roster_uids) ? new Set(season.roster_uids) : null;
      const [matches, rosterPlayers] = await Promise.all([
        db.matches.where('season_id').equals(selectedSeasonId).toArray(),
        snapshot
          ? db.players.where('team_id').equals(id).filter(p => snapshot.has(p.uid)).toArray()
          : db.players.where('team_id').equals(id).filter(p => !p.is_active).toArray(),
      ]);
      // Skip deleted players, and anyone already listed (same row, same
      // synced uid, or same name — duplicate copies of one player).
      const seen = new Set();
      const all = [];
      const add = (p) => {
        if (!p || p.removed) return;
        const keys = [`id:${p.id}`, p.uid && `uid:${p.uid}`, p.name?.trim() && `name:${p.name.trim().toLowerCase()}`].filter(Boolean);
        if (keys.some(k => seen.has(k))) return;
        keys.forEach(k => seen.add(k));
        all.push(p);
      };
      rosterPlayers.forEach(add);
      if (matches.length) {
        const matchIds = matches.map(m => m.id);
        const contacts = await getContactsForMatches(matchIds);
        const contactIds = [...new Set(contacts.map(c => c.player_id).filter(Boolean))];
        const contactPlayers = await db.players.bulkGet(contactIds);
        contactPlayers.forEach(add);
      }
      return all.sort((a, b) => Number(a.jersey_number) - Number(b.jersey_number));
    },
    [selectedSeasonId, id]
  );
  // null = current season (query skipped it), undefined = still loading, array = past season loaded
  const isCurrentSeason = historicalRoster === null;

  const sortedSeasons = useMemo(
    () => [...(seasons ?? [])].sort((a, b) => b.year - a.year),
    [seasons]
  );

  const removePlayer = async () => {
    try {
      await db.players.update(deletePlayer.id, { is_active: false, removed: true, photo_data: null });
      setDeletePlayer(null);
    } catch (err) {
      showToast(`Remove failed: ${err.message}`, 'error');
    }
  };

  // Graduate Seniors: offered once the latest season has ended and seniors are
  // still on the active roster (also covers seasons ended before this existed).
  const activeSeniors = (players ?? []).filter(p => p.is_active && isFinalYear(p.year));
  const lw = leaverWords(activeSeniors);
  const latestSeasonEnded = (() => {
    const list = seasons ?? [];
    if (!list.length) return false;
    const latest = Math.max(...list.map(s => Number(s.year)).filter(Number.isFinite));
    const inYear = list.filter(s => Number(s.year) === latest);
    return inYear.length > 0 && inYear.every(s => s.status === 'ended');
  })();
  const graduateSeniors = async () => {
    try {
      await Promise.all(activeSeniors.map(p => db.players.update(p.id, { is_active: false })));
      showToast(`${activeSeniors.length} ${activeSeniors.length !== 1 ? lw.many : lw.one} ${lw.past}`);
    } catch (err) {
      showToast(`Graduate failed: ${err.message}`, 'error');
    } finally {
      setConfirmGraduate(false);
    }
  };

  // Past Players: inactive (graduated / not returning) but not deleted. Each can
  // be brought back one at a time — deleted players stay deleted.
  const [showPastPlayers, setShowPastPlayers] = useState(false);
  const pastPlayers = useMemo(
    () => (players ?? []).filter(p => p.is_active === false && !p.removed)
      .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''))),
    [players]
  );
  const bringBackPlayer = async (p) => {
    try {
      await db.players.update(p.id, { is_active: true });
      showToast(`${p.name} is back on the roster`, 'success');
    } catch (err) {
      showToast(`Bring back failed: ${err.message}`, 'error');
    }
  };


  return (
    <div>
      <PageHeader title={team?.name ?? 'Team'} backTo="/teams" />
      {team?.state && (
        <div className="px-4 pb-2 flex gap-2 text-sm text-slate-400">
          <span>{team.state}</span>
        </div>
      )}

      {/* Season selector */}
      {sortedSeasons.length > 0 && (
        <div className="px-4 py-2 border-b border-slate-800 flex items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 shrink-0">Season</span>
          <select
            value={selectedSeasonId ?? ''}
            onChange={e => setSelectedSeasonId(Number(e.target.value))}
            className="flex-1 bg-slate-800 border border-slate-700 text-white text-sm font-semibold rounded-lg px-3 py-1.5 focus:outline-none focus:border-primary"
          >
            {sortedSeasons.map(s => (
              <option key={s.id} value={s.id}>
                {s.name ?? s.year}{s.status === 'ended' ? '  ✓' : ''}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            onClick={() => setShowSeasonModal(true)}
            className="text-xs season-btn-pulse shrink-0"
          >
            + Season
          </Button>
        </div>
      )}

      <TabBar
        tabs={[
          { value: 'roster',   label: isCurrentSeason ? `Roster (${activePlayers.length})` : 'Roster' },
          { value: 'lineups',  label: 'Lineups' },
          { value: 'seasons',  label: 'Schedule' },
          { value: 'practice', label: 'Practice' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'roster' && (
        <div className="p-4 md:p-6">
          {/* Team photo — one per season */}
          <TeamPhoto season={selectedSeason} user={authSession?.user} />

          {/* Coaching Staff — reflects selected season */}
          {selectedSeason && (
            <div className="mb-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-400">Coaching Staff</span>
                {(isCurrentSeason || selectedSeasonId === sortedSeasons[0]?.id) && (
                  <button
                    onClick={() => setShowCoachModal(true)}
                    className="text-xs text-primary font-semibold px-2 py-1 rounded-lg hover:bg-slate-700/50 transition-colors"
                  >
                    {staffHead || staffAsst ? 'Edit' : '+ Add'}
                  </button>
                )}
              </div>
              {staffHead || staffAsst ? (
                <div className="bg-surface rounded-xl px-4 py-3 space-y-1">
                  {staffHead && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 w-8 shrink-0">HC</span>
                      <span className="text-sm text-slate-200 font-semibold">{staffHead}</span>
                      {staffTenure != null && staffTenure !== '' && (
                        <span className="text-xs text-slate-500">· Year {staffTenure}</span>
                      )}
                    </div>
                  )}
                  {staffAsst && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 w-8 shrink-0">AC</span>
                      <span className="text-sm text-slate-200">{staffAsst}</span>
                      {staffAsstTenure != null && staffAsstTenure !== '' && (
                        <span className="text-xs text-slate-500">· Year {staffAsstTenure}</span>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-600 italic">No coaches entered yet</p>
              )}
            </div>
          )}

          <RosterViewToggle value={rosterView} onChange={setRosterView} />

          {/* Ended latest season shows the saved (past) roster view, so the
              Graduate Seniors button lives here, above either view. */}
          {latestSeasonEnded && activeSeniors.length > 0 && selectedSeasonId === sortedSeasons[0]?.id && (
            <div className="flex items-center justify-between gap-3 mb-3 p-3 rounded-xl bg-slate-800 border border-slate-700">
              <span className="text-xs text-slate-400">
                Season ended. {activeSeniors.length} {activeSeniors.length !== 1 ? `${lw.many} are` : `${lw.one} is`} still on the active roster.
              </span>
              <Button size="sm" onClick={() => setConfirmGraduate(true)}>🎓 {lw.verb} {lw.Many}</Button>
            </div>
          )}

          {isCurrentSeason ? (
            <>
              <div className="flex justify-between items-center mb-3">
                <span className="text-sm text-slate-400">{activePlayers.length} players</span>
                <div className="flex gap-2">
                  {pastPlayers.length > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => setShowPastPlayers(true)}>
                      Past Players ({pastPlayers.length})
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setShowImportModal(true)}>↑ Import</Button>
                  <Button size="sm" onClick={() => setShowPlayerModal(true)}>+ Player</Button>
                </div>
              </div>

              {activePlayers.length === 0 ? (
                <EmptyState
                  icon="🏐"
                  title="No players yet"
                  description="Add players to build the roster"
                  action={<Button onClick={() => setShowPlayerModal(true)}>Add Player</Button>}
                />
              ) : (
                rosterView === 'position' ? (
                  <CourtRoster
                    groups={groupRoster(activePlayers, 'position')}
                    onOpen={(p) => navigate(`/teams/${teamId}/players/${p.id}`)}
                    onEdit={setEditPlayer}
                    onDelete={setDeletePlayer}
                  />
                ) : (
                <div className="space-y-5">
                  {groupRoster(activePlayers, rosterView).map(g => (
                    <div key={g.key} className="space-y-2">
                      {g.label && <RosterGroupHeader label={g.label} count={g.players.length} />}
                  {g.players.map((player) => (
                    <SwipeableMatchCard key={player.id} onDeleteConfirm={() => setDeletePlayer(player)}>
                      <div
                        className="group bg-surface rounded-xl px-4 py-3 flex items-center gap-3 cursor-pointer active:brightness-110"
                        onClick={() => navigate(`/teams/${teamId}/players/${player.id}`)}
                      >
                        <RosterAvatar player={player} onAddPhoto={setPhotoPlayer} />
                        <span className="w-9 ml-1.5 font-mono font-bold text-primary shrink-0">#{player.jersey_number}</span>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold truncate">
                            {player.name}
                            {isFinalYear(player.year) && player.is_active === false && !player.removed && <span className="ml-1.5" title="Graduated" aria-label="Graduated">🎓</span>}
                            {player.is_captain && <span className="ml-1.5 text-xs font-bold text-yellow-400">C</span>}
                          </div>
                          <div className="flex gap-1 flex-wrap items-center">
                            <Badge color={POS_COLOR[player.position] ?? 'gray'}>{player.position}</Badge>
                            {player.secondary_position && (
                              <Badge color={POS_COLOR[player.secondary_position] ?? 'gray'}>{player.secondary_position}</Badge>
                            )}
                            {player.height_ft != null && (
                              <span className="text-xs text-slate-400">{player.height_ft}'{player.height_in != null ? player.height_in : 0}"</span>
                            )}
                            {player.year && <span className="text-xs text-slate-400">{player.year}</span>}
                          </div>
                        </div>
                        <button
                          onClick={(e) => { e.stopPropagation(); setEditPlayer(player); }}
                          className="text-slate-400 hover:text-white text-sm shrink-0"
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); setDeletePlayer(player); }}
                          className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-slate-500 hover:text-red-400 shrink-0"
                          title="Remove player"
                          aria-label="Remove player"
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
                    </SwipeableMatchCard>
                  ))}
                  </div>
                ))}
                </div>
              )
              )}

            </>
          ) : (
            /* Historical season — read-only roster derived from match contacts */
            historicalRoster == null ? (
              <div className="flex items-center justify-center h-32 text-slate-500 text-sm">Loading…</div>
            ) : historicalRoster.length === 0 ? (
              <EmptyState
                icon="🏐"
                title="No roster data"
                description="No match contacts found for this season."
              />
            ) : (
              rosterView === 'position' ? (
                <CourtRoster
                  groups={groupRoster(historicalRoster, 'position')}
                  onOpen={(p) => navigate(`/teams/${teamId}/players/${p.id}`)}
                  onEdit={setEditPlayer}
                />
              ) : (
              <div className="space-y-5">
                {groupRoster(historicalRoster, rosterView).map(g => (
                  <div key={g.key} className="space-y-2">
                    {g.label && <RosterGroupHeader label={g.label} count={g.players.length} />}
                {g.players.map((player) => (
                  <div
                    key={player.id}
                    className="bg-surface rounded-xl px-4 py-3 flex items-center gap-3 cursor-pointer active:brightness-110"
                    onClick={() => navigate(`/teams/${teamId}/players/${player.id}`)}
                  >
                    <RosterAvatar player={player} onAddPhoto={setPhotoPlayer} />
                    <span className="w-9 ml-1.5 font-mono font-bold text-primary shrink-0">#{player.jersey_number}</span>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">
                        {player.name}
                        {isFinalYear(player.year) && player.is_active === false && !player.removed && <span className="ml-1.5" title="Graduated" aria-label="Graduated">🎓</span>}
                        {player.is_captain && <span className="ml-1.5 text-xs font-bold text-yellow-400">C</span>}
                      </div>
                      <div className="flex gap-1 flex-wrap items-center">
                        <Badge color={POS_COLOR[player.position] ?? 'gray'}>{player.position}</Badge>
                        {player.secondary_position && (
                          <Badge color={POS_COLOR[player.secondary_position] ?? 'gray'}>{player.secondary_position}</Badge>
                        )}
                        {player.height_ft != null && (
                          <span className="text-xs text-slate-400">{player.height_ft}'{player.height_in != null ? player.height_in : 0}"</span>
                        )}
                        {player.year && <span className="text-xs text-slate-400">{player.year}</span>}
                      </div>
                    </div>
                    {/* Ended/past season: edit only (fix names, numbers) — no delete. */}
                    <button
                      onClick={(e) => { e.stopPropagation(); setEditPlayer(player); }}
                      className="text-slate-400 hover:text-white text-sm shrink-0"
                    >
                      Edit
                    </button>
                  </div>
                ))}
                </div>
              ))}
              </div>
              )
            )
          )}

          {/* End Season — only for the selected season while it's still active */}
          {selectedSeason && selectedSeason.status !== 'ended' && (
            <button
              onClick={() => setConfirmEndSeasonId(selectedSeason.id)}
              className="w-full mt-6 py-2.5 rounded-xl border border-slate-600 text-slate-400 text-sm font-semibold hover:border-red-700/60 hover:text-red-400 hover:bg-red-900/10 transition-colors"
            >
              End Season
            </button>
          )}

          {/* Delete just the selected season (not the team) */}
          {selectedSeason && (
            <button
              onClick={() => setConfirmDeleteSeason(selectedSeason)}
              className="w-full mt-2 py-2.5 rounded-xl text-slate-500 text-sm font-semibold hover:text-red-400 hover:bg-red-900/10 transition-colors"
            >
              Delete {selectedSeason.year} Season
            </button>
          )}
        </div>
      )}

      {showPastPlayers && (
        <Modal title="Past Players" onClose={() => setShowPastPlayers(false)}>
          <p className="text-xs text-slate-400 mb-3">
            Players not on the active roster (graduated or not returning). Their stats are kept. Bring back anyone who's on the team this season.
          </p>
          {pastPlayers.length === 0 ? (
            <p className="text-sm text-slate-500">No past players.</p>
          ) : (
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {pastPlayers.map(p => (
                <div key={p.id} className="flex items-center gap-3 rounded-lg bg-slate-800/60 px-3 py-2">
                  <span className="flex-1 min-w-0 text-sm text-white truncate">{p.name}</span>
                  {p.year && <span className="text-xs text-slate-400 whitespace-nowrap">{p.year}</span>}
                  <Button size="sm" variant="ghost" onClick={() => bringBackPlayer(p)}>Bring Back</Button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {confirmDeleteSeason && (
        <DeleteSeasonDialog
          season={confirmDeleteSeason}
          teamName={team?.name}
          onConfirm={async () => {
            const s = confirmDeleteSeason;
            setConfirmDeleteSeason(null);
            try {
              await deleteSeason(s.id);
              setSelectedSeasonId(null);
              showToast('Season deleted', 'success');
            } catch (err) {
              showToast(`Delete failed: ${err.message}`, 'error');
            }
          }}
          onCancel={() => setConfirmDeleteSeason(null)}
        />
      )}

      {tab === 'lineups' && (
        <div className="p-4 md:p-6">
          <div className="flex justify-between items-center mb-3">
            <div className="flex items-center gap-2">
              <span className="text-sm text-slate-400">{activeLineups.length} saved</span>
              <button
                onClick={() => navigate('/help/serve-receive')}
                className="text-[10px] text-slate-500 hover:text-slate-300 underline"
              >
                SR formation guide
              </button>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => navigate(`/teams/${teamId}/optimizer`)}>Optimizer</Button>
              <Button size="sm" onClick={() => setShowLineupModal(true)}>+ Lineup</Button>
            </div>
          </div>

          {(seasons?.length ?? 0) > 1 && activeLineups.length > 0 && (
            <button
              onClick={() => setArchiveAll('lineups')}
              className="w-full text-sm font-semibold text-slate-300 bg-surface hover:bg-slate-700 border border-slate-600 rounded-xl py-2 mb-3 transition-colors"
            >
              📦 Archive last season's lineups
            </button>
          )}
          {(savedLineups ?? []).length === 0 ? (
            <EmptyState
              icon="📋"
              title="No saved lineups"
              description="Save a lineup to quickly load it during match or set setup"
              action={<Button onClick={() => setShowLineupModal(true)}>Save Lineup</Button>}
            />
          ) : (
            <div className="space-y-2">
              {savedLineups.map((sl) => {
                // Look up from the whole team (not just active players) so lineups
                // from a past season still show names after the roster is archived.
                const playerMap = Object.fromEntries((players ?? []).map((p) => [String(p.id), p]));
                // Editors: the active roster plus anyone this lineup uses (even if archived).
                const usedIds = new Set([...sl.serve_order, sl.libero_player_id, ...(sl.planned_subs ?? []).flatMap(ps => [ps.player_in_id, ps.player_out_id])].filter(Boolean).map(String));
                const lineupPlayers = (players ?? []).filter(p => p.is_active !== false || usedIds.has(String(p.id)));
                const archivedTag = (p) => p.is_active === false
                  ? <span className="ml-1 text-[9px] font-bold uppercase tracking-wide px-1 py-0.5 rounded bg-slate-700/60 text-slate-400 border border-slate-600/50">graduated</span>
                  : null;
                const libero = sl.libero_player_id ? playerMap[String(sl.libero_player_id)] : null;
                const isExpanded = expandedLineupId === sl.id;
                const hasFormations = sl.serve_receive_formations && Object.keys(sl.serve_receive_formations).length > 0;
                const hasPlannedSubs = sl.planned_subs && sl.planned_subs.length > 0;

                const openExpand = () => {
                  setExpandedLineupId(sl.id);
                  setExpandedLineupTab('formations');
                  setExpandedRotation(1);
                  setDraftFormations(sl.serve_receive_formations ? { ...sl.serve_receive_formations } : {});
                  setDraftPlannedSubs(sl.planned_subs ? [...sl.planned_subs] : []);
                };

                const handleFormationChange = (rotNum, newFormation) => {
                  setDraftFormations((prev) => {
                    const next = { ...prev };
                    if (newFormation === null) {
                      delete next[rotNum];
                    } else {
                      next[rotNum] = newFormation;
                    }
                    return next;
                  });
                };

                const handleSaveConfig = async () => {
                  setSavingLineupConfig(true);
                  try {
                    const formations = draftFormations && Object.keys(draftFormations).length > 0 ? draftFormations : null;
                    const planned    = draftPlannedSubs && draftPlannedSubs.length > 0 ? draftPlannedSubs : null;
                    await db.saved_lineups.update(sl.id, {
                      serve_receive_formations: formations,
                      planned_subs:             planned,
                    });
                    setExpandedLineupId(null);
                  } finally {
                    setSavingLineupConfig(false);
                  }
                };

                return (
                  <div key={sl.id} className={`bg-surface rounded-xl px-4 py-3${sl.archived ? ' opacity-60' : ''}`}>
                    {/* Card header */}
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold truncate">{sl.name}</span>
                        {hasFormations && (
                          <span className="text-[9px] bg-blue-900/50 text-blue-300 border border-blue-700/50 rounded px-1.5 py-0.5 shrink-0">
                            {Object.keys(sl.serve_receive_formations).length} formations
                          </span>
                        )}
                        {hasPlannedSubs && (
                          <span className="text-[9px] bg-emerald-900/50 text-emerald-300 border border-emerald-700/50 rounded px-1.5 py-0.5 shrink-0">
                            {sl.planned_subs.length} subs
                          </span>
                        )}
                      </div>
                      <div className="flex gap-3 shrink-0">
                        <button onClick={() => setEditLineup(sl)} className="text-slate-400 hover:text-white text-sm">Edit</button>
                        <button onClick={() => setDeleteLineup(sl)} className="text-red-400 hover:text-red-300 text-sm">Delete</button>
                        <button
                          onClick={() => isExpanded ? setExpandedLineupId(null) : openExpand()}
                          className="text-slate-400 hover:text-white text-sm"
                        >
                          {isExpanded ? '▲' : '▼'}
                        </button>
                      </div>
                    </div>

                    {/* Serve order rows */}
                    <div className="space-y-0.5">
                      {sl.serve_order.map((pid, i) => {
                        const p = playerMap[pid];
                        return (
                          <div key={i} className="flex items-center gap-2 text-sm">
                            <span className="text-orange-400 font-black w-6 text-right shrink-0">{ROMAN[i]}</span>
                            {p
                              ? <span className={p.is_active === false ? 'text-slate-500' : 'text-slate-200'}>#{p.jersey_number} {p.name} <span className="text-slate-500">({p.position})</span>{archivedTag(p)}</span>
                              : <span className="text-slate-600 italic">unassigned</span>
                            }
                          </div>
                        );
                      })}
                      {libero && (
                        <div className="flex items-center gap-2 text-sm mt-1 pt-1 border-t border-slate-700">
                          <span className="text-slate-500 font-semibold w-6 text-right shrink-0">L</span>
                          <span className={libero.is_active === false ? 'text-slate-500' : 'text-slate-300'}>#{libero.jersey_number} {libero.name}{archivedTag(libero)}</span>
                        </div>
                      )}
                    </div>

                    {/* Expandable section */}
                    {isExpanded && (
                      <div className="mt-4 space-y-3 border-t border-slate-700 pt-3">
                        {/* Sub-tabs */}
                        <div className="flex gap-1">
                          {['formations', 'subs'].map((t) => (
                            <button
                              key={t}
                              onClick={() => setExpandedLineupTab(t)}
                              className={`flex-1 py-1.5 rounded text-xs font-semibold border transition-colors
                                ${expandedLineupTab === t
                                  ? 'bg-primary text-white border-primary'
                                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:border-slate-500'
                                }`}
                            >
                              {t === 'formations' ? 'Serve Rec Formations' : 'Planned Subs'}
                            </button>
                          ))}
                        </div>

                        {expandedLineupTab === 'formations' && (
                          <div className="space-y-3">
                            {/* Rotation tab bar */}
                            <div className="flex gap-1">
                              {[1,2,3,4,5,6].map((r) => {
                                const hasFmt = draftFormations && draftFormations[r];
                                return (
                                  <button
                                    key={r}
                                    onClick={() => setExpandedRotation(r)}
                                    className={`flex-1 py-1 rounded text-xs font-bold border relative transition-colors
                                      ${expandedRotation === r
                                        ? 'bg-slate-600 text-white border-slate-500'
                                        : 'bg-slate-800 text-slate-400 border-slate-700 hover:border-slate-500'
                                      }`}
                                  >
                                    {r}
                                    {hasFmt && (
                                      <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-blue-400" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                            <p className="text-[10px] text-slate-500">
                              Drag players to set serve receive positions for Rotation {expandedRotation}.
                            </p>
                            <RotationFormationEditor
                              key={`${sl.id}-${expandedRotation}`}
                              rotationNum={expandedRotation}
                              serveOrderIds={sl.serve_order.map(String)}
                              players={lineupPlayers}
                              formation={draftFormations?.[expandedRotation] ?? null}
                              onChange={handleFormationChange}
                            />
                          </div>
                        )}

                        {expandedLineupTab === 'subs' && (
                          <PlannedSubsEditor
                            serveOrderIds={sl.serve_order.map(String)}
                            players={lineupPlayers}
                            liberoPlayerId={sl.libero_player_id ?? null}
                            plannedSubs={draftPlannedSubs}
                            onChange={setDraftPlannedSubs}
                          />
                        )}

                        {/* Save / Cancel */}
                        <div className="flex gap-2 pt-1">
                          <button
                            onClick={() => setExpandedLineupId(null)}
                            className="flex-1 py-2 rounded text-xs text-slate-400 border border-slate-700 hover:border-slate-500"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={handleSaveConfig}
                            disabled={savingLineupConfig}
                            className="flex-1 py-2 rounded text-xs font-semibold bg-primary text-white disabled:opacity-50"
                          >
                            {savingLineupConfig ? 'Saving…' : 'Save'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {archivedLineups.length > 0 && (
            <button
              onClick={() => setShowArchivedLineups((v) => !v)}
              className="text-xs text-slate-500 hover:text-slate-300 transition-colors py-1 mt-2"
            >
              {showArchivedLineups ? '▾ Hide' : '▸ Show'} {archivedLineups.length} archived (past seasons)
            </button>
          )}
        </div>
      )}

      {tab === 'seasons' && (
        selectedSeasonId
          ? <SeasonScheduleTab seasonId={selectedSeasonId} />
          : <div className="p-4 md:p-6">
              <EmptyState
                icon="📅"
                title="No seasons yet"
                description="Add a season to organize your matches"
                action={<Button onClick={() => setShowSeasonModal(true)}>Add Season</Button>}
              />
            </div>
      )}

      {tab === 'practice' && (
        <div className="p-4 md:p-6 space-y-6">
          {(seasons?.length ?? 0) > 1 && activePracticeSessions.length > 0 && (
            <button
              onClick={() => setArchiveAll('practice')}
              className="w-full text-sm font-semibold text-slate-300 bg-surface hover:bg-slate-700 border border-slate-600 rounded-xl py-2 transition-colors"
            >
              📦 Archive last season's practice
            </button>
          )}
          {activePracticeSessions.length === 0 && archivedPracticeSessions.length === 0 ? (
            <EmptyState
              icon="🏟️"
              title="No practice sessions yet"
              description="Start a Practice Game, Serve Receive, or Serve Tracker session and save it to see history here"
            />
          ) : (
            <>
              {['practice_game', 'serve_receive', 'serve_tracker'].map((toolType) => {
                const sessions        = activePracticeSessions.filter(s => s.tool_type === toolType);
                const archivedForType = archivedPracticeSessions.filter(s => s.tool_type === toolType);
                if (sessions.length === 0 && archivedForType.length === 0) return null;
                const titles = { practice_game: 'Practice Games', serve_receive: 'Serve Receive', serve_tracker: 'Serve Tracker' };
                const srSummary = toolType === 'serve_receive' && sessions.length > 0 ? (() => {
                  const totalPasses = sessions.reduce((s, sess) => s + (sess.data?.totalPasses ?? 0), 0);
                  const sumRatings  = sessions.reduce((s, sess) => {
                    const passes = (sess.data?.players ?? []).flatMap((p) => p.passes ?? []);
                    return s + passes.reduce((a, b) => a + b, 0);
                  }, 0);
                  const apr = totalPasses ? (sumRatings / totalPasses).toFixed(2) : '—';
                  const ratingCounts = [0, 1, 2, 3].map((r) =>
                    sessions.reduce((s, sess) =>
                      s + (sess.data?.players ?? []).flatMap((p) => p.passes ?? []).filter((v) => v === r).length, 0)
                  );
                  const playerMap = {};
                  for (const sess of sessions) {
                    for (const p of sess.data?.players ?? []) {
                      if (!playerMap[p.id]) playerMap[p.id] = { id: p.id, name: p.name, jersey: p.jersey, passes: [] };
                      playerMap[p.id].passes.push(...(p.passes ?? []));
                    }
                  }
                  const topPassers = Object.values(playerMap)
                    .filter((p) => p.passes.length >= 10)
                    .map((p) => ({ ...p, apr: p.passes.reduce((a, b) => a + b, 0) / p.passes.length }))
                    .sort((a, b) => b.apr - a.apr)
                    .slice(0, 5);
                  return { totalPasses, apr, ratingCounts, topPassers };
                })() : null;

                return (
                  <section key={toolType}>
                    <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-wide mb-2">{titles[toolType]}</h2>
                    {srSummary && (
                      <div className="px-4 py-3 bg-slate-800/60 rounded-xl mb-2">
                        <div className="flex justify-between items-center">
                          <span className="text-xs text-slate-400 uppercase tracking-wide font-semibold">All Sessions</span>
                          <span className="text-sm text-slate-200 font-semibold tabular-nums">
                            {srSummary.apr} APR · {srSummary.totalPasses} reps
                          </span>
                        </div>
                        {srSummary.totalPasses > 0 && <SRRatingDistBar counts={srSummary.ratingCounts} total={srSummary.totalPasses} />}
                        {srSummary.topPassers.length > 0 && (
                          <div className="mt-3 pt-3 border-t border-slate-700">
                            <div className="text-[10px] text-slate-500 uppercase tracking-wide font-semibold mb-1.5">Top Passers</div>
                            {srSummary.topPassers.map((p, i) => (
                              <div key={p.id} className="flex items-center gap-2 py-1">
                                <span className="text-[10px] text-slate-600 w-3 tabular-nums">{i + 1}</span>
                                <span className="text-xs text-slate-400 font-mono w-8">#{p.jersey}</span>
                                <span className="text-sm font-semibold flex-1 truncate">{p.name ? (p.name.split(' ').length > 1 ? `${p.name[0]}. ${p.name.split(' ').pop()}` : p.name) : ''}</span>
                                <span className="text-xs text-slate-500 tabular-nums">{p.passes.length} reps</span>
                                <span className="text-sm font-black font-mono text-primary tabular-nums w-10 text-right">{p.apr.toFixed(2)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {sessions.length > 0 && (
                      <div className="space-y-2">
                        {sessions.map((s) => (
                          <div key={s.id} className="bg-surface rounded-xl flex items-stretch">
                            <div
                              className="flex-1 px-4 py-3 cursor-pointer hover:bg-slate-700/70 active:scale-[0.98] transition-[transform,background-color] duration-75 rounded-l-xl"
                              onClick={() => setSelectedSession(s)}
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="font-semibold text-sm truncate">{s.label}</span>
                                <span className="text-xs text-slate-500 flex-shrink-0">
                                  {new Date(s.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                </span>
                              </div>
                              <div className="text-xs text-slate-400 mt-1">
                                {toolType === 'practice_game' && s.data && (() => {
                                  const { sets, players } = s.data;
                                  const setStr = sets.map((st) => `${st.us}-${st.opp}`).join('  ');
                                  const totalKills  = players?.reduce((a, p) => a + (p.kills  ?? 0), 0) ?? 0;
                                  const totalErrors = players?.reduce((a, p) => a + (p.errors ?? 0), 0) ?? 0;
                                  const totalDigs   = players?.reduce((a, p) => a + (p.digs   ?? 0), 0) ?? 0;
                                  return <span>{setStr && <span className="mr-2">{setStr}</span>}K: {totalKills}  E: {totalErrors}  Digs: {totalDigs}</span>;
                                })()}
                                {toolType === 'serve_receive' && (() => {
                                  const { overallAPR, totalPasses } = s.data;
                                  return <span>{overallAPR} APR · {totalPasses} passes</span>;
                                })()}
                                {toolType === 'serve_tracker' && (() => {
                                  const d = s.data;
                                  const total   = d.mode === 'team' ? d.stats.total : d.players?.reduce((a, p) => a + p.stats.total, 0) ?? 0;
                                  const inCount = d.mode === 'team' ? d.stats.inCount : d.players?.reduce((a, p) => a + p.stats.inCount, 0) ?? 0;
                                  const pct     = total ? Math.round(inCount / total * 100) : 0;
                                  return <span>{total} serves · {pct}% in</span>;
                                })()}
                              </div>
                            </div>
                            <button
                              onClick={() => db.practice_sessions.update(s.id, { archived: true })}
                              className="px-3 text-xs font-semibold text-slate-600 hover:text-yellow-400 transition-colors border-l border-slate-700/50 rounded-r-xl"
                              title="Archive session"
                            >
                              Archive
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {archivedForType.length > 0 && (
                      <div className="mt-2">
                        <button
                          onClick={() => setShowArchivedPractice(v => !v)}
                          className="text-xs text-slate-500 hover:text-slate-300 transition-colors py-1"
                        >
                          {showArchivedPractice ? '▾' : '▸'} {archivedForType.length} archived
                        </button>
                        {showArchivedPractice && (
                          <div className="space-y-2 mt-1">
                            {archivedForType.map((s) => (
                              <div key={s.id} className="bg-surface/60 rounded-xl px-4 py-3 cursor-pointer hover:bg-slate-700/50 active:scale-[0.98] transition-[transform,background-color] duration-75 opacity-60" onClick={() => setSelectedSession(s)}>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="font-semibold text-sm truncate">{s.label}</span>
                                  <span className="text-xs text-slate-500 flex-shrink-0">
                                    {new Date(s.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </>
          )}
        </div>
      )}

      {selectedSession && (
        <PracticeSessionDetailModal session={selectedSession} onClose={() => setSelectedSession(null)} />
      )}

      {showImportModal && (
        <RosterImportModal teamId={id} onClose={() => setShowImportModal(false)} />
      )}

      {photoPlayer && (
        <PlayerPhotoEditor player={photoPlayer} user={authSession?.user} onClose={() => setPhotoPlayer(null)} />
      )}

      {(showPlayerModal || editPlayer) && (
        <PlayerFormModal
          teamId={id}
          player={editPlayer}
          onClose={() => { setShowPlayerModal(false); setEditPlayer(null); }}
          onDelete={editPlayer && isCurrentSeason ? () => { setDeletePlayer(editPlayer); setEditPlayer(null); } : undefined}
        />
      )}

      {(showSeasonModal || editSeason) && (
        <SeasonFormModal
          teamId={id}
          season={editSeason ?? undefined}
          onClose={() => { setShowSeasonModal(false); setEditSeason(null); }}
        />
      )}

      {showCoachModal && selectedSeason && (
        <CoachModal
          season={{ ...selectedSeason, head_coach: staffHead, asst_coach: staffAsst, tenure_year: staffTenure, asst_tenure_year: staffAsstTenure }}
          onClose={() => setShowCoachModal(false)}
        />
      )}

      {(showLineupModal || editLineup) && (
        <SavedLineupModal
          teamId={id}
          savedLineup={editLineup}
          activePlayers={activePlayers}
          onClose={() => { setShowLineupModal(false); setEditLineup(null); }}
        />
      )}

      {archiveAll && (
        <ConfirmDialog
          title={archiveAll === 'lineups' ? 'Archive lineups' : 'Archive practice'}
          message={archiveAll === 'lineups'
            ? `File away all ${activeLineups.length} saved lineups showing now? They aren't deleted: tap "Show archived" to see them.`
            : `File away all ${activePracticeSessions.length} practice sessions showing now? They aren't deleted: they move to the archived section.`}
          confirmLabel="Archive"
          onConfirm={async () => {
            if (archiveAll === 'lineups') for (const l of activeLineups) await db.saved_lineups.update(l.id, { archived: true });
            else for (const p of activePracticeSessions) await db.practice_sessions.update(p.id, { archived: true });
            setArchiveAll(null);
          }}
          onCancel={() => setArchiveAll(null)}
        />
      )}

      {deleteLineup && (
        <ConfirmDialog
          title="Delete Lineup"
          message={`Delete "${deleteLineup.name}"? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={async () => { await db.saved_lineups.delete(deleteLineup.id); setDeleteLineup(null); }}
          onCancel={() => setDeleteLineup(null)}
        />
      )}

      {confirmGraduate && (
        <ConfirmDialog
          title={`${lw.verb} ${lw.Many}?`}
          message={`Move ${activeSeniors.length} ${activeSeniors.length !== 1 ? lw.many : lw.one} (${activeSeniors.map(p => p.name).join(', ')}) off the active roster? ${lw.stay}. All stats are kept.`}
          confirmLabel={lw.verb}
          onConfirm={graduateSeniors}
          onCancel={() => setConfirmGraduate(false)}
        />
      )}

      {deletePlayer && (
        <ConfirmDialog
          title="Remove Player"
          message={`Remove ${deletePlayer.name} from the active roster? Their recorded stats are preserved — this only hides them from the roster.`}
          confirmLabel="Remove"
          danger
          onConfirm={removePlayer}
          onCancel={() => setDeletePlayer(null)}
        />
      )}

      {confirmEndSeasonId != null && (
        <ConfirmDialog
          title="End Season?"
          message="Mark this season as complete. Any unplayed scheduled matches will stay on the schedule but the season will show as Done."
          confirmLabel="End Season"
          danger
          onConfirm={async () => {
            const endedSeason = (seasons ?? []).find(s => s.id === confirmEndSeasonId);
            await db.seasons.update(confirmEndSeasonId, { status: 'ended' });
            if (endedSeason) {
              await snapshotSeasonRoster(confirmEndSeasonId, endedSeason.team_id);
              await applyInferredSeasonFinish(confirmEndSeasonId, endedSeason.team_id, endedSeason.year);
              setPostSeasonInfo({ teamId: id, year: endedSeason.year });
            }
            setConfirmEndSeasonId(null);
          }}
          onCancel={() => setConfirmEndSeasonId(null)}
        />
      )}

      {postSeasonInfo && (
        <PostSeasonModal
          teamId={postSeasonInfo.teamId}
          year={postSeasonInfo.year}
          onClose={() => setPostSeasonInfo(null)}
        />
      )}



    </div>
  );
}
