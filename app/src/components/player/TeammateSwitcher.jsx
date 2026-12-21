import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';

// ESPN-style "jump to a teammate": ‹ [#12 Jane Smith ▾] ›
// Lists this team's active roster by jersey number (plus the current player,
// even if removed, so the menu always shows who you're looking at).
export function TeammateSwitcher({ teamId, playerId, onGo }) {
  const players = useLiveQuery(
    () => db.players.where('team_id').equals(teamId).toArray(),
    [teamId]
  );
  const roster = useMemo(
    () => (players ?? [])
      .filter((p) => p.is_active !== false || p.id === playerId)
      .sort((a, b) => Number(a.jersey_number ?? 999) - Number(b.jersey_number ?? 999)),
    [players, playerId]
  );
  const idx = roster.findIndex((p) => p.id === playerId);
  if (roster.length < 2 || idx < 0) return null;

  const prev = roster[(idx - 1 + roster.length) % roster.length];
  const next = roster[(idx + 1) % roster.length];
  const label = (p) => `${p.jersey_number != null && p.jersey_number !== '' ? `#${p.jersey_number} ` : ''}${p.name ?? ''}`;
  const arrow = 'w-9 h-9 flex items-center justify-center rounded-lg text-xl text-slate-300 hover:text-white hover:bg-slate-800 active:scale-95';

  return (
    <div className="flex items-center gap-1">
      <button type="button" className={arrow} onClick={() => onGo(prev.id)} aria-label={`Previous player: ${label(prev)}`}>‹</button>
      <select
        value={playerId}
        onChange={(e) => onGo(Number(e.target.value))}
        aria-label="Jump to a teammate"
        className="max-w-[34vw] md:max-w-[16rem] truncate bg-slate-800 border border-slate-600 rounded-lg px-2 py-1.5 text-sm font-semibold text-white"
      >
        {roster.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}
      </select>
      <button type="button" className={arrow} onClick={() => onGo(next.id)} aria-label={`Next player: ${label(next)}`}>›</button>
    </div>
  );
}
