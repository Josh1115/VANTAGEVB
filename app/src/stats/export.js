import { blockTotal } from './blockRules';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import Papa from 'papaparse';
import { fmtBlocks, fmtHitting, fmtPassRating, fmtPct, fmtCount, fmtRate, fmtDate } from './formatters';

// ── Helpers ──────────────────────────────────────────────────────────────────

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function playerRows(playerStats, playerNames) {
  return Object.entries(playerStats).map(([id, s]) => ({ id, name: playerNames[id] ?? `#${id}`, ...s }));
}

// Descriptive download name for a MaxPreps export, e.g.
// "vantage-vs-madison-2026-08-25-maxpreps.txt" — so a folder full of them is
// legible instead of every file reading "match-<id>-maxpreps.txt".
export function maxPrepsFilename(match) {
  const opp = (match?.opponent_name ?? 'opponent')
    .trim()
    .replace(/[^\w\s-]/g, '')   // drop punctuation
    .replace(/\s+/g, '-')
    .toLowerCase() || 'opponent';
  const date = match?.date ? String(match.date).slice(0, 10) : 'undated';
  return `vantage-vs-${opp}-${date}-maxpreps.txt`;
}

// ── CSV Export ────────────────────────────────────────────────────────────────

export function exportMatchCSV(playerStats, playerNames, filename = 'match-stats.csv') {
  const rows = playerRows(playerStats, playerNames).map(({ name, ...s }) => ({
    Player:   name,
    // Serving
    SA: s.sa,  ACE: s.ace,  SE: s.se,
    'ACE%': fmtPct(s.ace_pct),  'SE%': fmtPct(s.se_pct),  'S%': fmtPct(s.si_pct),
    // Passing
    PA: s.pa,  P0: s.p0,  P1: s.p1,  P2: s.p2,  P3: s.p3,
    APR: fmtPassRating(s.apr),  '3OPT%': fmtPct(s.pp_pct),
    // Attacking
    TA: s.ta,  K: s.k,  AE: s.ae,
    'HIT%': fmtHitting(s.hit_pct),  'K%': fmtPct(s.k_pct),  KPS: fmtRate(s.kps),
    // Setting
    AST: s.ast,  BHE: s.bhe,  APS: fmtRate(s.aps),
    // Blocking
    BS: s.bs,  BA: s.ba,  TOUCH: s.bt,  BE: s.be,  BPS: fmtRate(s.bps),
    // Defense
    DIG: s.dig,  DE: s.de,  DiPS: fmtRate(s.dips),
  }));

  // Prepend UTF-8 BOM so Excel opens non-ASCII names correctly
  const csv = '\uFEFF' + Papa.unparse(rows);
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename);
}

// ── MaxPreps TXT Export ───────────────────────────────────────────────────────
// Pipe-delimited format required by MaxPreps volleyball stat import.
// Line 1: team UUID, Line 2: headers, Lines 3+: player data.

const MAXPREPS_HEADERS = [
  'Jersey', 'MatchGamesPlayed', 'TotalServes', 'ServingAces', 'ServingErrors',
  'ServingPoints', 'AttacksAttempts', 'AttacksKills', 'AttacksErrors',
  'ServingReceivedSuccess', 'ServingReceivedErrors', 'BlocksSolo', 'BlocksAssists',
  'BlocksErrors', 'BallHandlingAttempt', 'Assists', 'AssistsErrors', 'Digs', 'DigsErrors',
];

// setCounts = { [playerId]: sets that player was in } (getSetsByPlayer).
export function buildMaxPrepsText(playerStats, playerNames, playerJerseys, setCounts, teamUUID = '') {
  const n = (v) => v ?? 0;
  const dataRows = playerRows(playerStats, playerNames).map(({ id, ...s }) => [
    playerJerseys[id] ?? '',
    n(setCounts[id]),
    n(s.sa),
    n(s.ace),
    n(s.se),
    Math.max(n(s.srv_pt), n(s.ace)), // ServingPoints = rallies we won on their serve (never below aces)
    n(s.ta),
    n(s.k),
    n(s.ae),
    Math.max(0, n(s.pa) - n(s.p0)), // ServingReceivedSuccess = passes minus errors
    n(s.p0),
    n(s.bs),
    n(s.ba),
    n(s.be),
    n(s.ast) + n(s.bhe),            // BallHandlingAttempt = assists + ball handling errors
    n(s.ast),
    n(s.bhe),
    n(s.dig),
    n(s.de),
  ].join('|'));

  const lines = [];
  if (teamUUID) lines.push(teamUUID);
  lines.push(MAXPREPS_HEADERS.join('|'));
  lines.push(...dataRows);
  return lines.join('\n');
}

