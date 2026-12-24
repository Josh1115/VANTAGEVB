import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useMatchStore } from '../../store/matchStore';
import { db } from '../../db/schema';

// Tablets: the pop-up scrolls inside itself (pinFooter), so bring Sub 2 into view
// when it's added. Same rule as `tablet:` in tailwind.config.js.
const TABLET_MQ = '(pointer: coarse) and (min-width: 700px) and (min-height: 500px)';
const revealOnTablet = (el) => {
  if (el && window.matchMedia(TABLET_MQ).matches) el.scrollIntoView({ block: 'start' });
};

const POSITION_OPTIONS = ['OH', 'OPP', 'MB', 'S', 'L', 'DS', 'RS'];

// ─── Shared sub-components ────────────────────────────────────────────────────

// Small round player photo for a sub tile; nothing shown if no photo uploaded.
function SubAvatar({ photo }) {
  if (!photo) return null;
  return (
    <span className="w-[38px] h-[38px] rounded-full bg-slate-600 overflow-hidden shrink-0">
      <img src={photo} alt="" className="w-full h-full object-cover" />
    </span>
  );
}

function SectionLabel({ children, color = 'blue' }) {
  const bar = color === 'amber' ? 'bg-amber-500' : 'bg-blue-500';
  const text = color === 'amber' ? 'text-amber-400' : 'text-blue-400';
  return (
    <div className="flex items-center gap-2 mb-2">
      <span className={`w-1 h-4 rounded-full shrink-0 ${bar}`} />
      <span className={`text-xs font-black tracking-widest uppercase ${text}`}>{children}</span>
    </div>
  );
}

