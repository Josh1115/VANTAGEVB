import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Dexie from 'dexie';
import { supabase } from '../utils/supabase';
import { syncWithCloud } from '../stats/backup';
import { isBiggerPlan, resolvePlanFromProfile } from '../utils/planLimits';
import { PENDING_PLAN_KEY, startPlanCheckout } from '../utils/checkout';
import { router } from '../router';
import { db } from '../db/schema';
import { backfillLiberoSwapPositions } from '../db/liberoBackfill';
import { reviewSets } from '../db/setReview';
import { getStorageItem, setStorageItem, STORAGE_KEYS } from '../utils/storage';
import { raiseTrialCreatedFloor, applyServerReset } from '../utils/trialMatchCount';
import { AUTO_SYNC_ENABLED, PASSES_ENABLED } from '../constants';
import { cachePasses, knownOffline, loadPasses, queueRelease, readCachedPasses, withTimeout } from '../utils/passApi';

// Wipe all user-specific localStorage settings so one account's data can't
// bleed into the next account that opens the app on the same device.
function clearUserSettings() {
  try {
    Object.values(STORAGE_KEYS).forEach(key => localStorage.removeItem(key));
    // Tool-page drafts (PracticeGame/ServeTracker/ServeReceive) and per-match
    // scout flags use dynamic keys outside STORAGE_KEYS — sweep them too.
    Object.keys(localStorage)
      .filter(key => key.startsWith('vbstat_draft_') || key.startsWith('vbstat_scout_'))
      .forEach(key => localStorage.removeItem(key));
  } catch { /* best-effort clear */ }
}

// Read the Supabase session straight out of localStorage, bypassing
// supabase-js's own getSession()/getUser(). On iOS Safari those calls run an
// internal validity check that can wrongly decide a perfectly good session is
// invalid, delete it from storage, and broadcast a false SIGNED_OUT — which
// logs the coach out and reloads the app. Reading the raw value ourselves
// can't trigger that check.
function readStoredSession() {
  try {
    const host = new URL(import.meta.env.VITE_SUPABASE_URL).hostname;
    const key = `sb-${host.split('.')[0]}-auth-token`;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.access_token && parsed?.refresh_token && parsed?.user) return parsed;
  } catch { /* malformed/missing — treat as no session */ }
  return null;
}

const AUTH_CONTEXT_DEFAULT = {
  session: null,
  profile: null,
  loading: true,
  recoveryMode: false,
  clearRecoveryMode: () => {},
  signOut: async () => {},
  refreshProfile: () => {},
  passes: null,
  refreshAccess: async () => null,
  notePassAttached: () => {},
  releasePasses: async () => {},
};

const AuthContext = createContext(AUTH_CONTEXT_DEFAULT);

const USER_ID_KEY  = 'vbstat_user_id';
const MIGRATED_KEY = 'vbstat_shared_migrated';
// Same literal as App.jsx's HOME_REDIRECT_KEY (not imported, to avoid a
// circular import) — cleared here so a genuine sign-out/account-switch
// still lands the next login on the dashboard, not wherever this tab was.
const HOME_REDIRECT_KEY = 'vbstat_home_redirected';

const MIGRATION_TABLES = [
  'organizations', 'teams', 'seasons', 'players', 'opponents',
  'matches', 'sets', 'lineups', 'substitutions', 'rallies', 'contacts',
  'saved_lineups', 'opp_tendencies', 'timeouts', 'historical_records',
  'season_history', 'tourney_entries', 'player_commits', 'auto_backups',
  'accolade_types', 'accolade_winners', 'practice_sessions',
];

