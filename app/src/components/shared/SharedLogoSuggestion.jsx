import { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useUiStore } from '../../store/uiStore';
import { findSharedLogo, findOwnSchoolLogo, getHomeState, reportSharedLogo, stateCode, schoolNameKey as keyOf, dismissedLogos as dismissed, dismissLogo } from '../../utils/sharedLogos';
import { findOpponentByName } from '../../stats/queries';

// "Other coaches use this logo for X — Use it?" banner. Looks up the shared logo
// library for `name` (same state first, else another state). Renders nothing
// when offline, nothing is found, or the coach said No thanks for this school.
// `ownSchool`: the coach's own school (Add/Edit Organization). Matches on the
// `state` typed in the form and never offers a logo from a different state.
export function SharedLogoSuggestion({ name, onUse, className = '', ownSchool = false, state = '' }) {
  const { session } = useAuth() ?? {};
  const showToast = useUiStore((s) => s.showToast);
  const [found, setFound] = useState(null);
  const school = keyOf(name);
  const ownState = ownSchool ? stateCode(state) : '';
  const dismissKey = ownSchool ? `own:${school}` : school;
  const key = ownSchool ? `${dismissKey}|${ownState}` : school;

  useEffect(() => {
    let alive = true;
    if (school.length < 3 || dismissed().has(dismissKey)) return undefined;
    const t = setTimeout(async () => {
      // Already have a logo for this opponent on this device? Nothing to suggest.
      const local = ownSchool ? null : await findOpponentByName(name).catch(() => null);
      if (local?.logo_data_url) return;
      const hit = ownSchool
        ? await findOwnSchoolLogo(session, name, ownState)
        : await findSharedLogo(session, name, await getHomeState());
      if (alive) setFound(hit ? { ...hit, key } : null);
    }, 500); // wait for typing to pause
    return () => { alive = false; clearTimeout(t); };
  }, [key, session]); // eslint-disable-line react-hooks/exhaustive-deps

  // Only show a result for the name currently typed.
  if (!found || found.key !== key) return null;

  const noThanks = () => {
    dismissLogo(dismissKey);
    setFound(null);
  };
  const report = async () => {
    setFound(null);
    await reportSharedLogo(session, found.id);
    showToast('Thanks — logo reported', 'success');
  };

  return (
    <div className={`flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/10 p-2.5 ${className}`}>
      <img src={found.logo} alt="" className="h-10 w-12 object-contain shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-slate-200 leading-snug">
          Other Vantage coaches use this logo for <span className="font-bold text-white">{String(name).trim()}</span>
          {found.state && (!found.sameState || found.showState) && <span className="text-amber-300"> ({found.state})</span>}.
        </p>
        <div className="mt-1.5 flex items-center gap-3">
          <button type="button" onClick={() => { onUse(found.logo); setFound(null); }}
            className="px-2.5 py-1 rounded-lg bg-primary text-white text-xs font-bold">Use it</button>
          <button type="button" onClick={noThanks} className="text-xs font-semibold text-slate-400 hover:text-white">No thanks</button>
          <button type="button" onClick={report} className="ml-auto text-[11px] text-slate-500 hover:text-red-400 underline">Report</button>
        </div>
      </div>
    </div>
  );
}