export function exportMaxPrepsCSV(playerStats, playerNames, playerJerseys, setCounts, teamUUID = '', filename = 'maxpreps-stats.txt') {
  const text = buildMaxPrepsText(playerStats, playerNames, playerJerseys, setCounts, teamUUID);
  triggerDownload(new Blob([text], { type: 'text/plain;charset=utf-8;' }), filename);
}

// ── PDF Export ────────────────────────────────────────────────────────────────

const DARK = [15, 23, 42];       // slate-900
const SURFACE = [30, 41, 59];    // slate-800
const PRIMARY = [249, 115, 22];  // orange-500
const WHITE = [255, 255, 255];
const MUTED = [148, 163, 184];   // slate-400

// Same wordmark image used on the dashboard, loaded once and reused for every
// header drawn afterward (a multi-page export calls addPageHeader per page).
let logoImagePromise = null;
function loadLogoImage() {
  if (!logoImagePromise) {
    logoImagePromise = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = '/logo.png';
    });
  }
  return logoImagePromise;
}

export async function addPageHeader(doc, title, subtitle) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...DARK);
  doc.rect(0, 0, w, 30, 'F');
  doc.setTextColor(...PRIMARY);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text(title, 14, 13);
  doc.setTextColor(...MUTED);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(subtitle, 14, 22);

  // Real logo wordmark + TM, matching the dashboard's branding — falls back to
  // the old plain-text mark if the image can't load (e.g. fully offline).
  try {
    const img = await loadLogoImage();
    const logoH = 9;
    const logoW = logoH * (img.naturalWidth / img.naturalHeight);
    const logoX = w - 14 - logoW;
    const logoY = 9;
    doc.addImage(img, 'PNG', logoX, logoY, logoW, logoH);
    doc.setTextColor(...MUTED);
    doc.setFontSize(4.5);
    doc.setFont('helvetica', 'normal');
    doc.text('TM', logoX + logoW + 1, logoY + 3);
  } catch {
    doc.setTextColor(...WHITE);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('VANTAGE', w - 14, 13, { align: 'right' });
    doc.setTextColor(...PRIMARY);
    doc.setFontSize(6);
    doc.setFont('helvetica', 'normal');
    doc.text('VOLLEYBALL ANALYTICS', w - 14, 18, { align: 'right' });
  }
}

function addPageFooters(doc) {
  const pageCount = doc.internal.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...MUTED);
    doc.setLineWidth(0.2);
    doc.line(14, h - 12, w - 14, h - 12);
    doc.setTextColor(...MUTED);
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.text('Vantage · vantagevb.net', 14, h - 7);
    doc.text(`Page ${i} of ${pageCount}`, w - 14, h - 7, { align: 'right' });
  }
}

// ── Box Score PDF ─────────────────────────────────────────────────────────────
// A single-page, media-ready box score: a header (matchup, result, every set's
// score, date) followed by one table — one row per active roster player, a
// fixed set of stat columns, and a TEAM totals row at the bottom.
// Column order is fixed by request and must not be reordered:
//   SA, ACE, SE, APR, ATT, K, AE, K%, HIT%, BLK (solo+assist), DIG, AST

const BOX_SCORE_COLUMNS = [
  { key: 'sa',      label: 'SA'   },
  { key: 'ace',     label: 'ACE'  },
  { key: 'se',      label: 'SE'   },
  { key: 'apr',     label: 'APR',  fmt: fmtPassRating },
  { key: 'ta',      label: 'ATT'  },
  { key: 'k',       label: 'K'    },
  { key: 'ae',      label: 'AE'   },
  { key: 'k_pct',   label: 'K%',   fmt: fmtPct },
  { key: 'hit_pct', label: 'HIT%', fmt: fmtHitting },
  { key: 'blk',     label: 'BLK',  fmt: fmtBlocks },
  { key: 'dig',     label: 'DIG'  },
  { key: 'ast',     label: 'AST'  },
];

// Descriptive download name, e.g. "vantage-vs-madison-2026-08-25-boxscore.pdf".
export function boxScoreFilename(match) {
  const opp = (match?.opponent_name ?? 'opponent')
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase() || 'opponent';
  const date = match?.date ? String(match.date).slice(0, 10) : 'undated';
  return `vantage-vs-${opp}-${date}-boxscore.pdf`;
}

