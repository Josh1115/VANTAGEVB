import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { ourShortName } from '../utils/teamLabel';
import { useNavigate } from 'react-router-dom';
import { CollegeLogo } from '../components/shared/CollegeLogo';
import { loadColleges, searchColleges, findCollege, imageFileToLogoDataUrl } from '../utils/collegeLogos';
import { removeLogoBackground } from '../utils/removeBackground';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, ReferenceLine } from 'recharts';
import { db } from '../db/schema';
import { deleteRow } from '../stats/deleteMarkers';
import { COLLEGE_DIVISIONS, MATCH_STATUS, SCHOOL_YEAR_CLS } from '../constants';
import { STORAGE_KEYS, getIntStorage, getStorageItem } from '../utils/storage';
import { PageHeader } from '../components/layout/PageHeader';
import { EmptyState } from '../components/ui/EmptyState';
import { toTitleArr, ordinal, titlePriority } from '../utils/historyUtils';
import { getEligibleTeams } from '../utils/teams';
import { ChampionshipBannersSection } from '../components/shared/ChampionshipBanner';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { PostSeasonModal } from '../components/shared/PostSeasonModal';
import { endedSeasonRows, applyInferredSeasonFinish, snapshotSeasonRoster, prunedPlayoffRounds, seasonTitles, withPlayoffSetScores, readSetScores, resolveSeasonFinish, seasonPlayoffRounds, seasonRecordPills, furthestPlayoffRank } from '../utils/seasonUtils';
import { PlayoffRoundsList, SetScoresInput } from '../components/shared/PlayoffSetScores';
import { recordsForYear } from '../utils/seasonRecords';
import { exportTeamLabel, exportHint, exportFilename } from '../utils/exportLabel';
import { gamesFromRecord } from '../utils/gamesFromRecord';
import { HistorySection } from '../components/history/HistorySection';
import { countRecord, winRate, fmtRecord } from '../utils/matchResult';
import { commitsSummary, awardsSummary, programSummary } from '../utils/historySummary';
import { SCHOOL_YEARS, yearOptions, schoolYearFor, rosterChoices } from '../utils/awardWinners';
import { availableAwardPresets, suggestAwardPresets, isPresetAward, compareAwardPrestige, LEADER_STATS, LEADER_LEVELS, leaderTypeName, isLeaderType, leaderPlace, winnerAwardName } from '../utils/awardPresets';
import { convertLeaderAwards } from '../utils/convertLeaderAwards';

// ── helpers ───────────────────────────────────────────────────────────────────

// A tie counts as half a win.
function fmtWinPct(wins, losses, ties = 0) {
  const rate = wins == null ? null : winRate({ wins, losses, ties });
  return rate == null ? null : (rate * 100).toFixed(1) + '%';
}

// ── Shared swipe-to-reveal hook ───────────────────────────────────────────────

function useSwipeReveal(REVEAL = 130) {
  const [offset, setOffset]     = useState(0);
  const [isSnapping, setIsSnapping] = useState(false);
  const touchStartX = useRef(null);
  const hasSwiped   = useRef(false);

  const handleTouchStart = useCallback((e) => {
    touchStartX.current = e.touches[0].clientX;
    hasSwiped.current   = false;
    setIsSnapping(false);
  }, []);
  const handleTouchMove = useCallback((e) => {
    if (touchStartX.current === null) return;
    const dx = touchStartX.current - e.touches[0].clientX;
    if (Math.abs(dx) > 5) hasSwiped.current = true;
    if (dx < 0) { setOffset(0); return; }
    setOffset(Math.min(dx, REVEAL + 16));
  }, [REVEAL]);
  const handleTouchEnd = useCallback(() => {
    setIsSnapping(true);
    setOffset(prev => prev > REVEAL * 0.45 ? REVEAL : 0);
    touchStartX.current = null;
  }, [REVEAL]);
  const reset = useCallback(() => { setOffset(0); setIsSnapping(true); }, []);
  const clickCapture = useCallback((e) => {
    if (hasSwiped.current) { hasSwiped.current = false; e.stopPropagation(); }
  }, []);

  const slideStyle = {
    transform:  `translateX(-${offset}px)`,
    transition: isSnapping ? 'transform 280ms cubic-bezier(0.25, 1, 0.5, 1)' : 'none',
    willChange: 'transform',
  };

  return { offset, slideStyle, handleTouchStart, handleTouchMove, handleTouchEnd, clickCapture, reset };
}

// ── Shared coach-records builder ──────────────────────────────────────────────

// Season "year" can be a plain year ("2024") or a school-year range ("2024-25");
// always key off the first 4-digit year so ranges don't get dropped as 0/NaN.
const parseYear = (y) => { const m = String(y ?? '').match(/\d{4}/); return m ? parseInt(m[0], 10) : 0; };

function computeCoachRecords(sortedHistory, field, { hasActiveSeason, activeSeasonYear, activeMatches, liveHistoryEntry, activeSeason }) {
  const map = {};
  for (const h of sortedHistory) {
    if (activeSeasonYear && String(h.year) === activeSeasonYear) continue;
    const name = h[field]?.trim();
    if (!name) continue;
    if (!map[name]) map[name] = { wins: 0, losses: 0, ties: 0, minYear: Infinity, maxYear: 0, isPresent: false };
    map[name].wins   += h.wins   ?? 0;
    map[name].losses += h.losses ?? 0;
    const yr = parseYear(h.year);
    map[name].minYear = Math.min(map[name].minYear, yr);
    map[name].maxYear = Math.max(map[name].maxYear, yr);
  }
  if (hasActiveSeason) {
    const name = (liveHistoryEntry?.[field] || activeSeason?.[field])?.trim();
    if (name) {
      if (!map[name]) map[name] = { wins: 0, losses: 0, ties: 0, minYear: Infinity, maxYear: 0, isPresent: false };
      const yr = parseYear(activeSeason?.year);
      map[name].minYear = Math.min(map[name].minYear, yr);
      map[name].maxYear = Math.max(map[name].maxYear, yr != null ? yr : 9999);
      map[name].isPresent = true;
      const completed = (activeMatches ?? []).filter(
        m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition'
      );
      const rec = countRecord(completed);
      map[name].wins   += rec.wins;
      map[name].losses += rec.losses;
      map[name].ties   += rec.ties;
    }
  }
  return Object.entries(map)
    .map(([name, { wins, losses, ties, minYear, maxYear, isPresent }]) => {
      const min = minYear === Infinity ? 0 : minYear;
      const yearLabel = isPresent
        ? (min && min !== maxYear ? `${min}–present` : 'present')
        : (min && min !== maxYear ? `${min}–${maxYear}` : (min ? String(min) : null));
      return { name, wins, losses, ties, maxYear, yearLabel, total: wins + losses + ties, winPct: fmtWinPct(wins, losses, ties) };
    })
    .sort((a, b) => b.maxYear - a.maxYear);
}

// ── Add / Edit Modal ──────────────────────────────────────────────────────────

const EMPTY_ROUND = { round: '', opponent: '', result: 'W', score: '', opp_seed: '' };

const EMPTY_FORM = {
  year: '', title: [], classification: '', head_coach: '', tenure_year: '', asst_coach: '', asst_tenure_year: '',
  games: '', wins: '', losses: '',
  state_rank: '', national_rank: '', class_rank: '',
  playoff_seed: '', state_finish: '', playoff_result: '',
  playoff_rounds: [],
};

