import { VER_TIERS, WVER_TIERS } from './verTiers';

export function VERBadge({ ver }) {
  if (ver === null || ver === undefined) return <span className="text-slate-500">—</span>;
  const tier = VER_TIERS.find(t => ver >= t.min);
  return (
    <span className="inline-flex items-center gap-1.5 justify-end">
      <span className="tabular-nums">{(ver >= 0 ? '+' : '') + ver.toFixed(2)}</span>
      <span className={`text-[9px] font-bold px-1 py-px rounded border ${tier.cls}`}>{tier.label}</span>
    </span>
  );
}

export function WVERBadge({ ver }) {
  if (ver === null || ver === undefined) return <span className="text-slate-500">—</span>;
  const tier = WVER_TIERS.find(t => ver >= t.min);
  return (
    <span className="inline-flex items-center gap-1.5 justify-end">
      <span className="tabular-nums">{(ver >= 0 ? '+' : '') + ver.toFixed(2)}</span>
      <span className={`text-[9px] font-bold px-1 py-px rounded border ${tier.cls}`}>{tier.label}</span>
    </span>
  );
}