// One-time migration: copy data from the old shared VBAPPv2 DB into the
// user's personal DB. Runs at most once per device (flag in localStorage).
//
// Only safe to do unattended when the account's cloud backup is also empty —
// i.e. this is genuinely the first device ever setting this account up, so
// there's nothing for the leftover local data to conflict with. If the cloud
// already has data (another device already set the account up), this old
// local copy was built independently and may not match it record-for-record
// (a typo'd team name, a jersey number one device has and the other doesn't).
// Auto-merging that in is exactly how duplicates were getting created — so
// leave it untouched instead; a coach who wants it can bring it in
// deliberately via Merge from Backup, which shows a review screen first.
async function migrateSharedDb() {
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return;

    const sharedDb = new Dexie('VBAPPv2');
    await sharedDb.open();

    const sharedTeamCount = await sharedDb.table('teams').count().catch(() => 0);
    if (sharedTeamCount === 0) {
      sharedDb.close();
      localStorage.setItem(MIGRATED_KEY, '1');
      return;
    }

    // Only migrate if the user's personal DB is still empty
    const myTeamCount = await db.teams.count();
    if (myTeamCount > 0) {
      sharedDb.close();
      localStorage.setItem(MIGRATED_KEY, '1');
      return;
    }

    // Atomically claim the right to migrate — see claim_migration() in
    // supabase/migrations/20260821_atomic_migration_claim.sql. Only one
    // concurrent device can ever win this, closing the race where two devices
    // both check "does cloud data exist yet?" at the same instant and both
    // proceed to migrate their own (possibly different) local data.
    const { data: claimed, error: claimError } = await supabase.rpc('claim_migration');
    if (claimError || !claimed) {
      sharedDb.close();
      localStorage.setItem(MIGRATED_KEY, '1');
      return;
    }

    for (const tableName of MIGRATION_TABLES) {
      try {
        const rows = await sharedDb.table(tableName).toArray();
        if (rows.length) await db.table(tableName).bulkAdd(rows);
      } catch {
        // Table may not exist in older schema versions — skip
      }
    }

    sharedDb.close();
    localStorage.setItem(MIGRATED_KEY, '1');
  } catch {
    // Migration failure is non-fatal — app still works
  }
}

