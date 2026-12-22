import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../utils/supabase';
import { downloadCloudBackup, restoreFromCloud } from '../../stats/backup';
import { clearDamagedDb } from '../../db/repair';
import { clearRestorePending } from '../../db/openState';
import { friendlySyncError } from '../../utils/syncErrorMessage';
import { reportError } from '../../utils/errorReporting';

const SUPPORT = 'vantagevb@gmail.com';
const primary = 'w-full rounded-xl bg-primary py-3.5 text-lg font-bold text-white active:brightness-90 disabled:opacity-50';
const secondary = 'w-full rounded-xl border border-slate-600 bg-slate-800 py-3.5 text-lg font-bold text-white active:brightness-90 disabled:opacity-50';

// When was this account last saved to the cloud? { status: 'found', at } | 'none' | 'failed'.
// Plain fetch with the token we already hold: see AuthContext on iOS and getSession().
async function lastCloudSave(session) {
  try {
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/backups?select=created_at&user_id=eq.${encodeURIComponent(session.user.id)}&order=created_at.desc&limit=1`,
      { headers: { Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Accept: 'application/json' } },
    );
    if (!res.ok) return { status: 'failed' };
    const rows = await res.json();
    return rows?.[0]?.created_at ? { status: 'found', at: rows[0].created_at } : { status: 'none' };
  } catch {
    return { status: 'failed' };
  }
}

const fmtSaved = (at) => new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// Shown instead of the app when this device's saved data won't open, even after
// a reload. Deletes nothing unless the coach confirms Restore from Cloud.
export function DataRepairScreen({ repair }) {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-6 py-10">
      <div className="w-full max-w-lg space-y-5">
        {repair.kind === 'restoring' ? <FinishRestore /> : <DamagedData error={repair.error} />}
        <p className="text-center text-sm text-slate-400">
          Need help? <a href={`mailto:${SUPPORT}?subject=Trouble%20opening%20my%20saved%20data`} className="font-semibold text-primary">{SUPPORT}</a>
        </p>
      </div>
    </div>
  );
}

const Problem = ({ text }) => text && <p role="alert" className="rounded-xl border border-red-700/60 bg-red-900/30 px-4 py-3 text-base text-red-200">{text}</p>;

function DamagedData({ error }) {
  const { session } = useAuth();
  const [cloud, setCloud] = useState({ status: 'checking' });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    reportError({ message: `Saved data won't open: ${error?.name ?? ''} ${error?.message ?? ''}`, stack: error?.stack, kind: 'db-open' });
  }, [error]);
  useEffect(() => {
    let live = true;
    lastCloudSave(session).then((r) => { if (live) setCloud(r); });
    return () => { live = false; };
  }, [session]);

  // Cloud copy first; the damaged data is only cleared once that's safely in hand.
  // FinishRestore loads it after the reload.
  async function restore() {
    setProblem(null);
    setBusy(true);
    try {
      await clearDamagedDb(await downloadCloudBackup(supabase, { session }));
      window.location.reload();
    } catch (e) {
      setProblem(friendlySyncError(e, 'Restore failed'));
      setConfirming(false);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="text-center space-y-2">
        <h1 className="text-2xl font-black text-white">We had trouble opening your saved data</h1>
        <p className="text-base text-slate-300">Nothing has been deleted. Try again first. That often fixes it.</p>
      </div>
      <Problem text={problem} />
      {confirming ? (
        <div className="rounded-xl border border-amber-600/60 bg-amber-900/20 p-4 space-y-4">
          <p className="text-lg font-bold text-white">Replace the data on this device?</p>
          <p className="text-base text-slate-200">
            This loads your cloud copy from <span className="font-bold text-white">{fmtSaved(cloud.at)}</span>.
            Anything recorded on this device after that and not synced <span className="font-bold text-white">will be lost for good</span>.
          </p>
          <button type="button" onClick={restore} disabled={busy} className={primary}>{busy ? 'Restoring…' : 'Yes, Restore from Cloud'}</button>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={secondary}>Go Back</button>
        </div>
      ) : (
        <div className="space-y-3">
          <button type="button" onClick={() => window.location.reload()} className={primary}>Try Again</button>
          <button type="button" onClick={() => { setProblem(null); setConfirming(true); }} disabled={cloud.status !== 'found'} className={secondary}>Restore from Cloud</button>
          <p className="text-center text-sm text-slate-400">
            {cloud.status === 'checking' && 'Checking for your cloud copy…'}
            {cloud.status === 'found' && <>Last saved to the cloud: {fmtSaved(cloud.at)}</>}
            {cloud.status === 'none' && 'This account has no cloud copy, so there is nothing to restore. Contact us before doing anything else.'}
            {cloud.status === 'failed' && "Couldn't check for your cloud copy. Connect to the internet, then tap Try Again."}
          </p>
        </div>
      )}
      <p className="text-center text-sm text-slate-400">Still stuck? Restart your device, then open Vantage again. Don't clear your browser data.</p>
    </>
  );
}

function FinishRestore() {
  const { session } = useAuth();
  const [step, setStep] = useState('downloading'); // null = stopped on a problem
  const [problem, setProblem] = useState(null);
  const started = useRef(false);

  async function load() {
    setProblem(null);
    setStep('downloading');
    try {
      await restoreFromCloud(supabase, { session, onProgress: setStep });
      clearRestorePending();
      window.location.reload();
    } catch (e) {
      setProblem(friendlySyncError(e, 'Restore failed'));
      setStep(null);
    }
  }
  const loadRef = useRef(load);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadRef.current();
  }, []);

  if (step != null) return <h1 className="text-center text-2xl font-black text-white" role="status">Loading your cloud copy…</h1>;
  return (
    <>
      <div className="text-center space-y-2">
        <h1 className="text-2xl font-black text-white">Your restore isn't finished</h1>
        <p className="text-base text-slate-300">Your cloud copy is safe. It just hasn't been loaded onto this device yet.</p>
      </div>
      <Problem text={problem} />
      <button type="button" onClick={load} className={primary}>Try Again</button>
      <button type="button" onClick={clearRestorePending} className={secondary}>Skip for Now</button>
      <p className="text-center text-sm text-slate-400">If you skip, Vantage opens empty. Tap Sync Now when you have internet to bring your teams back.</p>
    </>
  );
}