function HistoryModal({ teamId, onClose, editId, initialData, liveMode = false, carryOver = null }) {
  const ourLabel = ourShortName(useLiveQuery(() => (teamId ? db.teams.get(teamId) : undefined), [teamId]));
  const [form, setForm] = useState(initialData ?? EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function set(field, val) { setForm(f => ({ ...f, [field]: val })); setError(''); }

  // With carried-over coaches, a different head coach starts at year 1 (and
  // changing back restores the carried year) — unless the year was typed by hand.
  function setHeadCoach(val) {
    setForm(f => {
      const next = { ...f, head_coach: val };
      if (carryOver && (f.tenure_year === carryOver.tenure_year || f.tenure_year === '1')) {
        next.tenure_year = val.trim() === carryOver.head_coach ? carryOver.tenure_year : '1';
      }
      return next;
    });
    setError('');
  }

  async function handleSave() {
    const yearStr = String(form.year ?? '').trim();
    if (!yearStr) { setError('Season year is required.'); return; }
    const playoffRounds = (form.playoff_rounds ?? [])
      .filter(r => r.round?.trim() || r.opponent?.trim())
      .map(r => ({ round: r, ...readSetScores(r.set_scores) }));
    const incomplete = playoffRounds.find(r => r.incompleteSet);
    if (incomplete) {
      setError(`${incomplete.round.round?.trim() || incomplete.round.opponent.trim()}: enter both scores for set ${incomplete.incompleteSet}.`);
      return;
    }
    setSaving(true);
    try {
      const newStateRank    = form.state_rank    ? Number(form.state_rank)    : null;
      const newNationalRank = form.national_rank ? Number(form.national_rank) : null;

      // Resolve the target record: prefer the explicit editId, but fall back to
      // any existing entry with the same (team_id, year) so we never create
      // duplicate entries. Duplicates cause prev_state_rank to always track from
      // the first-ever value instead of the most-recent one.
      const resolvedId = editId ?? (
        await db.season_history
          .where('team_id').equals(teamId)
          .filter(h => String(h.year) === yearStr)
          .first()
      )?.id ?? null;

      let prevRanks = {};
      if (resolvedId) {
        const existing = await db.season_history.get(resolvedId);
        if (existing && !existing.ranks_final) { // finalized ranks don't track changes
          if (newStateRank !== existing.state_rank)
            prevRanks.prev_state_rank = existing.state_rank ?? null;
          if (newNationalRank !== existing.national_rank)
            prevRanks.prev_national_rank = existing.national_rank ?? null;
        }
      }
      const fields = {
        team_id:        teamId,
        year:           yearStr,
        title:          (() => { const arr = toTitleArr(form.title).map(s => s.trim()).filter(Boolean); return arr.length ? arr : null; })(),
        classification: (form.classification ?? '').trim() || null,
        head_coach:     form.head_coach.trim()           || null,
        asst_coach:     form.asst_coach.trim()           || null,
        tenure_year:    form.tenure_year  ? Number(form.tenure_year)  : null,
        asst_tenure_year: form.asst_tenure_year ? Number(form.asst_tenure_year) : null,
        // liveMode's form never shows/populates these, so leave them out of the
        // update entirely rather than writing null over any value already saved.
        ...(!liveMode ? {
          games:  gamesFromRecord(form.wins, form.losses),
          wins:   form.wins   ? Number(form.wins)   : null,
          losses: form.losses ? Number(form.losses) : null,
        } : {}),
        state_rank:     newStateRank,
        national_rank:  newNationalRank,
        class_rank:     (form.class_rank ?? '').trim()   || null,
        playoff_seed:   form.playoff_seed.trim()         || null,
        state_finish:   form.state_finish.trim()         || null,
        playoff_result: form.playoff_result.trim()       || null,
        playoff_rounds: playoffRounds.map(({ round, scores }) => ({ ...round, set_scores: scores })),
        ...prevRanks,
      };
      if (resolvedId) { await db.season_history.update(resolvedId, fields); }
      else             { await db.season_history.add(fields); }
      onClose();
    } catch {
      setError('Failed to save. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  const inp = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary';
  const lbl = 'block text-xs font-semibold text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">
            {liveMode ? 'Current Season Details' : editId ? 'Edit Season' : 'Add Season'}
          </h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="space-y-3">
          {liveMode ? (
            <div>
              <label className={lbl}>Season Year</label>
              <p className="text-sm font-bold text-slate-200 py-2">{form.year || '—'}</p>
            </div>
          ) : (
            <div>
              <label className={lbl}>Season Year *</label>
              <input className={inp} placeholder="2024-25" value={form.year} onChange={e => set('year', e.target.value)} />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className={lbl}>Titles &amp; Championships</label>
            </div>
            <div className="space-y-1.5">
              {(form.title ?? []).map((t, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    className={`${inp} flex-1`}
                    placeholder="ex: Conference Champions"
                    value={t}
                    onChange={e => {
                      const updated = [...(form.title ?? [])];
                      updated[i] = e.target.value;
                      set('title', updated);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => set('title', (form.title ?? []).filter((_, j) => j !== i))}
                    className="text-slate-500 hover:text-red-400 text-xl leading-none px-1 shrink-0"
                  >×</button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => set('title', [...(form.title ?? []), ''])}
                className="w-full py-1.5 rounded-lg border border-dashed border-slate-600 text-xs text-slate-400 hover:text-white hover:border-slate-400 transition-colors"
              >+ Add Title</button>
            </div>
          </div>

          <div>
            <label className={lbl}>Class <span className="text-slate-600 font-normal">(optional)</span></label>
            <input className={inp} placeholder="ex: 4A" value={form.classification} onChange={e => set('classification', e.target.value)} />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={lbl}>Head Coach</label>
              <input className={inp} placeholder="Coach Smith" value={form.head_coach} onChange={e => setHeadCoach(e.target.value)} />
            </div>
            <div>
              <label className={lbl}>Tenure Year #</label>
              <input className={inp} type="number" min="1" placeholder="3" value={form.tenure_year} onChange={e => set('tenure_year', e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={lbl}>Assistant Coach</label>
              <input className={inp} placeholder="Coach Jones" value={form.asst_coach} onChange={e => set('asst_coach', e.target.value)} />
            </div>
            <div>
              <label className={lbl}>Tenure Year #</label>
              <input className={inp} type="number" min="1" placeholder="2" value={form.asst_tenure_year ?? ''} onChange={e => set('asst_tenure_year', e.target.value)} />
            </div>
          </div>

          {!liveMode && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={lbl}>Games</label>
                {/* Auto = Wins + Losses; not typed in */}
                <input className={`${inp} opacity-70 cursor-not-allowed`} type="number" readOnly tabIndex={-1} placeholder="Auto" value={gamesFromRecord(form.wins, form.losses) ?? ''} />
              </div>
              <div>
                <label className={lbl}>Wins</label>
                <input className={inp} type="number" min="0" placeholder="24" value={form.wins} onChange={e => set('wins', e.target.value)} />
              </div>
              <div>
                <label className={lbl}>Losses</label>
                <input className={inp} type="number" min="0" placeholder="8" value={form.losses} onChange={e => set('losses', e.target.value)} />
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className={lbl}>State Rank</label>
              <input className={inp} type="number" min="1" placeholder="ex: 3" value={form.state_rank} onChange={e => set('state_rank', e.target.value)} />
            </div>
            <div>
              <label className={lbl}>National Rank</label>
              <input className={inp} type="number" min="1" placeholder="ex: 12" value={form.national_rank} onChange={e => set('national_rank', e.target.value)} />
            </div>
            <div>
              <label className={lbl}>Class Rank</label>
              <input className={inp} placeholder="ex: 1" value={form.class_rank} onChange={e => set('class_rank', e.target.value)} />
            </div>
          </div>

          <p className="text-[10px] text-slate-500 uppercase tracking-wide font-semibold pt-1">Playoffs</p>

          <div>
            <label className={lbl}>Our Playoff Seed</label>
            <input className={inp} placeholder="#2" value={form.playoff_seed} onChange={e => set('playoff_seed', e.target.value)} />
          </div>

          {/* Playoff rounds */}
          <div className="space-y-2">
            <label className={lbl}>Playoff Rounds</label>
            <datalist id="round-presets">
              {['Regional','Sectional','Super-Sectional','Quarterfinal','Semifinal','State Championship','First Round','Second Round'].map(r => (
                <option key={r} value={r} />
              ))}
            </datalist>
            {(form.playoff_rounds ?? []).map((r, i) => {
              const setRound = (field, val) => {
                const updated = form.playoff_rounds.map((x, j) => j === i ? { ...x, [field]: val } : x);
                set('playoff_rounds', updated);
              };
              return (
                <div key={i} className="bg-slate-800 rounded-lg p-2 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      list="round-presets"
                      className={`${inp} flex-1`}
                      placeholder="Round (e.g. Regional)"
                      value={r.round}
                      onChange={e => setRound('round', e.target.value)}
                    />
                    <div className="flex rounded-lg overflow-hidden border border-slate-600 shrink-0">
                      <button
                        type="button"
                        onClick={() => setRound('result', 'W')}
                        className={`px-2.5 py-1.5 text-xs font-black transition-colors ${r.result === 'W' ? 'bg-emerald-700 text-white' : 'bg-slate-700 text-slate-400 hover:text-white'}`}
                      >W</button>
                      <button
                        type="button"
                        onClick={() => setRound('result', 'L')}
                        className={`px-2.5 py-1.5 text-xs font-black transition-colors ${r.result === 'L' ? 'bg-red-700 text-white' : 'bg-slate-700 text-slate-400 hover:text-white'}`}
                      >L</button>
                    </div>
                    <button
                      type="button"
                      onClick={() => set('playoff_rounds', form.playoff_rounds.filter((_, j) => j !== i))}
                      className="text-slate-500 hover:text-red-400 text-lg leading-none px-1 shrink-0"
                    >×</button>
                  </div>
                  <div className="flex items-end gap-1.5">
                    <div className="flex-1 min-w-0">
                      <label className={lbl}>Opponent</label>
                      <input
                        className={inp}
                        placeholder="ex: Lincoln-Way Central"
                        value={r.opponent}
                        onChange={e => setRound('opponent', e.target.value)}
                      />
                    </div>
                    <div className="w-14 shrink-0">
                      <label className={lbl}>Seed</label>
                      <input
                        className={inp}
                        placeholder="#"
                        value={r.opp_seed}
                        onChange={e => setRound('opp_seed', e.target.value)}
                      />
                    </div>
                    <div className="w-16 shrink-0">
                      <label className={lbl}>Score</label>
                      <input
                        className={inp}
                        placeholder="3-1"
                        value={r.score}
                        onChange={e => setRound('score', e.target.value)}
                      />
                    </div>
                  </div>
                  <SetScoresInput
                    value={r.set_scores}
                    onChange={scores => setRound('set_scores', scores)}
                    inputClassName={inp}
                    usLabel={ourLabel}
                  />
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => set('playoff_rounds', [...(form.playoff_rounds ?? []), { ...EMPTY_ROUND }])}
              className="w-full py-1.5 rounded-lg border border-dashed border-slate-600 text-xs text-slate-400 hover:text-white hover:border-slate-400 transition-colors"
            >
              + Add Round
            </button>
          </div>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full py-2.5 rounded-xl bg-primary text-white text-sm font-bold active:scale-95 disabled:opacity-50"
        >
          {saving ? 'Saving…' : liveMode ? 'Save Details' : editId ? 'Save Changes' : 'Add Season'}
        </button>
      </div>
    </div>
  );
}

// ── College Commits ───────────────────────────────────────────────────────────

const DIV_COLORS = {
  'NCAA D1': 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  'NCAA D2': 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  'NCAA D3': 'bg-slate-600/40 text-slate-300 border-slate-500/30',
  'NAIA':    'bg-green-500/20 text-green-300 border-green-500/30',
  'JUCO':    'bg-purple-500/20 text-purple-300 border-purple-500/30',
  'Club':    'bg-slate-600/30 text-slate-400 border-slate-600/30',
};

// Count boxes for the College Commits header: total, then each level that has commits.
// Tapping a level filters the list to it; Total (null) shows everyone.
const DIV_ORDER = ['NCAA D1', 'NCAA D2', 'NCAA D3', 'NAIA', 'JUCO', 'Club'];
function CommitCountBoxes({ commits, selected, onSelect }) {
  if (!commits?.length) return null;
  const counts = {};
  for (const c of commits) counts[c.division] = (counts[c.division] ?? 0) + 1;
  const levels = [...DIV_ORDER, ...Object.keys(counts).filter((d) => !DIV_ORDER.includes(d))].filter((d) => counts[d]);
  const box = 'flex flex-col items-center justify-center min-w-[3.25rem] min-h-[44px] px-2 py-1 rounded-lg border transition hover:brightness-125 active:scale-95';
  const look = (d) => (selected === d ? 'ring-2 ring-white/80' : selected ? 'opacity-60' : '');
  // The header around these boxes is itself clickable, so keep taps and keys from reaching it.
  const pick = (d) => ({
    type: 'button',
    'aria-pressed': selected === d,
    onClick: (e) => { e.stopPropagation(); onSelect(d); },
    onKeyDown: (e) => e.stopPropagation(),
  });
  return (
    <div className="flex flex-wrap gap-1.5">
      <button {...pick(null)} className={`${box} ${look(null)} bg-primary/15 border-primary/40 text-orange-200`}>
        <span className="text-lg font-black leading-none tabular-nums text-white">{commits.length}</span>
        <span className="text-[10px] font-bold uppercase tracking-wide mt-0.5">Total</span>
      </button>
      {levels.map((d) => (
        <button key={d} {...pick(d)} className={`${box} ${look(d)} ${DIV_COLORS[d] ?? DIV_COLORS.Club}`}>
          <span className="text-lg font-black leading-none tabular-nums">{counts[d]}</span>
          <span className="text-[10px] font-bold uppercase tracking-wide mt-0.5 whitespace-nowrap">{d.replace('NCAA ', '')}</span>
        </button>
      ))}
    </div>
  );
}

const EMPTY_COMMIT = { player_name: '', grad_year: '', college: '', division: 'NCAA D1', logo_espn_id: null, logo_data: null };

function CommitModal({ teamId, onClose, editId, initialData }) {
  const [form, setForm] = useState(initialData ?? EMPTY_COMMIT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function set(field, val) { setForm(f => ({ ...f, [field]: val })); setError(''); }

  // College search: picking a suggestion attaches its ESPN logo; typing
  // afterwards detaches it. An uploaded logo overrides both.
  const [colleges, setColleges] = useState([]);
  const [showSuggest, setShowSuggest] = useState(false);
  useEffect(() => { loadColleges().then(setColleges); }, []);
  const suggestions = showSuggest ? searchColleges(colleges, form.college) : [];
  const autoMatch = !form.logo_espn_id ? findCollege(colleges, form.college) : null;
  const previewCommit = { ...form, logo_espn_id: form.logo_espn_id ?? autoMatch?.id ?? null };

  async function handleLogoFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { set('logo_data', await imageFileToLogoDataUrl(file)); setBgUndo(null); setBgNote(''); }
    catch { setError('That file could not be read as an image.'); }
  }

  // Remove background: erase the solid colour around the uploaded logo.
  // `bgUndo` keeps the original so it can be put back before saving.
  const [bgUndo, setBgUndo] = useState(null);
  const [bgNote, setBgNote] = useState('');
  const [bgBusy, setBgBusy] = useState(false);
  async function handleRemoveBackground() {
    setBgBusy(true);
    try {
      const out = await removeLogoBackground(form.logo_data);
      if (!out) { setBgNote('No plain background found to remove.'); return; }
      setBgUndo(form.logo_data);
      set('logo_data', out);
      setBgNote('Background removed.');
    } catch {
      setBgNote('Could not remove the background from this image.');
    } finally {
      setBgBusy(false);
    }
  }
  function handleUndoBackground() {
    set('logo_data', bgUndo);
    setBgUndo(null);
    setBgNote('');
  }

  async function handleSave() {
    if (!form.player_name.trim()) { setError('Player name is required.'); return; }
    if (!form.grad_year)          { setError('Graduation year is required.'); return; }
    if (!form.college.trim())     { setError('College name is required.'); return; }
    if (!form.division)           { setError('Division is required.'); return; }
    setSaving(true);
    const fields = {
      team_id:     teamId,
      player_name: form.player_name.trim(),
      grad_year:   Number(form.grad_year),
      college:     form.college.trim(),
      division:    form.division,
      logo_espn_id: form.logo_espn_id ?? findCollege(colleges, form.college)?.id ?? null,
      logo_data:    form.logo_data ?? null,
    };
    try {
      if (editId) { await db.player_commits.update(editId, fields); }
      else        { await db.player_commits.add(fields); }
      onClose();
    } catch {
      setError('Failed to save. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  const inp = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary';
  const lbl = 'block text-xs font-semibold text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">{editId ? 'Edit Commit' : 'Add Commit'}</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="space-y-3">
          <div>
            <label className={lbl}>Player Name *</label>
            <input className={inp} placeholder="Jane Smith" value={form.player_name} onChange={e => set('player_name', e.target.value)} />
          </div>

          <div>
            <label className={lbl}>Graduation Year *</label>
            <input className={inp} type="number" min="1990" max="2099" placeholder={String(new Date().getFullYear())} value={form.grad_year} onChange={e => set('grad_year', e.target.value)} />
          </div>

          <div>
            <label className={lbl}>College / University *</label>
            <div className="relative">
              <input
                className={inp}
                placeholder="Start typing, e.g. Michigan"
                value={form.college}
                onChange={e => { setForm(f => ({ ...f, college: e.target.value, logo_espn_id: null })); setError(''); setShowSuggest(true); }}
                onFocus={() => setShowSuggest(true)}
                onBlur={() => setTimeout(() => setShowSuggest(false), 150)}
              />
              {suggestions.length > 0 && (
                <div className="absolute z-10 left-0 right-0 mt-1 bg-slate-800 border border-slate-600 rounded-lg overflow-hidden shadow-lg max-h-64 overflow-y-auto">
                  {suggestions.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => { setForm(f => ({ ...f, college: c.n, logo_espn_id: c.id })); setShowSuggest(false); setError(''); }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm text-slate-100 hover:bg-slate-700"
                    >
                      <CollegeLogo commit={{ logo_espn_id: c.id }} size={22} />
                      <span className="truncate">{c.d}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div>
            <label className={lbl}>Logo</label>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center">
                <CollegeLogo commit={previewCommit} size={40} />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-primary cursor-pointer">
                  {form.logo_data ? 'Change uploaded logo' : 'Upload logo'}
                  <input type="file" accept="image/*" className="hidden" onChange={handleLogoFile} />
                </label>
                {form.logo_data && (
                  bgUndo ? (
                    <button type="button" onClick={handleUndoBackground} className="text-xs font-semibold text-primary text-left">Undo background removal</button>
                  ) : (
                    <button type="button" onClick={handleRemoveBackground} disabled={bgBusy} className="text-xs font-semibold text-primary text-left disabled:opacity-50">
                      {bgBusy ? 'Removing…' : 'Remove background'}
                    </button>
                  )
                )}
                {form.logo_data && (
                  <button type="button" onClick={() => { set('logo_data', null); setBgUndo(null); setBgNote(''); }} className="text-xs text-slate-400 text-left hover:text-red-400">Remove uploaded logo</button>
                )}
                <span className="text-[11px] text-slate-500">
                  {bgNote ? bgNote : form.logo_data ? 'Using your uploaded logo.' : previewCommit.logo_espn_id ? 'Found automatically.' : 'Pick a college from the list, or upload one.'}
                </span>
              </div>
            </div>
          </div>

          <div>
            <label className={lbl}>Division *</label>
            <select className={inp} value={form.division} onChange={e => set('division', e.target.value)}>
              {COLLEGE_DIVISIONS.map(d => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
          </div>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full py-2.5 rounded-xl bg-primary text-white text-sm font-bold active:scale-95 disabled:opacity-50"
        >
          {saving ? 'Saving…' : editId ? 'Save Changes' : 'Add Commit'}
        </button>
      </div>
    </div>
  );
}

function CommitCard({ entry, onEdit, onDelete, onOpenPlayer = null }) {
  const divCls = DIV_COLORS[entry.division] ?? DIV_COLORS['Club'];
  const REVEAL = 130;
  const { slideStyle, handleTouchStart, handleTouchMove, handleTouchEnd, clickCapture, reset } = useSwipeReveal(REVEAL);

  return (
    <div className="relative overflow-hidden rounded-xl">
      <div className="absolute inset-y-0 right-0 flex" style={{ width: REVEAL }}>
        <button onClick={() => { reset(); onEdit(entry); }} className="flex-1 flex items-center justify-center bg-primary text-white text-xs font-bold">Edit</button>
        <button onClick={() => onDelete(entry)} className="flex-1 flex items-center justify-center bg-red-600 rounded-r-xl text-white text-xs font-bold">Delete</button>
      </div>
      <div style={slideStyle} onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onClickCapture={clickCapture}>
        <div className="bg-slate-800 rounded-xl px-4 py-3 border border-slate-700/50 flex items-center gap-3">
          {/* College logo far left, beside the name + school lines */}
          <CollegeLogo commit={entry} size={38} />
          <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {onOpenPlayer ? (
                <button
                  onClick={onOpenPlayer}
                  className="font-bold text-slate-100 truncate underline decoration-slate-500 underline-offset-2 hover:text-primary hover:decoration-primary transition-colors text-left"
                  title="Open player profile"
                >
                  {entry.player_name}
                </button>
              ) : (
                <span className="font-bold text-slate-100 truncate">{entry.player_name}</span>
              )}
              <span className="text-xs text-slate-500 shrink-0">'{String(entry.grad_year).slice(-2)}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${divCls}`}>{entry.division}</span>
              {/* Mouse-clickable equivalents of the swipe-to-reveal Edit/Delete above (desktop has no touch to swipe with) */}
              <button onClick={() => onEdit(entry)} aria-label="Edit" className="w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-primary hover:bg-slate-700/60 transition-colors">✎</button>
              <button onClick={() => onDelete(entry)} aria-label="Delete" className="w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-red-400 hover:bg-slate-700/60 transition-colors">🗑</button>
            </div>
          </div>
          <p className="text-sm text-slate-400 mt-0.5">{entry.college}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Individual Awards ─────────────────────────────────────────────────────────

const EMPTY_AWARD_TYPE = { name: '' };
const EMPTY_WINNER = { player_name: '', year: '', school_year: '', times_won: '1' };

function AwardTypeModal({ teamId, onClose, editId, initialData, existingNames = [] }) {
  const [form, setForm] = useState(initialData ?? EMPTY_AWARD_TYPE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const inp = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary';
  const lbl = 'block text-xs font-semibold text-slate-400 mb-1';
  const presets = editId ? [] : availableAwardPresets(existingNames);
  const typed = (form.name ?? '').trim();
  const others = existingNames.filter(n => !editId || n !== initialData?.name);
  const typedSuggestions = typed && !isPresetAward(typed) ? suggestAwardPresets(typed, { limit: 4, exclude: others }) : [];
  const [leader, setLeader] = useState({ stat: '', level: '' });
  function setLeaderPart(part, value) {
    const next = { ...leader, [part]: value };
    setLeader(next);
    const name = leaderTypeName(next.stat, next.level);
    if (name) { setForm(f => ({ ...f, name })); setError(''); }
  }
  const leaderPill = (on) => `px-2.5 py-1 rounded-full text-xs font-semibold border ${on ? 'bg-primary border-primary text-white' : 'bg-slate-800 border-slate-600 text-slate-200'}`;

  async function handleSave() {
    const name = (form.name ?? '').trim();
    if (others.some(n => String(n ?? '').trim().toLowerCase() === name.toLowerCase())) {
      setError('This award already exists.'); return;
    }
    if (!name) { setError('Award name is required.'); return; }
    setSaving(true);
    try {
      if (editId) { await db.accolade_types.update(editId, { name }); }
      else        { await db.accolade_types.add({ team_id: teamId, name, sort_order: Date.now() }); }
      onClose();
    } catch { setError('Failed to save. Please try again.'); }
    finally  { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">{editId ? 'Rename Award' : 'New Award'}</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>
        {presets.length > 0 && (
          <div className="space-y-3 max-h-[45vh] overflow-y-auto pr-1">
            <p className="text-xs text-slate-400">Tap an award, or type your own below.</p>
            {presets.map(g => (
              <div key={g.group}>
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">{g.group}</p>
                <div className="flex flex-wrap gap-1.5">
                  {g.awards.map(a => {
                    const on = (form.name ?? '').trim() === a;
                    return (
                      <button key={a} type="button"
                        onClick={() => { setForm(f => ({ ...f, name: a })); setError(''); }}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${on ? 'bg-primary border-primary text-white' : 'bg-slate-800 border-slate-600 text-slate-200'}`}>
                        {a}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">Stat Leaders</p>
              <div className="rounded-xl border border-slate-700 px-2.5 divide-y divide-slate-700">
                <div className="py-2.5">
                <p className="text-[11px] font-semibold text-slate-400 mb-1.5">Stat</p>
                <div className="flex flex-wrap gap-1.5">
                  {LEADER_STATS.map(s => (
                    <button key={s} type="button" onClick={() => setLeaderPart('stat', s)} className={leaderPill(leader.stat === s)}>{s}</button>
                  ))}
                </div>
                </div>
                <div className="py-2.5">
                <p className="text-[11px] font-semibold text-slate-400 mb-1.5">Where</p>
                <div className="flex flex-wrap gap-1.5">
                  {LEADER_LEVELS.map(l => (
                    <button key={l} type="button" onClick={() => setLeaderPart('level', l)} className={leaderPill(leader.level === l)}>{l}</button>
                  ))}
                </div>
                </div>
                <p className="py-2.5 text-xs text-slate-400">
                  {leaderTypeName(leader.stat, leader.level)
                    ? 'You\'ll enter each player\'s place (2nd, 19th…) when you add winners.'
                    : 'Pick a stat and where'}
                </p>
              </div>
            </div>
          </div>
        )}
        <div>
          <label className={lbl}>{presets.length > 0 ? 'Award Name * (or type a custom one)' : 'Award Name *'}</label>
          <input
            className={inp}
            placeholder="ex: All Conference"
            value={form.name}
            onChange={e => { setForm(f => ({ ...f, name: e.target.value })); setError(''); }}
            autoFocus={!!editId}
          />
          {typedSuggestions.length > 0 && (
            <div className="mt-2">
              <p className="text-[11px] text-slate-400 mb-1">Did you mean:</p>
              <div className="flex flex-wrap gap-1.5">
                {typedSuggestions.map(a => (
                  <button key={a} type="button"
                    onClick={() => { setForm(f => ({ ...f, name: a })); setError(''); }}
                    className="px-2.5 py-1 rounded-full text-xs font-semibold border border-primary/60 bg-primary/15 text-slate-100">
                    {a}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
        <button onClick={handleSave} disabled={saving} className="w-full py-2.5 rounded-xl bg-primary text-white text-sm font-bold active:scale-95 disabled:opacity-50">
          {saving ? 'Saving…' : editId ? 'Save Changes' : 'Create Award'}
        </button>
      </div>
    </div>
  );
}

function AwardWinnerModal({ teamId, typeId, onClose, editId, initialData, awardTypes, onSaved }) {
  const init = initialData ?? EMPTY_WINNER;
  const [pickedTypeId, setPickedTypeId] = useState(typeId ?? awardTypes?.[0]?.id ?? null);
  const players = useLiveQuery(() => db.players.where('team_id').equals(teamId).toArray(), [teamId]);
  const seasons = useLiveQuery(() => db.seasons.where('team_id').equals(teamId).toArray(), [teamId]);
  const latestYear = useMemo(() => {
    const ys = (seasons ?? []).map(s => Number(s.year)).filter(Number.isFinite);
    return ys.length ? Math.max(...ys) : new Date().getFullYear();
  }, [seasons]);
  // picks = chosen winners: { key, name, uid|null, grade, gradeYear }
  const [picks, setPicks] = useState(() => init.player_name
    ? [{ key: init.player_uid || `name:${init.player_name}`, name: init.player_name, uid: init.player_uid || null }]
    : []);
  const [query, setQuery] = useState('');
  const [year, setYear] = useState(init.year || '');
  const [schoolYear, setSchoolYear] = useState(init.school_year || '');
  const [timesWon, setTimesWon] = useState(init.times_won || '1');
  // Stat-leader awards: each winner's place (2nd, 19th…), keyed like picks.
  const [places, setPlaces] = useState(() => init.player_name && init.place != null
    ? { [init.player_uid || `name:${init.player_name}`]: String(init.place) } : {});
  const isLeader = isLeaderType(awardTypes?.find(t => t.id === pickedTypeId)?.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const multi = !editId;

  // Default the year to the newest season once seasons load.
  useEffect(() => { if (!year && seasons) setYear(String(latestYear)); }, [seasons, latestYear]); // eslint-disable-line react-hooks/exhaustive-deps

  const inp = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-primary';
  const lbl = 'block text-xs font-semibold text-slate-400 mb-1';

  const choices = rosterChoices(players, query).filter(p => !picks.some(k => k.key === (p.uid || `name:${p.name}`)));
  const typedName = query.trim();
  const typedIsRoster = typedName && (players ?? []).some(p => !p.removed && String(p.name).trim().toLowerCase() === typedName.toLowerCase());
  const autoSchoolYear = (p) => p.uid || p.grade != null ? schoolYearFor(p.grade, p.gradeYear ?? latestYear, year) : '';

  function addPick(p) {
    const next = { key: p.uid || `name:${p.name}`, name: p.name, uid: p.uid || null, grade: p.year, gradeYear: p.grade_year ?? null };
    setPicks(cur => multi ? [...cur, next] : [next]);
    if (!multi || picks.length === 0) setSchoolYear(schoolYearFor(next.grade, next.gradeYear ?? latestYear, year));
    setQuery(''); setError('');
  }
  function addTyped() {
    if (!typedName) return;
    const next = { key: `name:${typedName}`, name: typedName, uid: null };
    setPicks(cur => multi ? [...cur.filter(k => k.key !== next.key), next] : [next]);
    setQuery(''); setError('');
  }
  const removePick = (key) => setPicks(cur => cur.filter(k => k.key !== key));

  async function handleSave() {
    if (pickedTypeId == null) { setError('Pick an award.'); return; }
    if (picks.length === 0)   { setError(typedName ? 'Tap the name to add it.' : 'Pick at least one player.'); return; }
    if (!String(year).trim()) { setError('Year won is required.'); return; }
    if (isLeader && picks.some(p => !leaderPlace(places[p.key]))) { setError('Enter each player\'s place (1–999).'); return; }
    setSaving(true);
    try {
      const one = picks.length === 1;
      const rows = picks.map(p => ({
        type_id:     pickedTypeId,
        team_id:     teamId,
        player_name: p.name.trim(),
        player_uid:  p.uid || null,
        year:        String(year).trim(),
        school_year: (one ? schoolYear : autoSchoolYear(p)) || null,
        times_won:   one && timesWon ? Number(timesWon) : 1,
        place:       isLeader ? leaderPlace(places[p.key]) : null,
      }));
      if (editId) {
        await db.accolade_winners.update(editId, rows[0]);
      } else {
        // Skip anyone already listed for this award + year.
        const existing = await db.accolade_winners.where('type_id').equals(pickedTypeId).toArray();
        const dup = (r) => existing.some(w => String(w.year).trim() === r.year && (
          (r.player_uid && w.player_uid === r.player_uid) ||
          String(w.player_name ?? '').trim().toLowerCase() === r.player_name.toLowerCase()));
        const fresh = rows.filter(r => !dup(r));
        if (fresh.length === 0) { setError('Already listed for this award and year.'); setSaving(false); return; }
        await db.accolade_winners.bulkAdd(fresh);
      }
      onSaved?.(pickedTypeId);
      onClose();
    } catch { setError('Failed to save. Please try again.'); }
    finally  { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">{editId ? 'Edit Winner' : 'Add Winners'}</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>
        {awardTypes && awardTypes.length === 0 ? (
          <p className="text-sm text-slate-300">Add an award first — tap <b>+ Award</b>, then add winners to it.</p>
        ) : (<>
        <div className="space-y-3">
          {awardTypes && (
            <div>
              <label className={lbl}>Which award? *</label>
              <select className={inp} value={pickedTypeId ?? ''} onChange={e => { setPickedTypeId(Number(e.target.value)); setError(''); }}>
                {awardTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className={lbl}>Year Won *</label>
            <select className={inp} value={year} onChange={e => {
              const y = e.target.value; setYear(y); setError('');
              if (picks.length === 1 && picks[0].grade != null) setSchoolYear(schoolYearFor(picks[0].grade, picks[0].gradeYear ?? latestYear, y));
            }}>
              {yearOptions(new Date().getFullYear(), init.year).map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div>
            <label className={lbl}>{multi ? 'Players * (pick one or more)' : 'Player *'}</label>
            {picks.length > 0 && (
              <div className="space-y-1 mb-2">
                {picks.map(p => (
                  <div key={p.key} className="flex items-center justify-between rounded-lg bg-primary/15 border border-primary/50 px-3 py-1.5">
                    <span className="text-sm font-semibold text-slate-100 truncate">
                      {p.name}
                      {!p.uid && <span className="ml-1.5 text-[11px] font-normal text-slate-400">(not on roster)</span>}
                      {picks.length > 1 && autoSchoolYear(p) && <span className="ml-1.5 text-[11px] font-normal text-slate-400">· {autoSchoolYear(p)}</span>}
                    </span>
                    <span className="flex items-center shrink-0">
                      {isLeader && (
                        <label className="flex items-center gap-1 text-[11px] text-slate-300 ml-2">
                          Place
                          <input
                            type="text" inputMode="numeric" pattern="[0-9]*" maxLength={3} placeholder="1"
                            aria-label={`${p.name} place`}
                            value={places[p.key] ?? ''}
                            onChange={e => { const v = e.target.value.replace(/[^0-9]/g, '').replace(/^0+/, ''); setPlaces(cur => ({ ...cur, [p.key]: v })); setError(''); }}
                            className="w-12 bg-slate-700 border border-slate-600 rounded px-1.5 py-0.5 text-sm text-slate-100 text-center focus:outline-none focus:border-primary"
                          />
                        </label>
                      )}
                      <button type="button" onClick={() => removePick(p.key)} aria-label={`Remove ${p.name}`} className="text-slate-400 hover:text-white ml-2">✕</button>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {(multi || picks.length === 0) && (<>
              <input className={inp} placeholder="Search your roster…" value={query}
                onChange={e => { setQuery(e.target.value); setError(''); }}
                onKeyDown={e => { if (e.key === 'Enter' && typedName && !typedIsRoster) addTyped(); }} />
              <div className="mt-1.5 max-h-40 overflow-y-auto rounded-lg border border-slate-700 divide-y divide-slate-800">
                {choices.slice(0, 50).map(p => (
                  <button key={p.uid || p.id} type="button" onClick={() => addPick(p)}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-sm text-slate-200 hover:bg-slate-800">
                    <span className="truncate">{p.jersey_number ? <span className="text-slate-500 mr-1.5">#{p.jersey_number}</span> : null}{p.name}</span>
                    <span className="text-[11px] text-slate-500 shrink-0 ml-2">{p.past ? 'Past' : (p.year || '')}</span>
                  </button>
                ))}
                {typedName && !typedIsRoster && (
                  <button type="button" onClick={addTyped} className="w-full px-3 py-1.5 text-left text-sm text-primary font-semibold hover:bg-slate-800">
                    + Add "{typedName}" (not on roster)
                  </button>
                )}
                {choices.length === 0 && !typedName && (
                  <p className="px-3 py-2 text-xs text-slate-500">No players to show. Type a name to add someone not on your roster.</p>
                )}
              </div>
            </>)}
            {!multi && picks.length > 0 && (
              <button type="button" onClick={() => setPicks([])} className="mt-1 text-xs text-primary font-semibold">Change player</button>
            )}
          </div>
          {picks.length <= 1 ? (<>
            <div>
              <label className={lbl}>Year in School</label>
              <select className={inp} value={schoolYear} onChange={e => setSchoolYear(e.target.value)}>
                <option value="">— Select —</option>
                {SCHOOL_YEARS.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div>
              <label className={lbl}>Times Won</label>
              <input className={inp} type="number" min="1" placeholder="1" value={timesWon} onChange={e => setTimesWon(e.target.value)} />
            </div>
          </>) : (
            <p className="text-[11px] text-slate-400">Year in school is filled in from each player's grade. Edit a winner later to change it.</p>
          )}
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
        <button onClick={handleSave} disabled={saving} className="w-full py-2.5 rounded-xl bg-primary text-white text-sm font-bold active:scale-95 disabled:opacity-50">
          {saving ? 'Saving…' : editId ? 'Save Changes' : picks.length > 1 ? `Add ${picks.length} Winners` : 'Add Winner'}
        </button>
        </>)}
      </div>
    </div>
  );
}

function WinnerCard({ entry, onEdit, onDelete }) {
  const REVEAL = 130;
  const { slideStyle, handleTouchStart, handleTouchMove, handleTouchEnd, clickCapture, reset } = useSwipeReveal(REVEAL);

  return (
    <div className="relative overflow-hidden rounded-xl">
      <div className="absolute inset-y-0 right-0 flex" style={{ width: REVEAL }}>
        <button onClick={() => { reset(); onEdit(entry); }} className="flex-1 flex items-center justify-center bg-primary text-white text-xs font-bold">Edit</button>
        <button onClick={() => onDelete(entry)} className="flex-1 flex items-center justify-center bg-red-600 rounded-r-xl text-white text-xs font-bold">Delete</button>
      </div>
      <div
        style={slideStyle}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClickCapture={clickCapture}
      >
        <div className="bg-slate-800 rounded-xl px-4 py-3 border border-slate-700/50">
          <div className="flex items-center gap-2 flex-wrap">
            {leaderPlace(entry.place) && (
              <span className="text-[10px] font-black px-1.5 py-0.5 rounded border bg-amber-500/15 text-amber-300 border-amber-500/40">{ordinal(entry.place)}</span>
            )}
            <span className="text-xs font-bold text-slate-100">{entry.player_name}</span>
            <span className="text-xs text-slate-500">'{String(entry.year).slice(-2)}</span>
            {entry.school_year && (
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${SCHOOL_YEAR_CLS[entry.school_year] ?? 'bg-slate-700/60 text-slate-300 border-slate-600/50'}`}>{entry.school_year}</span>
            )}
            {entry.times_won > 1 && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-primary/20 text-primary border-primary/30">×{entry.times_won}</span>
            )}
            {/* Mouse-clickable equivalents of the swipe-to-reveal Edit/Delete above (desktop has no touch to swipe with) */}
            <div className="flex items-center gap-1 ml-auto">
              <button onClick={() => onEdit(entry)} aria-label="Edit" className="w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-primary hover:bg-slate-700/60 transition-colors">✎</button>
              <button onClick={() => onDelete(entry)} aria-label="Delete" className="w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-red-400 hover:bg-slate-700/60 transition-colors">🗑</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Live Season Card ──────────────────────────────────────────────────────────

// Shows the active season's W/L computed live from match data.
// Manual fields (coach, rankings, playoffs) are sourced from the matching
// season_history entry if one exists; otherwise those sections are blank.
// activeSeason: the season DB record (may have head_coach/asst_coach from the roster tab)
// historyEntry: matching season_history row (has title, rankings, playoffs, and possibly coach overrides)
const EXTRA_PILL_STYLE = {
  'Best Win %': 'text-lime-400 border-lime-500/50',
  'Fewest Losses': 'text-teal-400 border-teal-500/50',
  'Most Playoff Wins': 'text-orange-400 border-orange-500/50',
  'Biggest Turnaround': 'text-sky-400 border-sky-500/50',
  'Longest Playoff Run': 'text-fuchsia-400 border-fuchsia-500/50',
};

function LiveSeasonCard({ year, matches, historyEntry, finish, activeSeason, onEdit, onEndSeason, isWinRecord, isStateRankRecord, isNationalRankRecord, isWinsAddedRecord, isMostGamesRecord, extraPills = [] }) {
  const completed = (matches ?? []).filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition');
  const { wins, losses, ties } = countRecord(completed);
  const total     = completed.length;
  const liveTitles = seasonTitles(historyEntry?.title, matches);
  const winPct    = fmtWinPct(wins, losses, ties);

  // Coaches: prefer history entry (explicitly set in History → Edit Details),
  // fall back to season record (set from the roster tab)
  const headCoach  = historyEntry?.head_coach  || activeSeason?.head_coach  || null;
  const asstCoach  = historyEntry?.asst_coach  || activeSeason?.asst_coach  || null;
  const tenureYear = historyEntry?.tenure_year ?? activeSeason?.tenure_year ?? null;
  const asstTenure = historyEntry?.asst_tenure_year ?? (!historyEntry?.asst_coach ? activeSeason?.asst_tenure_year : null) ?? null;

  const hasCoach    = headCoach || asstCoach;
  const hasRankings = historyEntry?.state_rank != null || historyEntry?.national_rank != null || historyEntry?.class_rank != null;
  const playoffRounds = seasonPlayoffRounds(historyEntry?.playoff_rounds, matches);
  const hasPlayoffs = historyEntry?.playoff_seed || finish || historyEntry?.playoff_result || playoffRounds.length > 0;

  return (
    <div className="rounded-xl overflow-hidden border border-primary/50 shadow-[0_0_16px_-4px_rgba(232,83,11,0.2)]">
      {/* Header */}
      <div className="px-4 py-3 bg-primary/10">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-base font-black text-white">{year ?? '—'}</span>
            {historyEntry?.classification && (
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">{historyEntry.classification}</span>
            )}
            {total > 0 && (
              <span className="text-sm font-bold text-slate-200 tabular-nums">
                {fmtRecord(wins, losses, ties)}
                {winPct && <span className="text-xs text-slate-400 font-semibold ml-1.5">{winPct}</span>}
              </span>
            )}
            {activeSeason?.status !== 'ended' ? (
              <span className="text-[10px] font-black uppercase tracking-widest text-primary border border-primary/40 px-2 py-0.5 rounded-full">
                CURRENT
              </span>
            ) : (
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 border border-slate-600 px-2 py-0.5 rounded-full">
                DONE
              </span>
            )}
            {activeSeason?.status !== 'ended' && onEndSeason && (
              <button
                onClick={onEndSeason}
                className="text-[10px] font-semibold text-slate-500 hover:text-red-400 border border-slate-600 hover:border-red-700/60 px-2 py-0.5 rounded-full transition-colors"
              >
                End Season
              </button>
            )}
          </div>
          <button
            onClick={onEdit}
            className="text-xs text-primary font-semibold px-2 py-1 rounded-lg hover:bg-slate-700/50 transition-colors shrink-0"
          >
            {historyEntry ? 'Edit' : '+ Details'}
          </button>
        </div>
        {(isWinRecord || isStateRankRecord || isNationalRankRecord || isWinsAddedRecord || isMostGamesRecord || extraPills.length > 0) && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {isWinRecord        && <span className="text-[9px] font-black uppercase tracking-wide text-amber-400 border border-amber-500/50 px-1.5 py-0.5 rounded-full">Most Wins</span>}
            {isStateRankRecord  && <span className="text-[9px] font-black uppercase tracking-wide text-sky-400 border border-sky-500/50 px-1.5 py-0.5 rounded-full">Best State Rank</span>}
            {isNationalRankRecord && <span className="text-[9px] font-black uppercase tracking-wide text-violet-400 border border-violet-500/50 px-1.5 py-0.5 rounded-full">Best USA Rank</span>}
            {isWinsAddedRecord  && <span className="text-[9px] font-black uppercase tracking-wide text-emerald-400 border border-emerald-500/50 px-1.5 py-0.5 rounded-full">Most Wins Added</span>}
            {isMostGamesRecord  && <span className="text-[9px] font-black uppercase tracking-wide text-rose-400 border border-rose-500/50 px-1.5 py-0.5 rounded-full">Most Games Played</span>}
            {extraPills.map(label => <span key={label} className={`text-[9px] font-black uppercase tracking-wide border px-1.5 py-0.5 rounded-full ${EXTRA_PILL_STYLE[label]}`}>{label}</span>)}
          </div>
        )}
      </div>

      <div className="bg-slate-800 px-4 py-3 space-y-2.5">
        {liveTitles.length > 0 && (
          <p className="text-base font-black text-primary tracking-wide">{liveTitles.join(', ')}</p>
        )}

        {hasRankings && (
          <div className="flex gap-4">
            {historyEntry.class_rank != null && (
              <span className="text-sm font-bold text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">Class</span>
                #{historyEntry.class_rank}
              </span>
            )}
            {historyEntry.state_rank != null && (
              <span className="text-sm font-bold text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">State</span>
                #{historyEntry.state_rank}
              </span>
            )}
            {historyEntry.national_rank != null && (
              <span className="text-sm font-bold text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">National</span>
                #{historyEntry.national_rank}
              </span>
            )}
          </div>
        )}

        {total > 0 && (
          <p className="text-xs text-slate-500">{total} {total === 1 ? 'game' : 'games'} played</p>
        )}

        {hasCoach && (
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {headCoach && (
              <span className="text-sm text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">HC</span>
                {headCoach}
                {tenureYear != null && (
                  <span className="text-xs text-slate-500 ml-1.5">· Year {tenureYear}</span>
                )}
              </span>
            )}
            {asstCoach && (
              <span className="text-sm text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">AC</span>
                {asstCoach}
                {asstTenure != null && (
                  <span className="text-xs text-slate-500 ml-1.5">· Year {asstTenure}</span>
                )}
              </span>
            )}
          </div>
        )}

        {hasPlayoffs && <PlayoffRoundsDisplay entry={historyEntry} finish={finish} rounds={playoffRounds} />}

        {!historyEntry && (
          <p className="text-xs text-slate-600 italic">Tap + Details to add coach, rankings, and playoff info.</p>
        )}
      </div>
    </div>
  );
}

// ── Shared playoff rounds display ─────────────────────────────────────────────

function PlayoffRoundsDisplay({ entry, finish, rounds }) {
  const hasSeed    = !!entry?.playoff_seed;
  const hasFinish  = !!finish;
  const hasResult  = !!entry?.playoff_result;
  const hasRounds  = rounds.length > 0;

  if (!hasSeed && !hasFinish && !hasResult && !hasRounds) return null;

  return (
    <div className="pt-2 border-t border-slate-700/60 space-y-2">
      {/* Our seed header row */}
      {(hasSeed || hasFinish) && (
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {hasSeed && (
            <span className="text-xs">
              <span className="text-slate-500 mr-1">Our Seed</span>
              <span className="text-slate-200 font-semibold">{entry.playoff_seed}</span>
            </span>
          )}
          {hasFinish && (
            <span className="text-xs">
              <span className="text-slate-500 mr-1">Finish</span>
              <span className="text-slate-200 font-semibold">{finish}</span>
            </span>
          )}
        </div>
      )}

      {/* Structured rounds */}
      {hasRounds && (
        <PlayoffRoundsList rounds={rounds} />
      )}

      {/* Legacy free-text result (backward compat) */}
      {hasResult && !hasRounds && (
        <p className="text-xs text-slate-400 italic">{entry.playoff_result}</p>
      )}
    </div>
  );
}

// ── Static Season Card ────────────────────────────────────────────────────────

const RECORD_RANK_ICONS = { 1: '🥇', 2: '🥈', 3: '🥉' };

function RecordLine({ item, tag }) {
  return (
    <p className="text-xs text-slate-200 leading-snug">
      <span className="inline-block w-6 text-[11px] font-bold text-slate-400 tabular-nums">
        {RECORD_RANK_ICONS[item.rank] ?? `#${item.rank}`}
      </span>
      {item.name && <span className="font-semibold">{item.name} · </span>}
      <span className="font-bold tabular-nums">{item.value}</span> {item.label}
      {item.opp && <span className="text-slate-500"> {item.away ? '@' : 'vs'} {item.opp}</span>}
      {tag && <span className="text-[9px] font-bold uppercase tracking-wide text-slate-500 ml-1">{tag}</span>}
    </p>
  );
}

// One of the 3 side-by-side highlight tiles: medal, big number, stat, player, opponent.
function RecordTile({ item, tag }) {
  return (
    <div className="px-1.5 text-center min-w-0 flex flex-col items-center gap-0.5">
      <span className="text-2xl leading-none">{RECORD_RANK_ICONS[item.rank] ?? <span className="text-sm font-bold text-slate-400">#{item.rank}</span>}</span>
      <span className="text-2xl font-black text-white tabular-nums leading-tight">{item.value}</span>
      <span className="text-xs font-semibold text-slate-300 leading-tight">{item.label}</span>
      {item.name && <span className="text-xs font-bold text-slate-100 leading-tight truncate max-w-full">{item.name}</span>}
      {item.opp && <span className="text-[10px] text-slate-500 leading-tight truncate max-w-full">{item.away ? '@' : 'vs'} {item.opp}</span>}
      {tag && <span className="text-[9px] font-bold uppercase tracking-wide text-slate-500 leading-tight">{tag}</span>}
    </div>
  );
}

// Right side of a past season card: the 3 best records set that season, with a
// button that opens the full list (SeasonRecordsFull) under the card details.
function SeasonRecordsHighlights({ groups, open, onToggle }) {
  const all = groups.flatMap((g, gi) => g.items.map(i => ({ ...i, tag: g.label, gi })));
  const top = [...all].sort((a, b) => a.rank - b.rank || a.gi - b.gi || a.order - b.order).slice(0, 3);
  const more = all.length - top.length;
  return (
    <div className="flex-1 min-w-[150px] flex flex-col border-t sm:border-t-0 sm:border-l border-slate-700/50 pt-2.5 sm:pt-0 sm:pl-3">
      <p className="text-[10px] font-black uppercase tracking-wide text-amber-400">🏆 Records Set ({all.length})</p>
      <div className="flex-1 flex flex-col justify-center gap-2 py-2">
        <div className={`grid divide-x divide-slate-700/50`} style={{ gridTemplateColumns: `repeat(${top.length}, minmax(0, 1fr))` }}>
          {top.map(i => <RecordTile key={i.key} item={i} tag={i.tag} />)}
        </div>
        {more > 0 && (
          <button onClick={onToggle} className="self-center text-xs font-semibold text-primary">
            {open ? 'Show less ▴' : `+${more} more ▾`}
          </button>
        )}
      </div>
    </div>
  );
}

function SeasonRecordsFull({ groups }) {
  return (
    <div className="px-4 pb-3 pt-2.5 border-t border-slate-700/50 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
      {groups.map(g => (
        <div key={g.tab} className="space-y-0.5">
          <p className="text-[9px] font-bold uppercase tracking-wide text-slate-500">{g.label}</p>
          {g.items.map(i => <RecordLine key={i.key} item={i} />)}
        </div>
      ))}
    </div>
  );
}

function SeasonCard({ entry, finish, matches, onEdit, onDelete, isWinRecord, isStateRankRecord, isNationalRankRecord, isWinsAddedRecord, isMostGamesRecord, extraPills = [], liveRecord, seasonRecords }) {
  const wins       = liveRecord?.wins   ?? entry.wins   ?? null;
  const losses     = liveRecord?.losses ?? entry.losses ?? null;
  const ties       = liveRecord?.ties   ?? 0;
  const total      = wins != null && losses != null ? wins + losses + ties : null;
  const winPct     = total > 0 ? fmtWinPct(wins, losses, ties) : null;
  const hasCoach   = entry.head_coach || entry.asst_coach;
  const hasRecord  = wins != null || losses != null;
  const playoffRounds = seasonPlayoffRounds(entry.playoff_rounds, matches);
  const hasPlayoffs = entry.playoff_seed || finish || entry.playoff_result || playoffRounds.length > 0;
  const titleArr   = seasonTitles(entry.title, matches);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const hasSeasonRecords = seasonRecords?.length > 0;

  return (
    <div className={`bg-slate-800 rounded-xl overflow-hidden ${
      isWinRecord ? 'border border-amber-500/50' :
      titleArr.length > 0 ? 'border border-primary/40' : 'border border-slate-700/50'
    }`}>
      {/* Header */}
      <div className={`px-4 py-3 ${isWinRecord ? 'bg-amber-900/15' : 'bg-slate-700/40'}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-base font-black text-white">{entry.year}</span>
            {entry.classification && (
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">{entry.classification}</span>
            )}
            {hasRecord && (
              <span className="text-sm font-bold text-slate-200 tabular-nums">
                {fmtRecord(wins ?? '—', losses ?? '—', ties)}
                {winPct && <span className="text-xs text-slate-400 font-semibold ml-1.5">{winPct}</span>}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={() => onEdit(entry)} className="text-xs text-primary font-semibold px-2 py-1 rounded-lg hover:bg-slate-600/50 transition-colors">Edit</button>
            {!entry.noDetails && <button onClick={() => onDelete(entry)} className="text-xs text-red-400 font-semibold px-2 py-1 rounded-lg hover:bg-slate-600/50 transition-colors">Delete</button>}
          </div>
        </div>
        {(isWinRecord || isStateRankRecord || isNationalRankRecord || isWinsAddedRecord || isMostGamesRecord || extraPills.length > 0) && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {isWinRecord         && <span className="text-[9px] font-black uppercase tracking-wide text-amber-400 border border-amber-500/50 px-1.5 py-0.5 rounded-full">Most Wins</span>}
            {isStateRankRecord   && <span className="text-[9px] font-black uppercase tracking-wide text-sky-400 border border-sky-500/50 px-1.5 py-0.5 rounded-full">Best State Rank</span>}
            {isNationalRankRecord && <span className="text-[9px] font-black uppercase tracking-wide text-violet-400 border border-violet-500/50 px-1.5 py-0.5 rounded-full">Best USA Rank</span>}
            {isWinsAddedRecord   && <span className="text-[9px] font-black uppercase tracking-wide text-emerald-400 border border-emerald-500/50 px-1.5 py-0.5 rounded-full">Most Wins Added</span>}
            {isMostGamesRecord   && <span className="text-[9px] font-black uppercase tracking-wide text-rose-400 border border-rose-500/50 px-1.5 py-0.5 rounded-full">Most Games Played</span>}
            {extraPills.map(label => <span key={label} className={`text-[9px] font-black uppercase tracking-wide border px-1.5 py-0.5 rounded-full ${EXTRA_PILL_STYLE[label]}`}>{label}</span>)}
          </div>
        )}
      </div>

      <div className="px-4 py-3 flex flex-wrap gap-3">
      <div className="flex-1 min-w-[150px] space-y-2.5">
        {titleArr.length > 0 && (
          <p className="text-sm font-black text-primary tracking-wide">{titleArr.join(', ')}</p>
        )}
        {/* Rankings */}
        {(entry.class_rank != null || entry.state_rank != null || entry.national_rank != null) && (
          <div className="flex gap-4">
            {entry.class_rank != null && (
              <span className="text-sm font-bold text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">Class</span>
                #{entry.class_rank}
              </span>
            )}
            {entry.state_rank != null && (
              <span className="text-sm font-bold text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">State</span>
                #{entry.state_rank}
              </span>
            )}
            {entry.national_rank != null && (
              <span className="text-sm font-bold text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">National</span>
                #{entry.national_rank}
              </span>
            )}
          </div>
        )}

        {/* Games played */}
        {total != null && total > 0 && (
          <p className="text-xs text-slate-500">{total} {total === 1 ? 'game' : 'games'} played</p>
        )}

        {/* Coaching */}
        {hasCoach && (
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {entry.head_coach && (
              <span className="text-sm text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">HC</span>
                {entry.head_coach}
                {entry.tenure_year != null && (
                  <span className="text-xs text-slate-500 ml-1.5">· Year {entry.tenure_year}</span>
                )}
              </span>
            )}
            {entry.asst_coach && (
              <span className="text-sm text-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1.5">AC</span>
                {entry.asst_coach}
                {entry.asst_tenure_year != null && (
                  <span className="text-xs text-slate-500 ml-1.5">· Year {entry.asst_tenure_year}</span>
                )}
              </span>
            )}
          </div>
        )}

        {/* Playoffs */}
        {hasPlayoffs && <PlayoffRoundsDisplay entry={entry} finish={finish} rounds={playoffRounds} />}
      </div>
      {hasSeasonRecords && (
        <SeasonRecordsHighlights groups={seasonRecords} open={recordsOpen} onToggle={() => setRecordsOpen(o => !o)} />
      )}
      </div>
      {hasSeasonRecords && recordsOpen && <SeasonRecordsFull groups={seasonRecords} />}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function HistoryPage() {
  const [orgId,   setOrgId]   = useState(null);
  const [gender,  setGender]  = useState(null);
  const [teamId,  setTeamId]  = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editEntry, setEditEntry] = useState(null);
  const [showAddCommit, setShowAddCommit] = useState(false);
  const [editCommit,    setEditCommit]    = useState(null);
  const [commitDiv,     setCommitDiv]     = useState(null); // College Commits level filter; null = all
  const [liveEditOpen,       setLiveEditOpen]       = useState(false);
  const [confirmEndSeason,   setConfirmEndSeason]   = useState(false);
  const [showPostSeason,     setShowPostSeason]     = useState(false);
  const [commitsOpen,        setCommitsOpen]        = useState(() => getStorageItem(STORAGE_KEYS.HISTORY_COMMITS_OPEN, 'true') !== 'false');
  const [awardsOpen,         setAwardsOpen]         = useState(() => getStorageItem(STORAGE_KEYS.HISTORY_AWARDS_OPEN,  'true') !== 'false');
  const [programHistoryOpen, setProgramHistoryOpen] = useState(() => getStorageItem(STORAGE_KEYS.HISTORY_PROGRAM_OPEN, 'true') !== 'false');
  const [activeAwardId,  setActiveAwardId]  = useState(null);
  const [showAddAward,   setShowAddAward]   = useState(false);
  const [editAward,      setEditAward]      = useState(null);
  const [showAddWinnerPick, setShowAddWinnerPick] = useState(false);
  const [editWinner,     setEditWinner]     = useState(null);
  const [confirmDeleteEntry,     setConfirmDeleteEntry]     = useState(null);
  const [confirmDeleteAwardType, setConfirmDeleteAwardType] = useState(null);
  const [confirmDeleteCommit,    setConfirmDeleteCommit]    = useState(null);
  const [confirmDeleteWinner,    setConfirmDeleteWinner]    = useState(null);
  const [exportingCsv,           setExportingCsv]           = useState(false);

  // Default team/season from settings (read once — localStorage is synchronous)
  const defaultTeamId   = useMemo(() => getIntStorage(STORAGE_KEYS.DEFAULT_TEAM_ID),   []);
  const defaultSeasonId = useMemo(() => getIntStorage(STORAGE_KEYS.DEFAULT_SEASON_ID), []);

  const orgs = useLiveQuery(
    () => db.organizations.toArray().then(o => o.sort((a, b) => a.name?.localeCompare(b.name))),
    []
  );
  const orgTeams = useLiveQuery(
    () => orgId ? db.teams.where('org_id').equals(orgId).toArray() : Promise.resolve([]),
    [orgId]
  );
  const savedHistory = useLiveQuery(
    () => teamId
      ? db.season_history.where('team_id').equals(teamId).toArray()
      : Promise.resolve([]),
    [teamId]
  );
  // Every season of this team — used to fall back to the roster tab's coach
  // when a season's History entry was created without one (e.g. by a rank
  // update or playoff seed), so the coach doesn't vanish once the season ends.
  const teamSeasons = useLiveQuery(
    () => teamId ? db.seasons.where('team_id').equals(teamId).toArray() : Promise.resolve([]),
    [teamId]
  );
  const commits = useLiveQuery(
    () => teamId
      ? db.player_commits.where('team_id').equals(teamId).toArray()
      : Promise.resolve([]),
    [teamId]
  );
  // Commit name → this team's Vantage player (same name match the player page
  // uses to find its commit), so the name can open the player's profile.
  const navigate = useNavigate();
  const commitPlayerIds = useLiveQuery(async () => {
    if (!teamId) return {};
    const ps = await db.players.where('team_id').equals(teamId).filter((p) => !p.removed).toArray();
    const map = {};
    for (const p of ps) {
      const key = p.name?.trim().toLowerCase();
      if (key && !(key in map)) map[key] = p.id;
    }
    return map;
  }, [teamId]) ?? {};
  const awardTypes = useLiveQuery(
    () => teamId
      ? db.accolade_types.where('team_id').equals(teamId).toArray()
      : Promise.resolve([]),
    [teamId]
  );
  const awardWinners = useLiveQuery(
    () => activeAwardId != null
      ? db.accolade_winners.where('type_id').equals(activeAwardId).toArray()
      : Promise.resolve([]),
    [activeAwardId]
  );
  const tourneyEntries = useLiveQuery(
    () => teamId
      ? db.tourney_entries.where('team_id').equals(teamId).toArray()
      : Promise.resolve([]),
    [teamId]
  );

  // Live match record per season year — always reflects actual completed matches
  const liveRecordsByYear = useLiveQuery(async () => {
    if (!teamId) return {};
    const seasons = await db.seasons.where('team_id').equals(teamId).toArray();
    if (!seasons.length) return {};
    const seasonIds = seasons.map(s => s.id);
    const matches = await db.matches
      .where('season_id').anyOf(seasonIds)
      .filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
      .toArray();
    const seasonById = Object.fromEntries(seasons.map(s => [s.id, s]));
    const byYear = {};
    for (const m of matches) {
      const season = seasonById[m.season_id];
      if (!season?.year) continue;
      const yr = String(season.year);
      (byYear[yr] ??= []).push(m);
    }
    return Object.fromEntries(Object.entries(byYear).map(([yr, ms]) => [yr, countRecord(ms)]));
  }, [teamId]);

  // Every game per season year, so Finish always reflects what was actually played
  const matchesByYear = useLiveQuery(async () => {
    if (!teamId) return {};
    const seasons = await db.seasons.where('team_id').equals(teamId).toArray();
    if (!seasons.length) return {};
    const yearBySeason = Object.fromEntries(seasons.map(s => [s.id, String(s.year)]));
    const matches = await withPlayoffSetScores(await db.matches.where('season_id').anyOf(seasons.map(s => s.id)).toArray());
    const byYear = {};
    for (const m of matches) (byYear[yearBySeason[m.season_id]] ??= []).push(m);
    return byYear;
  }, [teamId]);

  // Older versions saved a copy of each playoff game into the season's rounds and
  // left the old copy behind when the round or opponent was renamed. Remove those
  // leftover copies; rounds typed by hand without a tracked game are untouched.
  useEffect(() => {
    if (!savedHistory || !matchesByYear) return;
    for (const h of savedHistory) {
      const pruned = prunedPlayoffRounds(h.playoff_rounds, matchesByYear[String(h.year)]);
      if (pruned) db.season_history.update(h.id, { playoff_rounds: pruned }).catch(() => {});
    }
  }, [savedHistory, matchesByYear]);

  // Saved seasons, plus ended ones nobody filled in the details for.
  const history = useMemo(
    () => savedHistory && [...savedHistory, ...endedSeasonRows(savedHistory, teamSeasons, liveRecordsByYear)],
    [savedHistory, teamSeasons, liveRecordsByYear]
  );

  const finishFor = (h) => resolveSeasonFinish(h?.state_finish, h?.playoff_rounds, matchesByYear?.[String(h?.year)]);

  // Live data for the active default season (only when viewing the default team)
  const isDefaultTeam = teamId != null && teamId === defaultTeamId;
  // Fold old one-award-per-place stat-leader awards into one award per stat + level.
  useEffect(() => { convertLeaderAwards(teamId).catch(err => console.warn('[History] leader award convert failed:', err)); }, [teamId]);
  const activeSeason = useLiveQuery(
    () => defaultSeasonId && isDefaultTeam
      ? db.seasons.get(defaultSeasonId)
      : Promise.resolve(null),
    [defaultSeasonId, isDefaultTeam]
  );
  const activeMatches = useLiveQuery(
    () => defaultSeasonId && isDefaultTeam
      ? db.matches.where('season_id').equals(defaultSeasonId).toArray().then(withPlayoffSetScores)
      : Promise.resolve([]),
    [defaultSeasonId, isDefaultTeam]
  );

  const genderTeams = useMemo(() => {
    const org = (orgs ?? []).find(o => o.id === orgId) ?? null;
    const eligible = getEligibleTeams(org, orgTeams);
    return {
      F: eligible.filter(t => t.gender === 'F'),
      M: eligible.filter(t => t.gender === 'M'),
    };
  }, [orgTeams, orgs, orgId]);

  // Auto-select the only org when there's just one
  useEffect(() => {
    if (orgs?.length === 1 && !orgId) setOrgId(orgs[0].id);
  }, [orgs, orgId]);

  useEffect(() => {
    if (!orgTeams?.length) return;
    const hasF = genderTeams.F.length > 0;
    const hasM = genderTeams.M.length > 0;
    if (hasF && !hasM && gender !== 'F') setGender('F');
    if (hasM && !hasF && gender !== 'M') setGender('M');
  }, [genderTeams, orgTeams?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!gender) { setTeamId(null); return; }
    const matching = genderTeams[gender] ?? [];
    if (matching.length === 0) { setTeamId(null); return; }
    // Multiple teams for this gender (e.g. several club age groups) — default
    // to the top level instead of forcing a manual pick: varsity for schools,
    // else the oldest club age group (18U), else just the first one.
    const top = matching.find(t => t.level === 'varsity') ?? matching.find(t => t.age_group === '18U') ?? matching[0];
    setTeamId(top.id);
  }, [gender, genderTeams]);


  // Auto-select first award type when the list loads or team changes
  useEffect(() => {
    if (!awardTypes) return;
    const sorted = [...awardTypes].sort((a, b) => compareAwardPrestige(a.name, b.name));
    if (sorted.length > 0 && (activeAwardId == null || !sorted.find(t => t.id === activeAwardId))) {
      setActiveAwardId(sorted[0].id);
    } else if (sorted.length === 0) {
      setActiveAwardId(null);
    }
  }, [awardTypes]); // eslint-disable-line react-hooks/exhaustive-deps

  // One-time auto-select: jump to the default team (or the only team) when page opens with nothing selected
  useEffect(() => {
    if (orgId) return;
    const resolve = async () => {
      let team = null;
      if (defaultTeamId) {
        team = await db.teams.get(defaultTeamId);
      } else {
        const all = await db.teams.toArray();
        if (all.length === 1) team = all[0];
      }
      if (!team) return;
      setOrgId(team.org_id);
      setGender(team.gender ?? null);
      setTeamId(team.id);
    };
    resolve();
  }, [defaultTeamId]); // eslint-disable-line react-hooks/exhaustive-deps -- run only on mount

  // The history entry (if any) whose year matches the active season — folded into the live card
  const liveHistoryEntry = useMemo(() => {
    if (!activeSeason?.year || !savedHistory) return null;
    return savedHistory.find(h => String(h.year) === String(activeSeason.year)) ?? null;
  }, [activeSeason, savedHistory]);

  const sortedHistory = useMemo(() => {
    // Only suppress the current year from sortedHistory while the season is still active.
    // Once ended, activeSeason is no longer shown as a live card, so the history entry can display.
    const activeYear = (activeSeason?.status !== 'ended' && activeSeason?.year != null)
      ? String(activeSeason.year)
      : null;
    const rosterByYear = new Map();
    for (const se of teamSeasons ?? []) {
      if (se.year == null || (!se.head_coach && !se.asst_coach)) continue;
      if (!rosterByYear.has(String(se.year))) rosterByYear.set(String(se.year), se);
    }
    return [...(history ?? [])]
      .filter(h => !activeYear || String(h.year) !== activeYear)
      .map(h => {
        const se = rosterByYear.get(String(h.year));
        if (!se || (h.head_coach && h.asst_coach && h.asst_tenure_year != null)) return h;
        // Typed-in History coach wins; blanks fall back to the roster coach.
        return {
          ...h,
          head_coach:  h.head_coach || se.head_coach || null,
          asst_coach:  h.asst_coach || se.asst_coach || null,
          tenure_year: h.tenure_year ?? (!h.head_coach && se.head_coach ? se.tenure_year ?? null : null),
          asst_tenure_year: h.asst_tenure_year ?? (!h.asst_coach && se.asst_coach ? se.asst_tenure_year ?? null : null),
        };
      })
      .sort((a, b) => String(b.year).localeCompare(String(a.year)));
  }, [history, activeSeason, teamSeasons]);

  const sortedCommits = useMemo(
    () => [...(commits ?? [])].sort((a, b) => b.grad_year - a.grad_year),
    [commits]
  );
  // Falls back to everyone if the chosen level no longer has any commits.
  const activeCommitDiv = sortedCommits.some(c => String(c.division) === commitDiv) ? commitDiv : null;
  const shownCommits = activeCommitDiv ? sortedCommits.filter(c => String(c.division) === activeCommitDiv) : sortedCommits;
  useEffect(() => { setCommitDiv(null); }, [teamId]);

  const sortedAwardTypes = useMemo(
    () => [...(awardTypes ?? [])].sort((a, b) => compareAwardPrestige(a.name, b.name)),
    [awardTypes]
  );
  // Every winner on this team — only for the Individual Awards summary line.
  const allTeamWinners = useLiveQuery(
    () => (teamId ? db.accolade_winners.where('team_id').equals(teamId).toArray() : Promise.resolve([])),
    [teamId]
  );

  const sortedAwardWinners = useMemo(
    () => [...(awardWinners ?? [])].sort((a, b) => String(b.year).localeCompare(String(a.year))
      || (leaderPlace(a.place) ?? 1000) - (leaderPlace(b.place) ?? 1000)),
    [awardWinners]
  );

  // All-time records boards, loaded in the background for the season cards'
  // "Records Set" box (same lists as the Records page, so numbers match).
  const [recordBoards, setRecordBoards] = useState(null);
  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    (async () => {
      try {
        const { computeLeaderboards, RECORD_STAT_DEFS } = await import('./RecordsPage');
        const tabs = Object.keys(RECORD_STAT_DEFS);
        const results = await Promise.all(tabs.map(t => computeLeaderboards(t, teamId)));
        if (!cancelled) setRecordBoards({ boards: Object.fromEntries(tabs.map((t, i) => [t, results[i]])), defs: RECORD_STAT_DEFS });
      } catch (err) {
        console.warn('[History] records load failed:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [teamId]);

  async function doDeleteEntry(id) {
    try { await deleteRow('season_history', id); } catch { /* best-effort delete */ }
    setConfirmDeleteEntry(null);
  }

  async function doDeleteCommit(id) {
    try { await deleteRow('player_commits', id); } catch { /* best-effort delete */ }
    setConfirmDeleteCommit(null);
  }

  async function doDeleteAwardType(id) {
    try {
      await deleteRow('accolade_types', id); // and its winners
    } catch {
      // best-effort delete
    }
    setConfirmDeleteAwardType(null);
  }

  async function doDeleteWinner(id) {
    try { await deleteRow('accolade_winners', id); } catch { /* best-effort delete */ }
    setConfirmDeleteWinner(null);
  }

  const multiTeam = gender ? (genderTeams[gender]?.length ?? 0) > 1 : false;
  const orgName   = orgs?.find(o => o.id === orgId)?.name ?? '';
  const orgLogo   = orgs?.find(o => o.id === orgId)?.logo_data_url ?? null;

  const selectCls = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-primary';

  const GenderPill = ({ value, label }) => {
    const available = (genderTeams[value]?.length ?? 0) > 0;
    return (
      <button
        disabled={!available}
        onClick={() => { if (value === gender) return; setGender(value); setTeamId(null); }}
        className={`flex-1 py-2 rounded-lg text-sm font-bold transition-colors ${
          gender === value ? 'bg-primary text-white'
            : available ? 'text-slate-400 hover:text-slate-200'
            : 'text-slate-700 cursor-not-allowed'
        }`}
      >
        {label}
      </button>
    );
  };

  // A brand-new current season starts with last season's coaches and
  // classification, the coach's year bumped by one. Anything already entered
  // for this season on the roster tab takes priority.
  const liveCarryOver = useMemo(() => {
    if (liveHistoryEntry || activeSeason?.year == null) return {};
    const thisYear = String(activeSeason.year);
    const prev = sortedHistory.find(h => String(h.year).localeCompare(thisYear) < 0) ?? null;
    const prevTenure = prev?.tenure_year != null ? Number(prev.tenure_year) : null;
    const tenure = activeSeason.tenure_year ?? (prevTenure != null ? prevTenure + 1 : null);
    const prevAsstTenure = prev?.asst_tenure_year != null ? Number(prev.asst_tenure_year) : null;
    const asstTenure = activeSeason.asst_tenure_year ?? (prevAsstTenure != null ? prevAsstTenure + 1 : null);
    return {
      head_coach:     activeSeason.head_coach || prev?.head_coach || '',
      asst_coach:     activeSeason.asst_coach || prev?.asst_coach || '',
      classification: prev?.classification ?? '',
      tenure_year:    tenure != null ? String(tenure) : '',
      asst_tenure_year: asstTenure != null ? String(asstTenure) : '',
    };
  }, [liveHistoryEntry, activeSeason, sortedHistory]);

  // Initial data for the live card's edit modal
  const liveEditInitial = liveHistoryEntry ? {
    year:           String(liveHistoryEntry.year ?? activeSeason?.year ?? ''),
    title:          toTitleArr(liveHistoryEntry.title),
    classification: liveHistoryEntry.classification ?? '',
    class_rank:     liveHistoryEntry.class_rank     ?? '',
    state_rank:     liveHistoryEntry.state_rank     != null ? String(liveHistoryEntry.state_rank)    : '',
    national_rank:  liveHistoryEntry.national_rank  != null ? String(liveHistoryEntry.national_rank) : '',
    head_coach:     liveHistoryEntry.head_coach     || activeSeason?.head_coach || '',
    tenure_year:    liveHistoryEntry.tenure_year    != null ? String(liveHistoryEntry.tenure_year)
                  : (!liveHistoryEntry.head_coach && activeSeason?.tenure_year != null ? String(activeSeason.tenure_year) : ''),
    asst_coach:     liveHistoryEntry.asst_coach     || activeSeason?.asst_coach || '',
    asst_tenure_year: liveHistoryEntry.asst_tenure_year != null ? String(liveHistoryEntry.asst_tenure_year)
                  : (!liveHistoryEntry.asst_coach && activeSeason?.asst_tenure_year != null ? String(activeSeason.asst_tenure_year) : ''),
    games:          '',
    wins:           '',
    losses:         '',
    playoff_seed:   liveHistoryEntry.playoff_seed   ?? '',
    state_finish:   liveHistoryEntry.state_finish   ?? '',
    playoff_result: liveHistoryEntry.playoff_result ?? '',
    playoff_rounds: liveHistoryEntry.playoff_rounds ?? [],
  } : {
    ...EMPTY_FORM,
    year:         activeSeason?.year != null ? String(activeSeason.year) : '',
    ...liveCarryOver,
  };

  const showLiveCard = isDefaultTeam && activeSeason != null && activeSeason.status !== 'ended';
  const hasActiveSeason = isDefaultTeam && activeSeason != null;
  const activeSeasonYear = hasActiveSeason ? String(activeSeason.year) : null;

  const { wins: liveCardWins, losses: liveCardLosses, ties: liveCardTies } = useMemo(() => countRecord(
    hasActiveSeason
      ? (activeMatches ?? []).filter(m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
      : []
  ), [activeMatches, hasActiveSeason]);
  const liveCardGames = liveCardWins + liveCardLosses + liveCardTies;

  const maxWins = useMemo(() => {
    const vals = (history ?? []).map(h => {
      const live = liveRecordsByYear?.[String(h.year)]?.wins;
      return live ?? h.wins;
    }).filter(w => w != null && w > 0);
    if (hasActiveSeason && liveCardWins > 0) vals.push(liveCardWins);
    return vals.length ? Math.max(...vals) : 0;
  }, [history, liveCardWins, hasActiveSeason, liveRecordsByYear]);

  const maxGames = useMemo(() => {
    const vals = (history ?? []).map(h => {
      const live = liveRecordsByYear?.[String(h.year)];
      if (live) return live.wins + live.losses + live.ties;
      if (h.wins != null && h.losses != null) return h.wins + h.losses;
      return h.games ?? null;
    }).filter(g => g != null && g > 0);
    if (hasActiveSeason && liveCardGames > 0) vals.push(liveCardGames);
    return vals.length ? Math.max(...vals) : 0;
  }, [history, liveCardGames, hasActiveSeason, liveRecordsByYear]);

  const recordPills = useMemo(() => {
    const playoffInfo = (rounds, matches) => {
      const played = seasonPlayoffRounds(rounds, matches);
      return { playoffWins: played.filter(r => r.result === 'W').length, furthestRound: furthestPlayoffRank(played) };
    };
    const rows = sortedHistory.map(h => {
      const live = liveRecordsByYear?.[String(h.year)];
      return {
        key: h.id,
        year: h.year,
        wins: live?.wins ?? h.wins ?? null,
        losses: live?.losses ?? h.losses ?? null,
        ties: live?.ties ?? 0,
        ...playoffInfo(h.playoff_rounds, matchesByYear?.[String(h.year)]),
      };
    });
    if (showLiveCard) rows.push({
      key: 'live',
      year: activeSeason?.year,
      wins: liveCardWins,
      losses: liveCardLosses,
      ties: liveCardTies,
      ...playoffInfo(liveHistoryEntry?.playoff_rounds, activeMatches),
    });
    return seasonRecordPills(rows);
  }, [sortedHistory, liveRecordsByYear, matchesByYear, showLiveCard, liveCardWins, liveCardLosses, liveCardTies, liveHistoryEntry, activeMatches, activeSeason?.year]);

  const bestStateRank = useMemo(() => {
    const vals = (history ?? []).map(h => h.state_rank).filter(r => r != null && r > 0);
    if (hasActiveSeason && liveHistoryEntry?.state_rank != null) vals.push(liveHistoryEntry.state_rank);
    return vals.length ? Math.min(...vals) : null;
  }, [history, liveHistoryEntry, hasActiveSeason]);

  const bestNationalRank = useMemo(() => {
    const vals = (history ?? []).map(h => h.national_rank).filter(r => r != null && r > 0);
    if (hasActiveSeason && liveHistoryEntry?.national_rank != null) vals.push(liveHistoryEntry.national_rank);
    return vals.length ? Math.min(...vals) : null;
  }, [history, liveHistoryEntry, hasActiveSeason]);

  const bestWinsAdded = useMemo(() => {
    const entries = [...(history ?? [])]
      .filter(h => h.year != null)
      .map(h => {
        const w = liveRecordsByYear?.[String(h.year)]?.wins ?? h.wins;
        return w != null ? { year: h.year, wins: w } : null;
      })
      .filter(Boolean)
      .sort((a, b) => String(a.year).localeCompare(String(b.year)));
    if (hasActiveSeason && activeSeason?.year != null && liveCardWins > 0) {
      entries.push({ year: activeSeason.year, wins: liveCardWins, _live: true });
      entries.sort((a, b) => String(a.year).localeCompare(String(b.year)));
    }
    let maxDelta = 0, bestYear = null, bestIsLive = false;
    for (let i = 1; i < entries.length; i++) {
      const delta = entries[i].wins - entries[i - 1].wins;
      if (delta > maxDelta) {
        maxDelta = delta;
        bestYear = entries[i].year;
        bestIsLive = !!entries[i]._live;
      }
    }
    return maxDelta > 0 ? { year: bestYear, delta: maxDelta, isLive: bestIsLive } : null;
  }, [history, liveCardWins, hasActiveSeason, activeSeason, liveRecordsByYear]);

  const programRecord = useMemo(() => {
    let wins = 0;
    let losses = 0;
    let ties = 0;
    for (const h of sortedHistory) {
      if (activeSeasonYear && String(h.year) === activeSeasonYear) continue;
      const live = liveRecordsByYear?.[String(h.year)];
      wins   += live?.wins   ?? h.wins   ?? 0;
      losses += live?.losses ?? h.losses ?? 0;
      ties   += live?.ties ?? 0;
    }
    if (hasActiveSeason) {
      const completed = (activeMatches ?? []).filter(
        m => m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition'
      );
      const rec = countRecord(completed);
      wins   += rec.wins;
      losses += rec.losses;
      ties   += rec.ties;
    }
    return { wins, losses, ties, total: wins + losses + ties, winPct: fmtWinPct(wins, losses, ties) };
  }, [sortedHistory, activeMatches, hasActiveSeason, activeSeasonYear, liveRecordsByYear]);

  const [displayProgramRecord, setDisplayProgramRecord] = useState({ wins: 0, losses: 0 });

  useEffect(() => {
    const { wins, losses, total } = programRecord;
    if (total === 0) { setDisplayProgramRecord({ wins: 0, losses: 0 }); return; }
    let step = 0;
    const steps = 30;
    let cancelled = false;
    function tick() {
      if (cancelled) return;
      step++;
      const t = step / steps;
      setDisplayProgramRecord({ wins: Math.round(wins * t), losses: Math.round(losses * t) });
      if (step >= steps) { setDisplayProgramRecord({ wins, losses }); return; }
      const delay = t >= 0.95 ? 260 : t >= 0.75 ? 110 : 36;
      setTimeout(tick, delay);
    }
    setTimeout(tick, 18);
    return () => { cancelled = true; };
  }, [programRecord.wins, programRecord.losses]); // eslint-disable-line react-hooks/exhaustive-deps

  const coachCtx = { hasActiveSeason, activeSeasonYear, activeMatches, liveHistoryEntry, activeSeason };
  const coachRecords     = useMemo(() => computeCoachRecords(sortedHistory, 'head_coach', coachCtx), [sortedHistory, activeMatches, hasActiveSeason, activeSeasonYear, liveHistoryEntry, activeSeason]); // eslint-disable-line react-hooks/exhaustive-deps
  const asstCoachRecords = useMemo(() => computeCoachRecords(sortedHistory, 'asst_coach', coachCtx), [sortedHistory, activeMatches, hasActiveSeason, activeSeasonYear, liveHistoryEntry, activeSeason]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Season search (item 11) ───────────────────────────────────────────────
  const [seasonSearch, setSeasonSearch] = useState('');
  const filteredHistory = useMemo(() => {
    const q = seasonSearch.trim().toLowerCase();
    if (!q) return sortedHistory;
    return sortedHistory.filter(h => String(h.year).toLowerCase().includes(q) || (h.head_coach ?? '').toLowerCase().includes(q));
  }, [sortedHistory, seasonSearch]);

  // ── Sparkline data (item 10) ──────────────────────────────────────────────
  const sparklineData = useMemo(() => {
    const rows = [...sortedHistory].reverse().map(h => {
      const live = liveRecordsByYear?.[String(h.year)];
      const wins = live?.wins ?? h.wins ?? 0;
      return { year: String(h.year), wins };
    });
    if (hasActiveSeason && activeSeason?.year != null && liveCardWins >= 0) {
      const idx = rows.findIndex(r => r.year === String(activeSeason.year));
      const entry = { year: String(activeSeason.year), wins: liveCardWins, isLive: true };
      if (idx !== -1) rows[idx] = entry;
      else rows.push(entry);
    }
    return rows;
  }, [sortedHistory, liveRecordsByYear, hasActiveSeason, activeSeason, liveCardWins]);

  const currentTeam = useMemo(
    () => (orgTeams ?? []).find(t => t.id === teamId) ?? null,
    [orgTeams, teamId]
  );

  const currentOrg = useMemo(
    () => (orgs ?? []).find(o => o.id === orgId) ?? null,
    [orgs, orgId]
  );
  const orgColors = Array.isArray(currentOrg?.colors) ? currentOrg.colors : [];

  const titledSeasons = useMemo(() => {
    const orgType = currentOrg?.type;
    const isCollege = orgType === 'college';
    const isHS      = orgType === 'high_school' || orgType === 'school';
    const stateName = currentOrg?.state ?? currentTeam?.state ?? currentOrg?.state_division ?? '';
    const divLabel  = currentOrg?.division ?? currentOrg?.state_division ?? '';

    const items = [];
    // Every season with a History entry or games, so titles won in tracked
    // playoff games show even before the season's details are filled in.
    const typedByYear = Object.fromEntries((history ?? []).map(h => [String(h.year), h.title]));
    for (const year of new Set([...Object.keys(typedByYear), ...Object.keys(matchesByYear ?? {})])) {
      for (const t of seasonTitles(typedByYear[year], matchesByYear?.[year])) {
        items.push({ year, title: t, priority: titlePriority(t) });
      }
    }
    for (const t of (tourneyEntries ?? [])) {
      const isState = t.name?.toLowerCase().includes('state');
      if (isState) {
        const placingLabel = ordinal(t.placing);
        let label;
        if (isCollege && divLabel) {
          label = `${placingLabel} in ${divLabel}`;
        } else if (isHS && stateName) {
          label = `${placingLabel} State ${stateName}`;
        } else {
          label = `${placingLabel} — ${t.name}`;
        }
        items.push({ year: String(t.year), title: label, priority: 5 });
      } else if (t.placing === 1) {
        items.push({ year: String(t.year), title: `${t.name} Champions`, priority: 0 });
      }
    }
    // Oldest year first; within a year: tourney/other → conference → regional → sectional → super sectional → state
    return items.sort((a, b) => a.year.localeCompare(b.year) || a.priority - b.priority);
  }, [history, matchesByYear, tourneyEntries, currentOrg, currentTeam]);
  const teamPrimaryColor   = orgColors[0] ?? currentTeam?.team_jersey_color?.[0] ?? null;
  const teamSecondaryColor = orgColors[1] ?? currentTeam?.team_jersey_color?.[1] ?? null;

  // ── CSV backup export ─────────────────────────────────────────────────────
  // Same season rows as the PDF (live season first, live W-L when available),
  // plus coaches, commits, every award's winners, and tournaments.
  const exportLabel = exportTeamLabel(currentTeam, gender);
  const exportNote  = exportHint(gender, genderTeams, 'history');

  async function exportHistoryCSV() {
    const { exportSectionedCSV } = await import('../stats/export');
    if (!teamId || exportingCsv) return;
    setExportingCsv(true);
    try {
      const seasons = showLiveCard
        ? [{ ...(liveHistoryEntry ?? {}), year: activeSeason.year, wins: liveCardWins, losses: liveCardLosses, ties: liveCardTies,
             head_coach: liveHistoryEntry?.head_coach ?? activeSeason?.head_coach ?? '',
             asst_coach: liveHistoryEntry?.asst_coach ?? activeSeason?.asst_coach ?? '' }, ...sortedHistory]
        : sortedHistory;
      const seasonRows = seasons.map(h => {
        const yr   = String(h.year);
        const live = liveRecordsByYear?.[yr];
        const rounds = seasonPlayoffRounds(h.playoff_rounds, matchesByYear?.[yr])
          .filter(r => r.round || r.opponent)
          .map(r => `${r.round || 'Playoff'}: ${r.result ?? ''} vs ${r.opponent ?? '?'}${r.score ? ` (${r.score})` : ''}`)
          .join('; ');
        return [
          yr, live?.wins ?? h.wins ?? '', live?.losses ?? h.losses ?? '', live?.ties ?? h.ties ?? 0,
          h.head_coach ?? '', h.asst_coach ?? '',
          seasonTitles(h.title, matchesByYear?.[yr]).join(', '),
          finishFor(h) ?? '', h.playoff_seed ?? '', h.state_rank ?? '', h.national_rank ?? '', h.class_rank ?? '',
          h.classification ?? '', rounds,
        ];
      });
      const coachRow = c => [c.name, c.wins, c.losses, c.ties, c.winPct ?? '', c.yearLabel ?? ''];

      const types = sortedAwardTypes;
      const winners = types.length
        ? await db.accolade_winners.where('type_id').anyOf(types.map(t => t.id)).toArray()
        : [];
      const typeName = Object.fromEntries(types.map(t => [t.id, t.name]));
      const typeOrder = Object.fromEntries(types.map((t, i) => [t.id, i]));
      const awardRows = winners
        .sort((a, b) => (typeOrder[a.type_id] - typeOrder[b.type_id]) || String(b.year).localeCompare(String(a.year)))
        .map(w => [winnerAwardName(typeName[w.type_id] ?? '', w.place), w.player_name ?? '', w.year ?? '', w.school_year ?? '', w.times_won ?? '']);

      exportSectionedCSV([
        { title: 'SEASONS', columns: ['Year', 'Wins', 'Losses', 'Ties', 'Head Coach', 'Asst Coach', 'Titles', 'Playoff Finish', 'Playoff Seed', 'State Rank', 'National Rank', 'Class Rank', 'Classification', 'Playoff Games'], rows: seasonRows },
        { title: 'HEAD COACH RECORDS', columns: ['Coach', 'Wins', 'Losses', 'Ties', 'Win%', 'Years'], rows: coachRecords.map(coachRow) },
        { title: 'ASSISTANT COACH RECORDS', columns: ['Coach', 'Wins', 'Losses', 'Ties', 'Win%', 'Years'], rows: asstCoachRecords.map(coachRow) },
        { title: 'COLLEGE COMMITS', columns: ['Player', 'Grad Year', 'College', 'Division'], rows: sortedCommits.map(c => [c.player_name ?? '', c.grad_year ?? '', c.college ?? '', c.division ?? '']) },
        { title: 'INDIVIDUAL AWARDS', columns: ['Award', 'Player', 'Year', 'Grade', 'Times Won'], rows: awardRows },
        { title: 'TOURNAMENTS', columns: ['Year', 'Tournament', 'Seed', 'Place'], rows: [...(tourneyEntries ?? [])].sort((a, b) => b.year - a.year).map(t => [t.year ?? '', t.name ?? '', t.seed ?? '', t.placing ?? '']) },
      ], exportFilename('History', orgName, currentTeam?.name));
    } catch (err) {
      console.error('History export failed', err);
      alert('Export failed. Please try again.');
    } finally {
      setExportingCsv(false);
    }
  }

  // ── PDF export (item 14) ──────────────────────────────────────────────────
  // PDF libraries load only when the button is tapped.
  async function exportHistoryPDF() {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
    const name = orgName || 'Program';
    const genderLabel = currentTeam?.gender === 'F' ? 'Girls' : currentTeam?.gender === 'M' ? 'Boys' : '';

    doc.setTextColor(249, 115, 22);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('VANTAGE', doc.internal.pageSize.getWidth() - 14, 13, { align: 'right' });
    doc.setTextColor(0);

    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text(`${name} ${genderLabel} Volleyball — Program History`.trim(), 14, 18);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(120);
    const span = sparklineData.length >= 2
      ? `${sparklineData[0].year} – ${sparklineData[sparklineData.length - 1].year}`
      : sparklineData[0]?.year ?? '';
    const seasonCount = (sortedHistory.length + (showLiveCard ? 1 : 0));
    if (programRecord.total > 0) {
      doc.text(`${fmtRecord(programRecord.wins, programRecord.losses, programRecord.ties)} all-time (${programRecord.winPct}) · ${seasonCount} seasons${span ? ` · ${span}` : ''}`, 14, 26);
    }
    doc.setTextColor(0);

    // Season log table
    const seasonRows = (showLiveCard ? [{ year: activeSeason.year, wins: liveCardWins, losses: liveCardLosses, ties: liveCardTies, head_coach: liveHistoryEntry?.head_coach ?? activeSeason?.head_coach ?? '', title: liveHistoryEntry?.title ?? null, state_rank: liveHistoryEntry?.state_rank ?? null, playoff_rounds: liveHistoryEntry?.playoff_rounds ?? [], state_finish: liveHistoryEntry?.state_finish ?? '' }, ...sortedHistory] : sortedHistory)
      .map(h => {
        const live = liveRecordsByYear?.[String(h.year)];
        const w = live?.wins ?? h.wins ?? '';
        const l = live?.losses ?? h.losses ?? '';
        const titles = seasonTitles(h.title, matchesByYear?.[String(h.year)]).join(', ');
        const finish = finishFor(h);
        return [String(h.year), w !== '' && l !== '' ? fmtRecord(w, l, live?.ties ?? h.ties) : '—', h.head_coach ?? '', titles, finish, h.state_rank != null ? `#${h.state_rank}` : ''];
      });

    autoTable(doc, {
      startY: 32,
      head: [['Year', 'Record', 'Head Coach', 'Titles', 'Playoff Finish', 'State Rank']],
      body: seasonRows,
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [249, 115, 22], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 245, 245] },
      columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 16 }, 5: { cellWidth: 18 } },
    });

    // Coach records
    if (coachRecords.length > 0) {
      const y = doc.lastAutoTable.finalY + 8;
      doc.setFontSize(11); doc.setFont('helvetica', 'bold');
      doc.text('Head Coach Records', 14, y);
      autoTable(doc, {
        startY: y + 4,
        head: [['Coach', 'Record', 'Win%', 'Years']],
        body: coachRecords.map(c => [c.name, fmtRecord(c.wins, c.losses, c.ties), c.winPct ?? '—', c.yearLabel ?? '']),
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [249, 115, 22], textColor: 255, fontStyle: 'bold' },
      });
    }

    const pageCount = doc.internal.getNumberOfPages();
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setDrawColor(200);
      doc.setLineWidth(0.2);
      doc.line(14, h - 12, w - 14, h - 12);
      doc.setTextColor(150);
      doc.setFontSize(7);
      doc.setFont('helvetica', 'normal');
      doc.text('Vantage · vantagevb.net', 14, h - 7);
      doc.text(`Page ${i} of ${pageCount}`, w - 14, h - 7, { align: 'right' });
    }

    doc.save(`${name.replace(/\s+/g, '_')}_History.pdf`);
  }

  return (
    <div className="pb-24">
      <header className="sticky top-0 z-20 bg-bg border-b border-slate-800 px-4 pb-3 pt-safe flex flex-col items-center gap-0.5">
        <div className="relative mx-auto" style={{ width: 'min(52vw, 260px)' }}>
          <img
            src="/logo.png"
            alt="VANTAGE"
            className="h-auto w-full block"
          />
          <span className="absolute text-slate-400 select-none" style={{ top: '6%', right: '-1%', fontSize: 'min(2.2vw, 11px)' }}>™</span>
        </div>
        <div className="relative w-full flex items-center justify-center">
          <span className="text-lg font-bold text-white tracking-wide">
            {orgName ? `History — ${orgName}` : 'History'}
          </span>
          <div className="absolute right-0 top-1/2 -translate-y-1/2">
            {teamId && (
              <button
                data-tip="history-add-season"
                onClick={() => setShowAdd(true)}
                className="px-3 py-1 rounded-lg bg-primary text-white text-sm font-bold brand-btn-glow"
              >
                + Season
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="p-4 space-y-4">
        {orgs && orgs.length > 1 && (
          <select value={orgId ?? ''} onChange={e => { setOrgId(Number(e.target.value)); setGender(null); setTeamId(null); }} className={selectCls}>
            <option value="">Select a school…</option>
            {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        )}

        {!orgId ? (
          <EmptyState icon="📖" title="Select a school" description="Choose a school to view program history" />
        ) : (
          <>
            <div className="flex bg-slate-800 rounded-xl p-1 gap-1">
              <GenderPill value="F" label="Girls" />
              <GenderPill value="M" label="Boys" />
            </div>

            {multiTeam && (
              <select
                value={teamId ?? ''}
                onChange={e => setTeamId(Number(e.target.value))}
                className={selectCls}
              >
                <option value="">Select a team…</option>
                {(genderTeams[gender] ?? []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}

            {!teamId ? (
              <EmptyState icon="📋" title={gender ? 'Select a team' : 'Select Girls or Boys'} description="" />
            ) : (
              <>
                {/* Championship Banners */}
                <ChampionshipBannersSection
                  titledSeasons={titledSeasons}
                  orgName={orgName}
                  logoUrl={orgLogo}
                  primaryColorId={teamPrimaryColor}
                  secondaryColorId={teamSecondaryColor}
                  bannerClassName="w-[104px]"
                />

                {/* College Commits */}
                <HistorySection
                  icon="🎓"
                  title="College Commits"
                  summary={sortedCommits.length ? null : commitsSummary(sortedCommits)}
                  stats={
                    <CommitCountBoxes
                      commits={sortedCommits}
                      selected={activeCommitDiv}
                      onSelect={(d) => {
                        setCommitDiv(d);
                        setCommitsOpen(true);
                        localStorage.setItem(STORAGE_KEYS.HISTORY_COMMITS_OPEN, 'true');
                      }}
                    />
                  }
                  open={commitsOpen}
                  onToggle={() => setCommitsOpen(o => { const next = !o; localStorage.setItem(STORAGE_KEYS.HISTORY_COMMITS_OPEN, String(next)); return next; })}
                  addLabel="+ Commit"
                  onAdd={() => setShowAddCommit(true)}
                >
                  {commits !== undefined && (
                    sortedCommits.length === 0 ? (
                      <button
                        onClick={() => setShowAddCommit(true)}
                        className="w-full py-4 rounded-xl border border-dashed border-slate-700 text-sm text-slate-500 hover:text-slate-300 hover:border-slate-500 transition-colors"
                      >
                        + Add First Commit
                      </button>
                    ) : (
                      <div className="space-y-2">
                        {shownCommits.map(c => (
                          <CommitCard
                            key={c.id}
                            entry={c}
                            onEdit={setEditCommit}
                            onDelete={setConfirmDeleteCommit}
                            onOpenPlayer={commitPlayerIds[c.player_name?.trim().toLowerCase()]
                              ? () => navigate(`/teams/${teamId}/players/${commitPlayerIds[c.player_name.trim().toLowerCase()]}`)
                              : null}
                          />
                        ))}
                      </div>
                    )
                  )}
                </HistorySection>

                {/* Individual Awards */}
                <HistorySection
                  icon="🏅"
                  title="Individual Awards"
                  summary={awardsSummary(sortedAwardTypes, allTeamWinners)}
                  open={awardsOpen}
                  onToggle={() => setAwardsOpen(o => { const next = !o; localStorage.setItem(STORAGE_KEYS.HISTORY_AWARDS_OPEN, String(next)); return next; })}
                  addLabel="+ Award"
                  onAdd={() => setShowAddAward(true)}
                  add2Label="+ Winner"
                  onAdd2={() => setShowAddWinnerPick(true)}
                >

                  {awardTypes !== undefined && (
                    sortedAwardTypes.length === 0 ? (
                      <p className="text-xs text-slate-500 italic">No awards created yet.</p>
                    ) : (
                      <>
                        {/* Award type pill row — overflow scroll so edit/delete don't clip */}
                        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                          {sortedAwardTypes.map(type => {
                            const isActive = activeAwardId === type.id;
                            return (
                              <div key={type.id} className="flex items-center shrink-0">
                                <button
                                  onClick={() => setActiveAwardId(type.id)}
                                  className={`px-3 py-1.5 text-xs font-bold transition-colors ${
                                    isActive
                                      ? 'bg-primary text-white rounded-l-full'
                                      : 'bg-slate-700 text-slate-400 hover:text-slate-200 rounded-full'
                                  }`}
                                >
                                  {type.name}
                                </button>
                                {isActive && (
                                  <>
                                    <button onClick={() => setEditAward(type)} className="px-2 py-1.5 bg-primary/80 text-white text-xs font-bold hover:bg-primary transition-colors" title="Rename">✎</button>
                                    <button onClick={() => setConfirmDeleteAwardType(type)} className="px-2 py-1.5 bg-red-700/80 text-white text-xs font-bold rounded-r-full hover:bg-red-600 transition-colors" title="Delete award">×</button>
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* Suggest a standard name for a custom-typed award */}
                        {(() => {
                          const t = sortedAwardTypes.find(x => x.id === activeAwardId);
                          if (!t || t.suggest_dismissed || isPresetAward(t.name)) return null;
                          const sugg = suggestAwardPresets(t.name, { limit: 3, exclude: sortedAwardTypes.filter(x => x.id !== t.id).map(x => x.name) });
                          if (sugg.length === 0) return null;
                          return (
                            <div className="mt-2 rounded-lg border border-primary/40 bg-primary/10 p-2.5">
                              <p className="text-xs text-slate-200 mb-1.5">Did you mean one of these? Tap to rename "{t.name}" — winners stay attached.</p>
                              <div className="flex flex-wrap gap-1.5">
                                {sugg.map(a => (
                                  <button key={a} type="button" onClick={() => db.accolade_types.update(t.id, { name: a })}
                                    className="px-2.5 py-1 rounded-full text-xs font-semibold bg-primary text-white">{a}</button>
                                ))}
                                <button type="button" onClick={() => db.accolade_types.update(t.id, { suggest_dismissed: true })}
                                  className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-700 text-slate-300">Keep mine</button>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Winner list for active award */}
                        {activeAwardId != null && (
                          <div className="mt-2 space-y-2">
                            {awardWinners === undefined ? null : sortedAwardWinners.length === 0 ? (
                              <p className="text-xs text-slate-500 italic">No winners recorded yet.</p>
                            ) : (() => {
                              const groups = [];
                              for (const w of sortedAwardWinners) {
                                const last = groups[groups.length - 1];
                                if (!last || last.year !== w.year) groups.push({ year: w.year, winners: [w] });
                                else last.winners.push(w);
                              }
                              return groups.map((g, gi) => (
                                <div key={g.year ?? gi}>
                                  {gi > 0 && <div className="border-t border-slate-700/60 my-1" />}
                                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1">{g.year}</p>
                                  <div className="space-y-2">
                                    {g.winners.map(w => (
                                      <WinnerCard key={w.id} entry={w} onEdit={setEditWinner} onDelete={setConfirmDeleteWinner} />
                                    ))}
                                  </div>
                                </div>
                              ));
                            })()}
                          </div>
                        )}
                      </>
                    )
                  )}
                </HistorySection>

                {/* Program History */}
                <HistorySection
                  icon="📜"
                  title="Program History"
                  summary={programSummary(sortedHistory.length + (showLiveCard ? 1 : 0), programRecord)}
                  open={programHistoryOpen}
                  onToggle={() => setProgramHistoryOpen(o => { const next = !o; localStorage.setItem(STORAGE_KEYS.HISTORY_PROGRAM_OPEN, String(next)); return next; })}
                  addLabel="+ Season"
                  onAdd={() => setShowAdd(true)}
                >
                    {/* Program Overall Record + sparkline */}
                    {programRecord.total > 0 && (
                      <div className="bg-surface rounded-xl px-4 py-3">
                        <div className="flex items-center justify-between mb-3">
                          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Program Overall Record</p>
                          <button
                            onClick={exportHistoryPDF}
                            className="text-[10px] font-bold text-primary border border-primary/30 px-2 py-0.5 rounded-full hover:bg-primary/10 transition-colors"
                          >
                            Export PDF
                          </button>
                        </div>
                        <div className="grid grid-cols-3 divide-x divide-slate-700/60">
                          <div className="text-center pr-3">
                            <div className="text-4xl font-black text-emerald-400 tabular-nums leading-none">{displayProgramRecord.wins}</div>
                            <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 mt-1">Wins</div>
                          </div>
                          <div className="text-center px-3">
                            <div className="text-4xl font-black text-red-400 tabular-nums leading-none">{displayProgramRecord.losses}</div>
                            <div className="text-[10px] font-bold uppercase tracking-widest text-red-800 mt-1">Losses</div>
                          </div>
                          <div className="text-center pl-3">
                            <div className="text-4xl font-black text-primary tabular-nums leading-none">{programRecord.winPct ?? '—'}</div>
                            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mt-1">Win%</div>
                          </div>
                        </div>
                        {programRecord.ties > 0 && (
                          <p className="text-xs font-black uppercase tracking-widest text-slate-300 text-center mt-2">
                            {programRecord.ties} {programRecord.ties === 1 ? 'Tie' : 'Ties'}
                          </p>
                        )}
                        {/* Across X seasons span (item 13) */}
                        {sparklineData.length >= 2 && (
                          <p className="text-[10px] text-slate-600 text-center mt-2">
                            Across {sparklineData.length} seasons ({sparklineData[0].year}–{sparklineData[sparklineData.length - 1].year})
                          </p>
                        )}
                        {/* Win trend sparkline (item 10) */}
                        {sparklineData.length >= 2 && (
                          <div className="mt-4">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-600 mb-2">Wins Per Season <span className="text-primary">(Avg {(sparklineData.reduce((sum, r) => sum + (r.wins ?? 0), 0) / sparklineData.length).toFixed(1)})</span></p>
                            <ResponsiveContainer width="100%" height={72}>
                              <BarChart data={sparklineData} barCategoryGap="20%">
                                <XAxis dataKey="year" tick={{ fontSize: 8, fill: '#64748b' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                                <Tooltip
                                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                                  contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 11 }}
                                  itemStyle={{ color: '#fff' }}
                                  formatter={(v) => [v, 'Wins']}
                                />
                                <Bar dataKey="wins" radius={[3, 3, 0, 0]}>
                                  {sparklineData.map((entry, i) => (
                                    <Cell key={i} fill={entry.isLive ? '#e8530b' : '#6f3a28'} />
                                  ))}
                                </Bar>
                                {/* Dotted average-wins line (includes the current season), drawn behind the bars */}
                                <YAxis hide domain={[0, 'dataMax']} />
                                {(() => {
                                  const avg = sparklineData.reduce((sum, r) => sum + (r.wins ?? 0), 0) / sparklineData.length;
                                  return (
                                    <ReferenceLine
                                      y={avg}
                                      stroke="#e8530b"
                                      strokeDasharray="3 3"
                                      strokeWidth={1}
                                      ifOverflow="extendDomain"
                                      zIndex={250} // behind the bars (bars sit at 300)
                                    />
                                  );
                                })()}
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        )}
                        {/* Win milestones: how many seasons reached 15+/20+/25+/30+/35+ wins */}
                        {(() => {
                          const tiles = [15, 20, 25, 30, 35]
                            .map(t => [t, sparklineData.filter(r => (r.wins ?? 0) >= t).length])
                            .filter(([, n]) => n > 0);
                          if (!tiles.length) return null;
                          return (
                            <div className="mt-4">
                              <p className="text-[10px] font-black uppercase tracking-widest text-slate-600 mb-2">Win Milestones</p>
                              <div className="grid grid-cols-5 gap-2">
                                {tiles.map(([t, n]) => (
                                  <div key={t} className="bg-slate-800/60 rounded-lg py-2 text-center">
                                    <div className="text-xl font-black text-white tabular-nums leading-none">{n}</div>
                                    <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mt-1">{t}+ Wins</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Head Coach + Asst Coach Records */}
                    {(coachRecords.length > 0 || asstCoachRecords.length > 0) && (
                      <div className="bg-surface rounded-xl px-4 py-3 space-y-3">
                        {coachRecords.length > 0 && (
                          <div>
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Head Coach Records</p>
                            <div className="space-y-2">
                              {coachRecords.map(({ name, wins, losses, ties, winPct, yearLabel }) => (
                                <div key={name} className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-semibold text-slate-200 truncate">
                                    {name}
                                    {yearLabel && <span className="text-xs font-normal text-slate-500 ml-1.5">({yearLabel})</span>}
                                  </span>
                                  <div className="flex items-center gap-3 shrink-0">
                                    <span className="text-sm font-black tabular-nums">
                                      <span className="text-emerald-400">{wins}</span>
                                      <span className="text-slate-600 mx-0.5">–</span>
                                      <span className="text-red-400">{losses}</span>
                                      {ties > 0 && <><span className="text-slate-600 mx-0.5">–</span><span className="text-slate-300">{ties}</span></>}
                                    </span>
                                    {winPct && <span className="text-xs font-bold text-primary tabular-nums w-14 text-right">{winPct}</span>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {coachRecords.length > 0 && asstCoachRecords.length > 0 && <div className="border-t border-slate-700/60" />}
                        {asstCoachRecords.length > 0 && (
                          <div>
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Assistant Coach Records</p>
                            <div className="space-y-2">
                              {asstCoachRecords.map(({ name, wins, losses, ties, winPct, yearLabel }) => (
                                <div key={name} className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-semibold text-slate-200 truncate">
                                    {name}
                                    {yearLabel && <span className="text-xs font-normal text-slate-500 ml-1.5">({yearLabel})</span>}
                                  </span>
                                  <div className="flex items-center gap-3 shrink-0">
                                    <span className="text-sm font-black tabular-nums">
                                      <span className="text-emerald-400">{wins}</span>
                                      <span className="text-slate-600 mx-0.5">–</span>
                                      <span className="text-red-400">{losses}</span>
                                      {ties > 0 && <><span className="text-slate-600 mx-0.5">–</span><span className="text-slate-300">{ties}</span></>}
                                    </span>
                                    {winPct && <span className="text-xs font-bold text-primary tabular-nums w-14 text-right">{winPct}</span>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Season History */}
                    <div className="space-y-3">
                      {/* Season search (item 11) — only show when there are enough seasons */}
                      {(sortedHistory.length + (showLiveCard ? 1 : 0)) >= 5 && (
                        <input
                          type="search"
                          value={seasonSearch}
                          onChange={e => setSeasonSearch(e.target.value)}
                          placeholder="Search by year or coach…"
                          className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-primary"
                        />
                      )}

                      {showLiveCard && (
                        <LiveSeasonCard
                          year={activeSeason.year}
                          matches={activeMatches}
                          historyEntry={liveHistoryEntry}
                          finish={liveHistoryEntry?.state_finish ? finishFor(liveHistoryEntry) : ''}
                          activeSeason={activeSeason}
                          onEdit={() => setLiveEditOpen(true)}
                          onEndSeason={() => setConfirmEndSeason(true)}
                          isWinRecord={maxWins > 0 && liveCardWins === maxWins}
                          isStateRankRecord={bestStateRank != null && liveHistoryEntry?.state_rank === bestStateRank}
                          isNationalRankRecord={bestNationalRank != null && liveHistoryEntry?.national_rank === bestNationalRank}
                          isWinsAddedRecord={bestWinsAdded?.isLive === true}
                          isMostGamesRecord={maxGames > 0 && liveCardGames === maxGames}
                          extraPills={recordPills.live}
                        />
                      )}

                      {history === undefined ? null : sortedHistory.length === 0 && !showLiveCard ? (
                        <EmptyState
                          icon="📖"
                          title="No seasons recorded"
                          description="Tap + Season to start building your program's history"
                        />
                      ) : filteredHistory.length === 0 && seasonSearch ? (
                        <p className="text-sm text-slate-500 text-center py-4">No seasons match "{seasonSearch}"</p>
                      ) : sortedHistory.length === 0 && showLiveCard ? null : (
                        filteredHistory.map(entry => (
                          <SeasonCard
                            key={entry.id}
                            entry={entry}
                            finish={finishFor(entry)}
                            matches={matchesByYear?.[String(entry.year)]}
                            onEdit={setEditEntry}
                            onDelete={setConfirmDeleteEntry}
                            isWinRecord={maxWins > 0 && (liveRecordsByYear?.[String(entry.year)]?.wins ?? entry.wins) === maxWins}
                            isStateRankRecord={bestStateRank != null && entry.state_rank === bestStateRank}
                            isNationalRankRecord={bestNationalRank != null && entry.national_rank === bestNationalRank}
                            isWinsAddedRecord={bestWinsAdded != null && !bestWinsAdded.isLive && String(entry.year) === String(bestWinsAdded.year)}
                            isMostGamesRecord={(() => {
                              const live = liveRecordsByYear?.[String(entry.year)];
                              const g = live ? live.wins + live.losses + live.ties
                                : entry.wins != null && entry.losses != null ? entry.wins + entry.losses
                                : entry.games ?? null;
                              return maxGames > 0 && g === maxGames;
                            })()}
                            extraPills={recordPills[entry.id]}
                            liveRecord={liveRecordsByYear?.[String(entry.year)] ?? null}
                            seasonRecords={recordBoards ? recordsForYear(recordBoards.boards, entry.year, recordBoards.defs) : null}
                          />
                        ))
                      )}
                    </div>
                </HistorySection>
              </>
            )}
          </>
        )}

        {teamId && (
          <div className="pt-8 flex flex-col items-center gap-1">
            <button
              onClick={exportHistoryCSV}
              disabled={exportingCsv}
              className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-500 hover:text-slate-300 disabled:opacity-50"
            >
              {exportingCsv ? 'Exporting…' : `Export ${exportLabel} history (CSV)`}
            </button>
            <p className="text-[10px] text-slate-600 text-center">{exportNote}</p>
          </div>
        )}
      </div>

      {showAdd && teamId && (
        <HistoryModal teamId={teamId} onClose={() => setShowAdd(false)} />
      )}

      {showAddCommit && teamId && (
        <CommitModal teamId={teamId} onClose={() => setShowAddCommit(false)} />
      )}

      {editCommit && teamId && (
        <CommitModal
          teamId={teamId}
          editId={editCommit.id}
          initialData={{
            player_name: editCommit.player_name ?? '',
            grad_year:   editCommit.grad_year   != null ? String(editCommit.grad_year) : '',
            college:     editCommit.college     ?? '',
            division:    editCommit.division    ?? 'NCAA D1',
            logo_espn_id: editCommit.logo_espn_id ?? null,
            logo_data:    editCommit.logo_data    ?? null,
          }}
          onClose={() => setEditCommit(null)}
        />
      )}

      {editEntry && teamId && (
        <HistoryModal
          teamId={teamId}
          editId={editEntry.noDetails ? null : editEntry.id}
          initialData={{
            year:           editEntry.year           ?? '',
            title:          toTitleArr(editEntry.title),
            classification: editEntry.classification ?? '',
            class_rank:     editEntry.class_rank     ?? '',
            state_rank:     editEntry.state_rank     != null ? String(editEntry.state_rank)    : '',
            national_rank:  editEntry.national_rank  != null ? String(editEntry.national_rank) : '',
            head_coach:     editEntry.head_coach     ?? '',
            tenure_year:    editEntry.tenure_year    != null ? String(editEntry.tenure_year) : '',
            asst_coach:     editEntry.asst_coach     ?? '',
            asst_tenure_year: editEntry.asst_tenure_year != null ? String(editEntry.asst_tenure_year) : '',
            games:          editEntry.games          != null ? String(editEntry.games)   : '',
            wins:           editEntry.wins           != null ? String(editEntry.wins)    : '',
            losses:         editEntry.losses         != null ? String(editEntry.losses)  : '',
            playoff_seed:   editEntry.playoff_seed   ?? '',
            state_finish:   editEntry.state_finish   ?? '',
            playoff_result: editEntry.playoff_result ?? '',
            playoff_rounds: editEntry.playoff_rounds ?? [],
          }}
          onClose={() => setEditEntry(null)}
        />
      )}

      {showAddAward && teamId && (
        <AwardTypeModal teamId={teamId} existingNames={(awardTypes ?? []).map(t => t.name)} onClose={() => setShowAddAward(false)} />
      )}

      {editAward && teamId && (
        <AwardTypeModal
          teamId={teamId}
          editId={editAward.id}
          initialData={{ name: editAward.name ?? '' }}
          existingNames={(awardTypes ?? []).map(t => t.name)}
          onClose={() => setEditAward(null)}
        />
      )}

      {showAddWinnerPick && teamId && (
        <AwardWinnerModal
          teamId={teamId}
          typeId={activeAwardId}
          awardTypes={sortedAwardTypes}
          onSaved={(id) => { setActiveAwardId(id); setAwardsOpen(true); localStorage.setItem(STORAGE_KEYS.HISTORY_AWARDS_OPEN, 'true'); }}
          onClose={() => setShowAddWinnerPick(false)}
        />
      )}

      {editWinner && teamId && (
        <AwardWinnerModal
          teamId={teamId}
          typeId={editWinner.type_id}
          editId={editWinner.id}
          initialData={{
            player_name: editWinner.player_name ?? '',
            player_uid:  editWinner.player_uid  ?? null,
            year:        editWinner.year        ?? '',
            school_year: editWinner.school_year ?? '',
            times_won:   editWinner.times_won   != null ? String(editWinner.times_won) : '1',
          }}
          onClose={() => setEditWinner(null)}
        />
      )}

      {confirmEndSeason && activeSeason && (
        <ConfirmDialog
          title="End Season?"
          message="Mark this season as complete. Any unplayed scheduled matches will stay on the schedule but the season will show as Done."
          confirmLabel="End Season"
          danger
          onConfirm={async () => {
            try {
              await db.seasons.update(activeSeason.id, { status: 'ended' });
              await snapshotSeasonRoster(activeSeason.id, activeSeason.team_id);
              await applyInferredSeasonFinish(activeSeason.id, activeSeason.team_id, activeSeason.year);
              setConfirmEndSeason(false);
              setShowPostSeason(true);
            } catch {
              setConfirmEndSeason(false);
            }
          }}
          onCancel={() => setConfirmEndSeason(false)}
        />
      )}

      {showPostSeason && activeSeason && (
        <PostSeasonModal
          teamId={activeSeason.team_id}
          year={activeSeason.year}
          onClose={() => setShowPostSeason(false)}
        />
      )}

      {confirmDeleteEntry && (
        <ConfirmDialog
          title="Delete Season"
          message={`Delete the ${confirmDeleteEntry.year} season record? All rankings, playoff results, and coach info for that year will be permanently lost.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => doDeleteEntry(confirmDeleteEntry.id)}
          onCancel={() => setConfirmDeleteEntry(null)}
        />
      )}

      {confirmDeleteCommit && (
        <ConfirmDialog
          title="Delete Commit"
          message={`Delete ${confirmDeleteCommit.player_name}'s commit to ${confirmDeleteCommit.college}? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => doDeleteCommit(confirmDeleteCommit.id)}
          onCancel={() => setConfirmDeleteCommit(null)}
        />
      )}

      {confirmDeleteAwardType && (
        <ConfirmDialog
          title="Delete Award"
          message={`Delete "${confirmDeleteAwardType.name}" and all its recorded winners? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => doDeleteAwardType(confirmDeleteAwardType.id)}
          onCancel={() => setConfirmDeleteAwardType(null)}
        />
      )}

      {confirmDeleteWinner && (
        <ConfirmDialog
          title="Delete Winner"
          message={`Delete ${confirmDeleteWinner.player_name}'s entry? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => doDeleteWinner(confirmDeleteWinner.id)}
          onCancel={() => setConfirmDeleteWinner(null)}
        />
      )}

      {/* Live card edit modal — creates or updates the matching season_history entry */}
      {liveEditOpen && teamId && activeSeason && (
        <HistoryModal
          teamId={teamId}
          editId={liveHistoryEntry?.id}
          initialData={liveEditInitial}
          carryOver={liveCarryOver.head_coach ? liveCarryOver : null}
          liveMode
          onClose={() => setLiveEditOpen(false)}
        />
      )}
    </div>
  );
}
