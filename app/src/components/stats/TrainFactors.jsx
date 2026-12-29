import { useMemo, useState } from 'react';
import { computeTrainFactors } from '../../stats/trainFactors';

const GAP = {
  big:  { label: 'Big gap',      cls: 'bg-emerald-400/10 text-emerald-400 border-emerald-400/30' },
  some: { label: 'Some gap',     cls: 'bg-amber-400/10 text-amber-400 border-amber-400/30' },
  none: { label: 'No clear gap', cls: 'bg-slate-700/40 text-slate-400 border-slate-600/50' },
};
const Gap = ({ gap }) => (
  <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-md border uppercase tracking-wide ${GAP[gap].cls}`}>{GAP[gap].label}</span>
);

const markText = (r) => `${r.fmt(r.mark)} or ${r.higherBetter ? 'better' : 'lower'}`;

function RecordRow({ label, rec, bar }) {
  const total = rec.w + rec.l;
  return (
    <div className="flex items-center gap-3">
      <span className="w-20 shrink-0 text-sm text-slate-300">{label}</span>
      <span className="w-14 shrink-0 text-base font-black text-white tabular-nums">{rec.w}–{rec.l}</span>
      <div className="flex-1 h-2 rounded-full bg-slate-700 overflow-hidden">
        <div className={`h-full rounded-full ${bar}`} style={{ width: total ? `${(rec.w / total) * 100}%` : 0 }} />
      </div>
      <span className="w-20 shrink-0 text-right text-xs text-slate-400 tabular-nums">{total ? `won ${Math.round((rec.w / total) * 100)}%` : '—'}</span>
    </div>
  );
}

function Averages({ r }) {
  return (
    <p className="text-xs text-slate-400">
      Wins avg <span className="font-bold text-emerald-400">{r.fmt(r.winAvg)}</span> · Losses avg <span className="font-bold text-red-400">{r.fmt(r.lossAvg)}</span>
    </p>
  );
}

function TrainCard({ r, rank, units }) {
  return (
    <div className="bg-surface rounded-xl p-3.5 border border-slate-700/40 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-black uppercase tracking-wide text-white">#{rank} {r.label}</span>
        <Gap gap={r.gap} />
      </div>
      {r.gap === 'none' ? (
        <p className="text-sm text-slate-400">
          {r.reversed ? 'Not better in your wins, so there is no mark to chase here.' : 'About the same in wins and losses, so there is no mark to chase here.'}
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-300">Your mark: <span className="font-black text-white">{markText(r)}</span></p>
          <div className="space-y-1.5">
            <RecordRow label="Hit it" rec={r.hitRecord} bar="bg-emerald-500" />
            <RecordRow label="Missed it" rec={r.missRecord} bar="bg-red-500" />
          </div>
          <div className="flex items-center gap-2 text-sm text-slate-300">
            Last {r.last.length} {units}:
            {r.last.map((hit, i) => (
              <span key={i} aria-label={hit ? 'hit' : 'missed'} className={`font-black ${hit ? 'text-emerald-400' : 'text-red-400'}`}>{hit ? '✓' : '✗'}</span>
            ))}
            <span className="text-xs text-slate-500">newest on the right</span>
          </div>
          {r.smallSample && <p className="text-xs font-semibold text-amber-500">Small sample: fewer than 5 {units} on one side of the mark</p>}
        </>
      )}
      <Averages r={r} />
    </div>
  );
}

// howFor(key): optional "How?" breakdown for a result stat, or null.
export function TrainFactors({ win, loss, metrics, isSet, howFor }) {
  const [showResults, setShowResults] = useState(false);
  const [howKey, setHowKey] = useState(null);
  const { train, results, focus } = useMemo(() => computeTrainFactors(win.units, loss.units, metrics), [win, loss, metrics]);
  const units = isSet ? 'sets' : 'matches';

  return (
    <div className="space-y-2.5">
      {focus && (
        <div className="rounded-xl p-4 border-2 border-primary/60 bg-primary/10">
          <p className="text-xs font-black uppercase tracking-widest text-primary">Work on this first</p>
          <p className="text-xl font-black text-white mt-1">{focus.label}</p>
          <p className="text-sm text-slate-200 mt-1">
            You hit your mark ({markText(focus)}) in {focus.last.filter(Boolean).length} of your last {focus.last.length} {units}.
            {focus === train[0] && ' It is also the biggest difference between your wins and losses.'}
          </p>
          {focus.smallSample && <p className="text-xs font-semibold text-amber-500 mt-1">Small sample, so treat this as a hint.</p>}
        </div>
      )}

      <p className="px-1 pt-1 text-xs font-black tracking-widest text-slate-400 uppercase">Things you can train</p>
      {train.map((r, i) => <TrainCard key={r.key} r={r} rank={i + 1} units={units} />)}
      <p className="px-1 text-xs text-slate-500">
        This shows what goes along with winning, not proof of what causes it. Tough opponents can lower every number and beat you too.
      </p>

      {results.length > 0 && (
        <div className="bg-surface rounded-xl border border-slate-700/40">
          <button type="button" onClick={() => setShowResults((v) => !v)} aria-expanded={showResults} className="w-full flex items-center justify-between gap-3 p-3.5 text-left">
            <span>
              <span className="block text-sm font-black uppercase tracking-wide text-slate-300">Results, not causes</span>
              <span className="block text-xs text-slate-500 mt-0.5">These rise when you win rallies. Good to know, hard to practice directly.</span>
            </span>
            <span className="text-slate-400">{showResults ? '▾' : '▸'}</span>
          </button>
          {showResults && (
            <div className="px-3.5 pb-2 divide-y divide-slate-700/50">
              {results.map((r) => {
                const how = howFor?.(r.key);
                return (
                  <div key={r.key} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-200">{r.label}</span>
                      <Gap gap={r.gap} />
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <Averages r={r} />
                      {how && (
                        <button type="button" onClick={() => setHowKey((k) => (k === r.key ? null : r.key))} aria-expanded={howKey === r.key} className="text-xs font-bold text-blue-400 px-2 py-1">
                          {howKey === r.key ? 'Hide' : 'How?'}
                        </button>
                      )}
                    </div>
                    {how && howKey === r.key && how}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
