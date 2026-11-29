import { CollegeLogo } from '../shared/CollegeLogo';
import { ordinal } from '../../utils/playerProfile';

// Pro-style player header: team-color banner, big faded jersey number,
// initials badge, name, info line, college commit logo, then the 4-number
// key stat strip with team ranks. Vantage colors/fonts — layout idea only.
export function PlayerHero({ player, teamName, seasonLabel, commit, keyStats = [], graduated = false }) {
  const parts = String(player?.name ?? '').trim().split(/\s+/);
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : '';
  const last  = parts[parts.length - 1] ?? '';
  const initials = parts.filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const info = [
    player?.jersey_number != null && player.jersey_number !== '' ? `#${player.jersey_number}` : null,
    player?.position || null,
    player?.year || null,
    teamName || null,
  ].filter(Boolean).join(' · ');

  return (
    <section className="border-b border-slate-800">
      <div className="relative overflow-hidden bg-gradient-to-br from-primary/45 via-slate-900 to-bg px-4 pt-5 pb-4">
        {player?.jersey_number != null && player.jersey_number !== '' && (
          <span aria-hidden="true" className="pointer-events-none select-none absolute -right-2 -top-6 text-[9rem] leading-none font-black text-white/[0.06] tabular-nums">
            {player.jersey_number}
          </span>
        )}
        <div className="relative flex items-center gap-4">
          <div className="shrink-0 w-20 h-20 rounded-full bg-slate-800 border-2 border-primary flex items-center justify-center text-2xl font-black text-white shadow-lg">
            {initials || '?'}
          </div>
          <div className="flex-1 min-w-0">
            {first && <p className="text-sm font-semibold uppercase tracking-wider text-slate-300 truncate">{first}</p>}
            <h1 className="text-3xl font-black uppercase tracking-tight text-white leading-none truncate">
              {last}{graduated && <span className="ml-2 text-2xl" title="Graduated" aria-label="Graduated">🎓</span>}
            </h1>
            {info && <p className="mt-1.5 text-xs font-semibold text-slate-300 truncate">{info}</p>}
            {seasonLabel && <p className="text-[11px] text-slate-400 mt-0.5">{seasonLabel} season</p>}
          </div>
          {commit && (
            <div className="shrink-0 flex flex-col items-center gap-1 text-center max-w-[5.5rem]">
              <CollegeLogo commit={commit} size={44} />
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-300 leading-tight line-clamp-2">Committed · {commit.college}</span>
            </div>
          )}
        </div>
      </div>
      {keyStats.length > 0 && (
        <div className="grid grid-cols-4 divide-x divide-slate-800 bg-slate-900/80">
          {keyStats.map((s) => (
            <div key={s.label} className="px-1 py-3 text-center">
              <div className="text-2xl font-black text-white tabular-nums leading-none">{s.value}</div>
              <div className="mt-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">{s.label}</div>
              <div className="mt-0.5 h-3.5 text-[10px] font-bold text-primary">{s.rank ? `${ordinal(s.rank)} on team` : ''}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
