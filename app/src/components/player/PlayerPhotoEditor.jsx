import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../../db/schema';
import { useUiStore } from '../../store/uiStore';
import { clampOffset, coverScale, renderCrop, MAX_ZOOM } from '../../utils/photoCrop';
import { TERMS_VERSION } from '../auth/termsVersion';
import { photoConsentRecord } from '../../utils/photoConsent';

const CameraIcon = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
    <circle cx="12" cy="13" r="4" />
  </svg>
);

// Round profile picture with a camera badge (Instagram-style). Tap it to edit.
export function PlayerAvatar({ player, initials, onEdit }) {
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={player?.photo_data ? 'Change profile photo' : 'Add profile photo'}
      className="relative shrink-0 w-[97px] h-[97px] rounded-full lg:-translate-x-2 scale-[1.154] active:scale-95 transition-transform"
    >
      <span className="absolute inset-0 rounded-full overflow-hidden bg-slate-800 border-2 border-primary flex items-center justify-center shadow-lg">
        {player?.photo_data
          ? <img src={player.photo_data} alt="" className="w-full h-full object-cover" />
          : <span className="text-2xl font-black text-white/70">{initials || '?'}</span>}
      </span>
      <span className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full bg-primary text-white border-2 border-bg flex items-center justify-center shadow">
        <CameraIcon className="w-3.5 h-3.5" />
      </span>
    </button>
  );
}

// Roster card circle: the player's photo, or an empty circle with a small
// camera badge that opens the photo editor (no photo yet → tap to add one).
export function RosterAvatar({ player, onAddPhoto }) {
  if (player?.photo_data) {
    return (
      <div className="w-[53px] h-[53px] -my-[4.5px] rounded-full bg-slate-700 overflow-hidden shrink-0">
        <img src={player.photo_data} alt="" className="w-full h-full object-cover" />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onAddPhoto?.(player); }}
      aria-label={`Add photo for ${player?.name ?? 'player'}`}
      className="relative w-[53px] h-[53px] -my-[4.5px] rounded-full bg-slate-700 shrink-0 hover:brightness-110 active:scale-95 transition"
    >
      <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-primary text-white border-2 border-surface flex items-center justify-center shadow">
        <CameraIcon className="w-2.5 h-2.5" />
      </span>
    </button>
  );
}

// Step 1: bottom sheet (Take photo / Choose from library / Remove / Cancel).
// Step 2: full-screen round crop — drag to move, pinch or slider to zoom.
// Portaled to <body> so position:fixed is never trapped by the page's
// animated (transformed) wrapper.
export function PlayerPhotoEditor({ player, user = null, onClose }) {
  const [src, setSrc] = useState(null);        // object URL of the chosen file
  const [busy, setBusy] = useState(false);
  const cameraRef = useRef(null);
  const libraryRef = useRef(null);
  const showToast = useUiStore((s) => s.showToast);
  // Coach must confirm permission + photo rules before every new photo.
  const [agreed, setAgreed] = useState(false);

  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  const pick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { showToast('That file isn’t a photo.', 'error'); return; }
    setSrc(URL.createObjectURL(file));
  };

  const save = async (photo_data) => {
    setBusy(true);
    try {
      // Keep a record of who confirmed permission and when (proof for the coach and us).
      const consent = photo_data ? { photo_consent: photoConsentRecord(user, TERMS_VERSION) } : {};
      await db.players.update(player.id, { photo_data, ...consent });
      showToast(photo_data ? 'Profile photo saved' : 'Profile photo removed', 'success');
      onClose();
    } catch {
      showToast('Couldn’t save the photo. Check device storage.', 'error');
      setBusy(false);
    }
  };

  return createPortal(
    src
      ? <CropScreen src={src} busy={busy} onCancel={() => setSrc(null)} onDone={save} />
      : (
        <div className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
          <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto bg-slate-900 rounded-3xl pb-3 animate-slide-up-fade" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-col items-center gap-2 pt-5 pb-4 border-b border-slate-800">
              <span className="w-16 h-16 rounded-full overflow-hidden bg-slate-800 flex items-center justify-center">
                {player?.photo_data ? <img src={player.photo_data} alt="" className="w-full h-full object-cover" /> : <CameraIcon className="w-7 h-7 text-slate-400" />}
              </span>
              <p className="text-sm font-bold text-white">{player?.photo_data ? 'Change profile photo' : 'Add profile photo'}</p>
            </div>
            <div className="px-5 py-3 border-b border-slate-800 space-y-2">
              <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Photo rules</p>
              <ul className="text-xs text-slate-300 space-y-0.5 list-disc list-inside">
                <li>Headshot, team or uniform photo only</li>
                <li>Just this player — no one else in the photo</li>
                <li>Fully clothed; no swimsuit, locker room or private photos</li>
              </ul>
              <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-0.5 w-5 h-5 shrink-0 accent-primary" />
                <span className="text-xs text-slate-200 leading-snug">
                  I have permission from this player — and a parent/guardian if they are under 18 — to add this photo, and it follows the photo rules and the <a href="/terms" target="_blank" rel="noreferrer" className="text-primary underline">Terms</a>.
                </span>
              </label>
            </div>
            <SheetRow disabled={!agreed} onClick={() => cameraRef.current?.click()}>📷&nbsp; Take photo</SheetRow>
            <SheetRow disabled={!agreed} onClick={() => libraryRef.current?.click()}>🖼️&nbsp; Choose from library</SheetRow>
            {player?.photo_data && <SheetRow danger disabled={busy} onClick={() => save(null)}>Remove current photo</SheetRow>}
            <div className="px-3 pt-2">
              <button className="w-full py-3 rounded-xl bg-slate-800 text-white text-sm font-bold" onClick={onClose}>Cancel</button>
            </div>
            <input ref={cameraRef} type="file" accept="image/*" capture="user" className="hidden" onChange={pick} />
            <input ref={libraryRef} type="file" accept="image/*" className="hidden" onChange={pick} />
          </div>
        </div>
      ),
    document.body,
  );
}

