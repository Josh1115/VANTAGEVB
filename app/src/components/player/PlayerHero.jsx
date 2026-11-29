import { CollegeLogo } from '../shared/CollegeLogo';
import { ordinal, schoolNameLayout } from '../../utils/playerProfile';
import { PlayerAvatar } from './PlayerPhotoEditor';

// Pro-style player header: team-color banner, big faded jersey number,
// initials badge, name, info line, college commit logo, then the 4-number
// key stat strip with team ranks. Vantage colors/fonts — layout idea only.
export function PlayerHero({ player, teamName, schoolName, seasonLabel, commit, keyStats = [], graduated = false, onEditPhoto }) {
  const school = schoolNameLayout(schoolName);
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
        {/* Faded background: school name, then the big jersey number, on the right */}
        {(school || (player?.jersey_number != null && player.jersey_number !== '')) && (
          <div aria-hidden="true" className="pointer-events-none select-none absolute inset-y-0 right-0 flex items-center gap-2 max-w-[78%]">
            {school && (
              // Stacked so the block is as tall as the jersey number (see schoolNameLayout).
              <span className="flex flex-col items-end text-right font-black uppercase leading-none tracking-tight text-white/[0.07] whitespace-nowrap" style={{ fontSize: school.fontSize }}>
                {school.lines.map((l) => <span key={l}>{l}</span>)}
              </span>
            )}
            {player?.jersey_number != null && player.jersey_number !== '' && (
              <span className="shrink-0 -mr-2 inline-flex items-center text-[9rem] leading-none font-black text-white/[0.06] tabular-nums">
                {/* "#" 25% smaller than the 9rem number, centered on the digits' height */}
                <span className="text-[6.75rem] leading-none">#</span><span>{player.jersey_number}</span>
              </span>
            )}
          </div>
        )}
        <div className="relative flex items-center gap-4">
          <PlayerAvatar player={player} initials={initials} onEdit={onEditPhoto} />
          <div className="min-w-0">
            {first && <p className="text-sm font-semibold uppercase tracking-wider text-slate-300 truncate">{first}</p>}
            <h1 className="text-3xl font-black uppercase tracking-tight text-white leading-none truncate">
              {last}{graduated && <span className="ml-2 text-2xl" title="Graduated" aria-label="Graduated">🎓</span>}
            </h1>
            {info && <p className="mt-1.5 text-xs font-semibold text-slate-300 truncate">{info}</p>}
            {seasonLabel && <p className="text-[11px] text-slate-400 mt-0.5">{seasonLabel} season</p>}
          </div>
          {commit && (
            // Sits right after the name/info (not pinned far right over the jersey number).
            // The text sets the width (inline-grid = as wide as its widest line);
            // the logo box is width-100% + square and has no width of its own,
            // so the logo comes out exactly as wide as the text.
            <div className="shrink-0 pl-3 border-l border-white/15">
              <div className="inline-grid justify-items-center gap-1 text-center min-w-[3rem] max-w-[7rem]">
                <div className="relative w-full aspect-square">
                  <CollegeLogo commit={commit} fill />
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400 leading-tight">Committed</span>
                <span className="text-[11px] font-black uppercase tracking-wide text-white leading-tight break-words">{commit.college}</span>
              </div>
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
