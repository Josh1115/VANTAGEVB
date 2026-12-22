import { memo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMatchStore } from '../../store/matchStore';
import { useShallow } from 'zustand/react/shallow';
import { useUiStore } from '../../store/uiStore';
import { ConfirmDialog } from '../ui/ConfirmDialog';


const HOLD_MS = 450;

function useHoldButton(onFire) {
  const timerRef    = useRef(null);
  const [held, setHeld] = useState(false);

  const onDown = (e) => {
    e.preventDefault();
    setHeld(true);
    timerRef.current = setTimeout(() => { setHeld(false); onFire(); }, HOLD_MS);
  };
  const onUp = () => {
    clearTimeout(timerRef.current);
    setHeld(false);
  };

  return { onDown, onUp, held };
}


export const ActionBar = memo(function ActionBar({ onSubOpen, onMenuOpen, onStatsOpen, onSummaryOpen, liberoPlayer, onLiberoIn, onRotErrOpen, alertCount = 0 }) {
  const navigate          = useNavigate();
  const [homeConfirm, setHomeConfirm] = useState(false);
  const {
    rotateForward, rotateBackward, undoLast, subsUsed, maxSubsPerSet,
    actionHistory, lastFeedItem, liberoOnCourt,
  } = useMatchStore(useShallow((s) => ({
    rotateForward:  s.rotateForward,
    rotateBackward: s.rotateBackward,
    undoLast:       s.undoLast,
    subsUsed:       s.subsUsed,
    maxSubsPerSet:  s.maxSubsPerSet,
    actionHistory:  s.actionHistory,
    lastFeedItem:   s.lastFeedItem,
    liberoOnCourt:  s.liberoOnCourt,
  })));
  const showToast = useUiStore((s) => s.showToast);

  const backHold = useHoldButton(rotateBackward);
  const fwdHold  = useHoldButton(rotateForward);

  const lastAction = actionHistory[0] ?? null;

  const subsMaxed = subsUsed >= maxSubsPerSet;

  // Derive a short label for the UNDO button from the last action
  let undoLabel = null;
  if (lastAction) {
    if (lastAction.type === 'point_us')         undoLabel = '+1';
    else if (lastAction.type === 'point_them')  undoLabel = 'PT';
    else if (lastAction.type === 'timeout')     undoLabel = 'TO';
    else if (lastAction.type === 'sub')         undoLabel = 'SUB';
    else if (lastAction.type === 'libero_swap') undoLabel = 'LIB';
    else if (lastAction.type === 'libero_queue') undoLabel = 'LIB';
    else if (lastAction.type === 'fudge')       undoLabel = 'ADJ';
    else if (lastAction.type === 'rotate')      undoLabel = 'ROT';
    else if (lastFeedItem?.label) {
      // Feed format: "[+1 ]LastName ActionDesc" — drop the +1 prefix and first word (last name)
      const stripped = lastFeedItem.label.replace(/^\+1 /, '');
      const parts    = stripped.split(' ');
      undoLabel = parts.slice(1).join(' ') || parts[0];
    }
  }

  const handleSub = () => {
    if (subsMaxed) { showToast(`Substitution limit reached (${maxSubsPerSet}/set)`, 'error'); return; }
    onSubOpen();
  };

  const btnBase = 'flex-1 h-full flex flex-col items-center justify-center font-bold rounded-none select-none transition-[transform,filter,background-color] duration-75 active:brightness-75 active:scale-y-90 active:scale-x-[0.97] border-r border-slate-900/80 last:border-r-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]';
  // Working buttons: lighter "key" background + white text. Only buttons that truly
  // can't be used right now (UNDO with nothing to undo, SUB at the limit) look faded.
  const KEY = 'bg-slate-700/70 hover:bg-slate-600/80';
  const OFF = 'bg-slate-800 text-slate-500 opacity-40';

  return (
    <>
    <div className="flex-none flex-col border-t border-slate-700 bg-surface">
    <div className="flex h-[5.5vmin]">

      {/* Rotate backward — hold to confirm */}
      <button
        onPointerDown={backHold.onDown}
        onPointerUp={backHold.onUp}
        onPointerLeave={backHold.onUp}
        className={`${btnBase} relative overflow-hidden
          ${backHold.held ? 'bg-slate-600 text-orange-300' : `${KEY} text-white`}`}
      >
        {/* Box fill: grows left→right over HOLD_MS while held, snaps back on release */}
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 bg-orange-500/45 pointer-events-none"
          style={{ width: backHold.held ? '100%' : '0%', transition: backHold.held ? `width ${HOLD_MS}ms linear` : 'none' }}
        />
        <span className={`relative text-[1.53vmin] leading-none ${backHold.held ? 'text-white tracking-widest' : 'text-white'}`}>{backHold.held ? 'HOLD' : 'ROT BACK'}</span>
      </button>

      {/* Rotate forward — hold to confirm */}
      <button
        onPointerDown={fwdHold.onDown}
        onPointerUp={fwdHold.onUp}
        onPointerLeave={fwdHold.onUp}
        className={`${btnBase} relative overflow-hidden
          ${fwdHold.held ? 'bg-slate-600 text-orange-300' : `${KEY} text-white`}`}
      >
        {/* Box fill: grows left→right over HOLD_MS while held, snaps back on release */}
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 bg-orange-500/45 pointer-events-none"
          style={{ width: fwdHold.held ? '100%' : '0%', transition: fwdHold.held ? `width ${HOLD_MS}ms linear` : 'none' }}
        />
        <span className={`relative text-[1.53vmin] leading-none ${fwdHold.held ? 'text-white tracking-widest' : 'text-white'}`}>{fwdHold.held ? 'HOLD' : 'ROT FWD'}</span>
      </button>

      {/* Undo */}
      <button
        data-tip="live-undo"
        onPointerDown={(e) => { e.preventDefault(); undoLast(); }}
        disabled={!lastAction}
        className={`${btnBase} ${lastAction ? `${KEY} text-yellow-400` : OFF}`}
      >
        <span className="text-[1.53vmin] font-bold leading-none">UNDO</span>
        {undoLabel && (
          <span className="text-[1.45vmin] leading-none mt-0.5 text-yellow-300/70 truncate max-w-full px-1">
            {undoLabel}
          </span>
        )}
      </button>

      {/* Sub */}
      <button
        onPointerDown={(e) => { e.preventDefault(); handleSub(); }}
        className={`${btnBase} ${subsMaxed ? OFF : `${KEY} text-white`}`}
      >
        <span className={`text-[1.53vmin] leading-none ${subsMaxed ? "" : "text-amber-400"}`}>MAKE SUB</span>
      </button>

      {/* Libero swap — always opens the swap picker (which libero, replacing whom) */}
      {liberoPlayer && (
        <button
          onPointerDown={(e) => { e.preventDefault(); onLiberoIn?.(); }}
          className={`${btnBase} ${liberoOnCourt
            ? 'bg-emerald-900/60 text-emerald-300 hover:bg-emerald-800/70'
            : `${KEY} text-white`}`}
        >
          <span className="text-[1.53vmin] leading-none">ASSIGN</span>
          <span className="text-[1.53vmin] leading-none">LIB SWAP</span>
        </button>
      )}

      {/* ROT ERR — home team rotation violation */}
      <button
        onPointerDown={(e) => { e.preventDefault(); onRotErrOpen(); }}
        className={`${btnBase} ${KEY} text-rose-400`}
      >
        <span className="text-[1.53vmin] leading-none">ROT ERR</span>
      </button>

      {/* Stats */}
      <div className="relative flex-1 h-full border-r border-slate-900/80">
        <button
          onPointerDown={(e) => { e.preventDefault(); onStatsOpen(); }}
          className={`${btnBase} w-full ${KEY} text-white`}
        >
          <span className={`text-[1.53vmin] leading-none ${alertCount > 0 ? 'text-orange-400' : 'text-white'}`}>STATS</span>
        </button>
        {alertCount > 0 && (
          <span className="pointer-events-none absolute top-1 right-1 h-2 w-2 rounded-full bg-orange-400 animate-pulse" />
        )}
      </div>

      {/* Scoring summary */}
      <button
        onPointerDown={(e) => { e.preventDefault(); onSummaryOpen(); }}
        className={`${btnBase} ${KEY} text-white`}
      >
        <span className="text-[1.53vmin] leading-none">SCOREBOOK</span>
      </button>

      {/* Home */}
      <button
        onPointerDown={(e) => { e.preventDefault(); setHomeConfirm(true); }}
        className={`${btnBase} ${KEY} text-white`}
      >
        <span className="text-[1.53vmin] leading-none">DASHBOARD</span>
      </button>

      {/* Menu */}
      <button
        data-tip="live-settings"
        onPointerDown={(e) => { e.preventDefault(); onMenuOpen(); }}
        className={`${btnBase} ${KEY} text-white`}
      >
        <span className="text-[1.53vmin] leading-none">SETTINGS</span>
      </button>
    </div>
    <div style={{ height: 'env(safe-area-inset-bottom)' }} />
    </div>

    {homeConfirm && (
      <ConfirmDialog
        title="Leave match?"
        message="The match is still in progress. You can return to it from the home screen."
        confirmLabel="Leave"
        onConfirm={() => navigate('/')}
        onCancel={() => setHomeConfirm(false)}
      />
    )}
    </>
  );
});