function SheetRow({ children, onClick, danger = false, disabled = false }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`w-full px-5 py-3.5 text-left text-[15px] font-semibold border-b border-slate-800 hover:bg-slate-800/60 disabled:opacity-50 ${danger ? 'text-red-400' : 'text-white'}`}
    >
      {children}
    </button>
  );
}

// Default: round profile window. `wide` = { aspect: h/w, out, outH, quality }
// gives a rectangle window (team photo) — same drag/pinch/slider controls.
export function CropScreen({ src, busy, onCancel, onDone, wide = null }) {
  const imgRef = useRef(null);
  const [nat, setNat] = useState(null);           // { w, h } once loaded
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ dx: 0, dy: 0 });
  const pointers = useRef(new Map());
  const pinch = useRef(null);                      // { dist, zoom } at pinch start
  const box = Math.min(typeof window !== 'undefined' ? window.innerWidth - 32 : 320, wide ? 640 : 360);
  const boxH = wide ? Math.round(box * wide.aspect) : box;

  const apply = (z, dx, dy) => {
    if (!nat) return;
    const zz = Math.min(MAX_ZOOM, Math.max(1, z));
    setZoom(zz);
    setOff(clampOffset(nat.w, nat.h, box, zz, dx, dy, boxH));
  };

  const onDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  };
  const onMove = (e) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      apply(pinch.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.dist), off.dx, off.dy);
    } else if (pointers.current.size === 1) {
      apply(zoom, off.dx + (e.clientX - prev.x), off.dy + (e.clientY - prev.y));
    }
  };
  const onUp = (e) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const s = nat ? coverScale(nat.w, nat.h, box, boxH) * zoom : 1;
  const w = nat ? nat.w * s : box, h = nat ? nat.h * s : boxH;

  return (
    <div className="fixed inset-0 z-[80] bg-black flex flex-col">
      <div className="flex items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-3">
        <button className="text-white text-[15px] font-semibold" onClick={onCancel} disabled={busy}>Cancel</button>
        <p className="text-white text-[15px] font-bold">Move and Scale</p>
        <span className="w-[52px]" aria-hidden="true" />
      </div>
      <div className="flex-1 flex flex-col items-center justify-center gap-6">
        <div
          className="relative overflow-hidden touch-none select-none"
          style={{ width: box, height: boxH }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onWheel={(e) => apply(zoom * (e.deltaY < 0 ? 1.08 : 0.92), off.dx, off.dy)}
        >
          <img
            ref={imgRef}
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="absolute max-w-none pointer-events-none"
            style={{ width: w, height: h, left: box / 2 - w / 2 + off.dx, top: boxH / 2 - h / 2 + off.dy }}
          />
          {/* window: darken everything outside the circle (or rounded rectangle) */}
          <div className={`absolute inset-0 pointer-events-none ${wide ? 'rounded-xl' : 'rounded-full'}`} style={{ boxShadow: '0 0 0 9999px rgba(0,0,0,0.65)', outline: '1.5px solid rgba(255,255,255,0.7)' }} />
        </div>
        <input
          type="range" min="1" max={MAX_ZOOM} step="0.01" value={zoom}
          onChange={(e) => apply(Number(e.target.value), off.dx, off.dy)}
          aria-label="Zoom"
          className="w-[min(80vw,320px)] accent-primary"
        />
        <button
          className="w-[min(80vw,320px)] py-3 rounded-xl bg-primary text-white text-base font-black hover:brightness-110 active:scale-95 transition disabled:opacity-40"
          disabled={!nat || busy}
          onClick={() => onDone(wide
            ? renderCrop(imgRef.current, box, zoom, off.dx, off.dy, wide.out, { boxH, outH: wide.outH, quality: wide.quality })
            : renderCrop(imgRef.current, box, zoom, off.dx, off.dy))}
        >
          {busy ? 'Saving…' : 'Done'}
        </button>
        <p className="text-xs text-slate-400">Drag to move · pinch or slide to zoom</p>
      </div>
    </div>
  );
}
