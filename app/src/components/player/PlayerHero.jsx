import { useEffect, useRef, useState } from 'react';
import { CollegeLogo } from '../shared/CollegeLogo';
import { ordinal, schoolNameLayout, bioLines } from '../../utils/playerProfile';
import { PlayerAvatar } from './PlayerPhotoEditor';

// Pro-style player header (ESPN layout idea, Vantage colors/fonts):
// photo + name + bio line (#/pos/height/class/team/captain) + big commit logo,
// then the "2026 Season Stats" snapshot box with team ranks. Side by side on
// wide screens, stacked on phones.
export function PlayerHero({ player, teamName, schoolName, commit, snapshot = null, graduated = false, onEditPhoto }) {
  const school = schoolNameLayout(schoolName);
  // Width of the faded school name + number, so the stats box can center in
  // the open space between the name/commit and that text (wide screens).
  const wmRef = useRef(null);
  const [wmWidth, setWmWidth] = useState(0);
  useEffect(() => {
    const el = wmRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setWmWidth(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [schoolName, player?.jersey_number]);
  const parts = String(player?.name ?? '').trim().split(/\s+/);
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : '';
  const last  = parts[parts.length - 1] ?? '';
  const initials = parts.filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const info = bioLines(player, teamName, { graduated });

  return (
    <section className="border-b border-slate-800">
      {/* Height matches ESPN player headers (measured: 340px phone, 161px desktop incl. border); content centered. */}
      <div className="relative overflow-hidden bg-gradient-to-br from-primary/45 via-slate-900 to-bg px-4 pt-5 pb-4 min-h-[339px] md:min-h-[160px] flex flex-col justify-center">
        {/* Faded background: school name, then the big jersey number, on the right */}
        {(school || (player?.jersey_number != null && player.jersey_number !== '')) && (
          <div ref={wmRef} aria-hidden="true" className="pointer-events-none select-none absolute inset-y-0 right-0 flex items-center gap-2 max-w-[78%]">
            {school && (
              // Stacked so the block is as tall as the jersey number (see schoolNameLayout).
              <span className="flex flex-col items-end text-right font-black uppercase leading-none tracking-tight text-white/[0.07] whitespace-nowrap" style={{ fontSize: school.fontSize }}>
                {school.lines.map((l) => <span key={l}>{l}</span>)}
              </span>
            )}
            {player?.jersey_number != null && player.jersey_number !== '' && (
              <span className="shrink-0 -mr-2 inline-flex items-center text-[5.18rem] leading-none font-black text-white/[0.06] tabular-nums">
                {/* "#" ~32% smaller than the 5.18rem number, centered on the digits' height */}
                <span className="text-[3.5rem] leading-none">#</span><span>{player.jersey_number}</span>
              </span>
            )}
          </div>
        )}
        <div
          // Scaled up by the same ratio the header grew to match ESPN (241→340px phone,
          // 131→161px desktop). zoom (not transform) so the layout grows with it; the
          // reserved space for the faded school name is divided back out (it isn't zoomed).
          className={`relative flex flex-col md:flex-row md:items-center gap-4 [zoom:1.15] md:[zoom:1.23] ${snapshot ? 'md:pr-[calc(var(--wm-w)/1.23)]' : ''}`}
          style={snapshot ? { '--wm-w': `${wmWidth}px` } : undefined}
        >
          <div className="flex items-center gap-4 min-w-0">
            <PlayerAvatar player={player} initials={initials} onEdit={onEditPhoto} />
            <div className="min-w-0">
              {first && <p className="text-base font-semibold uppercase tracking-wider text-slate-300 truncate">{first}</p>}
              <h1 className="text-3xl font-black uppercase tracking-tight text-white leading-none truncate">
                {last}
              </h1>
              {info.map((line, i) => (
                <p key={line} className={`${i === 0 ? 'mt-1.5' : 'mt-0.5'} text-xs font-semibold text-slate-300 truncate`}>{line}</p>
              ))}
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

          {snapshot && (
            <div className={`md:mx-auto md:min-w-[18rem] shrink-0 rounded-xl border border-white/10 bg-slate-900/80 overflow-hidden`}>
              <div className="flex items-baseline justify-between gap-2 px-3 pt-2">
                <p className="text-[10px] font-black uppercase tracking-wider text-white">
                  {snapshot.title}{snapshot.last && <span className="ml-1.5 text-slate-400">· Last season</span>}
                </p>
                {snapshot.sub && <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400 whitespace-nowrap">{snapshot.sub}</p>}
              </div>
              <div className="grid grid-cols-4 divide-x divide-slate-800">
                {snapshot.stats.map((st) => (
                  <div key={st.label} className="px-1 py-2 text-center">
                    <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{st.label}</div>
                    <div className="mt-0.5 text-[1.35rem] font-black text-white tabular-nums leading-none">{st.value}</div>
                    <div className="mt-1 h-3 text-[9px] font-bold text-primary">{st.rank ? `${ordinal(st.rank)} on team` : ''}</div>
                    {snapshot.stats.some((x) => x.change) && (
                      <div className={`mt-0.5 h-3 text-[9px] font-bold tabular-nums whitespace-nowrap ${st.change?.up ? 'text-green-400' : 'text-red-400'}`}>
                        {st.change ? `${st.change.up ? '▲' : '▼'} ${st.change.text}` : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