// Pure: turn a roster + already-computed stats into printable box-score rows.
//   roster      — [{ id, name, jersey_number }], already filtered to active
//                 players and sorted however they should appear.
//   playerStats — computePlayerStats() output, keyed by player id.
//   teamStats   — computeTeamStats() output (true team totals from the engine).
// A player with no recorded stats this match gets an all-"-" row. The TEAM row
// is the engine's own totals, not a re-sum of the shown rows (an archived player
// who played still counts toward the team but has no row).
export function buildBoxScoreRows(roster, playerStats, teamStats) {
  const value = (s, key) =>
    key === 'blk' ? blockTotal(s) : s?.[key];

  // A hyphen (not an em dash) so the standard PDF font renders it cleanly.
  const cell = (col, val) => {
    if (val == null || (typeof val === 'number' && isNaN(val))) return '-';
    return col.fmt ? col.fmt(val) : fmtCount(val);
  };

  const players = (roster ?? []).map((p) => {
    const jersey = (p.jersey_number ?? '') === '' ? '' : `#${p.jersey_number} `;
    const name = `${jersey}${p.name ?? `#${p.id}`}`;
    const s = playerStats?.[p.id] ?? playerStats?.[String(p.id)];
    if (!s) return { name, cells: BOX_SCORE_COLUMNS.map(() => '-') };
    return { name, cells: BOX_SCORE_COLUMNS.map((col) => cell(col, value(s, col.key))) };
  });

  const team = {
    name: 'TEAM',
    cells: BOX_SCORE_COLUMNS.map((col) => cell(col, value(teamStats ?? {}, col.key))),
  };

  return { columns: BOX_SCORE_COLUMNS, players, team };
}

// Decode any browser-readable image (data URL) and re-encode as PNG for jsPDF.
async function toPngForPdf(src) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = src;
  });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  return { dataUrl: c.toDataURL('image/png'), ratio: img.naturalWidth / img.naturalHeight };
}

export async function exportBoxScorePDF(match, sets, teamName, roster, playerStats, teamStats, filename = 'box-score.pdf', orgLogoUrl = null, oppLogoUrl = null) {
  const pdfFormat = (navigator.language ?? '').startsWith('en-US') ? 'letter' : 'a4';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: pdfFormat });

  const opp = match?.opponent_name ?? 'Opponent';
  const sep = match?.location === 'away' ? '@' : 'vs.';

  await addPageHeader(doc, 'BOX SCORE', '');

  const w = doc.internal.pageSize.getWidth();
  const cx = w / 2;

  const ourSets = match?.our_sets_won ?? 0;
  const oppSets = match?.opp_sets_won ?? 0;
  const result = ourSets > oppSets ? 'Win' : (oppSets > ourSets ? 'Loss' : 'Tie');
  const setScores = (sets ?? [])
    .filter((s) => s.status === 'complete')
    .map((s) => `${s.our_score ?? 0}-${s.opp_score ?? 0}`)
    .join(', ');

  // Big, centered match header — matchup headline then every detail, labeled.
  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'bold');
  // Optional logos: ours left of the matchup line, the opponent's just before
  // their name ("Fremd vs. [logo] Palatine"). Each is skipped if it can't be decoded.
  const loadLogo = async (url) => {
    if (!url) return null;
    try { return await toPngForPdf(url); } catch { return null; }
  };
  const logo = await loadLogo(orgLogoUrl);
  const oppLogo = await loadLogo(oppLogoUrl);
  const logoH = 11;
  const logoW = logo ? Math.min(logoH * logo.ratio, 22) : 0;
  const logoGap = logo ? 3 : 0;
  const oppW = oppLogo ? Math.min(logoH * oppLogo.ratio, 22) : 0;
  const oppGap = oppLogo ? 2 : 0;
  const lead = teamName ? `${teamName} ${sep} ` : `${sep} `;
  const totalW = () => logoW + logoGap + doc.getTextWidth(lead) + oppW + oppGap + doc.getTextWidth(opp);
  let titleSize = 22;
  doc.setFontSize(titleSize);
  while (totalW() > w - 24 && titleSize > 12) {
    doc.setFontSize(--titleSize);
  }
  const midY = 45 - doc.getFontSize() * 0.127;
  let x = cx - totalW() / 2;
  if (logo) {
    const drawH = Math.min(logoH, logoW / logo.ratio);
    doc.addImage(logo.dataUrl, 'PNG', x, midY - drawH / 2, logoW, drawH);
    x += logoW + logoGap;
  }
  doc.text(lead, x, 45);
  x += doc.getTextWidth(lead);
  if (oppLogo) {
    const drawH = Math.min(logoH, oppW / oppLogo.ratio);
    doc.addImage(oppLogo.dataUrl, 'PNG', x, midY - drawH / 2, oppW, drawH);
    x += oppW + oppGap;
  }
  doc.text(opp, x, 45);

  doc.setFontSize(13);
  doc.text(`Result:  ${result}  (${ourSets}-${oppSets})`, cx, 54, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`Set Scores:  ${setScores || '-'}`, cx, 61, { align: 'center' });

  doc.setTextColor(...MUTED);
  doc.setFontSize(10);
  doc.text(`Date:  ${fmtDate(match?.date)}`, cx, 68, { align: 'center' });

  const { columns, players, team } = buildBoxScoreRows(roster, playerStats, teamStats);

  autoTable(doc, {
    startY: 75,
    head: [
      [
        { content: '' },
        { content: 'SERVING',   colSpan: 3, styles: { halign: 'center' } },
        { content: 'PASS',      colSpan: 1, styles: { halign: 'center' } },
        { content: 'ATTACKING', colSpan: 5, styles: { halign: 'center' } },
        { content: '',          colSpan: 3 },
      ],
      ['Player', ...columns.map((c) => c.label)],
    ],
    body: players.map((r) => [r.name, ...r.cells]),
    foot: [[team.name, ...team.cells]],
    styles: { fillColor: SURFACE, textColor: WHITE, fontSize: 8, halign: 'center' },
    columnStyles: { 0: { halign: 'left', cellWidth: 42, fontStyle: 'bold' } },
    headStyles: { fillColor: PRIMARY, textColor: WHITE, fontStyle: 'bold' },
    footStyles: { fillColor: DARK, textColor: WHITE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: DARK },
    theme: 'grid',
  });

  addPageFooters(doc);
  doc.save(filename);
}

