// ESPN-style preview for a scheduled (future) match: matchup header, season
// series, last 5, team stats comparison, leaders, head-to-head, scouting.
import { blockTotal } from '../stats/blockRules';
import { useState, lazy, Suspense } from 'react';
import { useParams, useNavigate, Navigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { MATCH_STATUS, ORG_COLOR_HEX } from '../constants';
import { computePlayerStats, computeTeamStats, computeRotationStats, countSetsTracked } from '../stats/engine';
import { getContactsForMatches, getRalliesForMatches, deleteMatch } from '../stats/queries';
import { fmtDate, fmtHitting, fmtPct, fmtPassRating } from '../stats/formatters';
import { findMatchOpponent } from '../utils/shrinkLogo';
import { weekdayOf } from '../utils/playerProfile';
import { getPlayoffLabel } from '../utils/storage';
import { seasonRecord, lastN, headToHead, seriesLabel, rotationWatch, topPlayer, barShare } from '../utils/matchPreview';
import { matchesPlayed, milestoneWatch } from '../utils/milestoneWatch';
import { fmtRecordValue } from '../stats/liveRecords';
import { PageHeader } from '../components/layout/PageHeader';
import { TeamLogo } from '../components/shared/TeamLogo';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { matchResult, fmtRecord } from '../utils/matchResult';
import { scoutNoteView, AUTO_NOTE_TYPES } from '../utils/scoutNotes';

const EditScheduledMatchModal = lazy(() => import('../components/home/EditScheduledMatchModal').then(m => ({ default: m.EditScheduledMatchModal })));

const TENDENCY_LABELS = {
  serve_target: '🎯 Serve Target', attack_pattern: '📐 Attack Pattern', defense_style: '🛡️ Defense Style',
  rotation_strength: '💪 Strong Rotation', rotation_weakness: '⚠️ Weak Rotation', key_player: '⭐ Key Player', note: '📝 Note',
  ...Object.fromEntries(AUTO_NOTE_TYPES.map((t) => [t.type, `${t.icon} ${t.label}`])),
};

function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  if (isNaN(h)) return t;
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
const perSet = (n, sets) => (sets > 0 && n != null ? n / sets : null);
const fmt1 = (v) => (v == null || isNaN(v) ? '—' : v.toFixed(1));

// Team stats + leaders for a set of finished games.
async function statsFor(matchIds) {
  if (!matchIds.length) return null;
  const [contacts, rallies] = await Promise.all([
    getContactsForMatches(matchIds), getRalliesForMatches(matchIds),
  ]);
  const sets = Object.values(countSetsTracked(matchIds, contacts)).reduce((a, b) => a + b, 0);
  if (!contacts.length && !rallies.length) return null;
  const t = computeTeamStats(contacts, sets);
  const rot = computeRotationStats(rallies);
  return {
    sets, rot,
    players: computePlayerStats(contacts, sets),
    rows: {
      hit:  t.hit_pct,
      kps:  perSet(t.k, sets),
      aps:  perSet(t.ace, sets),
      si:   t.si_pct,
      apr:  t.apr,
      bps:  perSet(t.blk, sets),
      dps:  perSet(t.dig, sets),
      so:   rot.so_pct,
    },
  };
}

// Players close to a career milestone. Counts the same matches as the Career
// Club (started or finished, no exhibitions). null = this match can't count.
async function loadMilestones(mid) {
  const match = await db.matches.get(mid);
  const season = match ? await db.seasons.get(match.season_id) : null;
  if (!season?.team_id || match.match_type === 'exhibition') return null;
  const [players, seasonIds] = await Promise.all([
    db.players.where('team_id').equals(season.team_id).toArray(),
    db.seasons.where('team_id').equals(season.team_id).primaryKeys(),
  ]);
  const games = await db.matches.where('season_id').anyOf(seasonIds)
    .filter(g => g.status === MATCH_STATUS.COMPLETE && g.match_type !== 'exhibition').toArray();
  const contacts = await getContactsForMatches(games.map(g => g.id));
  const thisSeason = new Set(games.filter(g => g.season_id === season.id).map(g => g.id));
  const totals = (cs) => ({ stats: computePlayerStats(cs, 1), played: matchesPlayed(cs) });
  return milestoneWatch(players, totals(contacts), totals(contacts.filter(c => thisSeason.has(c.match_id))));
}

const STAT_ROWS = [
  { key: 'hit', label: 'Hitting %',        f: fmtHitting },
  { key: 'kps', label: 'Kills / Set',      f: fmt1 },
  { key: 'aps', label: 'Aces / Set',       f: (v) => (v == null ? '—' : v.toFixed(2)) },
  { key: 'si',  label: 'Serve In %',       f: fmtPct },
  { key: 'apr', label: 'Pass Rating',      f: fmtPassRating },
  { key: 'bps', label: 'Blocks / Set',     f: fmt1 },
  { key: 'dps', label: 'Digs / Set',       f: fmt1 },
  { key: 'so',  label: 'Side-Out %',       f: fmtPct },
];

function Section({ title, children, right = null }) {
  return (
    <section className="bg-surface rounded-xl border border-slate-700/60 p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xs font-black uppercase tracking-widest text-orange-500">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function ResultChip({ m, onClick }) {
  const { label, badge } = matchResult(m);
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-1 min-w-0 flex-1 rounded-lg py-2 hover:bg-slate-700/50 transition-colors">
      <span className={`text-sm font-black w-8 py-1 rounded ${badge}`}>{label}</span>
      <span className="text-xs font-mono text-slate-300">{m.our_sets_won ?? 0}–{m.opp_sets_won ?? 0}</span>
      <span className="text-[11px] text-slate-400 truncate max-w-full px-1">{m.opponent_name ?? '—'}</span>
    </button>
  );
}

export function MatchPreviewPage() {
  const { matchId } = useParams();
  const navigate = useNavigate();
  const mid = Number(matchId);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const data = useLiveQuery(async () => {
    const match = await db.matches.get(mid);
    if (!match) return { missing: true };
    const season = await db.seasons.get(match.season_id);
    const team   = season?.team_id ? await db.teams.get(season.team_id) : null;
    const org    = team?.org_id ? await db.organizations.get(team.org_id) : null;
    const opp    = await findMatchOpponent(db, match);
    const colorIds = org?.colors?.length ? org.colors : (team?.team_jersey_color ?? []);

    // Every game this team has played (all seasons) for head-to-head; this season for form/stats.
    const teamSeasons = team ? await db.seasons.where('team_id').equals(team.id).toArray() : [season].filter(Boolean);
    const sIds = teamSeasons.map(s => s.id);
    const allGames = sIds.length ? await db.matches.where('season_id').anyOf(sIds).toArray() : [];
    const seasonGames = allGames.filter(g => g.season_id === match.season_id);

    const h2h = headToHead(allGames, match, opp?.id ?? null);
    const h2hSets = h2h.games.length ? await db.sets.where('match_id').anyOf(h2h.games.map(g => g.id)).toArray() : [];
    const setsByMatch = {};
    for (const s of h2hSets.filter(s => s.status === 'complete').sort((a, b) => a.set_number - b.set_number)) {
      (setsByMatch[s.match_id] ??= []).push(s);
    }

    const seasonDoneIds = seasonGames.filter(g => g.status === MATCH_STATUS.COMPLETE && g.match_type !== 'exhibition').map(g => g.id);
    const [seasonStats, vsStats] = await Promise.all([statsFor(seasonDoneIds), statsFor(h2h.games.map(g => g.id))]);

    const players = team ? await db.players.where('team_id').equals(team.id).toArray() : [];
    const pMap = Object.fromEntries(players.map(p => [p.id, p]));
    const leaderDefs = [
      ['Kills',   ps => ps.k],
      ['Aces',    ps => ps.ace],
      ['Digs',    ps => ps.dig],
      ['Blocks',  blockTotal],
      ['Assists', ps => ps.ast],
    ];
    // Per set uses the sets the player was in, like K/S on their own page.
    const leaders = seasonStats ? leaderDefs.map(([label, fn]) => {
      const top = topPlayer(seasonStats.players, fn);
      if (!top) return null;
      const p = pMap[top.id];
      return { label, id: top.id, name: p?.name ?? '—', jersey: p?.jersey_number ?? null, val: top.val, per: perSet(top.val, seasonStats.players[top.id]?.sp) };
    }).filter(Boolean) : [];

    let tendencies = [];
    if (opp?.id != null) {
      const all = await db.opp_tendencies.where('opp_id').equals(opp.id).toArray();
      const mine = new Set(allGames.map(g => g.id));
      tendencies = all.filter(t => (!t.match_id && (!t.team_id || t.team_id === team?.id)) || (t.match_id && mine.has(t.match_id)));
    }

    return {
      match, team, opp, tendencies, leaders, seasonStats, vsStats, setsByMatch, h2h,
      record: seasonRecord(seasonGames),
      form: lastN(seasonGames, 5),
      rotWatch: seasonStats ? rotationWatch(seasonStats.rot) : null,
      us: {
        name: org?.name ?? team?.name ?? 'Us',
        logo: org?.logo_data_url ?? null,
        color: ORG_COLOR_HEX[colorIds[0]] ?? '#ea580c',
      },
    };
  }, [mid]);
  // Loaded on its own: it reads every season, so the rest of the page doesn't wait for it.
  const milestones = useLiveQuery(() => loadMilestones(mid).catch(() => null), [mid]);

  if (!data) return <div className="flex justify-center py-16"><Spinner size="lg" /></div>;
  if (data.missing) return <Navigate to="/" replace />;

  const { match, opp, us, record, form, h2h, seasonStats, vsStats, leaders, rotWatch, tendencies, setsByMatch } = data;
  // Once the match is started or finished, the preview no longer applies.
  if (match.status === MATCH_STATUS.COMPLETE) return <Navigate to={`/matches/${match.id}/summary`} replace />;
  if (match.status === MATCH_STATUS.IN_PROGRESS) return <Navigate to={`/matches/${match.id}/live`} replace />;

  const oppName = match.opponent_name || 'Opponent';
  const oppShort = match.opponent_abbr || oppName;
  const where = match.location === 'home' ? 'Home' : match.location === 'away' ? 'Away' : match.location === 'neutral' ? 'Neutral' : null;
  const typeLabel = match.match_type === 'tourney' ? (match.tournament_name || 'Tournament')
    : match.match_type === 'ihsa-playoffs' ? (match.playoff_round || getPlayoffLabel())
    : match.match_type === 'exhibition' ? 'Exhibition'
    : match.conference === 'conference' ? 'Conference' : null;
  const dateLine = [match.date && weekdayOf(match.date)?.slice(0, 3), match.date && fmtDate(match.date), fmtTime(match.match_time)].filter(Boolean).join(' · ');
  const startMatch = () => navigate(`/matches/new?season=${match.season_id}&match=${match.id}`);

  return (
    <div className="pb-8">
      <PageHeader title="Match Preview" backTo="/" />

      <div className="px-4 pt-4 space-y-4 max-w-5xl mx-auto">
        {/* ── Matchup header ─────────────────────────────────────────── */}
        <section className="relative overflow-hidden bg-surface rounded-xl border border-slate-700/60 px-4 py-5">
          <div className="absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, ${us.color} 50%, #64748b 50%)` }} />
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <div className="flex flex-col items-center text-center min-w-0">
              <TeamLogo src={us.logo} className="h-20 w-auto max-w-[6rem] !object-center" keepSpace />
              <div className="mt-2 text-xl md:text-2xl font-black text-white leading-tight truncate max-w-full">{us.name}</div>
              <div className="text-sm text-slate-400 font-mono">{fmtRecord(record.wins, record.losses, record.ties)}</div>
            </div>

            <div className="flex flex-col items-center text-center gap-1 px-2">
              {typeLabel && <span className="text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-slate-700 text-slate-200">{typeLabel}</span>}
              <div className="text-sm font-semibold text-white whitespace-nowrap">{dateLine || 'Date TBD'}</div>
              {where && <div className="text-xs text-slate-400">{where}</div>}
              <div className="mt-1 text-lg font-black text-slate-500">{match.location === 'away' ? '@' : 'VS'}</div>
              <div className={`text-xs font-bold ${h2h.wins > h2h.losses ? 'text-emerald-400' : h2h.wins < h2h.losses ? 'text-red-400' : 'text-slate-300'}`}>
                {seriesLabel(h2h)}
              </div>
            </div>

            <div className="flex flex-col items-center text-center min-w-0">
              <TeamLogo src={opp?.logo_data_url} className="h-20 w-auto max-w-[6rem] !object-center" keepSpace />
              <div className="mt-2 text-xl md:text-2xl font-black text-white leading-tight truncate max-w-full">
                {match.opponent_maxpreps_rank != null && <span className="text-slate-400 text-base font-bold mr-1">#{match.opponent_maxpreps_rank}</span>}
                {oppName}
              </div>
              <div className="text-sm text-slate-400 font-mono">{match.opponent_record || '—'}</div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button onClick={startMatch}>▶ Start Match</Button>
            <Button variant="secondary" onClick={() => setEditOpen(true)}>Edit</Button>
            {opp?.id != null && <Button variant="secondary" onClick={() => navigate(`/opponents/${opp.id}`)}>🔍 Scouting</Button>}
          </div>
        </section>

        <div className="grid md:grid-cols-2 gap-4 items-start">
          {/* ── Left column ──────────────────────────────────────────── */}
          <div className="space-y-4">
            <Section title="Last 5 Games">
              {form.length ? (
                <div className="flex gap-1">
                  {form.map(g => <ResultChip key={g.id} m={g} onClick={() => navigate(`/matches/${g.id}/summary`)} />)}
                </div>
              ) : <p className="text-sm text-slate-400">No games played yet this season.</p>}
            </Section>

            <Section title="Team Stats" right={<span className="text-[11px] text-slate-400">Season &nbsp;·&nbsp; vs {oppShort}</span>}>
              {!seasonStats ? (
                <p className="text-sm text-slate-400">Stats show up here after your first tracked game.</p>
              ) : (
                <div className="space-y-3">
                  {STAT_ROWS.map(({ key, label, f }) => {
                    const a = seasonStats.rows[key];
                    const b = vsStats?.rows[key] ?? null;
                    const share = barShare(a, b);
                    return (
                      <div key={key}>
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-bold text-white tabular-nums w-16">{f(a)}</span>
                          <span className="text-xs text-slate-400">{label}</span>
                          <span className="font-bold text-slate-200 tabular-nums w-16 text-right">{vsStats ? f(b) : '—'}</span>
                        </div>
                        {vsStats && (
                          <div className="mt-1 flex h-1.5 rounded-full overflow-hidden bg-slate-700">
                            <div style={{ width: `${share * 100}%`, background: us.color }} />
                            <div className="flex-1 bg-slate-400" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {!vsStats && <p className="text-xs text-slate-500 pt-1">No tracked games vs {oppName} yet, so only your season numbers show.</p>}
                </div>
              )}
            </Section>

            {rotWatch && (
              <Section title="Rotation Watch">
                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="rounded-lg bg-emerald-900/30 border border-emerald-700/40 py-3">
                    <div className="text-xs text-emerald-300 font-semibold">Best Rotation</div>
                    <div className="text-2xl font-black text-white">R{rotWatch.best.rot}</div>
                    <div className="text-xs text-slate-300">{fmtPct(rotWatch.best.so_pct)} side-out</div>
                  </div>
                  <div className="rounded-lg bg-red-900/30 border border-red-700/40 py-3">
                    <div className="text-xs text-red-300 font-semibold">Needs Work</div>
                    <div className="text-2xl font-black text-white">R{rotWatch.worst.rot}</div>
                    <div className="text-xs text-slate-300">{fmtPct(rotWatch.worst.so_pct)} side-out</div>
                  </div>
                </div>
              </Section>
            )}
          </div>

          {/* ── Right column ─────────────────────────────────────────── */}
          <div className="space-y-4">
            {milestones && (
              <Section title="Milestone Watch">
                {milestones.length ? (
                  <div className="divide-y divide-slate-700/60">
                    {milestones.map(w => (
                      <button
                        key={`${w.pid}-${w.key}`}
                        onClick={() => data.team && navigate(`/teams/${data.team.id}/players/${w.pid}?season=${match.season_id}`)}
                        className="w-full flex items-center gap-2 py-2 text-left hover:bg-slate-700/40 rounded"
                      >
                        <span className="text-sm font-bold text-primary w-10 shrink-0 tabular-nums">{w.jersey != null ? `#${w.jersey}` : ''}</span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-bold text-white truncate">{w.name}</span>
                          <span className="block text-xs text-slate-300">
                            Needs <b className="text-white">{fmtRecordValue(w.need)}</b> {w.need === 1 ? w.label.slice(0, -1) : w.label} for {w.target.toLocaleString()} career
                          </span>
                        </span>
                        <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded ${w.tonight ? 'bg-orange-500/20 text-orange-300' : 'bg-slate-700 text-slate-300'}`}>
                          {w.tonight ? '🔥 Could be this match' : `About ${w.matches} matches`}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : <p className="text-sm text-slate-400">No one is close to a career milestone right now.</p>}
              </Section>
            )}

            <Section title="Season Leaders">
              {leaders.length ? (
                <div className="divide-y divide-slate-700/60">
                  {leaders.map(l => (
                    <button
                      key={l.label}
                      onClick={() => data.team && navigate(`/teams/${data.team.id}/players/${l.id}?season=${match.season_id}`)}
                      className="w-full flex items-center py-2 text-left hover:bg-slate-700/40 rounded"
                    >
                      <span className="text-xs font-semibold text-slate-400 w-16 shrink-0">{l.label}</span>
                      <span className="text-sm font-bold text-primary w-10 shrink-0 tabular-nums">{l.jersey != null ? `#${l.jersey}` : ''}</span>
                      <span className="text-sm font-bold text-white flex-1 truncate">{l.name}</span>
                      <span className="text-sm font-black text-white tabular-nums">{l.val}</span>
                      <span className="text-xs text-slate-400 tabular-nums w-16 text-right">{l.per != null ? `${l.per.toFixed(1)}/set` : ''}</span>
                    </button>
                  ))}
                </div>
              ) : <p className="text-sm text-slate-400">Leaders show up here after your first tracked game.</p>}
            </Section>

            <Section title="Head-to-Head" right={<span className="text-xs font-bold text-slate-300">{h2h.games.length ? fmtRecord(h2h.wins, h2h.losses, h2h.ties) : ''}</span>}>
              {h2h.games.length ? (
                <div className="space-y-1">
                  {h2h.games.map(g => {
                    const { label, badge } = matchResult(g);
                    const sets = setsByMatch[g.id] ?? [];
                    return (
                      <button key={g.id} onClick={() => navigate(`/matches/${g.id}/summary`)}
                        className="w-full flex items-center gap-2 text-sm px-2 py-2 rounded-lg bg-slate-800/50 hover:bg-slate-700/50 transition-colors text-left">
                        <span className={`text-[10px] font-black w-5 text-center py-0.5 rounded shrink-0 ${badge}`}>{label}</span>
                        <span className="text-slate-400 text-xs w-16 shrink-0">{fmtDate(g.date)}</span>
                        <span className="font-mono font-bold text-white shrink-0">{g.our_sets_won ?? 0}–{g.opp_sets_won ?? 0}</span>
                        <span className="text-xs text-slate-400 font-mono truncate">{sets.map(s => `${s.our_score}-${s.opp_score}`).join(', ')}</span>
                      </button>
                    );
                  })}
                </div>
              ) : <p className="text-sm text-slate-400">First meeting — no past games vs {oppName}.</p>}
            </Section>

            <Section title="Scouting Report" right={opp?.id != null && (
              <button onClick={() => navigate(`/opponents/${opp.id}`)} className="text-xs text-primary hover:text-orange-300">Edit ›</button>
            )}>
              {opp?.notes || tendencies.length ? (
                <div className="space-y-2">
                  {opp?.notes && <p className="text-sm text-slate-200 whitespace-pre-wrap">{opp.notes}</p>}
                  {tendencies.map(scoutNoteView).map(t => (
                    <div key={t.id} className="text-sm">
                      <span className="text-xs text-slate-400 font-semibold">{TENDENCY_LABELS[t.type] ?? t.type}: </span>
                      <span className="text-slate-200">{t.value}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-400">
                  No scouting notes yet.{opp?.id != null && <> <button onClick={() => navigate(`/opponents/${opp.id}`)} className="text-primary underline">Add some</button></>}
                </p>
              )}
            </Section>
          </div>
        </div>
      </div>

      {editOpen && (
        <Suspense fallback={null}><EditScheduledMatchModal
          match={match}
          onClose={() => setEditOpen(false)}
          onDeleteRequested={(m) => { setEditOpen(false); setConfirmDelete(m); }}
        /></Suspense>
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete match?"
          message={`Delete the scheduled match vs ${confirmDelete.opponent_name || oppName}?`}
          confirmLabel="Delete"
          danger
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => { await deleteMatch(confirmDelete.id); setConfirmDelete(null); navigate('/', { replace: true }); }}
        />
      )}
    </div>
  );
}