export function AuthProvider({ children }) {
  const [session,      setSession]      = useState(undefined);
  // Seed from the last known profile so a device that opens offline keeps
  // whatever plan/entitlement it last confirmed, instead of starting locked.
  const [profile,      setProfile]      = useState(() => {
    try {
      const cached = getStorageItem(STORAGE_KEYS.PROFILE_CACHE);
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  // Season Passes, seeded from the last known list for the same reason. null = never loaded.
  const [passes, setPasses] = useState(() => (PASSES_ENABLED ? readCachedPasses() : null));
  const [recoveryMode, setRecoveryMode] = useState(false);
  const reloading = useRef(false);

  function switchToUser(uid) {
    if (reloading.current) return;
    reloading.current = true;
    // Only wipe personalized settings when a DIFFERENT account was previously
    // active on this device — not on first-ever login, and not when the same
    // coach signs back in after a sign-out (clearUser() below now leaves this
    // marker in place specifically so this comparison can tell them apart).
    const priorUid = localStorage.getItem(USER_ID_KEY);
    if (priorUid && priorUid !== uid) clearUserSettings();
    try { localStorage.setItem(USER_ID_KEY, uid); } catch { /* best-effort */ }
    try { sessionStorage.removeItem(HOME_REDIRECT_KEY); } catch { /* best-effort */ }
    window.location.reload();
  }

  function clearUser() {
    if (reloading.current) return;
    reloading.current = true;
    // Deliberately keep vbstat_user_id and personalized settings on sign-out —
    // wiping them here meant every ordinary sign-out/sign-in cycle looked
    // identical to a genuine account switch and reset all settings for the
    // same coach. The shared-device protection still applies: switchToUser()
    // wipes settings when a *different* account's uid shows up later.
    try { sessionStorage.removeItem(HOME_REDIRECT_KEY); } catch { /* best-effort */ }
    window.location.reload();
  }

  async function fetchPasses(userId) {
    if (!PASSES_ENABLED) return null;
    const list = await loadPasses(userId);
    if (list) setPasses(list); // no answer: keep what this device already knew
    return list;
  }

  async function fetchProfile(userId) {
    fetchPasses(userId);
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (data) {
      setProfile(data);
      setStorageItem(STORAGE_KEYS.PROFILE_CACHE, JSON.stringify(data));

      // Keep the local "trial matches ever created" tally in step with the
      // server: honor a support-issued reset (can lower it, once per stamp),
      // then floor it to the server's count so a reinstall / second device
      // can't restart at 0.
      if (data.plan === 'trial') {
        applyServerReset(data.match_count_reset_at, data.matches_created);
        raiseTrialCreatedFloor(data.matches_created);
      }

      // Seed localStorage from profile on first login — only if the key is empty
      if (!getStorageItem(STORAGE_KEYS.COACH_NAME) && data.coach_name)
        setStorageItem(STORAGE_KEYS.COACH_NAME, data.coach_name);
      if (!getStorageItem(STORAGE_KEYS.PROGRAM_NAME) && data.school_name)
        setStorageItem(STORAGE_KEYS.PROGRAM_NAME, data.school_name);
    } else if (!error) {
      // Query genuinely found no profile row — that's real, not a dropped
      // connection. Clear it (and the stale cache) rather than keep it around.
      setProfile(null);
      setStorageItem(STORAGE_KEYS.PROFILE_CACHE, null);
    }
    // else: the request itself failed (e.g. offline) — leave the existing/cached
    // profile in place instead of wiping it and locking the app out.
  }

  // A visitor may have picked a plan before signing up (see LoginPage). Once a
  // real session exists, honor that intent by starting checkout immediately —
  // this redirects away from the app entirely on success, so nothing else needs
  // to run after it.
  async function maybeStartPendingCheckout(session) {
    const planKey = localStorage.getItem(PENDING_PLAN_KEY);
    if (!planKey) return;
    localStorage.removeItem(PENDING_PLAN_KEY);
    try {
      // A coach who already has a plan can't move up to a bigger one here.
      const { data: prof } = await supabase.from('profiles').select('plan, plan_expires_at').eq('id', session.user.id).single();
      if (!PASSES_ENABLED && isBiggerPlan(resolvePlanFromProfile(prof).plan, planKey)) { router.navigate('/upgrade'); return; }
      await startPlanCheckout(session, planKey);
    } catch {
      // Surface the failure instead of dropping it silently — the visitor picked
      // a plan before creating an account, so losing that signal here means they'd
      // land in the app on Trial with no explanation of what happened to it.
      router.navigate('/upgrade?checkout_failed=1');
    }
  }

  async function autoSync(session) {
    // Automatic sync is disabled while cloud sync is being diagnosed — cloud
    // sync now only runs on an explicit "Save to Cloud" / "Restore from Cloud"
    // tap. Re-enable via AUTO_SYNC_ENABLED in constants.
    if (!AUTO_SYNC_ENABLED) return;
    // Guard: if the open DB doesn't belong to this session user, the page is
    // mid-reload after an account switch. Abort to prevent saving one user's
    // local data under a different user's cloud backup.
    if (db.name !== `VBAPPv2_${session.user.id}`) return;
    try {
      // Plan limits are enforced the same way as the manual "Restore from Cloud"
      // button — otherwise an oversized/stale cloud backup could silently
      // reappear via merge on a device that's under its plan's limits.
      const { data: prof } = await supabase
        .from('profiles')
        .select('plan, plan_expires_at')
        .eq('id', session.user.id)
        .single();
      const { teamsAllowed, matchLimit, isMaster } = resolvePlanFromProfile(prof);
      await syncWithCloud(supabase, session, { teamsAllowed, matchLimit, isMaster });
    } catch {
      // Sync failures are silent — app still works offline
    }
  }

  useEffect(() => {
    // On load: verify the open DB matches the session user.
    // If not, store the correct user ID and reload so schema.js opens the right DB.
    const initialSession = readStoredSession();

    // Deferred (not called synchronously in the effect body) to match how
    // this always ran before — previously inside a getSession() .then().
    Promise.resolve().then(() => {
      const initialUid = initialSession ? localStorage.getItem(USER_ID_KEY) : null;

      if (initialSession && initialUid !== initialSession.user?.id) {
        switchToUser(initialSession.user.id);
      } else if (initialSession) {
        setSession(initialSession);
        fetchProfile(initialSession.user.id);
        maybeStartPendingCheckout(initialSession);
        Promise.all([migrateSharedDb(), backfillLiberoSwapPositions()]).then(reviewSets).then(() => autoSync(initialSession));
      } else {
        setSession(null);
      }
    });

    // supabase-js always fires one callback immediately after subscribing
    // (INITIAL_SESSION, or SIGNED_OUT if the bug above tripped). We've
    // already established the real state above from raw storage, so ignore
    // that one leading callback whenever we know a session actually exists —
    // every callback after it is trusted normally.
    let settled = false;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setSession(session ?? null);
        setRecoveryMode(true);
        return;
      }

      if (!settled) {
        settled = true;
        if (initialSession) return;
      }

      if (session) {
        const stored = localStorage.getItem(USER_ID_KEY);
        if (stored !== session.user.id) {
          switchToUser(session.user.id);
          return;
        }
      }

      setSession(session ?? null);

      if (session) {
        fetchProfile(session.user.id);
        maybeStartPendingCheckout(session);
        if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
          Promise.all([migrateSharedDb(), backfillLiberoSwapPositions()]).then(reviewSets).then(() => autoSync(session));
        }
      } else {
        setProfile(null);
        // Only reload on explicit sign-out — not on session expiry
        if (event === 'SIGNED_OUT') clearUser();
      }
    });

    return () => subscription.unsubscribe();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional (reviewed 2026-12-20): deps chosen on purpose; adding the rest would re-run too often
  }, []);

  // Try a sync the moment the device regains a connection — covers a device
  // that finished a match while offline (gym wifi, no signal) and would
  // otherwise just sit there until someone happens to reopen the app. Best
  // effort: the 'online' event isn't a perfect signal (some devices fire it
  // for a wifi connection with no real internet), but it's a real improvement
  // over waiting on the user to notice. autoSync() already fails silently and
  // re-checks the DB-user guard, so this is safe to fire opportunistically.
  useEffect(() => {
    if (!session || !AUTO_SYNC_ENABLED) return;
    const handleOnline = () => autoSync(session);
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [session]);

  async function signOut() {
    await supabase.auth.signOut({ scope: 'local' });
  }

  function refreshProfile() {
    if (session) fetchProfile(session.user.id);
  }

  // Ask the server for this coach's plan and passes right now.
  // Returns { profile, passes }, or null when it couldn't be reached.
  const userId = session?.user?.id;
  const refreshAccess = useCallback(async () => {
    if (!userId || knownOffline()) return null;
    try {
      const [prof, list] = await Promise.all([
        withTimeout(supabase.from('profiles').select('*').eq('id', userId).single()),
        loadPasses(userId),
      ]);
      if (prof.error || !prof.data || !list) return null;
      setProfile(prof.data);
      setStorageItem(STORAGE_KEYS.PROFILE_CACHE, JSON.stringify(prof.data));
      setPasses(list);
      return { profile: prof.data, passes: list };
    } catch {
      return null;
    }
  }, [userId]);

  // Show a just-attached pass right away.
  const notePassAttached = useCallback((passId, teamUid, teamKey) => {
    setPasses((prev) => {
      const next = (prev ?? []).map((p) => (p.id === passId ? { ...p, team_uid: teamUid, team_key: teamKey } : p));
      cachePasses(next);
      return next;
    });
  }, []);

  // The coach deleted these passes' team: ask the server to free them, now or when
  // back online. It may keep a pass on its team (used, or attached 24+ hours ago).
  const releasePasses = useCallback(async (ids, merge = false) => {
    if (!PASSES_ENABLED || !ids.length) return;
    queueRelease(ids, merge);
    if (!userId) return;
    const list = await loadPasses(userId);
    if (list) setPasses(list);
  }, [userId]);

  return (
    <AuthContext.Provider value={{
      session,
      profile,
      passes,
      refreshAccess,
      notePassAttached,
      releasePasses,
      loading: session === undefined,
      recoveryMode,
      clearRecoveryMode: () => setRecoveryMode(false),
      signOut,
      refreshProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- intentional (reviewed 2026-12-20): hook lives with its provider on purpose
export const useAuth = () => useContext(AuthContext);
