import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';
import { useAuth } from '../../contexts/AuthContext';
import { useUiStore, selectShowToast } from '../../store/uiStore';
import { findOwnSchoolLogo, schoolNameKey, isOwnLogoDeclined } from '../../utils/sharedLogos';
import { isLogoPopupHidden, hideLogoPopup } from '../../utils/logoPopup';

// Home page pop-up: "Another Vantage coach added a logo for <your school>. Use it?"
// Only when the coach's own school has no logo and the shared library has one.
// Stays until answered. No = ask again in a week; with the box checked = never.
// Drawn on document.body so page animations can't trap its fixed position.
export function SchoolLogoPopup({ teamId }) {
  const { session } = useAuth() ?? {};
  const showToast = useUiStore(selectShowToast);
  const [found, setFound] = useState(null);
  const [never, setNever] = useState(false);

  const org = useLiveQuery(async () => {
    const team = teamId ? await db.teams.get(teamId) : null;
    return team?.org_id != null ? (await db.organizations.get(team.org_id)) ?? null : null;
  }, [teamId]);
  const orgId = org?.id ?? null;
  const name = org?.name ?? '';
  const state = org?.state ?? org?.state_division ?? '';
  const needsLogo = !!org && !org.logo_data_url;
  const school = schoolNameKey(name);

  useEffect(() => {
    let alive = true;
    if (!needsLogo || school.length < 3 || isOwnLogoDeclined(name) || isLogoPopupHidden(school)) return undefined;
    findOwnSchoolLogo(session, name, state).then((hit) => {
      if (alive) setFound(hit ? { ...hit, orgId, school } : null);
    });
    return () => { alive = false; };
  }, [needsLogo, orgId, school, name, state, session]);

  if (!needsLogo || !found || found.orgId !== orgId || found.school !== school) return null;

  const use = async () => {
    try {
      await db.organizations.update(orgId, { logo_data_url: found.logo });
      setFound(null);
      showToast('Logo added', 'success');
    } catch (err) {
      showToast(`Could not add logo: ${err.message}`, 'error');
    }
  };
  const no = () => { hideLogoPopup(school, never); setFound(null); };

  return createPortal(
    <div
      role="dialog"
      aria-label="School logo found"
      className="fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-2rem)] max-w-md rounded-2xl border border-primary/60 bg-slate-900 p-4 shadow-2xl"
      style={{ top: 'calc(env(safe-area-inset-top) + 5.5rem)' }}
    >
      <div className="flex items-center gap-4">
        <img src={found.logo} alt="" className="h-16 w-16 object-contain shrink-0" />
        <p className="text-sm text-slate-200 leading-snug">
          Another Vantage coach added a logo for <span className="font-bold text-white">{name}</span>
          {found.showState && <span className="text-amber-300"> ({found.state})</span>}. Use it?
        </p>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={no} className="flex-1 rounded-lg bg-slate-700 py-2.5 text-sm font-bold text-white">No</button>
        <button type="button" onClick={use} className="flex-1 rounded-lg bg-primary py-2.5 text-sm font-bold text-white">Use it</button>
      </div>
      <label className="mt-2 flex items-center gap-2 py-1 cursor-pointer">
        <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} className="w-4 h-4 accent-primary" />
        <span className="text-xs text-slate-400">Don&apos;t show me again</span>
      </label>
    </div>,
    document.body,
  );
}
