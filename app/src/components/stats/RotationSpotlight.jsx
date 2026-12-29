import { useMemo } from 'react';
import { computeStartRotations } from '../../stats/startRotations';

function rotSeq(startId) {
  const seq = [];
  for (let i = 0; i < 6; i++) seq.push(((startId - 1 + i) % 6) + 1);
  return seq;
}

function StrengthDot({ so, bp, avgSo, avgBp }) {
  const composite = (so + bp) / 2;
  const avg       = (avgSo + avgBp) / 2;
  const delta     = composite - avg;
  const cls = delta >  0.04 ? 'bg-green-500'
            : delta < -0.04 ? 'bg-red-500'
            :                  'bg-yellow-500';
  return <span className={`inline-block w-1.5 h-1.5 rounded-full ${cls} shrink-0`} />;
}

function RotationCard({ label, scenario, rows, avgSo, avgBp, statMap }) {
  return (
    <div className="bg-green-950/40 border border-green-700/50 rounded-lg px-3 py-2 text-sm space-y-2">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-green-400 font-semibold">★ {label}:</span>
        <span className="text-slate-100 font-bold">{scenario.best.map(r => r.name).join(' / ')}</span>
        <span className="text-slate-400 text-xs tabular-nums">
          {Math.round(scenario.best[0].win * 100)}% to win the set · {scenario.best[0].pts.toFixed(1)} pts expected
        </span>
      </div>

      {scenario.little && (
        <p className="text-xs text-amber-300">
          Little difference between rotations: best to worst is only {(scenario.spread * 100).toFixed(1)}% in win chance. Go with your matchups.
        </p>
      )}

      {scenario.best.map(topRot => {
        const seq = rotSeq(topRot.rot);
        return (
          <div key={topRot.rot} className="space-y-1">
            <div className="flex gap-1">
              {seq.map((rotNum, i) => {
                const s     = statMap[rotNum];
                const row   = rows.find(r => Number(r.id) === rotNum);
                const soTxt = row?.so_pct != null ? `${Math.round(row.so_pct * 100)}%` : '—';
                const bpTxt = row?.bp_pct != null ? `${Math.round(row.bp_pct * 100)}%` : '—';
                const isStart = i === 0;
                return (
                  <div
                    key={rotNum}
                    className={`flex-1 rounded-md px-1 py-1.5 text-center text-[10px] leading-tight border ${
                      isStart
                        ? 'border-green-600 bg-green-900/40'
                        : 'border-slate-700 bg-slate-800/50'
                    }`}
                  >
                    <div className={`font-bold text-xs mb-0.5 ${isStart ? 'text-green-300' : 'text-slate-300'}`}>
                      R{rotNum}
                    </div>
                    <StrengthDot so={s.so} bp={s.bp} avgSo={avgSo} avgBp={avgBp} />
                    <div className="text-slate-400 tabular-nums mt-0.5">SO {soTxt}</div>
                    <div className="text-slate-400 tabular-nums">SP {bpTxt}</div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-3 text-[10px] text-slate-600">
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block"/>above avg</span>
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-yellow-500 inline-block"/>near avg</span>
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block"/>below avg</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function RotationSpotlight({ rows }) {
  const rec = useMemo(() => computeStartRotations(rows), [rows]);
  if (!rows || rows.length === 0) return null;

  const weakSO = rows
    .filter(r => (r.so_opp ?? 0) >= 5)
    .sort((a, b) => (a.so_pct ?? 0) - (b.so_pct ?? 0))[0];

  const weakBP = rows
    .filter(r => (r.bp_opp ?? 0) >= 5)
    .sort((a, b) => (a.bp_pct ?? 0) - (b.bp_pct ?? 0))[0];

  return (
    <div className="flex flex-col gap-2">

      {(weakSO || weakBP) && (
        <div className="bg-red-950/40 border border-red-800/50 rounded-lg px-3 py-2 text-sm">
          <span className="text-red-400 font-semibold">⚠ Focus Areas: </span>
          <span className="text-slate-300">
            {[
              weakSO && `${weakSO.name} SO% ${Math.round((weakSO.so_pct ?? 0) * 100)}%`,
              weakBP && `${weakBP.name} SP% ${Math.round((weakBP.bp_pct ?? 0) * 100)}%`,
            ].filter(Boolean).join(' · ')}
          </span>
        </div>
      )}

      {rec?.serve.best.length ? (
        <>
          <RotationCard
            label="Best Rotation to Start Serving"
            scenario={rec.serve}
            rows={rows}
            avgSo={rec.avgSo}
            avgBp={rec.avgBp}
            statMap={rec.rates}
          />
          <RotationCard
            label="Best Rotation to Start Receiving"
            scenario={rec.receive}
            rows={rows}
            avgSo={rec.avgSo}
            avgBp={rec.avgBp}
            statMap={rec.rates}
          />
          <div className="text-slate-500 text-xs px-1">
            Plays out a full set to 25, win by 2, using each rotation&apos;s own SO% and SP%.
          </div>
        </>
      ) : (
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-lg px-3 py-2 text-sm text-slate-500">
          Starting rotation recommendation requires 5+ serve and receive opportunities per rotation.
        </div>
      )}
    </div>
  );
}