// Court tile grid — picks from `slots`, highlights selected, excludes locked ids
function PlayerOutGrid({ slots, selected, onSelect, lockedIds = [], exhaustedIds = [], liberoId, editingPosFor, onEditPos, setPositionLabel, suggestedId, photoById, color = 'blue' }) {
  const selBg    = color === 'amber' ? 'bg-amber-500 border-amber-500'       : 'bg-primary border-primary';
  const selText  = color === 'amber' ? 'text-black'                          : 'text-white';
  const selSub   = color === 'amber' ? 'text-amber-900'                      : 'text-blue-200';
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {[3, 2, 1, 4, 5, 0].map(i => slots[i]).filter((sl) => sl?.playerId).map((sl) => {
        const isExhausted = exhaustedIds.includes(sl.playerId);
        const isLibero    = sl.playerId === liberoId;
        const isLocked    = lockedIds.includes(sl.playerId);
        const disabled    = isLibero || isLocked;
        const sel         = selected === sl.playerId;
        const editingPos  = editingPosFor === sl.playerId;
        const isSuggested = suggestedId === sl.playerId && !sel && !disabled;
        return (
          <div key={sl.playerId} className={`relative rounded border transition-colors
            ${editingPos
              ? 'col-span-3 bg-slate-800 border-amber-500/60'
              : sel
                ? `${selBg}`
                : isSuggested
                  ? 'return-suggest bg-emerald-500/10 border-emerald-400/50'
                  : disabled
                    ? 'bg-slate-800/40 border-slate-800'
                    : 'bg-slate-700 border-slate-600'
            }`}
          >
            <div className="flex items-center gap-1">
              <button
                onPointerDown={(e) => { e.preventDefault(); if (!disabled) onSelect(sl.playerId); }}
                disabled={disabled}
                className={`flex-1 min-w-0 px-2 py-1.5 text-xs font-bold text-left flex items-center gap-2.5
                  ${disabled ? 'text-slate-600 cursor-not-allowed' : sel ? selText : isSuggested ? 'text-emerald-100' : 'text-slate-200'}`}
              >
                <SubAvatar photo={photoById?.get(sl.playerId)} />
                <span className="block min-w-0">
                <span className={`block text-[1.3vmin] ${sel ? selSub : isSuggested ? 'text-emerald-300' : 'text-slate-400'}`}>
                  S{sl.position}{sl.positionLabel && !editingPos && ` · ${sl.positionLabel}`}
                </span>
                #{sl.jersey} {sl.playerName}
                {isSuggested && <span className="block text-[10px] text-emerald-300 font-semibold mt-0.5">↩ Return sub</span>}
                {isLocked && <span className="block text-[10px] text-slate-500 mt-0.5">In use</span>}
                {isExhausted && !isLocked && <span className="block text-[10px] text-red-500 font-semibold mt-0.5">Sub used</span>}
                </span>
              </button>
              {onEditPos && (
                <button
                  onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onEditPos(editingPos ? null : sl.playerId); }}
                  className="absolute top-0 right-0 px-1.5 py-0.5 text-[11px] leading-none text-slate-500 hover:text-amber-400 transition-colors"
                  title="Edit position"
                >✎</button>
              )}
            </div>
            {editingPos && (
              <div className="flex flex-wrap gap-1 px-2 pb-2">
                {POSITION_OPTIONS.map((pos) => (
                  <button
                    key={pos}
                    onPointerDown={(e) => { e.preventDefault(); setPositionLabel(sl.playerId, pos); onEditPos(null); }}
                    className={`px-2 py-0.5 rounded text-xs font-bold border transition-colors
                      ${sl.positionLabel === pos
                        ? 'bg-amber-500 text-black border-amber-400'
                        : 'bg-slate-700 text-slate-300 border-slate-600 hover:border-amber-400'
                      }`}
                  >{pos}</button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Bench tile grid
function PlayerInGrid({ bench, selected, onSelect, disabled: globalDisabled, suggestedId, exhaustedIds = [], color = 'blue' }) {
  const selBg   = color === 'amber' ? 'bg-amber-500 border-amber-500 text-black' : 'bg-primary border-primary text-white';
  const pairCls = 'return-suggest bg-emerald-500/10 text-emerald-100 border-emerald-400/50 hover:bg-emerald-500/20';
  if (bench.length === 0) return <p className="text-xs text-slate-500">No bench players available.</p>;
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {bench.map((p) => {
        const isExhausted = exhaustedIds.includes(p.id);
        const sel         = selected === p.id;
        const isPaired    = suggestedId === p.id;
        return (
          <button
            key={p.id}
            onPointerDown={(e) => { e.preventDefault(); if (!globalDisabled) onSelect(p.id); }}
            disabled={globalDisabled}
            className={`px-2 py-1.5 rounded text-xs font-bold border transition-colors text-left relative flex items-center gap-2.5
              ${sel
                ? selBg
                : isPaired
                  ? pairCls
                  : globalDisabled
                    ? 'bg-slate-700 text-slate-400 border-slate-600'
                    : 'bg-slate-700 text-slate-200 border-slate-600 hover:bg-slate-600'
              }`}
          >
            <SubAvatar photo={p.photo_data} />
            <span className="block min-w-0">
            #{p.jersey_number} {p.name}
            <span className="block text-[1.3vmin] text-slate-400">{p.position}</span>
            {isPaired && <span className="block text-[10px] font-semibold mt-0.5 text-emerald-300">↩ Return sub</span>}
            {isExhausted && !isPaired && <span className="block text-[10px] text-yellow-500/80 font-semibold mt-0.5">Sub used</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// Role chip strip
function RoleChips({ value, onChange, color = 'blue' }) {
  const selBg = color === 'amber' ? 'bg-amber-500 text-black border-amber-400' : 'bg-primary text-white border-primary';
  return (
    <div className="flex flex-wrap gap-1.5">
      {POSITION_OPTIONS.map((pos) => (
        <button
          key={pos}
          onPointerDown={(e) => { e.preventDefault(); onChange(pos); }}
          className={`px-3 py-1 rounded text-xs font-bold border transition-colors
            ${value === pos ? selBg : 'bg-slate-700 text-slate-300 border-slate-600 hover:border-slate-400'}`}
        >{pos}</button>
      ))}
    </div>
  );
}

// ─── Main modal ───────────────────────────────────────────────────────────────

export function SubstitutionModal({ onClose, initialCorrection = false }) {
  const lineup             = useMatchStore((s) => s.lineup);
  const teamId             = useMatchStore((s) => s.teamId);
  const liberoId           = useMatchStore((s) => s.liberoId);
  const libero2Id          = useMatchStore((s) => s.libero2Id);
  const liberoReplacedId   = useMatchStore((s) => (s.liberoOnCourt ? s.liberoReplacedPlayerId : null));
  const subsUsed           = useMatchStore((s) => s.subsUsed);
  const maxSubsPerSet      = useMatchStore((s) => s.maxSubsPerSet);
  const currentSetId       = useMatchStore((s) => s.currentSetId);
  const exhaustedPlayerIds = useMatchStore((s) => s.exhaustedPlayerIds);
  const substitutePlayer   = useMatchStore((s) => s.substitutePlayer);
  const setPositionLabel   = useMatchStore((s) => s.setPositionLabel);
  // Sub 1
  const [outPlayerId,   setOutPlayerId]   = useState(null);
  const [inPlayerId,    setInPlayerId]    = useState(null);
  const [roleOverride,  setRoleOverride]  = useState('');
  const [editingPosFor, setEditingPosFor] = useState(null);

  // Sub 2
  const [showSecondSub,  setShowSecondSub]  = useState(false);
  const [outPlayerId2,   setOutPlayerId2]   = useState(null);
  const [inPlayerId2,    setInPlayerId2]    = useState(null);
  const [roleOverride2,  setRoleOverride2]  = useState('');

  // Correction — fixes a lineup mistake without spending a real substitution
  const [isCorrection, setIsCorrection] = useState(initialCorrection);

  const [error, setError] = useState('');

  const roster = useLiveQuery(
    () => teamId ? db.players.where('team_id').equals(teamId).filter((p) => p.is_active).toArray() : [],
    [teamId]
  );
  // Player photos by id, for the on-court tiles (lineup slots don't carry photos).
  const photoById = useMemo(
    () => new Map((roster ?? []).filter((p) => p.photo_data).map((p) => [p.id, p.photo_data])),
    [roster]
  );

  // Every real sub made this set, used to pair a player with whoever they swapped
  // with. Keyed by player id (identity-based, so it survives rotations).
  const subRows = useLiveQuery(
    () => currentSetId ? db.substitutions.where('set_id').equals(currentSetId).toArray() : [],
    [currentSetId]
  );
  const partnerMap = useMemo(() => {
    const m = {};
    for (const r of subRows ?? []) {
      if (r.is_correction || r.libero_swap) continue;
      (m[r.player_out] ??= new Set()).add(r.player_in);
      (m[r.player_in]  ??= new Set()).add(r.player_out);
    }
    return m;
  }, [subRows]);

  const subsLeft = maxSubsPerSet - subsUsed;
  const atMax    = !isCorrection && subsLeft <= 0;

  const onCourtIds = new Set(lineup.map((sl) => sl.playerId).filter(Boolean));

  // Bench for sub 1: everyone not on court, not a dressed libero (either one —
  // libero entries must go through the dedicated libero swap, not a regular sub),
  // and not the player the libero is currently standing in for — the libero swapping out
  // would put them back on court a second time
  const bench1 = (roster ?? []).filter((p) => !onCourtIds.has(p.id) && p.id !== liberoId && p.id !== libero2Id && p.id !== liberoReplacedId);

  // Bench for sub 2: same base, but exclude sub 1's incoming player
  const bench2 = bench1.filter((p) => p.id !== inPlayerId);

  // The lists each grid actually shows (mirrors the JSX filters below)
  const bench1Avail = bench1.filter((p) => p.id !== inPlayerId2);
  const bench2Avail = bench2.filter((p) => p.id !== inPlayerId);

  // Green "return sub" suggestion — the partner of whichever half is picked.
  const suggestedInId1  = outPlayerId  ? (bench1Avail.find((p) => partnerMap[outPlayerId]?.has(p.id))?.id ?? null) : null;
  const suggestedOutId1 = inPlayerId   ? (lineup.find((sl) => sl.playerId && partnerMap[inPlayerId]?.has(sl.playerId))?.playerId ?? null) : null;
  const suggestedInId2  = outPlayerId2 ? (bench2Avail.find((p) => partnerMap[outPlayerId2]?.has(p.id))?.id ?? null) : null;
  const suggestedOutId2 = inPlayerId2  ? (lineup.find((sl) => sl.playerId && partnerMap[inPlayerId2]?.has(sl.playerId))?.playerId ?? null) : null;


  // Clear sub-1 bench selection when court selection changes
  useEffect(() => { setInPlayerId(null); setRoleOverride(''); }, [outPlayerId]);
  useEffect(() => { setInPlayerId2(null); setRoleOverride2(''); }, [outPlayerId2]);

  // Pre-fill role from incoming player's roster position
  useEffect(() => {
    if (!inPlayerId || !roster) return;
    setRoleOverride(roster.find((pl) => pl.id === inPlayerId)?.position ?? '');
  }, [inPlayerId, roster]);
  useEffect(() => {
    if (!inPlayerId2 || !roster) return;
    setRoleOverride2(roster.find((pl) => pl.id === inPlayerId2)?.position ?? '');
  }, [inPlayerId2, roster]);

  const pair1Ready = !!outPlayerId && !!inPlayerId;
  const pair2Ready = !!outPlayerId2 && !!inPlayerId2;
  const confirmDisabled = !pair1Ready || atMax || (showSecondSub && !pair2Ready);

  const confirmingRef = useRef(false);
  const handleConfirm = async () => {
    if (!pair1Ready || confirmingRef.current) return;
    confirmingRef.current = true;
    try {
      const correctionOpts = isCorrection ? { isCorrection: true } : undefined;

      const inPlayer1 = bench1.find((p) => p.id === inPlayerId);
      if (!inPlayer1) return;

      const ok1 = await substitutePlayer(outPlayerId, inPlayer1, roleOverride || undefined, correctionOpts);
      if (!ok1) { setError('First substitution failed. Check sub limits.'); return; }

      if (showSecondSub && pair2Ready) {
        const inPlayer2 = bench2.find((p) => p.id === inPlayerId2);
        if (!inPlayer2) { setError('Second substitution failed.'); return; }
        const ok2 = await substitutePlayer(outPlayerId2, inPlayer2, roleOverride2 || undefined, correctionOpts);
        if (!ok2) { setError('Second substitution failed. Check sub limits.'); return; }
      }

      onClose();
    } finally {
      confirmingRef.current = false;
    }
  };

  const confirmLabel = isCorrection
    ? `Confirm Override${showSecondSub && pair2Ready ? ' (2 subs)' : ''} — doesn't count`
    : showSecondSub && pair2Ready
      ? `Confirm (2 subs, ${subsLeft - 2} left)`
      : `Confirm Sub (${subsLeft - 1} left)`;

  return (
    <Modal
      title="Substitution"
      onClose={onClose}
      pinFooter
      footer={
        <>
          <Button variant="ghost" size="sm" onPointerDown={(e) => { e.preventDefault(); onClose(); }}>Cancel</Button>
          <Button size="sm" disabled={confirmDisabled} onPointerDown={(e) => { e.preventDefault(); handleConfirm(); }}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">

        {atMax && (
          <div className="px-3 py-2 rounded-lg bg-red-950 border border-red-700 text-red-300 text-xs font-semibold text-center">
            Substitution limit reached ({maxSubsPerSet}/{maxSubsPerSet})
            <span className="block font-normal text-red-400/80 mt-0.5">
              Fixing a lineup mistake? Turn on Override Sub below.
            </span>
          </div>
        )}
        {error && <p className="text-red-400 text-xs text-center">{error}</p>}

        {/* ── Override Sub (correction) mode ── */}
        <div className={`rounded-lg border p-3 space-y-2 transition-colors
          ${isCorrection ? 'bg-violet-950/40 border-violet-600/60' : 'bg-slate-800/60 border-slate-700'}`}>
          <button
            onPointerDown={(e) => {
              e.preventDefault();
              setIsCorrection((v) => !v);
            }}
            className="w-full flex items-center gap-2.5 text-left"
          >
            <span className={`w-4 h-4 rounded border-2 shrink-0 flex items-center justify-center
              ${isCorrection ? 'bg-violet-500 border-violet-500' : 'border-slate-500'}`}>
              {isCorrection && (
                <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </span>
            <span>
              <span className={`block text-xs font-bold ${isCorrection ? 'text-violet-300' : 'text-slate-300'}`}>
                Override Sub
              </span>
              <span className="block text-[10px] text-slate-500">
                Won't count toward sub limit
              </span>
            </span>
          </button>

          <p className="text-[11px] text-slate-500 pt-1">
            Click the pencil icon to adjust the player's position.
          </p>
        </div>

        {/* ══ SUB 1 ══ */}
        <div className="space-y-3">
          <SectionLabel color="blue">Sub 1</SectionLabel>

          <div>
            <p className="text-xs text-slate-400 mb-1.5 font-semibold uppercase tracking-wide">Player Out</p>
            <PlayerOutGrid
              slots={lineup}
              photoById={photoById}
              selected={outPlayerId}
              onSelect={(id) => { setOutPlayerId(id); setError(''); setEditingPosFor(null); }}
              lockedIds={outPlayerId2 ? [outPlayerId2] : []}
              exhaustedIds={exhaustedPlayerIds}
              liberoId={liberoId}
              editingPosFor={editingPosFor}
              onEditPos={setEditingPosFor}
              setPositionLabel={setPositionLabel}
              suggestedId={suggestedOutId1}
              color="blue"
            />
          </div>

          {inPlayerId && (
            <div>
              <p className="text-xs text-slate-400 mb-1.5 font-semibold uppercase tracking-wide">
                Role this set
                <span className="ml-2 text-slate-600 normal-case font-normal">used for VER position multiplier</span>
              </p>
              <RoleChips value={roleOverride} onChange={setRoleOverride} color="blue" />
            </div>
          )}

          <div>
            <p className="text-xs text-slate-400 mb-1.5 font-semibold uppercase tracking-wide">
              Player In
              {!outPlayerId && <span className="ml-2 text-slate-600 normal-case font-normal">tap a name here or above — the return partner turns green</span>}
            </p>
            <PlayerInGrid
              bench={bench1Avail}
              selected={inPlayerId}
              onSelect={(id) => { setInPlayerId(id); setError(''); }}
              disabled={false}
              suggestedId={suggestedInId1}
              exhaustedIds={exhaustedPlayerIds}
              color="blue"
            />
          </div>
        </div>

        {/* ── Add 2nd Sub button ── */}
        {!showSecondSub && !atMax && (isCorrection || subsLeft >= 2) && (
          <button
            onPointerDown={(e) => { e.preventDefault(); setShowSecondSub(true); }}
            className="w-full py-2 rounded-lg border border-dashed border-amber-600/60 text-amber-500
              text-xs font-bold tracking-wide hover:bg-amber-900/20 transition-colors"
          >
            + Add 2nd Sub
          </button>
        )}

        {/* ══ SUB 2 ══ */}
        {showSecondSub && (
          <div ref={revealOnTablet} className="space-y-3 pt-1 border-t border-slate-700/60">
            <div className="flex items-center justify-between">
              <SectionLabel color="amber">Sub 2</SectionLabel>
              <button
                onPointerDown={(e) => { e.preventDefault(); setShowSecondSub(false); setOutPlayerId2(null); setInPlayerId2(null); setRoleOverride2(''); }}
                className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
              >✕ Remove</button>
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-1.5 font-semibold uppercase tracking-wide">Player Out</p>
              <PlayerOutGrid
                slots={lineup}
                photoById={photoById}
                selected={outPlayerId2}
                onSelect={(id) => { setOutPlayerId2(id); setError(''); }}
                lockedIds={outPlayerId ? [outPlayerId] : []}
                exhaustedIds={exhaustedPlayerIds}
                liberoId={liberoId}
                editingPosFor={null}
                onEditPos={null}
                setPositionLabel={setPositionLabel}
                suggestedId={suggestedOutId2}
                color="amber"
              />
            </div>

            {inPlayerId2 && (
              <div>
                <p className="text-xs text-slate-400 mb-1.5 font-semibold uppercase tracking-wide">
                  Role this set
                  <span className="ml-2 text-slate-600 normal-case font-normal">used for VER position multiplier</span>
                </p>
                <RoleChips value={roleOverride2} onChange={setRoleOverride2} color="amber" />
              </div>
            )}

            <div>
              <p className="text-xs text-slate-400 mb-1.5 font-semibold uppercase tracking-wide">
                Player In
                {!outPlayerId2 && <span className="ml-2 text-slate-600 normal-case font-normal">tap a name here or above — the return partner turns green</span>}
              </p>
              <PlayerInGrid
                bench={bench2Avail}
                selected={inPlayerId2}
                onSelect={(id) => { setInPlayerId2(id); setError(''); }}
                disabled={false}
                suggestedId={suggestedInId2}
                exhaustedIds={exhaustedPlayerIds}
                color="amber"
              />
            </div>
          </div>
        )}

      </div>
    </Modal>
  );
}
