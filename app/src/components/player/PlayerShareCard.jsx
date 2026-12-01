import { forwardRef, useEffect, useRef, useState } from 'react';
import { OppLogo } from '../shared/OppLogo';
import { CollegeLogo } from '../shared/CollegeLogo';
import { ordinal, bioParts } from '../../utils/playerProfile';
import { fmtHitting } from '../../stats/formatters';
import { useUiStore } from '../../store/uiStore';
import { reportError } from '../../utils/errorReporting';

// Instagram-portrait share card (540×675 drawn, saved at 2× = 1080×1350).
// Rendered off-screen and turned into a PNG with html2canvas.
const ShareCardBody = forwardRef(function ShareCardBody(
  { player, teamName, schoolName, seasonLabel, commit, keyStats = [], highs = [], awardCount = 0, topAward = null }, ref,
) {
  const parts = String(player?.name ?? '').trim().split(/\s+/);
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : '';
  const last = parts[parts.length - 1] ?? '';
  const initials = parts.filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const bio = bioParts(player, null).join(' · ');
  const n = (v) => (Number.isInteger(v) ? v : Math.round(v * 10) / 10);
  return (
    <div ref={ref} style={{ width: 540, height: 675 }}
      className="relative overflow-hidden bg-gradient-to-br from-primary/60 via-slate-900 to-slate-950 text-white flex flex-col p-8">
      {player?.jersey_number != null && player.jersey_number !== '' && (
        <span aria-hidden="true" className="absolute -right-4 top-2 text-[13rem] leading-none font-black text-white/[0.06] tabular-nums">
          {player.jersey_number}
        </span>
      )}
      <div className="relative flex items-center gap-5">
        <div className="shrink-0 w-28 h-28 rounded-full overflow-hidden bg-slate-800 border-4 border-primary flex items-center justify-center">
          {player?.photo_data
            ? <img src={player.photo_data} alt="" className="w-full h-full object-cover" />
            : <span className="text-4xl font-black text-white/70">{initials || '?'}</span>}
        </div>
        <div className="min-w-0 flex-1">
          {first && <p className="text-lg font-semibold uppercase tracking-wider text-slate-300 leading-tight">{first}</p>}
          <p className="text-5xl font-black uppercase tracking-tight leading-none break-words">{last}</p>
          {bio && <p className="mt-2 text-sm font-semibold text-slate-300">{bio}</p>}
          {(schoolName || teamName) && (
            <p className="text-sm text-slate-400">{[schoolName, teamName].filter(Boolean).join(' · ')}</p>
          )}
        </div>
      </div>

      {commit && (
        <div className="relative mt-5 flex items-center gap-3 rounded-xl bg-white/5 border border-white/10 px-4 py-2.5">
          <div className="relative w-12 h-12 shrink-0"><CollegeLogo commit={commit} fill /></div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Committed</p>
            <p className="text-lg font-black uppercase leading-tight">{commit.college}</p>
          </div>
        </div>
      )}

      {keyStats.length > 0 && (
        <div className="relative mt-5">
          <p className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">{seasonLabel || 'Season Stats'}</p>
          <div className="grid grid-cols-4 rounded-xl overflow-hidden border border-white/10 bg-slate-900/80 divide-x divide-white/10">
            {keyStats.map((s) => (
              <div key={s.label} className="py-4 text-center">
                <div className="text-3xl font-black tabular-nums leading-none">{s.value}</div>
                <div className="mt-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">{s.label}</div>
                <div className="mt-0.5 h-4 text-[11px] font-bold text-primary">{s.rank ? `${ordinal(s.rank)} on team` : ''}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {highs.length > 0 && (
        <div className="relative mt-5">
          <p className="text-xs font-black uppercase tracking-wider text-slate-400 mb-1.5">Season Highs</p>
          {highs.slice(0, 3).map((h) => (
            <div key={h.key} className="flex justify-between py-1 border-t border-white/10 text-sm">
              <span className="text-slate-300">{h.label}</span>
              <span className="font-black tabular-nums">{h.hit ? fmtHitting(h.value) : n(h.value)}
                <span className="ml-2 text-xs font-semibold text-slate-400">{h.away ? '@' : 'vs'} <OppLogo name={h.opp} className="h-4 w-auto max-w-[1.5rem] align-[-3px] mx-0.5" />{h.opp}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="relative mt-auto flex items-end justify-between">
        <span className="min-w-0 pr-3">
          {topAward && (
            <span className="block text-base font-black text-white truncate">🏆 {topAward.name}{topAward.year ? ` · ${topAward.year}` : ''}</span>
          )}
          <span className="block text-sm font-bold text-slate-300">{awardCount > 0 ? `🏅 ${awardCount} achievement${awardCount === 1 ? '' : 's'}` : ''}</span>
        </span>
        <span className="text-sm font-black tracking-wide text-white/80">vantagevb.net</span>
      </div>
    </div>
  );
});

// '↗ Card' button → small menu: Share (phone share sheet) or Download (PNG). + hidden card.
export function PlayerShareButton(props) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  // Can this device share picture files (most phones yes, most computers no)?
  const [canShareFiles] = useState(() => {
    try { return !!navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] }); }
    catch { return false; }
  });

  // Close the menu on a tap/click anywhere outside it.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (e) => { if (!menuRef.current?.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);
  const showToast = useUiStore((s) => s.showToast);
  const h2cRef = useRef(null);

  // Load the drawing library when the page opens so the click → share menu gap stays short
  // (browsers block the share menu if too much time passes after the click).
  useEffect(() => { import('html2canvas').then((m) => { h2cRef.current = m.default; }).catch(() => {}); }, []);

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Player card downloaded', 'success');
  }

  async function handleShare(mode) {
    if (busy || !ref.current) return;
    setMenuOpen(false);
    setBusy(true);
    try {
      const html2canvas = h2cRef.current ?? (await import('html2canvas')).default;
      const card = ref.current;
      // Copy only the card (plus page styles), not the whole player page — other
      // page content (charts, images) could break the copy, and it's faster.
      const KEEP = new Set(['HEAD', 'STYLE', 'LINK', 'META', 'TITLE']);
      const canvas = await html2canvas(card, {
        backgroundColor: '#020617', scale: 2, useCORS: true, logging: false,
        ignoreElements: (el) => !(KEEP.has(el.tagName) || el === card || el.contains(card) || card.contains(el)),
      });
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      if (!blob) throw new Error('no image');
      const name = `${String(props.player?.name ?? 'player').trim().replace(/\s+/g, '-').toLowerCase()}-vantage.png`;
      const file = new File([blob], name, { type: 'image/png' });
      if (mode === 'share' && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: props.player?.name ?? 'Player card' }); }
        catch (e) {
          if (e?.name === 'AbortError') return; // user closed the share menu
          console.warn('Share menu blocked, downloading instead:', e);
          download(blob, name);
        }
      } else {
        download(blob, name);
      }
    } catch (e) {
      console.error('Player share card failed:', e);
      const why = String(e?.name && e.name !== 'Error' ? e.name : e?.message || e || '').slice(0, 60);
      reportError({ message: `Share card: ${e?.message ?? e}`, stack: e?.stack, kind: 'share-card' });
      showToast(`Could not make the player card${why ? ` (${why})` : ''}. Try again.`, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div ref={menuRef} className="relative">
        <button type="button" onClick={() => setMenuOpen((o) => !o)} disabled={busy}
          aria-haspopup="menu" aria-expanded={menuOpen}
          className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-black uppercase tracking-wide disabled:opacity-60">
          {busy ? 'Making…' : '↗ Card'}
        </button>
        {menuOpen && (
          <div role="menu" className="absolute right-0 top-full mt-1.5 z-30 w-48 rounded-xl border border-slate-700 bg-slate-900 shadow-xl overflow-hidden">
            <button type="button" role="menuitem" disabled={!canShareFiles} onClick={() => handleShare('share')}
              className="w-full text-left px-3 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:text-slate-500 disabled:hover:bg-transparent">
              📤 Share
              {!canShareFiles && <span className="block text-[10px] font-normal text-slate-500">Not available on this device</span>}
            </button>
            <button type="button" role="menuitem" onClick={() => handleShare('download')}
              className="w-full text-left px-3 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 border-t border-slate-800">
              ⬇ Download
            </button>
          </div>
        )}
      </div>
      <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, pointerEvents: 'none' }}>
        <ShareCardBody ref={ref} {...props} />
      </div>
    </>
  );
}
