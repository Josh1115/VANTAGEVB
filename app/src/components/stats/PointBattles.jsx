import { computePointBattles, winPct, MIN_SAMPLE } from '../../stats/pointBattles';

const rec    = (r) => `${r.w}–${r.l}`;
const played = (r) => r.w + r.l;
const tone   = (r) => {
  const p = winPct(r);
  return p == null ? 'text-slate-600' : p >= 0.6 ? 'text-emerald-400' : p >= 0.4 ? 'text-amber-400' : 'text-red-400';
};

function Rec({ r }) {
  return (
    <span className={`w-16 sm:w-20 shrink-0 text-center tabular-nums ${tone(r)}`}>
      <span className="block text-base font-black leading-tight">{played(r) ? rec(r) : '—'}</span>
      {played(r) > 0 && <span className="block text-[10px] font-bold opacity-70">{Math.round(winPct(r) * 100)}%</span>}
    </span>
  );
}

// What matters more: earning points, or making fewer errors than them?
function takeaway({ earnedOnly: e, errorsOnly: f }) {
  if (played(e) < MIN_SAMPLE || played(f) < MIN_SAMPLE) return null;
  const gap = winPct(e) - winPct(f);
  const records = `You're ${rec(e)} when you only out-earn them, and ${rec(f)} when you only win the error battle.`;
  if (Math.abs(gap) < 0.15) return `${records} Both matter about the same for your team.`;
  return gap > 0
    ? `${records} Earning points matters more for your team than playing clean.`
    : `${records} Playing clean matters more for your team than earning points.`;
}

// won / lost: point groups for each match (or set) won and lost. skipped = how many
// had no opponent stats, so there was nothing to compare.
export function PointBattles({ won, lost, skipped = 0, isSet = false }) {
  const data = computePointBattles(won, lost);
  if (!data) return null;
  const { battles, combos } = data;
  const units = isSet ? 'sets' : 'matches';
  const text  = takeaway(combos);
  const COMBOS = [
    ['Did both', combos.both], ['Only out-earned them', combos.earnedOnly],
    ['Only won the error battle', combos.errorsOnly], ['Did neither', combos.neither],
  ];
  const group = (title, list) => list.length > 0 && (
    <div className="bg-surface rounded-xl p-3.5 border border-slate-700/40">
      <div className="flex items-end gap-2 pb-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
        <span className="flex-1 text-xs font-black text-slate-300">{title}</span>
        <span className="w-16 sm:w-20 shrink-0 text-center">When you win it</span>
        <span className="w-16 sm:w-20 shrink-0 text-center">When you lose it</span>
      </div>
      {list.map((b) => (
        <div key={b.key} className="flex items-center gap-2 py-2 border-t border-slate-700/50">
          <span className="flex-1 min-w-0 text-sm font-semibold text-slate-200 leading-snug">{b.label}</span>
          <Rec r={b.won} />
          <Rec r={b.lost} />
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-2.5">
      <div className="px-1">
        <p className="text-xs font-black tracking-widest text-slate-500 uppercase">Point Battles</p>
        <p className="text-xs text-slate-500 mt-0.5">Your record in {units} when you win or lose each battle. The ones that matter most are first.</p>
      </div>
      <div className="grid gap-2.5 lg:grid-cols-2 items-start">
        {group('Against everything they earned', battles.filter((b) => b.vsOppo))}
        {group('Head to head', battles.filter((b) => !b.vsOppo))}
      </div>
      <div className="bg-surface rounded-xl p-3.5 border border-slate-700/40">
        <p className="text-xs font-black uppercase tracking-wide text-slate-300">Out-earn them, or make fewer errors?</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2.5">
          {COMBOS.map(([label, r]) => (
            <div key={label} className="rounded-lg bg-slate-800/60 px-2 py-2 flex flex-col items-center justify-between gap-1 text-center">
              <span className="text-[11px] font-semibold text-slate-400 leading-tight">{label}</span>
              <Rec r={r} />
            </div>
          ))}
        </div>
        {text && <p className="text-sm text-slate-200 mt-2.5 leading-relaxed">{text}</p>}
      </div>
      <p className="px-1 text-[11px] text-slate-500">
        Ties aren&apos;t counted in the battles.{skipped > 0 && ` ${skipped} ${isSet ? 'set' : 'match'}${skipped === 1 ? '' : isSet ? 's' : 'es'} left out: no opponent stats.`}
      </p>
    </div>
  );
}