// ── Records backup CSV ───────────────────────────────────────────────────────

// Builds one flat table of every leaderboard plus tourney finishes so a coach
// has a readable spreadsheet backup of the Records page. Values use the same
// formatter as the screen so the file matches what the coach sees.
// sections: [{ label, stats: [{ key, label, fmt }], boards: { statKey: rows[] } }]
export function buildRecordsCsvRows(sections, tourneys = []) {
  const rows = [];
  for (const { label, stats, boards } of sections) {
    for (const stat of stats) {
      for (const r of boards?.[stat.key] ?? []) {
        const careerYears = r.career_year_start != null
          ? `${r.career_year_start}–${r.career_year_end ?? 'present'}`
          : '';
        rows.push({
          Category: label,
          Stat:     stat.label,
          Rank:     r.rank,
          Player:   r.name ?? '',
          Value:    stat.fmt ? stat.fmt(r.val) : r.val,
          Year:     careerYears || (r.year ?? ''),
          Opponent: r.opp ?? '',
          Date:     r.date ?? '',
          Class:    r.class_year ?? '',
          Source:   r.historical ? 'Manually entered' : 'App',
        });
      }
    }
  }
  for (const t of tourneys) {
    rows.push({
      Category: 'Tourney',
      Stat:     t.name ?? '',
      Rank:     t.placing ?? '',
      Player:   '',
      Value:    t.seed != null ? `Seed ${t.seed}` : '',
      Year:     t.year ?? '',
      Opponent: '',
      Date:     '',
      Class:    '',
      Source:   'Manually entered',
    });
  }
  return rows;
}

export function exportRecordsCSV(sections, tourneys, filename = 'records.csv') {
  const csv = Papa.unparse(buildRecordsCsvRows(sections, tourneys));
  // BOM so Excel reads the en-dash / accented names correctly
  triggerDownload(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }), filename);
}

// ── Multi-section CSV (History backup) ───────────────────────────────────────

// sections: [{ title, columns: string[], rows: any[][] }]. Each section gets a
// title row, a header row, its rows, then a blank spacer row — readable as one
// sheet in Excel / Google Sheets. Empty sections still print with "(none)".
export function buildSectionedCsv(sections) {
  const out = [];
  for (const { title, columns, rows } of sections) {
    out.push([title]);
    out.push(columns);
    if (rows.length) out.push(...rows);
    else out.push(['(none)']);
    out.push([]);
  }
  return Papa.unparse(out);
}

export function exportSectionedCSV(sections, filename = 'export.csv') {
  triggerDownload(new Blob(['﻿' + buildSectionedCsv(sections)], { type: 'text/csv;charset=utf-8;' }), filename);
}
