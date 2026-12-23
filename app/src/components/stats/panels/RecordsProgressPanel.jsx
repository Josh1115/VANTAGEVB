import { computeMilestone, fmtRecordValue, liveStatValue } from '../../../stats/liveRecords';

const BADGE = {
  beat:     { text: '🏆 NEW RECORD', cls: 'bg-yellow-500/20 border-yellow-500 text-yellow-300', bar: 'bg-yellow-400' },
  tie:      { text: '= TIED',        cls: 'bg-slate-400/20 border-slate-300 text-slate-200',    bar: 'bg-slate-300'  },
  one_away: { text: '🔥 1 AWAY',     cls: 'bg-orange-500/20 border-orange-400 text-orange-300', bar: 'bg-orange-400' },
  pct90:    { text: '▲ 90%+',        cls: 'bg-yellow-600/20 border-yellow-500 text-yellow-400', bar: 'bg-yellow-500' },
  pct80:    { text: '▲ 80%+',        cls: 'bg-green-600/20 border-green-500 text-green-400',    bar: 'bg-green-500'  },
};

function RecordRow({ record, current, who }) {
  const badge = BADGE[computeMilestone(current, record.value)];
  const set = [record.holder, record.year].filter(Boolean).join(', ');
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-base text-slate-200 font-semibold">{record.label}</span>
          {who && <span className="text-sm text-slate-400 truncate">{who}</span>}
          {badge && <span className={`flex-shrink-0 text-xs font-black px-2 py-0.5 rounded border ${badge.cls}`}>{badge.text}</span>}
        </div>
        <div className="flex-shrink-0 flex items-baseline gap-1.5">
          <span className="text-lg font-black text-white tabular-nums">{fmtRecordValue(current)}</span>
          <span className="text-slate-400 text-base">/ {fmtRecordValue(record.value)}</span>
        </div>
      </div>
      <div className="h-3 bg-slate-700/80 rounded-full overflow-hidden">
        <div className={`h-full ${badge?.bar ?? 'bg-slate-600'} rounded-full transition-all duration-300`}
          style={{ width: `${Math.round(Math.min(current / record.value, 1) * 100)}%` }} />
      </div>
      {set && <p className="text-[11px] text-slate-500">Record: {set}</p>}
    </div>
  );
}

// Each school single-match record with this match's best player next to it, then
// the team records. `records` comes from useRecordAlerts.
export function RecordsProgressPanel({ records, playerStats, teamStats, roster }) {
  if (!(records ?? []).length) {
    return (
      <div className="flex flex-col items-center justify-center py-12 gap-3 text-center px-8">
        <span className="text-3xl">📋</span>
        <p className="text-slate-300 font-semibold text-sm">No match records to chase yet</p>
        <p className="text-slate-500 text-xs">
          Records show here after 5 finished matches. To start sooner, add your school&apos;s records on the Records page under Match and Team Match. Exhibition matches don&apos;t count.
        </p>
      </div>
    );
  }
  const names = Object.fromEntries((roster ?? []).map((p) => [p.id, p.name]));
  const leader = (stat) => Object.entries(playerStats ?? {})
    .map(([pid, row]) => ({ current: liveStatValue(row, stat), who: names[pid] ?? null }))
    .reduce((best, r) => (r.current > best.current ? r : best), { current: 0, who: null });
  const groups = [
    ['One Player, One Match', records.filter((r) => r.type === 'match').map((r) => ({ record: r, ...leader(r.stat) }))],
    ['Team, One Match', records.filter((r) => r.type === 'team_match').map((r) => ({ record: r, current: liveStatValue(teamStats, r.stat), who: null }))],
  ];
  return (
    <div className="p-4 space-y-4">
      {groups.filter(([, rows]) => rows.length).map(([title, rows]) => (
        <div key={title} className="bg-slate-800/50 rounded-xl p-3 space-y-4">
          <span className="text-sm font-bold text-white">{title}</span>
          {rows.map((r) => <RecordRow key={r.record.id} {...r} />)}
        </div>
      ))}
    </div>
  );
}
