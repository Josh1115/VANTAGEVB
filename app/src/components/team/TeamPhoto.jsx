import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../../db/schema';
import { useUiStore } from '../../store/uiStore';
import { TERMS_VERSION } from '../auth/termsVersion';
import { photoConsentRecord } from '../../utils/photoConsent';

const MAX_SIDE = 1280;     // longest side of the saved photo, in pixels
const QUALITY = 0.8;       // JPEG quality → roughly 150–250 KB

// Shrinks a picked photo (keeps its whole shape — no crop) and returns a JPEG data URL.
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', QUALITY);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Wide team photo for one season, shown above Coaching Staff on the Roster tab.
export function TeamPhoto({ season, user = null }) {
  const [open, setOpen] = useState(false);
  const photo = season?.team_photo ?? null;
  if (!season) return null;

  return (
    <div className="mb-5">
      {photo ? (
        <div className="relative rounded-xl overflow-hidden bg-surface aspect-video">
          <img src={photo} alt="Team photo" className="w-full h-full object-cover" />
          <button
            onClick={() => setOpen(true)}
            className="absolute top-2 right-2 px-3 py-1.5 rounded-lg bg-black/60 text-white text-xs font-bold hover:bg-black/75 transition"
          >
            Change
          </button>
        </div>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="w-full py-2.5 rounded-xl border-2 border-dashed border-slate-600 text-slate-400 hover:border-primary hover:text-primary flex items-center justify-center gap-2 transition-colors"
        >
          <span className="text-lg leading-none" aria-hidden="true">📷</span>
          <span className="text-sm font-bold">Add team photo</span>
        </button>
      )}
      {open && <TeamPhotoSheet season={season} user={user} onClose={() => setOpen(false)} />}
    </div>
  );
}

function TeamPhotoSheet({ season, user, onClose }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const cameraRef = useRef(null);
  const libraryRef = useRef(null);
  const showToast = useUiStore((s) => s.showToast);
  const hasPhoto = !!season.team_photo;

  const save = async (team_photo) => {
    setBusy(true);
    try {
      const consent = team_photo ? { team_photo_consent: photoConsentRecord(user, TERMS_VERSION) } : {};
      await db.seasons.update(season.id, { team_photo, ...consent });
      showToast(team_photo ? 'Team photo saved' : 'Team photo removed', 'success');
      onClose();
    } catch {
      showToast('Couldn’t save the photo. Check device storage.', 'error');
      setBusy(false);
    }
  };

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { showToast('That file isn’t a photo.', 'error'); return; }
    setBusy(true);
    try {
      await save(await shrinkPhoto(file));
    } catch {
      showToast('Couldn’t read that photo. Try a different one.', 'error');
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto bg-slate-900 rounded-3xl pb-3 animate-slide-up-fade" onClick={(e) => e.stopPropagation()}>
        <p className="text-sm font-bold text-white text-center pt-5 pb-4 border-b border-slate-800">
          {hasPhoto ? 'Change team photo' : 'Add team photo'}
        </p>
        <div className="px-5 py-3 border-b border-slate-800 space-y-2">
          <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Photo rules</p>
          <ul className="text-xs text-slate-300 space-y-0.5 list-disc list-inside">
            <li>Team or uniform photo only</li>
            <li>Everyone fully clothed; no swimsuit, locker room or private photos</li>
          </ul>
          <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 w-5 h-5 shrink-0 accent-primary" />
            <span className="text-xs text-slate-200 leading-snug">
              I have permission from everyone in this photo — and a parent/guardian for anyone under 18 — to add it, and it follows the photo rules and the <a href="/terms" target="_blank" rel="noreferrer" className="text-primary underline">Terms</a>.
            </span>
          </label>
        </div>
        <SheetRow disabled={!agreed || busy} onClick={() => cameraRef.current?.click()}>📷&nbsp; Take photo</SheetRow>
        <SheetRow disabled={!agreed || busy} onClick={() => libraryRef.current?.click()}>🖼️&nbsp; Choose from library</SheetRow>
        {hasPhoto && <SheetRow danger disabled={busy} onClick={() => save(null)}>Remove current photo</SheetRow>}
        <div className="px-3 pt-2">
          <button className="w-full py-3 rounded-xl bg-slate-800 text-white text-sm font-bold" onClick={onClose}>
            {busy ? 'Saving…' : 'Cancel'}
          </button>
        </div>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
        <input ref={libraryRef} type="file" accept="image/*" className="hidden" onChange={pick} />
      </div>
    </div>,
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
