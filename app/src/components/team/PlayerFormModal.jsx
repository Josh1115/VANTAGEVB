import { useState, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';
import { useUiStore, selectShowToast } from '../../store/uiStore';
import { POSITION_KEYS, POSITIONS } from '../../constants';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

const BASELINE_FIELDS = [
  { key: 'pre_vbstat_k',   label: 'Kills'   },
  { key: 'pre_vbstat_ace', label: 'Aces'    },
  { key: 'pre_vbstat_blk', label: 'Blocks'  },
  { key: 'pre_vbstat_ast', label: 'Assists' },
  { key: 'pre_vbstat_dig', label: 'Digs'    },
  { key: 'pre_vbstat_sp',  label: 'Sets'    },
];

function initBaseline(player) {
  return Object.fromEntries(
    BASELINE_FIELDS.map(({ key }) => [key, player?.[key] != null ? String(player[key]) : ''])
  );
}

export function PlayerFormModal({ onClose, teamId, player, onDelete }) {
  const [name, setName]       = useState(player?.name ?? '');
  const [nickname, setNickname] = useState(player?.nickname ?? '');
  const [jersey, setJersey]   = useState(player?.jersey_number ?? '');
  const [position, setPosition] = useState(player?.position ?? 'OH');
  const [secondaryPosition, setSecondaryPosition] = useState(player?.secondary_position ?? '');
  const [isCaptain, setIsCaptain] = useState(player?.is_captain ?? false);
  const [year, setYear] = useState(player?.year ?? '');
  const [varsityYear, setVarsityYear] = useState(player?.varsity_year ?? null);
  // Middle school teams pick 6th–8th grade; everyone else Freshman–Senior.
  const teamInfo = useLiveQuery(async () => {
    const t = await db.teams.get(Number(teamId ?? player?.team_id));
    const o = t?.org_id != null ? await db.organizations.get(t.org_id) : null;
    return { isMiddle: o?.type === 'middle_school', isVarsity: t?.level === 'varsity' };
  }, [teamId, player?.team_id]);
  const isMiddle  = teamInfo?.isMiddle ?? false;
  const isVarsity = teamInfo?.isVarsity ?? false;
  const yearChoices = isMiddle ? ['6th Grade', '7th Grade', '8th Grade'] : ['Freshman', 'Sophomore', 'Junior', 'Senior'];
  const [heightFt, setHeightFt] = useState(player?.height_ft != null ? String(player.height_ft) : '');
  const [heightIn, setHeightIn] = useState(player?.height_in != null ? String(player.height_in) : '');
  const [baseline, setBaseline] = useState(() => initBaseline(player));
  const showToast = useUiStore(selectShowToast);
  const nameRef = useRef(null);

  const buildData = () => {
    const hFt = heightFt !== '' ? Number(heightFt) : null;
    const hIn = heightIn !== '' ? Number(heightIn) : null;
    const baselineData = Object.fromEntries(
      BASELINE_FIELDS.map(({ key }) => [key, baseline[key] !== '' ? Number(baseline[key]) : null])
    );
    return { name: name.trim(), nickname: nickname.trim() || null, jersey_number: jersey.trim(), position, secondary_position: secondaryPosition || null, is_captain: isCaptain, year: year || null, varsity_year: varsityYear, height_ft: hFt, height_in: hIn, ...baselineData };
  };

  const save = async () => {
    if (!name.trim()) return;
    try {
      const data = buildData();
      if (player) {
        await db.players.update(player.id, data);
        showToast('Player updated', 'success');
      } else {
        await db.players.add({ team_id: teamId, ...data, is_active: true });
        showToast('Player added', 'success');
      }
      onClose();
    } catch (err) {
      showToast(`Save failed: ${err.message}`, 'error');
    }
  };

  const saveAndAddAnother = async () => {
    if (!name.trim()) return;
    try {
      const data = buildData();
      await db.players.add({ team_id: teamId, ...data, is_active: true });
      showToast('Player added', 'success');
      setName('');
      setNickname('');
      setJersey('');
      setIsCaptain(false);
      setVarsityYear(null);
      setTimeout(() => nameRef.current?.focus(), 0);
    } catch (err) {
      showToast(`Save failed: ${err.message}`, 'error');
    }
  };

  return (
    <Modal
      title={player ? 'Edit Player' : 'Add Player'}
      onClose={onClose}
      footer={
        <>
          {player && onDelete && (
            <Button variant="danger" onClick={onDelete} className="hidden sm:inline-flex mr-auto">
              Delete Player
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {!player && (
            <Button variant="secondary" onClick={saveAndAddAnother}>Save &amp; Add Another</Button>
          )}
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="block text-sm text-slate-400 mb-1">Name</label>
          <input
            ref={nameRef}
            className="w-full bg-bg border border-slate-600 rounded-lg px-3 py-2 text-white"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Emma Johnson"
            autoFocus
          />
        </div>
        <div>
          <label className="block text-sm text-slate-400 mb-1">Nickname <span className="text-slate-500">(optional)</span></label>
          <input
            className="w-full bg-bg border border-slate-600 rounded-lg px-3 py-2 text-white"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="Em"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm text-slate-400 mb-1">Jersey #</label>
            <input
              className="w-full bg-bg border border-slate-600 rounded-lg px-3 py-2 text-white"
              value={jersey}
              onChange={(e) => setJersey(e.target.value)}
              placeholder="11"
              maxLength={3}
            />
          </div>
        </div>
        <div>
          <label className="block text-sm text-slate-400 mb-1">Position</label>
          <div className="flex flex-wrap gap-2">
            {POSITION_KEYS.map((p) => (
              <button
                key={p}
                type="button"
                title={POSITIONS[p]}
                onClick={() => { setPosition(p); if (secondaryPosition === p) setSecondaryPosition(''); }}
                className={`px-3 py-2 rounded-lg text-sm font-semibold border transition-colors ${position === p ? 'bg-primary border-primary text-white' : 'bg-bg border-slate-600 text-slate-300'}`}
              >
                {p}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500 mt-1">{POSITIONS[position]}</p>
        </div>
        <div>
          <label className="block text-sm text-slate-400 mb-1">Secondary Position <span className="text-slate-500">(optional)</span></label>
          <div className="flex flex-wrap gap-2">
            {['', ...POSITION_KEYS].map((p) => {
              const disabled = p !== '' && p === position;
              return (
                <button
                  key={p || 'none'}
                  type="button"
                  disabled={disabled}
                  title={p ? POSITIONS[p] : 'None'}
                  onClick={() => setSecondaryPosition(p)}
                  className={`px-3 py-2 rounded-lg text-sm font-semibold border transition-colors ${disabled ? 'opacity-30 cursor-not-allowed bg-bg border-slate-700 text-slate-500' : secondaryPosition === p ? 'bg-primary border-primary text-white' : 'bg-bg border-slate-600 text-slate-300'}`}
                >
                  {p || 'None'}
                </button>
              );
            })}
          </div>
          {secondaryPosition && <p className="text-xs text-slate-500 mt-1">{POSITIONS[secondaryPosition]}</p>}
        </div>
        <div>
          <label className="block text-sm text-slate-400 mb-1">Year <span className="text-slate-500">(optional)</span></label>
          <select
            className="w-full bg-bg border border-slate-600 rounded-lg px-3 py-2 text-white"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          >
            <option value="">— None —</option>
            {year && !yearChoices.includes(year) && <option value={year}>{year}</option>}
            {yearChoices.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        {isVarsity && (
          <div>
            <label className="block text-sm text-slate-400 mb-1">Varsity Year <span className="text-slate-500">(optional)</span></label>
            <div className="flex flex-wrap gap-2">
              {['1st', '2nd', '3rd', '4th'].map((label, i) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={varsityYear === i + 1}
                  onClick={() => setVarsityYear(v => (v === i + 1 ? null : i + 1))}
                  className={`px-4 py-2 rounded-lg text-sm font-semibold border transition-colors ${varsityYear === i + 1 ? 'bg-primary border-primary text-white' : 'bg-bg border-slate-600 text-slate-300'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-1">Which year of varsity this season is for them.</p>
          </div>
        )}
        <div>
          <label className="block text-sm text-slate-400 mb-1">Height <span className="text-slate-500">(optional)</span></label>
          <div className="flex gap-2 items-center">
            <input
              type="number"
              className="w-20 bg-bg border border-slate-600 rounded-lg px-3 py-2 text-white"
              value={heightFt}
              onChange={(e) => setHeightFt(e.target.value)}
              placeholder="5"
              min={4}
              max={8}
            />
            <span className="text-slate-400">ft</span>
            <input
              type="number"
              className="w-20 bg-bg border border-slate-600 rounded-lg px-3 py-2 text-white"
              value={heightIn}
              onChange={(e) => setHeightIn(e.target.value)}
              placeholder="10"
              min={0}
              max={11}
            />
            <span className="text-slate-400">in</span>
          </div>
        </div>
        <div className="border-t border-slate-700 pt-3">
          <p className="text-sm font-semibold text-slate-300 mb-0.5">Career Baseline <span className="text-slate-500 font-normal">(optional)</span></p>
          <p className="text-xs text-slate-500 mb-3">Pre-app career totals — automatically added to this player's career leaderboard stats.</p>
          <div className="grid grid-cols-3 gap-2">
            {BASELINE_FIELDS.map(({ key, label }) => (
              <div key={key}>
                <label className="block text-xs text-slate-400 mb-1">{label}</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  className="w-full bg-bg border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                  value={baseline[key]}
                  onChange={e => setBaseline(b => ({ ...b, [key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            className="w-4 h-4 rounded accent-primary"
            checked={isCaptain}
            onChange={(e) => setIsCaptain(e.target.checked)}
          />
          <span className="text-sm text-slate-300">Captain</span>
        </label>
      </div>
    </Modal>
  );
}
