import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { usePlan } from '../../hooks/usePlan';
import { useUiStore } from '../../store/uiStore';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';
import { PASSES_ENABLED } from '../../constants';
import { supabase } from '../../utils/supabase';
import { STORAGE_KEYS, setStorageItem, getIntStorage } from '../../utils/storage';
import { resetTrialCreated } from '../../utils/trialMatchCount';
import { legacyMaxPrepsId, teamDisplayLabel } from '../../utils/maxPreps';
import { exportBackup, importBackup, restoreAutoBackup, saveToCloud, restoreFromCloud, syncWithCloud, SYNC_STEP_LABELS } from '../../stats/backup';
import { findDuplicatePlayerGroups, findDuplicateOpponentGroups, findDuplicateOrgGroups, findDuplicateTeamGroups } from '../../stats/dedupe';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { MergeBackupModal } from './MergeBackupModal';
import { friendlySyncError } from '../../utils/syncErrorMessage';
import { Section, Row, ActionRow } from './SettingsUI';
import { DedupeModal } from './DedupeModal';
import { SyncDoneModal } from '../shared/SyncDoneModal';
import { shouldShowSyncSteps, SYNC_DONE_TOAST } from '../../utils/syncSteps';

const BTN = 'min-h-[44px] min-w-[104px] shrink-0';
const AUTO_SAVE_LABELS = { match_end: 'Match ended', before_sync: 'Before a sync', before_restore: 'Before a restore', before_redo: 'Before a redo' };

