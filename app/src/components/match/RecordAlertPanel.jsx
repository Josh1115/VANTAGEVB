import { fmtRecordValue } from '../../stats/liveRecords';

const now = (a) => `${a.playerName} · ${fmtRecordValue(a.current)} ${a.record.label}`;
const MILESTONE_CONFIG = {
  beat:     { cls: 'bg-yellow-500/20 border-yellow-400', icon: '🏆', label: (a) => `NEW RECORD! ${now(a)} (old record: ${fmtRecordValue(a.record.value)})` },
  tie:      { cls: 'bg-slate-400/20 border-slate-300',   icon: '=',  label: (a) => `TIED THE RECORD! ${now(a)}` },
  one_away: { cls: 'bg-orange-500/20 border-orange-400', icon: '🔥', label: (a) => `1 from the record! ${now(a)} (record: ${fmtRecordValue(a.record.value)})` },
  pct90:    { cls: 'bg-yellow-600/20 border-yellow-500', icon: '▲',  label: (a) => `Close to the record: ${now(a)} (record: ${fmtRecordValue(a.record.value)})` },
  pct80:    { cls: 'bg-green-600/20 border-green-500',   icon: '▲',  label: (a) => `Closing in on the record: ${now(a)} (record: ${fmtRecordValue(a.record.value)})` },
};

export function RecordAlertPanel({ alerts }) {
  return (
    <div className="space-y-1 px-4 tablet:px-0">
      {alerts.map((alert) => {
        const cfg = MILESTONE_CONFIG[alert.milestone];
        return (
          <div key={alert.key} className={`flex items-center gap-2 px-3 py-1 tablet:py-0.5 rounded-lg border ${cfg.cls}`}>
            <span className="text-sm leading-none flex-shrink-0">{cfg.icon}</span>
            <span className="text-xs font-semibold text-white">{cfg.label(alert)}</span>
          </div>
        );
      })}
    </div>
  );
}
