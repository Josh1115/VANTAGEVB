import { Fragment, useLayoutEffect, useRef } from 'react';
import { CollegeLogo } from '../shared/CollegeLogo';
import { ordinal, bioRows } from '../../utils/playerProfile';
import { PlayerAvatar } from './PlayerPhotoEditor';

// Pro-style player header, laid out like ESPN's: left to right — photo, name,
// player info, recent season stats, college commit. On phones: photo + name +
// info on top, stats and commit underneath. Height matches ESPN player headers
// (measured 340px phone / 161px desktop incl. border), contents centered.
const NAME_FONT = { fontFamily: "'Libre Franklin', system-ui, sans-serif" };

export function PlayerHero({ player, teamName, logoUrl = null, teamColor = null, commit, snapshot = null, graduated = false, onEditPhoto }) {
  const parts = String(player?.name ?? '').trim().split(/\s+/);
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : '';
  const last  = parts[parts.length - 1] ?? '';
  const initials = parts.filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const info = bioRows(player, { graduated });

  // Wide screens: slide ONLY the info text (not the | line, not anything else)
  // so it sits evenly between the | line and the season stats box. Visual
  // shift (transform), so nothing else in the row moves.
  const rowRef = useRef(null);
  const infoRef = useRef(null);
  const infoTextRef = useRef(null);
  const statsRef = useRef(null);
  const firstRef = useRef(null);
  const lastRef = useRef(null);

  // Phones: if the name is too long to fit, shrink first + last name together
  // (same size) until both fit, down to 60%. Wide screens keep the normal size.
  useLayoutEffect(() => {
    const els = [firstRef.current, lastRef.current].filter(Boolean);
    const row = rowRef.current;
    if (!els.length || !row) return undefined;
    const mq = window.matchMedia('(min-width: 1024px)');
    const fit = () => {
      els.forEach((e) => { e.style.fontSize = ''; });
      if (mq.matches) return;
      let size = parseFloat(getComputedStyle(els[els.length - 1]).fontSize);
      const min = size * 0.6;
      while (size > min && els.some((e) => e.scrollWidth > e.clientWidth)) {
        size -= 1;
        els.forEach((e) => { e.style.fontSize = `${size}px`; });
      }
    };
    fit();
    document.fonts?.ready.then(fit).catch(() => {});
    const ro = new ResizeObserver(fit);
    ro.observe(row);
    mq.addEventListener('change', fit);
    return () => { ro.disconnect(); mq.removeEventListener('change', fit); };
  }, [first, last]);
  const infoKey = info.map((r) => r.value).join('|');
  useLayoutEffect(() => {
    const row = rowRef.current, box = infoRef.current, text = infoTextRef.current;
    if (!row || !box || !text) return undefined;
    const mq = window.matchMedia('(min-width: 1024px)');
    const place = () => {
      text.style.transform = '';
      const stats = statsRef.current;
      if (!mq.matches || !stats) return;
      const b = box.getBoundingClientRect();
      const t = text.getBoundingClientRect();
      const st = stats.getBoundingClientRect();
      const scale = text.offsetWidth ? t.width / text.offsetWidth : 1; // page zoom
      const lineW = parseFloat(getComputedStyle(box).borderLeftWidth || '0') * scale;
      const gapLeft = t.left - (b.left + lineW);
      const gapRight = st.left - t.right;
      const shift = (gapRight - gapLeft) / 2;
      if (shift > 0) text.style.transform = `translateX(${shift / scale}px)`;
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(row);
    mq.addEventListener('change', place);
    return () => { ro.disconnect(); mq.removeEventListener('change', place); };
  }, [infoKey, snapshot, commit]);

  return (
    <section className="border-b border-slate-800">
      <div
        className={`relative overflow-hidden ${teamColor ? '' : 'bg-gradient-to-br from-primary/45 via-slate-900 to-bg'} px-4 pt-5 pb-4 min-h-[339px] lg:min-h-[160px] flex flex-col justify-center`}
        // ESPN-style: header tinted with the school's team color (same fade as the default orange)
        style={teamColor ? { backgroundImage: `linear-gradient(to bottom right, ${teamColor}73, #0f172a, #000000)` } : undefined}
      >
        {/* ESPN-style faded school logo behind the photo */}
        {logoUrl && (
          <img src={logoUrl} alt="" aria-hidden="true"
            className="pointer-events-none select-none absolute -left-8 top-0 h-56 lg:top-1/2 lg:-translate-y-1/2 lg:h-[150%] w-auto max-w-none object-contain opacity-[0.12]" />
        )}
        {/* zoom (not transform) so the layout grows with it: 1.15x phone/tablet, 1.23x wide screens.
            One row from lg (1024px) up; below that there isn't room for all five. */}
        <div ref={rowRef} className={`relative flex flex-col lg:flex-row lg:items-stretch gap-4 lg:gap-6 [zoom:1.15] lg:[zoom:1.23] ${commit ? '' : 'lg:justify-evenly'}`}>
          {/* Photo · name · player info */}
          <div className="flex items-center gap-4 min-w-0">
            <PlayerAvatar player={player} initials={initials} onEdit={onEditPhoto} />
            {/* Wide screens: name block + info rows stretch to the stats box height */}
            <div className="min-w-0 lg:self-stretch lg:flex lg:flex-col lg:justify-between">
              {first && <p ref={firstRef} className="text-[1.6rem] lg:text-3xl font-light uppercase tracking-normal text-white leading-none truncate mb-1" style={NAME_FONT}>{first}</p>}
              <h1 ref={lastRef} className="text-[1.6rem] lg:text-3xl font-bold uppercase tracking-normal text-white leading-none truncate" style={NAME_FONT}>
                {last}
              </h1>
              {teamName && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300 truncate">
                  {logoUrl && <img src={logoUrl} alt="" className="h-4 w-4 object-contain shrink-0" />}
                  {teamName}
                </p>
              )}
            </div>
            {info.length > 0 && (
              <div ref={infoRef} className="shrink-0 pl-4 border-l border-white/15 min-w-0 lg:self-stretch lg:flex lg:flex-col">
                <div ref={infoTextRef} className="grid grid-cols-[auto_auto] gap-x-2.5 items-baseline leading-relaxed whitespace-nowrap lg:flex-1 lg:content-between">
                {info.map((r) => (
                  <Fragment key={r.label || r.value}>
                    <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400"><span className="lg:hidden">{r.short ?? r.label}</span><span className="hidden lg:inline">{r.label}</span></span>
                    <span className={`text-xs font-semibold ${r.label ? 'text-white' : 'text-primary'}`}>{r.value}</span>
                  </Fragment>
                ))}
                </div>
              </div>
            )}
          </div>

          {/* Recent season stats · college commit */}
          {(snapshot || commit) && (
            <div className="flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-6 min-w-0">
              {snapshot && (
                <div ref={statsRef} className="w-full lg:w-auto lg:min-w-[18rem] min-w-0 rounded-xl border border-white/10 bg-slate-900/80 overflow-hidden">
                  <div className="flex items-baseline justify-center gap-2 px-3 py-1.5 bg-slate-700/60 border-b border-white/10">
                    <p className="text-[10px] font-black uppercase tracking-wider text-white">
                      {snapshot.title}{snapshot.last && <span className="ml-1.5 text-slate-400">· Last season</span>}
                    </p>
                  </div>
                  <div className="grid grid-cols-4 divide-x divide-slate-800">
                    {snapshot.stats.map((st) => (
                      <div key={st.label} className="px-1 py-2 text-center">
                        <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{st.label}</div>
                        <div className="mt-0.5 text-[1.35rem] font-black text-white tabular-nums leading-none">{st.value}</div>
                        <div className="mt-1 h-3 text-[9px] font-bold text-primary whitespace-nowrap">{st.rank ? `${ordinal(st.rank)} on team` : ''}</div>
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
              {commit && (
                <>
                  {/* Phones/tablets: slim strip under the stats */}
                  <div className="lg:hidden flex items-center gap-2.5">
                    <div className="relative w-9 h-9 shrink-0"><CollegeLogo commit={commit} fill /></div>
                    <p className="min-w-0 text-[11px] font-black uppercase tracking-wide text-white truncate">
                      <span className="text-slate-400 font-bold">Committed · </span>{commit.college}
                    </p>
                  </div>
                  {/* Wide screens: logo with the college name under it, after the stats.
                      Text sets the width (inline-grid); the square logo box matches it. */}
                  <div className="hidden lg:block shrink-0">
                    <div className="inline-grid justify-items-center gap-1 text-center min-w-[3rem] max-w-[6rem]">
                      <div className="relative w-full aspect-square">
                        <CollegeLogo commit={commit} fill />
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400 leading-tight">Committed</span>
                      <span className="text-[11px] font-black uppercase tracking-wide text-white leading-tight break-words">{commit.college}</span>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