// `onStorageChange` tells the parent to re-poll the browser storage-quota
// estimate — the "Storage" bar it shows lives outside this tab (in the
// always-visible header), so it can't see these actions on its own.
export function DataManagementTab({ onStorageChange, autoOpenDedupe }) {
  const navigate = useNavigate();
  const showToast = useUiStore((s) => s.showToast);
  const { session, passes, releasePasses } = useAuth();
  const { isActive, isMaster, teamsAllowed, teamLimit, matchLimit } = usePlan();
  const fileInputRef = useRef(null);

  // MaxPreps Team ID per team (Varsity and JV have different IDs); saved on the
  // team so it syncs. A legacy single device-only ID is moved onto the
  // dashboard's default team the first time this tab opens.
  const maxPrepsTeams = useLiveQuery(() => db.teams.toArray(), []);
  const [maxPrepsDrafts, setMaxPrepsDrafts] = useState({});
  useEffect(() => {
    if (!maxPrepsTeams) return;
    const legacy = legacyMaxPrepsId();
    const defId = getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID, null);
    const def = maxPrepsTeams.find(t => t.id === defId);
    if (legacy && def && !String(def.maxpreps_team_id ?? '').trim()) {
      db.teams.update(def.id, { maxpreps_team_id: legacy }).catch(() => {});
    }
  }, [maxPrepsTeams]);
  function saveTeamMaxPrepsId(teamId) {
    const val = String(maxPrepsDrafts[teamId] ?? '').trim();
    db.teams.update(teamId, { maxpreps_team_id: val || null }).catch(() => {});
  }

  const [importing,           setImporting]           = useState(false);
  const [pendingFile,         setPendingFile]         = useState(null);
  const [confirmImport,       setConfirmImport]       = useState(false);
  const [confirmClear,        setConfirmClear]        = useState(false);
  const [showMerge,           setShowMerge]           = useState(false);
  const [showDedupe,          setShowDedupe]          = useState(!!autoOpenDedupe);
  const [restoringId,         setRestoringId]         = useState(null);
  const [confirmRestoreBackup, setConfirmRestoreBackup] = useState(null);
  const [cloudSaving,         setCloudSaving]         = useState(false);
  const [syncStep, setSyncStep] = useState(null);
  const [cloudRestoring,      setCloudRestoring]      = useState(false);
  const [lastCloudSave,       setLastCloudSave]       = useState(null);
  const [confirmCloudRestore, setConfirmCloudRestore] = useState(false);

  // Account-wide duplicate check (not scoped to one team) — was previously
  // surfaced as a dismissible banner on the Dashboard; moved here since it's
  // a data-hygiene detail, not something that needs to compete for attention
  // on the main screen. See stats/dedupe.js for why these duplicates happen
  // (renames/jersey-number edits made before the sync fix landed) and how
  // merging works.
  const dupeHealth = useLiveQuery(async () => {
    const [players, opponents, orgs, teams] = await Promise.all([
      findDuplicatePlayerGroups(),
      findDuplicateOpponentGroups(),
      findDuplicateOrgGroups(),
      findDuplicateTeamGroups(),
    ]);
    const total = players.length + opponents.length + orgs.length + teams.length;
    if (!total) return null;
    return { total, players: players.length, opponents: opponents.length, orgs: orgs.length, teams: teams.length };
  }, []);

  // Ongoing roster housekeeping check (not just first-time onboarding) — was
  // previously a dismissible banner on the Dashboard; moved here for the same
  // reason as the duplicate-records notice above.
  const defaultTeamId = getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID);
  const rosterHealth = useLiveQuery(async () => {
    if (!defaultTeamId) return null;
    const activePlayers = await db.players.where('team_id').equals(defaultTeamId).filter((p) => p.is_active).toArray();
    const missingJersey = activePlayers.filter((p) => !p.jersey_number || !String(p.jersey_number).trim());
    if (activePlayers.length >= 6 && missingJersey.length === 0) return null;
    return { count: activePlayers.length, missingJersey };
  }, [defaultTeamId]);

  const autoBackups = useLiveQuery(
    () => db.auto_backups.orderBy('created_at').reverse().limit(9).toArray(),
    []
  );

  useEffect(() => {
    // Use the access token already in React state to avoid any supabase-js
    // getSession() / __loadSession() calls, which can fire SIGNED_OUT on iOS Safari
    // if the stored session is in an unexpected state.
    if (!session?.access_token) return;
    const url = `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/backups?select=created_at&user_id=eq.${encodeURIComponent(session.user.id)}&order=created_at.desc&limit=1`;
    fetch(url, {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        Accept: 'application/json',
      },
    })
      .then(r => (r.ok ? r.json() : null))
      .then(rows => setLastCloudSave(Array.isArray(rows) && rows.length > 0 ? rows[0].created_at : null))
      .catch(() => {});
  }, [session]);

  async function handleExport() {
    try {
      await exportBackup();
      showToast('Backup exported', 'success');
      onStorageChange?.();
    } catch {
      showToast('Export failed', 'error');
    }
  }

  const [showSyncDone, setShowSyncDone] = useState(false);
  async function handleSaveToCloud() {
    setCloudSaving(true);
    try {
      const result = await syncWithCloud(supabase, session, { teamsAllowed, matchLimit, isMaster, onProgress: setSyncStep });
      setLastCloudSave(new Date().toISOString());
      if (result === 'unchanged') showToast('Already up to date — nothing new to sync.', 'success');
      else if (shouldShowSyncSteps()) setShowSyncDone(true);
      else showToast(SYNC_DONE_TOAST, 'success');
      onStorageChange?.();
    } catch (e) {
      showToast(friendlySyncError(e, 'Sync failed'), 'error');
    } finally {
      setCloudSaving(false);
      setSyncStep(null);
    }
  }

  async function handleRestoreFromCloud() {
    setCloudRestoring(true);
    setConfirmCloudRestore(false);
    try {
      await restoreFromCloud(supabase, { session });
      showToast('Restored from cloud', 'success');
      window.location.reload();
    } catch (e) {
      showToast(friendlySyncError(e, 'Cloud restore failed'), 'error');
    } finally {
      setCloudRestoring(false);
    }
  }

  function handleImportPick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingFile(file);
    setConfirmImport(true);
    e.target.value = '';
  }

  async function handleRestoreAutoBackup(backup) {
    setRestoringId(backup.id);
    setConfirmRestoreBackup(null);
    try {
      await restoreAutoBackup(backup.id);
      showToast('Backup restored', 'success');
      window.location.reload();
    } catch (e) {
      showToast(friendlySyncError(e, 'Restore failed'), 'error');
    } finally {
      setRestoringId(null);
    }
  }

  async function handleImportConfirm() {
    if (!pendingFile) return;
    setConfirmImport(false);

    setImporting(true);
    try {
      await importBackup(pendingFile, { teamsAllowed: teamLimit, matchLimit });
      showToast('Backup imported successfully', 'success');
      window.location.reload();
    } catch (e) {
      showToast(friendlySyncError(e, 'Import failed'), 'error');
      setImporting(false);
      setPendingFile(null);
    }
  }

  async function handleClearAll() {
    try {
      await db.transaction('rw', db.tables, async () => {
        for (const table of db.tables) await table.clear();
      });
      setStorageItem(STORAGE_KEYS.DEFAULT_TEAM_ID, null);
      setStorageItem(STORAGE_KEYS.DEFAULT_SEASON_ID, null);
      // Every team is gone: the server frees the passes it still can (within 24 hours of
      // choosing the team, before any match). The rest stay with their old team.
      await releasePasses((passes ?? []).filter((p) => p.team_uid).map((p) => p.id));
      // The server-side trial counter is reset to 0 below — keep the local
      // "matches ever created" tally in step with it.
      resetTrialCreated();
      // Push an empty backup to the cloud so autoSync doesn't restore the old
      // data on the next page load, and reset the server-side match counter.
      if (session) {
        await saveToCloud(supabase, session).catch(() => {});
        await supabase.from('profiles').update({ matches_created: 0 }).eq('id', session.user.id); // returns its error, never throws
      }
      showToast('All data cleared', 'info');
      window.location.reload();
    } catch {
      showToast('Failed to clear data. Please try again.', 'error');
    } finally {
      setConfirmClear(false);
    }
  }

  return (
    <div className="p-4 space-y-6">
      {showSyncDone && <SyncDoneModal onClose={() => setShowSyncDone(false)} />}
      {rosterHealth && (
        <div className="flex items-start gap-3 bg-amber-900/40 border border-amber-600/50 rounded-xl px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold text-amber-300">Roster check</p>
            <ul className="text-sm text-amber-500 mt-0.5 space-y-0.5 list-disc list-inside">
              {rosterHealth.count < 6 && (
                <li>Only {rosterHealth.count} active player{rosterHealth.count === 1 ? '' : 's'} — you need 6 to start a match.</li>
              )}
              {rosterHealth.missingJersey.length > 0 && (
                <li>
                  {rosterHealth.missingJersey.length} player{rosterHealth.missingJersey.length === 1 ? '' : 's'} missing a jersey number:{' '}
                  {rosterHealth.missingJersey.map((p) => p.name).join(', ')}
                </li>
              )}
            </ul>
            <button onClick={() => navigate(`/teams/${defaultTeamId}`)} className="text-sm text-amber-400 underline hover:text-amber-300 transition-colors mt-1">
              Go to Roster →
            </button>
          </div>
        </div>
      )}

      {session && (
        <Section title="Cloud Sync" note="Keeps your stats safe and the same on every device.">
          <ActionRow
            label="Sync Now"
            description={
              <>
                Saves your stats to the cloud and brings in anything new from your other devices. Tap it after every match, then on your other devices too.
                <span className="block mt-1 text-slate-400">
                  {lastCloudSave
                    ? `Last saved: ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(lastCloudSave))}`
                    : 'No cloud backup yet'}
                </span>
              </>
            }
          >
            <Button className={BTN} disabled={cloudSaving} onClick={handleSaveToCloud}>
              {cloudSaving ? (SYNC_STEP_LABELS[syncStep] ?? 'Syncing…') : 'Sync Now'}
            </Button>
          </ActionRow>
          <ActionRow label="Restore from Cloud" description="Replaces everything on this device with your cloud copy. Best for setting up a new device.">
            <Button className={BTN} variant="secondary" aria-label="Restore from Cloud" disabled={cloudRestoring || !lastCloudSave} onClick={() => setConfirmCloudRestore(true)}>
              {cloudRestoring ? 'Restoring…' : 'Restore'}
            </Button>
          </ActionRow>
        </Section>
      )}

      <Section title="Backup Files" note="An extra copy you keep yourself.">
        <ActionRow label="Export Backup" description="Saves a file with all your teams, matches and stats to this device.">
          <Button className={BTN} variant="secondary" aria-label="Export Backup" onClick={handleExport}>Export</Button>
        </ActionRow>
        {!isActive ? (
          <ActionRow label="Import Backup" description={`Using a backup file needs an active ${PASSES_ENABLED ? 'Season Pass' : 'plan'}.`}>
            <Button className={BTN} variant="secondary" onClick={() => navigate('/upgrade')}>{PASSES_ENABLED ? 'See Season Passes' : 'See plans'}</Button>
          </ActionRow>
        ) : (
          <>
            <ActionRow label="Import Backup" description="Replaces everything on this device with what's in a backup file.">
              <Button className={BTN} variant="secondary" aria-label="Import Backup" disabled={importing} onClick={() => fileInputRef.current?.click()}>
                {importing ? 'Importing…' : 'Import'}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleImportPick}
              />
            </ActionRow>
            <ActionRow label="Merge from Backup" description="Adds what's in a backup file to what you already have. You review it first.">
              <Button className={BTN} variant="secondary" aria-label="Merge from Backup" onClick={() => setShowMerge(true)}>Merge</Button>
            </ActionRow>
          </>
        )}
      </Section>

      {autoBackups && autoBackups.length > 0 && (
        <Section title="Auto-Saves" note="Saved on this device automatically. Restore one to go back to that moment.">
          {autoBackups.map((b) => {
            let dateStr = '';
            try { dateStr = new Date(b.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { dateStr = '—'; }
            return (
              <div key={b.id} className="flex items-center justify-between gap-4 py-2.5">
                <div className="min-w-0">
                  <div className="text-base font-medium">{dateStr}</div>
                  <div className="text-sm text-slate-300">{AUTO_SAVE_LABELS[b.label] ?? 'App opened'}</div>
                </div>
                <Button className={BTN} variant="secondary" aria-label={`Restore auto-save from ${dateStr}`} disabled={restoringId === b.id} onClick={() => setConfirmRestoreBackup(b)}>
                  {restoringId === b.id ? 'Restoring…' : 'Restore'}
                </Button>
              </div>
            );
          })}
        </Section>
      )}

      {isActive && (
        <Section title="Duplicates">
          <ActionRow
            label="Clean Up Duplicates"
            description={
              <>
                Finds players, opponents or teams saved twice and lets you combine them.
                {dupeHealth && (
                  <span className="block mt-1 text-amber-500">
                    Possible duplicates found:{' '}
                    {[
                      dupeHealth.players   > 0 && `${dupeHealth.players} player group${dupeHealth.players === 1 ? '' : 's'}`,
                      dupeHealth.opponents > 0 && `${dupeHealth.opponents} opponent group${dupeHealth.opponents === 1 ? '' : 's'}`,
                      dupeHealth.orgs      > 0 && `${dupeHealth.orgs} organization group${dupeHealth.orgs === 1 ? '' : 's'}`,
                      dupeHealth.teams     > 0 && `${dupeHealth.teams} team group${dupeHealth.teams === 1 ? '' : 's'}`,
                    ].filter(Boolean).join(', ')}
                  </span>
                )}
              </>
            }
          >
            <Button className={BTN} variant="secondary" aria-label="Clean Up Duplicates" onClick={() => setShowDedupe(true)}>Review</Button>
          </ActionRow>
        </Section>
      )}

      <Section title="MaxPreps">
        <Row label="Team IDs" description="Needed for MaxPreps export. Find it on your team's MaxPreps page → Roster/Stats → Import Stats — it's the long code in the web address.">
          {(maxPrepsTeams ?? []).length === 0 ? (
            <p className="text-sm text-slate-400">Add a team first.</p>
          ) : (
            <div className="space-y-2">
              {(maxPrepsTeams ?? []).map(t => (
                <div key={t.id}>
                  <div className="text-sm font-semibold text-slate-300 mb-1">{teamDisplayLabel(t) || 'Team'}</div>
                  <input
                    type="text"
                    value={maxPrepsDrafts[t.id] ?? t.maxpreps_team_id ?? ''}
                    onChange={(e) => setMaxPrepsDrafts(d => ({ ...d, [t.id]: e.target.value }))}
                    onBlur={() => { if (t.id in maxPrepsDrafts) saveTeamMaxPrepsId(t.id); }}
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                    className="w-full max-w-md bg-bg border border-slate-600 rounded-lg px-3 py-2 min-h-[44px] text-white text-base font-mono focus:outline-none focus:border-primary placeholder:text-slate-600"
                  />
                </div>
              ))}
            </div>
          )}
        </Row>
      </Section>

      <Section title="Danger Zone">
        <ActionRow label="Clear All Data" description="Permanently deletes every team, player, match and stat, on this device and in your cloud copy.">
          <Button className={BTN} variant="danger" aria-label="Clear All Data" onClick={() => setConfirmClear(true)}>Clear</Button>
        </ActionRow>
      </Section>

      {confirmClear && (
        <ConfirmDialog
          title="Clear All Data"
          message="This will permanently delete all teams, players, matches, and stats, on this device and in your cloud copy. This cannot be undone. Export a backup first if you might want them back."
          confirmLabel="Clear Everything"
          danger
          onConfirm={handleClearAll}
          onCancel={() => setConfirmClear(false)}
        />
      )}

      {confirmImport && (
        <ConfirmDialog
          title="Import Backup"
          message="This will REPLACE all existing data with the backup file. This cannot be undone. Export a backup first if you want to preserve current data."
          confirmLabel="Import & Replace"
          danger
          onConfirm={handleImportConfirm}
          onCancel={() => { setConfirmImport(false); setPendingFile(null); }}
        />
      )}

      {confirmCloudRestore && (
        <ConfirmDialog
          title="Restore from Cloud"
          message={`This will REPLACE all local data with your cloud backup${lastCloudSave && !isNaN(new Date(lastCloudSave)) ? ` from ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(lastCloudSave))}` : ''}. Any changes made since your last cloud save will be lost. Export a local backup first if you want to preserve current data.`}
          confirmLabel="Restore & Replace"
          danger
          onConfirm={handleRestoreFromCloud}
          onCancel={() => setConfirmCloudRestore(false)}
        />
      )}

      {confirmRestoreBackup && (
        <ConfirmDialog
          title="Restore Auto-Save"
          message={`This will REPLACE all current data with the auto-save from ${new Date(confirmRestoreBackup.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Any data recorded since then will be lost. Export a backup first if needed.`}
          confirmLabel="Restore & Replace"
          danger
          onConfirm={() => handleRestoreAutoBackup(confirmRestoreBackup)}
          onCancel={() => setConfirmRestoreBackup(null)}
        />
      )}

      {showMerge && (
        <MergeBackupModal
          onClose={() => setShowMerge(false)}
          onSuccess={() => showToast('Merge complete', 'success')}
        />
      )}

      {showDedupe && (
        <DedupeModal onClose={() => setShowDedupe(false)} />
      )}
    </div>
  );
}
