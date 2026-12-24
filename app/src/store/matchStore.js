import { matchOutcome, settleMatch } from '../stats/matchSettle';
import { rotationFromStartZone } from '../components/court/courtZones';
import { create } from 'zustand';
import { ACTION, RESULT, SIDE, FORMAT, SET_STATUS, MATCH_STATUS, NFHS } from '../constants';
import { db } from '../db/schema';
import { useUiStore } from './uiStore';
import { getIntStorage, getBoolStorageDefaultTrue, STORAGE_KEYS } from '../utils/storage';


const emptyLineup = () =>
  Array.from({ length: 6 }, (_, i) => ({
    position:   i + 1,
    serveOrder: i + 1,
    playerId:   null,
    playerName: '',
    jersey:     '',
  }));

// Pure rotation helpers — used by rotateForward, rotateBackward, addPoint, undoLast
// serveOrder travels with the player so it stays fixed to them through rotations.
const rotateFwd = (lineup) => lineup.map((_, i) => ({
  position:      i + 1,
  serveOrder:    lineup[(i + 1) % 6].serveOrder,
  playerId:      lineup[(i + 1) % 6].playerId,
  playerName:    lineup[(i + 1) % 6].playerName,
  jersey:        lineup[(i + 1) % 6].jersey,
  positionLabel: lineup[(i + 1) % 6].positionLabel,
}));

const rotateBwd = (lineup) => lineup.map((_, i) => ({
  position:      i + 1,
  serveOrder:    lineup[(i + 5) % 6].serveOrder,
  playerId:      lineup[(i + 5) % 6].playerId,
  playerName:    lineup[(i + 5) % 6].playerName,
  jersey:        lineup[(i + 5) % 6].jersey,
  positionLabel: lineup[(i + 5) % 6].positionLabel,
}));

// Pure helper — handles libero auto-swap-in/out on rotation.
// Called only when rotate===true and liberoId is set.
// Returns updated lineup and libero tracking fields.
function autoSwapLibero(s, newLineup) {
  let lineup = newLineup;
  let { liberoOnCourt, liberoReplacedPlayerId, liberoReplacedName,
        liberoReplacedJersey, liberoReplacedPositionLabel } = s;

  if (liberoOnCourt) {
    const liberoIdx = lineup.findIndex((sl) => sl.playerId === s.liberoId);
    if (liberoIdx !== -1) {
      const liberoPos = lineup[liberoIdx].position;
      if (liberoPos >= 2 && liberoPos <= 4) {
        lineup = lineup.map((sl, i) =>
          i === liberoIdx
            ? { ...sl, playerId: liberoReplacedPlayerId, playerName: liberoReplacedName, jersey: liberoReplacedJersey, positionLabel: liberoReplacedPositionLabel }
            : sl
        );
        liberoOnCourt = false;
      }
    }
  } else if (liberoReplacedPlayerId && s.liberoName) {
    const mbIdx = lineup.findIndex((sl) => sl.playerId === liberoReplacedPlayerId);
    if (mbIdx !== -1) {
      const mbPos = lineup[mbIdx].position;
      if (mbPos === 1 || mbPos === 5 || mbPos === 6) {
        lineup = lineup.map((sl, i) =>
          i === mbIdx
            ? { ...sl, playerId: s.liberoId, playerName: s.liberoName, jersey: s.liberoJersey, positionLabel: 'L' }
            : sl
        );
        liberoOnCourt = true;
      }
    }
  }

  return { lineup, liberoOnCourt, liberoReplacedPlayerId, liberoReplacedName, liberoReplacedJersey, liberoReplacedPositionLabel };
}

// Live-only choices that have no row of their own live on the set, so a reload
// (reconstructSetState) can bring them back.
function saveOnSet(setId, patch) {
  if (setId) db.sets.update(setId, patch)?.catch?.(() => {});
}

// Replace one element in an array by id without cloning every element.
// Returns a new array with only the matching item replaced.
function replaceOneContact(arr, id, patch) {
  const idx = arr.findIndex((c) => c.id === id);
  if (idx === -1) return arr;
  return [...arr.slice(0, idx), { ...arr[idx], ...patch }, ...arr.slice(idx + 1)];
}

// Common per-set reset fields shared between resetCurrentSet() and endSet().
// Returns a fresh object each call so callers get their own {} and [] references.
const makeSetResetState = () => ({
  ourScore:                    0,
  oppScore:                    0,
  ourFudge:                    0,
  oppFudge:                    0,
  ourTimeouts:                 0,
  oppTimeouts:                 0,
  subsUsed:                    0,
  subPairs:                    {},
  exhaustedPlayerIds:          [],
  rallyCount:                  0,
  rotationNum:                 1,
  committedContacts:           [],
  committedRallies:            [],
  actionHistory:               [],
  lastSetContactId:            null,
  pendingHblk:                 null,
  lastFeedItem:                null,
  rallyPhase:                  'pre_serve',
  currentRun:                  { side: null, count: 0 },
  pointHistory:                [],
  liberoOnCourt:               false,
  liberoReplacedPlayerId:      null,
  liberoReplacedName:          '',
  liberoReplacedJersey:        '',
  liberoReplacedPositionLabel: '',
  liberoPending:               null,
  manualRotation:              null,
  pendingServeContact:         null,
  pendingAttackContact:        null,
  serveReticles:               [],
  serveReceiveFormations:      null,
  plannedSubs:                 [],
});

function checkSetWin(ourScore, oppScore, setNumber, format, lastSetScore) {
  const decidingSet = format === FORMAT.BEST_OF_3 ? 3 : 5;
  const target = setNumber === decidingSet ? (lastSetScore ?? 15) : NFHS.SET_WIN_SCORE;
  if (ourScore >= target && ourScore - oppScore >= NFHS.WIN_BY) return SIDE.US;
  if (oppScore >= target && oppScore - ourScore >= NFHS.WIN_BY) return SIDE.THEM;
  return null;
}

// Rebuild live-set state from persisted rows. Called on every LiveMatchPage
// mount so the between-sets round trip (live → set-lineup → live) and a
// mid-set app reload both land back on the true score, set number, sets-won
// tally, serve side, rotation, lineup (with subs and libero swaps replayed),
// and timeout/sub counts. Pure so it can be unit-tested.
export function reconstructSetState({
  setRow, allSets, rallies, timeoutRows, subRows,
  baseLineup, baseRotation, playersById, format, lastSetScore,
  libero1Id, libero2Id,
}) {
  const setNumber = setRow.set_number ?? 1;

  const completed  = (allSets ?? []).filter((s) => s.status === SET_STATUS.COMPLETE && s.id !== setRow.id);
  const ourSetsWon = completed.filter((s) => s.winner === SIDE.US).length;
  const oppSetsWon = completed.filter((s) => s.winner === SIDE.THEM).length;

  // Insert order (auto-increment id) is the reliable ordering; rally_number
  // can restart at 0 after a mid-set reload.
  const ordered   = [...(rallies ?? [])].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  const ourFudge  = setRow.our_fudge ?? 0;
  const oppFudge  = setRow.opp_fudge ?? 0;
  const ourScore  = ordered.filter((r) => r.point_winner === SIDE.US).length + ourFudge;
  const oppScore  = ordered.filter((r) => r.point_winner === SIDE.THEM).length + oppFudge;
  const last     = ordered[ordered.length - 1] ?? null;

  // Winner of the last rally serves next; a fresh set uses the recorded
  // serving_first choice from the lineup/setup page.
  const afterLast = last ? last.point_winner : (setRow.serving_first ?? SIDE.US);

  // Rotation: anchor on the last rally's recorded rotation (respects any
  // manual rotation resets made mid-set), advancing once if that rally was a
  // sideout win for us.
  const lastRotated = last ? (last.serve_side === SIDE.THEM && last.point_winner === SIDE.US) : false;
  // A ROT FWD/BACK tapped after the last rally isn't on any rally row yet, so
  // it wins until the next point.
  const manualRotation = setRow.manual_rotation ?? null;
  const rotatedSince   = manualRotation?.rallies === ordered.length;
  const serveSide      = (rotatedSince && manualRotation.serve_side) || afterLast;
  const rotationNum = rotatedSince ? manualRotation.rotation
    : last && last.our_rotation != null
      ? (lastRotated ? (last.our_rotation % 6) + 1 : last.our_rotation)
      : baseRotation;

  // Replay substitutions AND libero swaps together, oldest-first by
  // timestamp (rotation-independent), so the lineup reflects whoever is
  // actually on court after a reload. Libero swaps and correction subs (fixing
  // a lineup mistake — see substitutePlayer's isCorrection option) affect the
  // lineup and, for libero swaps, the libero-tracking fields below, but don't
  // count against the per-set sub limit, so both are excluded from
  // subPairs/exhaustedPlayerIds/subsUsed.
  let lineup = baseLineup;
  // A libero queued for a front-row player is replayed in time order with them.
  const liberoPending  = setRow.libero_pending ?? null;
  const allSubsOrdered = [...(subRows ?? []), ...(liberoPending ? [{ queued: liberoPending, libero_swap: true, timestamp: liberoPending.at }] : []),
    // Reset to Rotation put the starters back; earlier subs still count toward the limit.
    ...(setRow.lineup_reset_at ? [{ reset: true, libero_swap: true, timestamp: setRow.lineup_reset_at }] : [])].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
  const subsOrdered = allSubsOrdered.filter((r) => !r.libero_swap && !r.is_correction);
  const subPairs = {};
  const exhaustedPlayerIds = [];
  let liberoOnCourt               = false;
  let liberoReplacedPlayerId      = null;
  let liberoReplacedName          = '';
  let liberoReplacedJersey        = '';
  let liberoReplacedPositionLabel = '';
  // Tracks WHICH of the (up to two) dressed liberos is currently active vs.
  // benched — needed for the IHSA two-libero rule, where either of two
  // dressed players can occupy the single on-court libero role. Seeded from
  // the set's static pre-match designations; updated as libero_swap rows
  // (including a direct libero-for-libero swap) are replayed below.
  let currentLiberoId     = libero1Id ?? null;
  let currentLiberoName   = playersById?.[libero1Id]?.name ?? '';
  let currentLiberoJersey = playersById?.[libero1Id]?.jersey_number ?? '';
  let currentLibero2Id     = libero2Id ?? null;
  let currentLibero2Name   = playersById?.[libero2Id]?.name ?? '';
  let currentLibero2Jersey = playersById?.[libero2Id]?.jersey_number ?? '';
  // Their position may have been changed since, so 'L' alone doesn't tell.
  const bringsLiberoIn = (row) => row.libero_swap && (row.in_position_label === 'L'
    || (row.player_in != null && (row.player_in === libero1Id || row.player_in === libero2Id)));
  for (const row of allSubsOrdered) {
    if (row.reset) {
      lineup                      = baseLineup;
      liberoOnCourt               = false;
      liberoReplacedPlayerId      = null;
      liberoReplacedName          = '';
      liberoReplacedJersey        = '';
      liberoReplacedPositionLabel = '';
      continue;
    }
    if (row.queued) {
      if (liberoOnCourt) continue;
      const { libero_id, player_id, label } = row.queued;
      if (libero_id !== currentLiberoId) {
        currentLibero2Id     = currentLiberoId;
        currentLibero2Name   = currentLiberoName;
        currentLibero2Jersey = currentLiberoJersey;
      }
      currentLiberoId     = libero_id;
      currentLiberoName   = playersById?.[libero_id]?.name ?? '';
      currentLiberoJersey = playersById?.[libero_id]?.jersey_number ?? '';
      liberoReplacedPlayerId      = player_id;
      liberoReplacedName          = playersById?.[player_id]?.name ?? '';
      liberoReplacedJersey        = playersById?.[player_id]?.jersey_number ?? '';
      liberoReplacedPositionLabel = label ?? '';
      continue;
    }
    // Rotation auto-swaps (autoSwapLibero) are never persisted. If a libero-in
    // row arrives while the replay still has the libero on court for someone
    // else, the libero must have auto-swapped out in between — put the player
    // they replaced back first, or the libero ends up on court twice.
    if (bringsLiberoIn(row) && liberoOnCourt
        && row.player_out !== libero1Id && row.player_out !== libero2Id) {
      const lIdx = lineup.findIndex((sl) => sl.playerId === currentLiberoId);
      if (lIdx !== -1 && liberoReplacedPlayerId) {
        lineup = lineup.map((sl, i) => i === lIdx
          ? { ...sl, playerId: liberoReplacedPlayerId, playerName: liberoReplacedName, jersey: liberoReplacedJersey, positionLabel: liberoReplacedPositionLabel }
          : sl);
      }
    }
    const idx = lineup.findIndex((sl) => sl.playerId === row.player_out);
    const outSlotLabel = idx !== -1 ? lineup[idx].positionLabel : null;
    const serveOrder   = idx !== -1 ? lineup[idx].serveOrder : row.position ?? 1;
    if (idx !== -1) {
      const p = playersById?.[row.player_in];
      lineup = lineup.map((sl, i) => i === idx
        ? { ...sl, playerId: row.player_in, playerName: p?.name ?? '', jersey: p?.jersey_number ?? '', positionLabel: row.in_position_label || p?.position || sl.positionLabel }
        : sl);
    }
    if (row.libero_swap) {
      if (bringsLiberoIn(row)) {
        const pIn = playersById?.[row.player_in];
        liberoOnCourt = true;
        // If the incoming player is the OTHER dressed libero, they swap places
        // (this covers both a fresh swap-in of libero #2 and a direct
        // libero-for-libero swap while one was already on court).
        if (row.player_in !== currentLiberoId) {
          currentLibero2Id     = currentLiberoId;
          currentLibero2Name   = currentLiberoName;
          currentLibero2Jersey = currentLiberoJersey;
        }
        currentLiberoId     = row.player_in;
        currentLiberoName   = pIn?.name ?? '';
        currentLiberoJersey = pIn?.jersey_number ?? '';

        // Only a genuine "libero replaces a non-libero back-row player" swap
        // updates who they replaced — a direct libero-for-libero swap leaves
        // that memory untouched so swapping back out still restores the
        // right original player.
        const outWasDesignatedLibero = row.player_out === libero1Id || row.player_out === libero2Id;
        if (!outWasDesignatedLibero) {
          const p = playersById?.[row.player_out];
          liberoReplacedPlayerId      = row.player_out;
          liberoReplacedName          = p?.name ?? '';
          liberoReplacedJersey        = p?.jersey_number ?? '';
          liberoReplacedPositionLabel = outSlotLabel || p?.position || '';
        }
      } else if (row.auto_swap) {
        // Rotation auto-swap-out: live play keeps the pairing so the libero
        // auto-returns when that player rotates to the back row again.
        liberoOnCourt = false;
      } else {
        liberoOnCourt               = false;
        liberoReplacedPlayerId      = null;
        liberoReplacedName          = '';
        liberoReplacedJersey        = '';
        liberoReplacedPositionLabel = '';
      }
      continue;
    }
    if (row.is_correction) continue;
    if (subPairs[row.player_in] === serveOrder) exhaustedPlayerIds.push(row.player_out, row.player_in);
    subPairs[row.player_out] = serveOrder;
    subPairs[row.player_in]  = serveOrder;
  }
  const rotOffset = ((rotationNum - baseRotation) % 6 + 6) % 6;
  for (let i = 0; i < rotOffset; i++) lineup = rotateFwd(lineup);
  // Same unsaved auto-swap: a libero rotated into the front row was already
  // swapped back out live, so mirror that here.
  if (liberoOnCourt && currentLiberoId) {
    ({ lineup, liberoOnCourt } = autoSwapLibero({
      liberoOnCourt, liberoId: currentLiberoId, liberoName: currentLiberoName, liberoJersey: currentLiberoJersey,
      liberoReplacedPlayerId, liberoReplacedName, liberoReplacedJersey, liberoReplacedPositionLabel,
    }, lineup));
  }

  let currentRun = { side: null, count: 0 };
  if (last) {
    let count = 0;
    for (let i = ordered.length - 1; i >= 0 && ordered[i].point_winner === last.point_winner; i--) count++;
    currentRun = { side: last.point_winner, count: Math.min(25, count) };
  }

  return {
    setNumber,
    ourSetsWon, oppSetsWon,
    ourScore, oppScore,
    ourFudge, oppFudge,
    rallyCount:  ordered.length,
    serveSide,
    rotationNum,
    lineup,
    ourTimeouts: (timeoutRows ?? []).filter((t) => t.side === SIDE.US).length,
    oppTimeouts: (timeoutRows ?? []).filter((t) => t.side === SIDE.THEM).length,
    subsUsed:    subsOrdered.length,
    subPairs,
    exhaustedPlayerIds,
    liberoOnCourt, liberoReplacedPlayerId, liberoReplacedName, liberoReplacedJersey, liberoReplacedPositionLabel,
    liberoPending, manualRotation,
    liberoId: currentLiberoId, liberoName: currentLiberoName, liberoJersey: currentLiberoJersey,
    libero2Id: currentLibero2Id, libero2Name: currentLibero2Name, libero2Jersey: currentLibero2Jersey,
    committedRallies: ordered.map((r) => ({
      set_id:           r.set_id,
      rally_number:     r.rally_number,
      serve_side:       r.serve_side,
      point_winner:     r.point_winner,
      our_rotation:     r.our_rotation,
      server_player_id: r.server_player_id ?? null,
    })),
    pointHistory: ordered.map((r) => ({ side: r.point_winner })),
    currentRun,
    // Recovers the "app died right as the set ended" case by re-prompting
    pendingSetWin: checkSetWin(ourScore, oppScore, setNumber, format, lastSetScore),
  };
}

const OPP_REASON = {
  K:   { action: ACTION.ATTACK, result: RESULT.KILL,                pointSide: SIDE.THEM, feedLabel: 'Opp Kill'        },
  BLK: { action: ACTION.BLOCK,  result: RESULT.SOLO,                pointSide: SIDE.THEM, feedLabel: 'Opp Block'       },
  SE:  { action: ACTION.SERVE,  result: RESULT.ERROR,               pointSide: SIDE.US,   feedLabel: '+1 Opp Srv Err'  },
  AE:  { action: ACTION.ATTACK, result: RESULT.ERROR,               pointSide: SIDE.US,   feedLabel: '+1 Opp Atk Err'  },
  BHE: { action: ACTION.ERROR,  result: RESULT.BALL_HANDLING_ERROR, pointSide: SIDE.US,   feedLabel: '+1 Opp BHE'      },
  NET: { action: ACTION.ERROR,  result: RESULT.NET_TOUCH,           pointSide: SIDE.US,   feedLabel: '+1 Opp Net'      },
  ROT: { action: ACTION.ERROR,  result: RESULT.ROTATION_ERROR,      pointSide: SIDE.US,   feedLabel: '+1 Opp ROT'      },
};

function getStatLabel(action, result, lastName) {
  switch (action) {
    case 'attack':
      if (result === 'kill')    return `+1 ${lastName} Kill`;
      if (result === 'error')   return `${lastName} Atk Err`;
      if (result === 'blocked') return `${lastName} Blocked`;
      return `${lastName} Attack`;
    case 'serve':
      if (result === 'ace')   return `+1 ${lastName} Ace`;
      if (result === 'error') return `${lastName} Serve Err`;
      return `${lastName} Serve`;
    case 'dig':    return `${lastName} Dig`;
    case 'block':
      if (result === 'solo')   return `+1 ${lastName} Solo Blk`;
      if (result === 'assist') return `+1 ${lastName} Blk Ast`;
      if (result === 'touch')  return `${lastName} Touch`;
      return `${lastName} Block`;
    case 'pass':   return `${lastName} Pass ${result}`;
    case 'set':
      if (result === 'ball_handling_error') return `${lastName} BHE`;
      return `${lastName} Set`;
    case 'error':
      if (result === 'lift')   return `${lastName} Lift`;
      if (result === 'double') return `${lastName} Dbl`;
      if (result === 'net')    return `${lastName} Net`;
      return `${lastName} Error`;
    case 'freeball_receive':
      if (result === 'free_ball_error') return `${lastName} Free Err`;
      return `${lastName} FB Rec`;
    case 'freeball_send':     return `${lastName} FB Send`;
    default:       return `${lastName} ${action}`;
  }
}

function setFeed(setFn, label) {
  const id = Date.now();
  setFn({ lastFeedItem: { label, id } });
}

// When a contact action also caused a point (causedPoint set), undo both in one step.
// Returns { finalRest, pointUpdates } — pointUpdates is {} when no linked point is found.
// `later` queues the saves (see undoLast).
function resolveLinkedPoint(s, action, rest, later) {
  if (!action.causedPoint || !rest.length) return { finalRest: rest, pointUpdates: {} };
  const pa = rest[0];
  if (pa.type !== 'point_us' && pa.type !== 'point_them') return { finalRest: rest, pointUpdates: {} };
  later(deleteRallyOf(pa));
  if (pa.type === 'point_us') later(() => deleteAutoSwap(s.currentSetId, pa.autoSwapTs));
  const base = {
    rallyPhase:       pa.prevRallyPhase ?? 'pre_serve',
    serveSide:        pa.prevServeSide,
    rallyCount:       Math.max(0, s.rallyCount - 1),
    currentRun:       pa.prevRun ?? { side: null, count: 0 },
    pointHistory:     s.pointHistory.slice(0, -1),
    committedRallies: s.committedRallies.slice(0, -1),
    pendingSetWin:    null,
    pendingHblk:      null,
  };
  if (pa.type === 'point_us') {
    return {
      finalRest: rest.slice(1),
      pointUpdates: {
        ...base,
        ourScore:    Math.max(0, s.ourScore - 1),
        lineup:      pa.prevLineup,
        rotationNum: pa.prevRotation,
        ...(pa.prevLiberoOnCourt !== undefined && {
          liberoOnCourt:               pa.prevLiberoOnCourt,
          liberoReplacedPlayerId:      pa.prevLiberoReplacedPlayerId ?? null,
          liberoReplacedName:          pa.prevLiberoReplacedName ?? '',
          liberoReplacedJersey:        pa.prevLiberoReplacedJersey ?? '',
          liberoReplacedPositionLabel: pa.prevLiberoReplacedPositionLabel ?? '',
        }),
      },
    };
  }
  return {
    finalRest: rest.slice(1),
    pointUpdates: { ...base, oppScore: Math.max(0, s.oppScore - 1) },
  };
}

// Rotation auto-swaps (autoSwapLibero) used to live only in memory, so a reload
// replayed a wrong court. Persist each one as a libero_swap row tagged
// auto_swap; undo finds it again by set + timestamp. Returns that timestamp,
// or null when the rotation didn't swap anyone.
function persistAutoSwap(s, beforeLineup, afterLineup) {
  const idx = afterLineup.findIndex((sl, i) => sl.playerId !== beforeLineup[i]?.playerId);
  if (idx === -1 || !s.currentSetId) return null;
  const ts = Date.now();
  db.substitutions.add({
    set_id:            s.currentSetId,
    rally_number:      s.rallyCount,
    player_out:        beforeLineup[idx].playerId,
    player_in:         afterLineup[idx].playerId,
    position:          idx + 1,
    libero_swap:       true,
    auto_swap:         true,
    in_position_label: afterLineup[idx].positionLabel,
    timestamp:         ts,
  }).catch(() => {});
  return ts;
}

async function deleteAutoSwap(setId, ts) {
  if (!setId || ts == null) return;
  await db.substitutions.where('set_id').equals(setId)
    .filter((r) => r.auto_swap === true && r.timestamp === ts).delete();
}

// Snapshot taken before a manual rotation — everything that changes the lineup
// is on the undo stack, so restoring it on undo is exact.
const rotateUndoEntry = (s, dir) => ({
  type:                            'rotate',
  dir,
  prevLineup:                      s.lineup,
  prevRotation:                    s.rotationNum,
  prevManualRotation:              s.manualRotation,
  prevLiberoOnCourt:               s.liberoOnCourt,
  prevLiberoReplacedPlayerId:      s.liberoReplacedPlayerId,
  prevLiberoReplacedName:          s.liberoReplacedName,
  prevLiberoReplacedJersey:        s.liberoReplacedJersey,
  prevLiberoReplacedPositionLabel: s.liberoReplacedPositionLabel,
});

// Short "what did UNDO just reverse" message for the toast.
export function describeUndo(s, action, rest) {
  const nameOf = (id) => s.lineup.find((sl) => sl.playerId === id)?.playerName
    || s.playerNicknames?.[id] || '';
  const pointToo = action.causedPoint && ['point_us', 'point_them'].includes(rest[0]?.type) ? ' + point' : '';
  switch (action.type) {
    case 'contact': {
      const c = s.committedContacts.find((x) => x.id === action.contactId);
      if (!c) return `Undid stat${pointToo}`;
      const what = [c.action, c.result].filter(Boolean).join(' ').replace(/_/g, ' ').toUpperCase();
      const who  = nameOf(c.player_id);
      return `Undid ${what}${who ? ` — ${who}` : ''}${pointToo}`;
    }
    case 'blocked_attack': return `Undid blocked attack${pointToo}`;
    case 'hblk_contact':   return `Undid block${pointToo}`;
    case 'opp_contact':    return `Undid opponent stat${pointToo}`;
    case 'point_us':       return 'Undid point for us';
    case 'point_them':     return 'Undid opponent point';
    case 'timeout':        return 'Undid timeout';
    case 'sub': {
      const inName = nameOf(action.inPlayerId);
      return inName && action.prevName ? `Undid sub: ${inName} in for ${action.prevName}` : 'Undid substitution';
    }
    case 'libero_swap':    return 'Undid libero swap';
    case 'libero_queue':   return 'Undid queued libero';
    case 'fudge':          return 'Undid score adjustment';
    case 'rotate':         return action.dir === 'back' ? 'Undid ROT BACK' : 'Undid ROT FWD';
    default:               return 'Undid last action';
  }
}

function manualRotate(get, set, dir) {
  const s = get();
  const lineup = dir === 'fwd' ? rotateFwd(s.lineup) : rotateBwd(s.lineup);
  const rotationNum = dir === 'fwd' ? (s.rotationNum % 6) + 1 : ((s.rotationNum - 2 + 6) % 6) + 1;
  const swapped = s.liberoId ? autoSwapLibero(s, lineup) : { lineup };
  const autoSwapTs = swapped.lineup !== lineup ? persistAutoSwap(s, lineup, swapped.lineup) : null;
  const manualRotation = { rotation: rotationNum, rallies: s.rallyCount, serve_side: s.serveSide };
  saveOnSet(s.currentSetId, { manual_rotation: manualRotation });
  set({
    actionHistory: [{ ...rotateUndoEntry(s, dir), autoSwapTs }, ...s.actionHistory],
    rotationNum,
    manualRotation,
    ...swapped,
  });
}

// actionKey → Promise<rallyId|null> for rally rows still being written.
// A fast UNDO right after a point would otherwise see rallyId: null, skip the
// DB delete, and leave a ghost point that reappears on reload.
const pendingRallyWrites = new Map();
async function rallyIdFor(pa) {
  if (pa.rallyId) return pa.rallyId;
  const pending = pa._actionKey ? pendingRallyWrites.get(pa._actionKey) : null;
  return pending ? await pending : null;
}

// Looks the row up right away and returns the delete to run later: by then the
// write may have finished and left the map, and the row would be missed.
function deleteRallyOf(pa) {
  const pendingId = rallyIdFor(pa);
  return async () => {
    const id = await pendingId;
    if (id) await db.rallies.delete(id);
  };
}

// Same idea for subs and libero swaps: undo entry → Promise<subId|null> while its row is
// still being written, so an instant UNDO can still find the row to delete.
const pendingSwapWrites = new Map();
async function deleteSwapOf(action) {
  const id = action.subId ?? await pendingSwapWrites.get(action._actionKey);
  if (id != null) await db.substitutions.delete(id);
}

// A stat that was on the list before a save and is gone after it was undone (unless
// the set has moved on, which empties the list).
const undoneMeanwhile = (get, contact) => get().currentSetId === contact.set_id
  && !get().committedContacts.some((c) => c.id === contact.id);

const pushAction = (get, set, entry) => {
  const prev = get().actionHistory;
  set({ actionHistory: [entry, ...prev] });
};

// Stats and timeouts: undo entry → { ids, undone } while the rows are still being
// written. The entry goes on the undo list BEFORE the save, so whatever is tapped
// while it saves lands on top of it, in the order the coach tapped.
// `write` resolves to the ids to fill in on the entry, or null when it failed.
// Resolves to { ids, undone }; a failed save takes its entry off the list again.
const pendingStatWrites = new Map();
async function pushWhileSaving(get, set, entry, write) {
  const actionKey = Symbol(entry.type);
  pushAction(get, set, { ...entry, _actionKey: actionKey });
  const pending = { ids: write().catch(() => null), undone: false };
  pendingStatWrites.set(actionKey, pending);
  const ids = await pending.ids;
  pendingStatWrites.delete(actionKey);
  set((cur) => ({
    actionHistory: ids
      ? cur.actionHistory.map((a) => (a._actionKey === actionKey ? { ...a, ...ids } : a))
      : cur.actionHistory.filter((a) => a._actionKey !== actionKey),
  }));
  return { ids, undone: pending.undone };
}

// For undo: marks a save still under way as undone, and returns how to get its ids.
function savedIdsOf(action) {
  const pending = pendingStatWrites.get(action._actionKey);
  if (!pending) return async () => action;
  pending.undone = true;
  return async () => (await pending.ids) ?? {};
}

// A position fix isn't an undo step, so the lineups remembered for UNDO must learn
// it too, or undoing something older would put the old position back on screen.
function relabelUndoEntry(entry, playerId, label) {
  const next = { ...entry };
  const fix = (idKey, labelKey) => { if (next[idKey] === playerId) next[labelKey] = label; };
  if (next.prevLineup) next.prevLineup = relabelLineup(next.prevLineup, playerId, label);
  if (next.outSlot?.playerId === playerId) next.outSlot = { ...next.outSlot, positionLabel: label };
  fix('prevPlayerId', 'prevPositionLabel');
  fix('prevReplacedId', 'prevReplacedPositionLabel');
  fix('prevLiberoReplacedPlayerId', 'prevLiberoReplacedPositionLabel');
  if (next.prev?.liberoReplacedPlayerId === playerId) {
    next.prev = { ...next.prev, liberoReplacedPositionLabel: label };
  }
  if (next.prev?.liberoPending?.player_id === playerId) {
    next.prev = { ...next.prev, liberoPending: { ...next.prev.liberoPending, label } };
  }
  return next;
}
const relabelLineup = (lineup, playerId, label) =>
  lineup.map((sl) => (sl.playerId === playerId ? { ...sl, positionLabel: label } : sl));

const INITIAL_STATE = {
  matchId:               null,
  teamId:                null,
  currentSetId:          null,
  setNumber:             1,

  ourScore:              0,
  oppScore:              0,
  ourFudge:              0,
  oppFudge:              0,
  ourSetsWon:            0,
  oppSetsWon:            0,

  serveSide:             SIDE.US,
  lineup:                emptyLineup(),
  ourTimeouts:           0,
  oppTimeouts:           0,
  subsUsed:              0,
  maxSubsPerSet:         NFHS.MAX_SUBS_PER_SET,
  subPairs:              {}, // { [playerId]: serveOrder } — permanent per-set pairing (serve order, not court spot: spots rotate)
  exhaustedPlayerIds:    [], // players who have completed their one allowed return sub

  teamJerseyColor:       'black',
  liberoJerseyColor:     'black',

  liberoId:              null,
  liberoName:            '',
  liberoJersey:          '',
  libero2Id:             null, // second dressed libero (IHSA two-libero rule), if designated
  libero2Name:           '',
  libero2Jersey:         '',
  liberoOnCourt:         false,
  liberoReplacedPlayerId:      null,
  liberoReplacedName:          '',
  liberoReplacedJersey:        '',
  liberoReplacedPositionLabel: '',
  liberoPending:         null, // { libero_id, player_id, label, at } — libero queued for a front-row player (saved on the set)
  manualRotation:        null, // { rotation, rallies } — last ROT FWD/BACK and the rally count it happened at (saved on the set)

  committedContacts:     [],   // in-memory mirror of Dexie contacts for live stats
  committedRallies:      [],   // in-memory mirror of Dexie rallies for current set
  rallyCount:            0,
  rotationNum:           1,

  actionHistory:         [],   // array of up to 10 action descriptors, newest first
  lastSetContactId:      null, // id of the most recent SET contact this set (O(1) assist lookup)
  pendingHblk:           null, // { playerId } | null — waiting for block assist partner
  lastFeedItem:          null, // { label: string, id: number }
  rallyPhase:            'pre_serve', // 'pre_serve' | 'in_rally'
  currentRun:            { side: null, count: 0 }, // current consecutive-point streak
  pointHistory:          [], // { side: 'us'|'them' }[] — one entry per point this set
  pendingSetWin:         null, // 'us' | 'them' | null — set win detected, awaiting confirmation
  format:                null, // 'best_of_3' | 'best_of_5'
  lastSetScore:          15,   // win score for the deciding set (15 or 25)
  playerNicknames:       {},   // { [playerId]: nickname string } — populated at lineup load
  pendingServeContact:   null, // { contactId, result } | null — triggers serve zone modal
  pendingAttackContact:  null, // { contactId, result, player_id, needsLanding } | null — triggers attack shot modal
  serveReticles:         [],   // [{ contactId, result, court_x, court_y, zone }]

  serveReceiveFormations: null, // { [rotationNum]: number[6] } | null — soIdx per grid cell
  plannedSubs:            [],   // [{ rotation, player_out_so, player_in_id }]
  _undoInFlight:          false, // guard against concurrent undo taps
  _hblkInFlight:          false, // guard against concurrent HBLK double-taps
};

export const useMatchStore = create((set, get) => ({
  ...INITIAL_STATE,

  setMatch:   (matchId, setId, teamId, format, lastSetScore) => {
    const saved = getIntStorage(STORAGE_KEYS.MAX_SUBS);
    const maxSubsPerSet = !isNaN(saved) && saved > 0 ? saved : NFHS.MAX_SUBS_PER_SET;
    set({ matchId, currentSetId: setId, teamId, format, lastSetScore: lastSetScore ?? 15, maxSubsPerSet });
  },
  resetMatch: () => {
    set(INITIAL_STATE);
  },

  setLineup:          (lineup, rotationNum) => set({ lineup, ...(rotationNum !== undefined ? { rotationNum } : {}) }),
  setPlayerNicknames: (map)    => set({ playerNicknames: map }),
  setTeamJerseyColor:   (color) => {
    set({ teamJerseyColor: color });
    const { matchId } = get();
    if (matchId) db.matches.update(matchId, { team_jersey_color: color }).catch(() => {});
  },
  setLiberoJerseyColor: (color) => {
    set({ liberoJerseyColor: color });
    const { matchId } = get();
    if (matchId) db.matches.update(matchId, { libero_jersey_color: color }).catch(() => {});
  },
  setLibero:  (liberoId, name, jersey) => set({ liberoId, liberoName: name ?? '', liberoJersey: jersey ?? '' }),
  setLibero2: (libero2Id, name, jersey) => set({ libero2Id, libero2Name: name ?? '', libero2Jersey: jersey ?? '' }),

  // Manual rotation nudges also need to trigger the libero auto-swap check —
  // e.g. a pending libero (queued for a front-row player) becomes due the
  // moment that player's slot is manually rotated into the back row.
  // Both go on the undo stack so a mis-tap can be undone, and so undoing an
  // earlier sub/libero swap never sees a lineup that moved behind its back.
  rotateForward:  () => manualRotate(get, set, 'fwd'),
  rotateBackward: () => manualRotate(get, set, 'back'),

  // Fix a player's position mid-set. Updates the live lineup AND saves it to
  // the DB (starter → lineups row; everyone → the rows that brought them in) so
  // the correction survives a reload, syncs, and feeds position-based stats.
  setPositionLabel: (playerId, label) => {
    set((s) => ({
      lineup:        relabelLineup(s.lineup, playerId, label),
      actionHistory: s.actionHistory.map((a) => relabelUndoEntry(a, playerId, label)),
      ...(s.liberoReplacedPlayerId === playerId ? { liberoReplacedPositionLabel: label } : {}),
    }));
    const { currentSetId: setId, liberoPending } = get();
    if (!setId || !playerId) return;
    if (liberoPending?.player_id === playerId) { // the queued libero swap remembers it too
      set({ liberoPending: { ...liberoPending, label } });
      saveOnSet(setId, { libero_pending: { ...liberoPending, label } });
    }
    (async () => {
      try {
        const starters = await db.lineups.where('set_id').equals(setId).filter((r) => r.player_id === playerId).toArray();
        const subsIn = await db.substitutions.where('set_id').equals(setId).filter((r) => r.player_in === playerId).toArray();
        await Promise.all(starters.map((r) => db.lineups.update(r.id, { position_label: label })));
        // Every time they came in, or a reload would replay the old position.
        await Promise.all(subsIn.map((r) => db.substitutions.update(r.id, { in_position_label: label })));
      } catch (err) {
        console.error('[setPositionLabel] failed to save position', err);
      }
    })();
  },

  addPoint: async (side) => {
    const s = get();
    let { ourScore, oppScore, serveSide, lineup, setNumber, rallyCount, rotationNum } = s;
    let rotate       = false;
    let newServeSide = serveSide;

    if (side === SIDE.US) {
      ourScore += 1;
      if (serveSide === SIDE.THEM) { newServeSide = SIDE.US; rotate = true; }
    } else {
      oppScore += 1;
      if (serveSide === SIDE.US) { newServeSide = SIDE.THEM; }
    }

    // ── Commit score immediately ───────────────────────────────────────────
    // This MUST be the first set() call. Everything below can theoretically
    // throw (rotation math, libero swap, DB write) — the score must survive
    // any of those failures. Two set() calls = two renders, but that is
    // infinitely better than the score not updating at all.
    set({ ourScore, oppScore });

    // ── Rotation / libero / run calculations ──────────────────────────────
    const prevRun  = s.currentRun ?? { side: null, count: 0 };
    const newRun   = prevRun.side === side
      ? { side, count: Math.min(25, prevRun.count + 1) }
      : { side, count: 1 };

    const newRotationNum = rotate ? (rotationNum % 6) + 1 : rotationNum;
    let newLineup = rotate ? rotateFwd(lineup) : lineup;

    // Auto libero swap — only on rotations where we have a designated libero
    const liberoState = (rotate && s.liberoId)
      ? autoSwapLibero(s, newLineup)
      : {
          lineup:                      newLineup,
          liberoOnCourt:               s.liberoOnCourt,
          liberoReplacedPlayerId:      s.liberoReplacedPlayerId,
          liberoReplacedName:          s.liberoReplacedName,
          liberoReplacedJersey:        s.liberoReplacedJersey,
          liberoReplacedPositionLabel: s.liberoReplacedPositionLabel,
        };
    const { lineup: finalLineup, liberoOnCourt, liberoReplacedPlayerId,
            liberoReplacedName, liberoReplacedJersey, liberoReplacedPositionLabel } = liberoState;
    const autoSwapTs = finalLineup !== newLineup ? persistAutoSwap(s, newLineup, finalLineup) : null;

    // ── Action history entry (for undo) ───────────────────────────────────
    const actionKey = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    if (side === SIDE.US) {
      pushAction(get, set, {
        type:                        'point_us',
        rallyId:                     null,
        _actionKey:                  actionKey,
        prevServeSide:               serveSide,
        prevRallyPhase:              s.rallyPhase,
        prevLineup:                  lineup,
        prevRotation:                rotationNum,
        prevRun,
        autoSwapTs,
        prevLiberoOnCourt:               s.liberoOnCourt,
        prevLiberoReplacedPlayerId:      s.liberoReplacedPlayerId,
        prevLiberoReplacedName:          s.liberoReplacedName,
        prevLiberoReplacedJersey:        s.liberoReplacedJersey,
        prevLiberoReplacedPositionLabel: s.liberoReplacedPositionLabel,
      });
    } else {
      pushAction(get, set, {
        type:           'point_them',
        rallyId:        null,
        _actionKey:     actionKey,
        prevServeSide:  serveSide,
        prevRallyPhase: s.rallyPhase,
        prevRun,
      });
    }

    // ── Full state update (rotation, libero, rally metadata) ──────────────
    set({
      rallyPhase:    'pre_serve',
      pendingHblk:   null, // rally over: a block still waiting for its partner is dropped
      serveSide:     newServeSide,
      lineup:        finalLineup,
      rallyCount:    rallyCount + 1,
      rotationNum:   newRotationNum,
      currentRun:    newRun,
      pointHistory:  [...s.pointHistory, { side }],
      liberoOnCourt,
      liberoReplacedPlayerId,
      liberoReplacedName,
      liberoReplacedJersey,
      liberoReplacedPositionLabel,
      committedRallies: [...s.committedRallies, {
        set_id:            s.currentSetId,
        rally_number:      rallyCount,
        serve_side:        serveSide,
        point_winner:      side,
        our_rotation:      rotationNum,
        server_player_id:  serveSide === SIDE.US ? finalLineup[0]?.playerId ?? null : null,
      }],
    });

    const winner = checkSetWin(ourScore, oppScore, setNumber, s.format, s.lastSetScore);
    if (winner) set({ pendingSetWin: winner });

    // 3. Persist rally to DB — best effort. The score is already committed to
    //   Zustand state above and must NOT be rolled back on failure: a dropped
    //   rally row only breaks undo for that point, while a score rollback would
    //   corrupt the live scoreboard in a way the user can't recover from.
    const rallyWrite = db.rallies.add({
        set_id:            s.currentSetId,
        rally_number:      rallyCount,
        serve_side:        serveSide,
        point_winner:      side,
        our_rotation:      rotationNum,
        server_player_id:  serveSide === SIDE.US ? finalLineup[0]?.playerId ?? null : null,
        timestamp:         Date.now(),
      }).catch(() => null);
    pendingRallyWrites.set(actionKey, rallyWrite);
    try {
      const rallyId = await rallyWrite;
      if (rallyId == null) return;

      // Backfill real rallyId so undo can delete the correct row
      set((cur) => ({
        actionHistory: cur.actionHistory.map((a) =>
          a._actionKey === actionKey ? { ...a, rallyId } : a
        ),
      }));
    } finally {
      // Rally write failed → score stays as-is; undo for this point can't
      // delete a row, but the live score is correct.
      pendingRallyWrites.delete(actionKey);
    }
  },

  clearPendingSetWin: () => set({ pendingSetWin: null }),

  // Manually adjust home (us) or away (them) score by +1 or -1.
  // Used to correct scoring errors. Clamps at 0, checks set-win, fully undoable.
  // Persisted on the set row (our_fudge/opp_fudge) so it survives a reload —
  // reconstructSetState adds it back on top of the rally-counted score.
  fudgeScore: (side, delta) => {
    const s = get();
    if (side === SIDE.US) {
      const next = Math.max(0, s.ourScore + delta);
      if (next === s.ourScore) return;
      const effectiveDelta = next - s.ourScore;
      const nextFudge = s.ourFudge + effectiveDelta;
      set((cur) => ({
        ourScore:      next,
        ourFudge:      nextFudge,
        actionHistory: [{ type: 'fudge', side, delta: effectiveDelta }, ...cur.actionHistory],
        lastFeedItem:  { label: `Score adj: ${delta > 0 ? '+' : ''}${delta} (Us)`, id: Date.now() },
      }));
      const winner = checkSetWin(next, s.oppScore, s.setNumber, s.format, s.lastSetScore);
      if (winner) set({ pendingSetWin: winner });
      if (s.currentSetId) db.sets.update(s.currentSetId, { our_fudge: nextFudge }).catch(() => {});
    } else {
      const next = Math.max(0, s.oppScore + delta);
      if (next === s.oppScore) return;
      const effectiveDelta = next - s.oppScore;
      const nextFudge = s.oppFudge + effectiveDelta;
      set((cur) => ({
        oppScore:      next,
        oppFudge:      nextFudge,
        actionHistory: [{ type: 'fudge', side, delta: effectiveDelta }, ...cur.actionHistory],
        lastFeedItem:  { label: `Score adj: ${delta > 0 ? '+' : ''}${delta} (Opp)`, id: Date.now() },
      }));
      const winner = checkSetWin(s.ourScore, next, s.setNumber, s.format, s.lastSetScore);
      if (winner) set({ pendingSetWin: winner });
      if (s.currentSetId) db.sets.update(s.currentSetId, { opp_fudge: nextFudge }).catch(() => {});
    }
  },

  undoLast: async () => {
    // Guard against concurrent taps: two async undo calls racing on the same
    // actionHistory[0] would double-delete the same DB row and corrupt state.
    if (get()._undoInFlight) return;
    set({ _undoInFlight: true });

    const s = get();
    if (!s.actionHistory.length) { set({ _undoInFlight: false }); return; }
    const [action, ...rest] = s.actionHistory;
    const undoMessage = describeUndo(s, action, rest);

    // Put the screen back first, in one go, and only then touch the database. If
    // we waited on a save in between, a point tapped in that moment would be
    // wiped off the screen (but stay saved) when `s` is written back.
    const saves = [];
    const later = (save) => saves.push(save);
    const savedIds = savedIdsOf(action);
    const deleteContact = (field) => later(async () => {
      const id = (await savedIds())[field];
      if (id != null) await db.contacts.delete(id);
    });

    try {

    switch (action.type) {

      case 'contact': {
        deleteContact('contactId');
        if (action.assistContactId) {
          later(() => db.contacts.delete(action.assistContactId));
        }
        const { finalRest: cRest, pointUpdates: cPt } = resolveLinkedPoint(s, action, rest, later);
        set({
          actionHistory:     cRest,
          committedContacts: s.committedContacts
            .filter(c => c.id !== action.contactId && c.id !== action.assistContactId),
          lastFeedItem: null,
          rallyPhase: cPt.rallyPhase ?? action.prevRallyPhase ?? 'pre_serve',
          ...(s.lastSetContactId === action.contactId ? { lastSetContactId: null } : {}),
          serveReticles: s.serveReticles.filter(r => r.contactId !== action.contactId),
          pendingServeContact: s.pendingServeContact?.contactId === action.contactId
            ? null : s.pendingServeContact,
          pendingAttackContact: s.pendingAttackContact?.contactId === action.contactId
            ? null : s.pendingAttackContact,
          ...cPt,
        });
        break;
      }

      // Blocked attack: AE contact for home player + opp BLK contact bundled together.
      case 'blocked_attack': {
        deleteContact('contactId');
        if (action.blkContactId) later(() => db.contacts.delete(action.blkContactId));
        const { finalRest: bRest, pointUpdates: bPt } = resolveLinkedPoint(s, action, rest, later);
        set({
          actionHistory:     bRest,
          committedContacts: s.committedContacts
            .filter(c => c.id !== action.contactId && c.id !== action.blkContactId),
          lastFeedItem: null,
          rallyPhase: bPt.rallyPhase ?? action.prevRallyPhase ?? 'pre_serve',
          pendingAttackContact: s.pendingAttackContact?.contactId === action.contactId
            ? null : s.pendingAttackContact,
          ...bPt,
        });
        break;
      }

      case 'hblk_contact': {
        deleteContact('contactId1');
        deleteContact('contactId2');
        const { finalRest: hRest, pointUpdates: hPt } = resolveLinkedPoint(s, action, rest, later);
        set({
          actionHistory:     hRest,
          committedContacts: s.committedContacts
            .filter(c => c.id !== action.contactId1 && c.id !== action.contactId2),
          lastFeedItem: null,
          ...hPt,
        });
        break;
      }

      case 'opp_contact': {
        deleteContact('contactId');
        const { finalRest: oRest, pointUpdates: oPt } = resolveLinkedPoint(s, action, rest, later);
        set({
          actionHistory:     oRest,
          committedContacts: s.committedContacts.filter(c => c.id !== action.contactId),
          lastFeedItem:      null,
          ...oPt,
        });
        break;
      }

      case 'point_us': {
        later(deleteRallyOf(action));
        later(() => deleteAutoSwap(s.currentSetId, action.autoSwapTs));
        set({
          actionHistory:    rest,
          ourScore:         Math.max(0, s.ourScore - 1),
          serveSide:        action.prevServeSide,
          rallyPhase:       action.prevRallyPhase ?? 'pre_serve',
          lineup:           action.prevLineup,
          rotationNum:      action.prevRotation,
          rallyCount:       Math.max(0, s.rallyCount - 1),
          pendingHblk:      null,
          lastFeedItem:     null,
          pendingSetWin:    null, // clear any set-win triggered by the undone point
          currentRun:       action.prevRun ?? { side: null, count: 0 },
          pointHistory:     s.pointHistory.slice(0, -1),
          committedRallies: s.committedRallies.slice(0, -1),
          ...(action.prevLiberoOnCourt !== undefined && {
            liberoOnCourt:               action.prevLiberoOnCourt,
            liberoReplacedPlayerId:      action.prevLiberoReplacedPlayerId ?? null,
            liberoReplacedName:          action.prevLiberoReplacedName ?? '',
            liberoReplacedJersey:        action.prevLiberoReplacedJersey ?? '',
            liberoReplacedPositionLabel: action.prevLiberoReplacedPositionLabel ?? '',
          }),
        });
        break;
      }

      case 'point_them': {
        later(deleteRallyOf(action));
        if (action.ratedContactId) later(() => get().setDigRating(action.ratedContactId, null));
        set({
          actionHistory:    rest,
          oppScore:         Math.max(0, s.oppScore - 1),
          serveSide:        action.prevServeSide,
          rallyPhase:       action.prevRallyPhase ?? 'pre_serve',
          rallyCount:       Math.max(0, s.rallyCount - 1),
          pendingHblk:      null,
          lastFeedItem:     null,
          pendingSetWin:    null, // clear any set-win triggered by the undone point
          currentRun:       action.prevRun ?? { side: null, count: 0 },
          pointHistory:     s.pointHistory.slice(0, -1),
          committedRallies: s.committedRallies.slice(0, -1),
        });
        break;
      }

      case 'timeout': {
        if (action.side === SIDE.US)
          set({ actionHistory: rest, ourTimeouts: Math.max(0, s.ourTimeouts - 1) });
        else
          set({ actionHistory: rest, oppTimeouts: Math.max(0, s.oppTimeouts - 1) });
        savedIds()
          .then(({ timeoutId }) => (timeoutId != null ? db.timeouts.delete(timeoutId) : null))
          .catch(() => {});
        break;
      }

      case 'sub': {
        later(() => deleteSwapOf(action));
        // Find the incoming player by id — a manual ROT FWD/BACK since the sub
        // isn't on the undo stack, so the original slot index may be stale.
        const inIdx   = action.inPlayerId != null ? s.lineup.findIndex((sl) => sl.playerId === action.inPlayerId) : -1;
        const undoIdx = inIdx !== -1 ? inIdx : action.slotIdx;
        const newLineup = s.lineup.map((sl, i) =>
          i === undoIdx
            ? { ...sl, playerId: action.prevPlayerId, playerName: action.prevName, jersey: action.prevJersey, positionLabel: action.prevPositionLabel }
            : sl
        );
        set({
          actionHistory:       rest,
          lineup:              newLineup,
          subsUsed:            action.prevSubsUsed,
          subPairs:            action.prevSubPairs            ?? s.subPairs,
          exhaustedPlayerIds:  action.prevExhaustedPlayerIds ?? s.exhaustedPlayerIds,
          ...(action.prevLiberoOnCourt !== undefined && { liberoOnCourt: action.prevLiberoOnCourt }),
        });
        break;
      }

      case 'libero_swap': {
        later(() => deleteSwapOf(action));
        // Swap back in place rather than restoring the whole snapshot — a manual
        // ROT FWD/BACK since the swap isn't on the undo stack, and the snapshot
        // would silently undo it. If the incoming player has already left the
        // court (libero auto-swapped out), the court is already right.
        let undoLineup = action.prevLineup;
        if (action.inPlayerId !== undefined) {
          const inIdx = s.lineup.findIndex((sl) => sl.playerId === action.inPlayerId);
          const o     = action.outSlot;
          undoLineup  = inIdx === -1 || !o ? s.lineup : s.lineup.map((sl, i) => i === inIdx
            ? { ...sl, playerId: o.playerId, playerName: o.playerName, jersey: o.jersey, positionLabel: o.positionLabel }
            : sl);
        }
        set({
          actionHistory:               rest,
          liberoOnCourt:               action.prevLiberoOnCourt,
          lineup:                      undoLineup,
          ...(action.prevLiberoId !== undefined && {
            liberoId:      action.prevLiberoId,
            liberoName:    action.prevLiberoName,
            liberoJersey:  action.prevLiberoJersey,
            libero2Id:     action.prevLibero2Id,
            libero2Name:   action.prevLibero2Name,
            libero2Jersey: action.prevLibero2Jersey,
          }),
          liberoReplacedPlayerId:      action.prevReplacedId,
          liberoReplacedName:          action.prevReplacedName,
          liberoReplacedJersey:        action.prevReplacedJersey,
          liberoReplacedPositionLabel: action.prevReplacedPositionLabel ?? '',
        });
        break;
      }

      case 'libero_queue': {
        saveOnSet(s.currentSetId, { libero_pending: action.prev.liberoPending });
        set({ actionHistory: rest, ...action.prev });
        break;
      }

      case 'fudge': {
        if (action.side === SIDE.US) {
          const nextFudge = s.ourFudge - action.delta;
          set({ actionHistory: rest, ourScore: Math.max(0, s.ourScore - action.delta), ourFudge: nextFudge, lastFeedItem: null });
          if (s.currentSetId) db.sets.update(s.currentSetId, { our_fudge: nextFudge }).catch(() => {});
        } else {
          const nextFudge = s.oppFudge - action.delta;
          set({ actionHistory: rest, oppScore: Math.max(0, s.oppScore - action.delta), oppFudge: nextFudge, lastFeedItem: null });
          if (s.currentSetId) db.sets.update(s.currentSetId, { opp_fudge: nextFudge }).catch(() => {});
        }
        break;
      }

      case 'rotate': {
        later(() => deleteAutoSwap(s.currentSetId, action.autoSwapTs));
        saveOnSet(s.currentSetId, { manual_rotation: action.prevManualRotation });
        set({
          actionHistory:               rest,
          lineup:                      action.prevLineup,
          rotationNum:                 action.prevRotation,
          manualRotation:              action.prevManualRotation,
          liberoOnCourt:               action.prevLiberoOnCourt,
          liberoReplacedPlayerId:      action.prevLiberoReplacedPlayerId,
          liberoReplacedName:          action.prevLiberoReplacedName,
          liberoReplacedJersey:        action.prevLiberoReplacedJersey,
          liberoReplacedPositionLabel: action.prevLiberoReplacedPositionLabel,
        });
        break;
      }
    }

    for (const save of saves) await save();
    useUiStore.getState().showToast(undoMessage, 'undo');

    } catch {
      useUiStore.getState().showToast('Undo may not have saved. Check device storage.', 'error');
    } finally {
      set({ _undoInFlight: false });
    }
  },

  recordContact: async (contactData) => {
    const s = get();
    if (!s.matchId || !s.currentSetId) {
      useUiStore.getState().showToast('Cannot record stat: match not initialized.', 'error');
      return null;
    }
    const { _causedPoint, ...contactFields } = contactData;
    const contactFull = {
      match_id:     s.matchId,
      set_id:       s.currentSetId,
      rotation_num: s.rotationNum,
      rally_number: s.rallyCount,
      serve_side:   s.serveSide,
      timestamp:    Date.now(),
      ...contactFields,
    };
    // Only transition to in_rally when the ball is live:
    //   - a successful serve (IN) puts the ball in play
    //   - a pass follows a live serve
    // An ACE ends the rally immediately — addPoint already set pre_serve and
    // must not be overwritten here or isServer stays false for the next rally.
    // Set before the save, or a point tapped meanwhile would be put back in_rally.
    if (contactData.action === ACTION.PASS ||
        (contactData.action === ACTION.SERVE && contactData.result === RESULT.IN)) {
      set({ rallyPhase: 'in_rally' });
    }
    const { ids, undone } = await pushWhileSaving(get, set,
      { type: 'contact', contactId: null, prevRallyPhase: s.rallyPhase, causedPoint: _causedPoint ?? null },
      async () => ({ contactId: await db.contacts.add(contactFull) }));
    if (!ids) {
      useUiStore.getState().showToast('Failed to record contact. Check storage.', 'error');
      return null;
    }
    if (undone) return null; // UNDO tapped while it was saving
    const id = ids.contactId;

    // Functional set: read the CURRENT list, not the one from before the await,
    // or two fast taps would drop the first stat from the live screens.
    set((cur) => ({
      committedContacts: [...cur.committedContacts, { ...contactFull, id }],
      // Track last SET contact id so assist back-assignment is O(1) instead of O(n)
      ...(contactData.action === ACTION.SET ? { lastSetContactId: id } : {}),
    }));

    const slot = s.lineup.find((p) => p.playerId === contactData.player_id);
    if (slot) {
      const lastName = slot.playerName?.split(' ').pop() ?? 'Player';
      setFeed(set, getStatLabel(contactData.action, contactData.result, lastName));
    }

    if (
      contactData.action === ACTION.SERVE &&
      (contactData.result === RESULT.IN || contactData.result === RESULT.ACE) &&
      contactFull.serve_side === SIDE.US &&
      getBoolStorageDefaultTrue(STORAGE_KEYS.SERVE_ZONE_PROMPT)
    ) {
      set({ pendingServeContact: { contactId: id, result: contactData.result, player_id: contactData.player_id } });
    }

    return id;
  },

  // Records a SET ASSIST contact for the player who set the kill.
  // Called by PlayerTile after the assist picker resolves.
  // killContactId: the contact id of the kill — used to link assist into undo.
  // assistPlayerId: the player awarded the assist, or null for unassisted.
  recordAssistForKill: async (killContactId, assistPlayerId) => {
    if (!assistPlayerId) return;
    const s = get();
    const killContact = s.committedContacts.find((c) => c.id === killContactId);
    const assistContact = {
      match_id:     killContact?.match_id     ?? s.matchId,
      set_id:       killContact?.set_id       ?? s.currentSetId,
      rotation_num: killContact?.rotation_num ?? s.rotationNum,
      rally_number: killContact?.rally_number ?? s.rallyCount,
      serve_side:   killContact?.serve_side   ?? s.serveSide,
      timestamp:    Date.now(),
      player_id:    assistPlayerId,
      action:       ACTION.SET,
      result:       RESULT.ASSIST,
      kill_contact_id: killContactId ?? null,
    };
    let assistId;
    try {
      assistId = await db.contacts.add(assistContact);
      if (killContact && undoneMeanwhile(get, killContact)) { // UNDO tapped while it was saving
        await db.contacts.delete(assistId);
        return;
      }
    } catch {
      return;
    }
    set((cur) => ({
      committedContacts: [...cur.committedContacts, { ...assistContact, id: assistId }],
      actionHistory: cur.actionHistory.map((a) =>
        a.type === 'contact' && a.contactId === killContactId
          ? { ...a, assistContactId: assistId }
          : a
      ),
    }));

    const slot = s.lineup.find((p) => p.playerId === assistPlayerId);
    if (slot) {
      const lastName = slot.playerName?.split(' ').pop() ?? 'Player';
      setFeed(set, `${lastName} Assist`);
    }
  },

  // Records an opponent block (BLK solo) without awarding a point.
  // Called after recordContact() for a blocked AE so both contacts share one undo step.
  // aeContactId: the contactId just returned by recordContact — used to upgrade that
  // actionHistory entry from 'contact' to 'blocked_attack' so undo removes both at once.
  recordOppBlock: async (aeContactId) => {
    const s = get();
    // Same rally as the attack: by now the point has already moved the state on.
    const ae = s.committedContacts.find((c) => c.id === aeContactId);
    const contactFull = {
      match_id:         ae?.match_id     ?? s.matchId,
      set_id:           ae?.set_id       ?? s.currentSetId,
      player_id:        null,
      rally_number:     ae?.rally_number ?? s.rallyCount,
      rotation_num:     ae?.rotation_num ?? s.rotationNum,
      serve_side:       ae?.serve_side   ?? s.serveSide,
      action:           ACTION.BLOCK,
      result:           RESULT.SOLO,
      opponent_contact: true,
      timestamp:        Date.now(),
    };
    try {
      const blkId = await db.contacts.add(contactFull);
      if (ae && undoneMeanwhile(get, ae)) { // UNDO tapped while it was saving
        await db.contacts.delete(blkId);
        return;
      }
      set((cur) => ({
        committedContacts: [...cur.committedContacts, { ...contactFull, id: blkId }],
        // Upgrade the matching 'contact' entry so undo removes both contacts together
        actionHistory: cur.actionHistory.map((a) =>
          a.type === 'contact' && a.contactId === aeContactId
            ? { ...a, type: 'blocked_attack', blkContactId: blkId }
            : a
        ),
      }));
      setFeed(set, 'Opp Block');
    } catch {
      // Block write failed — feed already updated optimistically, not worth surfacing mid-rally.
    }
  },

  // HBLK requires two players to tap — first tap sets pending, second completes both
  tapHblk: async (playerId) => {
    if (get()._hblkInFlight) return;
    set({ _hblkInFlight: true });
    try {
      const s = get();
      const { pendingHblk, matchId, currentSetId } = s;

      if (pendingHblk) {
        if (pendingHblk.playerId === playerId) {
          // Same player tapping again — cancel
          set({ pendingHblk: null });
        } else {
          // Partner confirmed — write both block assist contacts
          const now = Date.now();
          const contact1 = {
            match_id:     matchId, set_id: currentSetId,
            player_id:    pendingHblk.playerId,
            action:       ACTION.BLOCK, result: RESULT.BLOCK_ASSIST,
            rally_number: s.rallyCount,
            rotation_num: s.rotationNum,
            serve_side:   s.serveSide,
            timestamp:    now,
          };
          const contact2 = {
            match_id:     matchId, set_id: currentSetId,
            player_id:    playerId,
            action:       ACTION.BLOCK, result: RESULT.BLOCK_ASSIST,
            rally_number: s.rallyCount,
            rotation_num: s.rotationNum,
            serve_side:   s.serveSide,
            timestamp:    now + 1,
          };
          // Point first, like every other scoring stat: undo expects the point
          // right underneath the stat that caused it. Both go on before the save.
          const point = get().addPoint(SIDE.US);
          const slot1 = s.lineup.find((p) => p.playerId === pendingHblk.playerId);
          const slot2 = s.lineup.find((p) => p.playerId === playerId);
          const n1 = slot1?.playerName?.split(' ').pop() ?? '';
          const n2 = slot2?.playerName?.split(' ').pop() ?? '';
          setFeed(set, `+1 ${n1} & ${n2} Blk Ast`);

          const { ids, undone } = await pushWhileSaving(get, set,
            { type: 'hblk_contact', contactId1: null, contactId2: null, causedPoint: SIDE.US },
            async () => {
              const contactId1 = await db.contacts.add(contact1);
              try {
                return { contactId1, contactId2: await db.contacts.add(contact2) };
              } catch (err) {
                await db.contacts.delete(contactId1); // both players or neither
                throw err;
              }
            });
          if (!ids) {
            useUiStore.getState().showToast('Point counted, but the block stat was not recorded.', 'error');
          } else if (!undone) {
            set((cur) => ({
              committedContacts: [...cur.committedContacts, { ...contact1, id: ids.contactId1 }, { ...contact2, id: ids.contactId2 }],
            }));
          }
          await point;
        }
      } else {
        set({ pendingHblk: { playerId } });
      }
    } finally {
      set({ _hblkInFlight: false });
    }
  },

  substitutePlayer: async (outPlayerId, inPlayer, positionOverride, { isCorrection = false } = {}) => {
    const s = get();
    if (!isCorrection && s.subsUsed >= s.maxSubsPerSet) return false;
    if (!inPlayer?.id) return false;

    const slotIdx = s.lineup.findIndex((sl) => sl.playerId === outPlayerId);
    if (slotIdx === -1) return false;

    // Prevent placing a player who is already on the court in another slot
    const alreadyOnCourt = s.lineup.some((sl) => sl.playerId === inPlayer.id);
    if (alreadyOnCourt) return false;

    // While the libero is on court, the player they replaced comes back when
    // the libero swaps out, so subbing them in elsewhere would put them on
    // court twice.
    if (s.liberoOnCourt && inPlayer.id === s.liberoReplacedPlayerId) return false;

    // Note: exhaustedPlayerIds is tracked for display only — no hard block on re-subs.

    const outPlayer             = s.lineup[slotIdx];
    const prevSubsUsed          = s.subsUsed;
    const prevSubPairs          = s.subPairs;
    const prevExhaustedPlayerIds = s.exhaustedPlayerIds;
    const liberoGoingOut        = outPlayerId === s.liberoId;
    const inPositionLabel       = positionOverride ?? inPlayer.position ?? '';

    // "Return sub" = incoming player is returning to a slot they previously occupied
    // Fixing a lineup mistake isn't a sub, so it uses nobody up.
    const { serveOrder } = outPlayer;
    const isReturnSub = !isCorrection && s.subPairs[inPlayer.id] !== undefined && s.subPairs[inPlayer.id] === serveOrder;
    const newSubPairs = isCorrection ? s.subPairs : { ...s.subPairs, [outPlayerId]: serveOrder, [inPlayer.id]: serveOrder };
    const newExhausted = isReturnSub
      ? [...s.exhaustedPlayerIds, outPlayerId, inPlayer.id]
      : s.exhaustedPlayerIds;

    // On court and on the undo list right away, before the save: a point or UNDO
    // tapped while it saves must find the sub in its proper place.
    set({
      lineup: s.lineup.map((sl, i) =>
        i === slotIdx
          ? { ...sl, playerId: inPlayer.id, playerName: inPlayer.name, jersey: inPlayer.jersey_number, positionLabel: inPositionLabel }
          : sl
      ),
      playerNicknames:    { ...s.playerNicknames, [inPlayer.id]: inPlayer.nickname ?? '' },
      subsUsed:           isCorrection ? s.subsUsed : s.subsUsed + 1,
      subPairs:           newSubPairs,
      exhaustedPlayerIds: newExhausted,
      ...(liberoGoingOut && { liberoOnCourt: false }),
    });

    const actionKey = Symbol('sub');
    pushAction(get, set, {
      type:                    'sub',
      subId:                   null, // filled in once saved
      _actionKey:              actionKey,
      slotIdx:                 slotIdx,
      inPlayerId:              inPlayer.id,
      prevPlayerId:            outPlayer.playerId,
      prevName:                outPlayer.playerName,
      prevJersey:              outPlayer.jersey,
      prevPositionLabel:       outPlayer.positionLabel,
      prevSubsUsed:            prevSubsUsed,
      prevSubPairs:            prevSubPairs,
      prevExhaustedPlayerIds:  prevExhaustedPlayerIds,
      prevLiberoOnCourt:       s.liberoOnCourt,
    });

    const write = db.substitutions.add({
      set_id:            s.currentSetId,
      rally_number:      0,
      player_out:        outPlayerId,
      player_in:         inPlayer.id,
      position:          slotIdx + 1,
      libero_swap:       false,
      in_position_label: inPositionLabel,
      timestamp:         Date.now(),
      is_correction:     isCorrection,
    }).catch(() => null);
    pendingSwapWrites.set(actionKey, write);
    const subId = await write;
    pendingSwapWrites.delete(actionKey);

    if (subId == null) {
      useUiStore.getState().showToast('Sub failed. Check device storage.', 'error');
      const cur = get();
      if (!cur.actionHistory.some((a) => a._actionKey === actionKey)) return false; // already undone
      set({
        actionHistory:      cur.actionHistory.filter((a) => a._actionKey !== actionKey),
        lineup:             cur.lineup.map((sl) => (sl.playerId === inPlayer.id
          ? { ...sl, playerId: outPlayer.playerId, playerName: outPlayer.playerName, jersey: outPlayer.jersey, positionLabel: outPlayer.positionLabel }
          : sl)),
        subsUsed:           prevSubsUsed,
        subPairs:           prevSubPairs,
        exhaustedPlayerIds: prevExhaustedPlayerIds,
        ...(liberoGoingOut && { liberoOnCourt: s.liberoOnCourt }),
      });
      return false;
    }

    set((cur) => ({
      actionHistory: cur.actionHistory.map((a) => (a._actionKey === actionKey ? { ...a, subId } : a)),
    }));
    return true;
  },

  swapLibero: async (liberoPlayer, explicitTargetIdx) => {
    const s = get();

    // Snapshot state before the swap for undo + DB write rollback
    const prevLiberoOnCourt         = s.liberoOnCourt;
    const prevLineup                = s.lineup;
    const prevLiberoId              = s.liberoId;
    const prevLiberoName            = s.liberoName;
    const prevLiberoJersey          = s.liberoJersey;
    const prevLibero2Id             = s.libero2Id;
    const prevLibero2Name           = s.libero2Name;
    const prevLibero2Jersey         = s.libero2Jersey;
    const prevReplacedId            = s.liberoReplacedPlayerId;
    const prevReplacedName          = s.liberoReplacedName;
    const prevReplacedJersey        = s.liberoReplacedJersey;
    const prevReplacedPositionLabel = s.liberoReplacedPositionLabel;

    // Recorded below so getPlayerPositionsForMatches (and therefore each player's VER
    // position multiplier) can see who was playing what position during a libero swap —
    // previously these fields were never set, so a libero's appearance silently fell
    // through to the default 1.0 multiplier instead of their real one.
    let subPlayerOut, subPlayerIn, subPosition, subInPositionLabel;

    if (s.liberoOnCourt && liberoPlayer.id !== s.liberoId) {
      // Direct libero-for-libero swap (IHSA two-libero rule) — the OTHER
      // dressed libero takes over the on-court slot directly. Who they
      // ultimately stand in for (liberoReplaced*) doesn't change, only which
      // of the two dressed players is currently occupying the role.
      const liberoSlotIdx = s.lineup.findIndex((sl) => sl.playerId === s.liberoId);
      subPlayerOut        = s.liberoId;
      subPlayerIn         = liberoPlayer.id;
      subPosition         = liberoSlotIdx + 1;
      subInPositionLabel  = 'L';

      set({
        lineup: s.lineup.map((sl) =>
          sl.playerId === s.liberoId
            ? { ...sl, playerId: liberoPlayer.id, playerName: liberoPlayer.name, jersey: liberoPlayer.jersey_number, positionLabel: 'L' }
            : sl
        ),
        liberoId:      liberoPlayer.id,
        liberoName:    liberoPlayer.name ?? '',
        liberoJersey:  liberoPlayer.jersey_number ?? '',
        libero2Id:     s.liberoId,
        libero2Name:   s.liberoName,
        libero2Jersey: s.liberoJersey,
        liberoOnCourt: true,
      });
    } else if (s.liberoOnCourt) {
      // Swap libero out — restore the player they replaced
      const liberoSlotIdx = s.lineup.findIndex((sl) => sl.playerId === s.liberoId);
      subPlayerOut        = s.liberoId;
      subPlayerIn         = s.liberoReplacedPlayerId;
      subPosition         = liberoSlotIdx + 1;
      subInPositionLabel  = s.liberoReplacedPositionLabel;

      set({
        lineup: s.lineup.map((sl) =>
          sl.playerId === s.liberoId
            ? { ...sl, playerId: s.liberoReplacedPlayerId, playerName: s.liberoReplacedName, jersey: s.liberoReplacedJersey, positionLabel: s.liberoReplacedPositionLabel }
            : sl
        ),
        liberoOnCourt:               false,
        liberoReplacedPlayerId:      null,
        liberoReplacedName:          '',
        liberoReplacedJersey:        '',
        liberoReplacedPositionLabel: '',
      });
    } else {
      // Swap libero in — use explicitly chosen slot or fall back to back-row MB first, then any back-row player
      const backRow = [4, 5, 0];
      const eligible = (i) => s.lineup[i].playerId && s.lineup[i].playerId !== liberoPlayer.id;
      const targetIdx = explicitTargetIdx !== undefined
        ? explicitTargetIdx
        : backRow.find((i) => eligible(i) && s.lineup[i].positionLabel === 'MB')
          ?? backRow.find((i) => eligible(i));
      if (targetIdx === undefined) return;

      const target = s.lineup[targetIdx];

      // A libero can only actually enter in the back row (positions 1, 5, 6).
      // If the chosen player is currently front row, don't touch the court —
      // just record the pairing. autoSwapLibero() (run on every rotation)
      // fires the real swap automatically the instant that player's slot
      // rotates into the back row, whether that's on their own serve or later.
      const isBackRow = target.position === 1 || target.position === 5 || target.position === 6;
      if (!isBackRow) {
        // Saved on the set (there's no substitution row yet) so a reload keeps it.
        const liberoPending = { libero_id: liberoPlayer.id, player_id: target.playerId, label: target.positionLabel, at: Date.now() };
        saveOnSet(s.currentSetId, { libero_pending: liberoPending });
        pushAction(get, set, {
          type: 'libero_queue',
          prev: {
            liberoPending:               s.liberoPending,
            liberoId:                    prevLiberoId,
            liberoName:                  prevLiberoName,
            liberoJersey:                prevLiberoJersey,
            libero2Id:                   prevLibero2Id,
            libero2Name:                 prevLibero2Name,
            libero2Jersey:               prevLibero2Jersey,
            liberoReplacedPlayerId:      prevReplacedId,
            liberoReplacedName:          prevReplacedName,
            liberoReplacedJersey:        prevReplacedJersey,
            liberoReplacedPositionLabel: prevReplacedPositionLabel,
          },
        });
        set({
          liberoPending,
          liberoId:                    liberoPlayer.id,
          liberoName:                  liberoPlayer.name ?? '',
          liberoJersey:                liberoPlayer.jersey_number ?? '',
          ...(liberoPlayer.id !== s.liberoId && {
            libero2Id:     s.liberoId,
            libero2Name:   s.liberoName,
            libero2Jersey: s.liberoJersey,
          }),
          liberoOnCourt:               false,
          liberoReplacedPlayerId:      target.playerId,
          liberoReplacedName:          target.playerName,
          liberoReplacedJersey:        target.jersey,
          liberoReplacedPositionLabel: target.positionLabel,
        });
        return; // nothing happened on court yet — no substitution row to write
      }

      subPlayerOut        = target.playerId;
      subPlayerIn         = liberoPlayer.id;
      subPosition         = targetIdx + 1;
      subInPositionLabel  = 'L';

      set({
        lineup: s.lineup.map((sl, i) =>
          i === targetIdx
            ? { ...sl, playerId: liberoPlayer.id, playerName: liberoPlayer.name, jersey: liberoPlayer.jersey_number, positionLabel: 'L' }
            : sl
        ),
        liberoId:                    liberoPlayer.id,
        liberoName:                  liberoPlayer.name ?? '',
        liberoJersey:                liberoPlayer.jersey_number ?? '',
        // If the bench libero being swapped in isn't the primary designation,
        // trade places so the {liberoId, libero2Id} pair always reflects
        // both dressed players regardless of which one is currently active.
        ...(liberoPlayer.id !== s.liberoId && {
          libero2Id:     s.liberoId,
          libero2Name:   s.liberoName,
          libero2Jersey: s.liberoJersey,
        }),
        liberoOnCourt:               true,
        liberoReplacedPlayerId:      target.playerId,
        liberoReplacedName:          target.playerName,
        liberoReplacedJersey:        target.jersey,
        liberoReplacedPositionLabel: target.positionLabel,
      });
    }

    // On the undo list right away, before the save: a point or UNDO tapped while
    // it saves must find the swap in its proper place.
    const actionKey = Symbol('libero_swap');
    pushAction(get, set, {
      type:                    'libero_swap',
      subId:                   null, // filled in once saved
      _actionKey:              actionKey,
      inPlayerId:              subPlayerIn,
      outSlot:                 prevLineup.find((sl) => sl.playerId === subPlayerOut) ?? null,
      prevLiberoOnCourt:       prevLiberoOnCourt,
      prevLineup:              prevLineup,
      prevLiberoId:            prevLiberoId,
      prevLiberoName:          prevLiberoName,
      prevLiberoJersey:        prevLiberoJersey,
      prevLibero2Id:           prevLibero2Id,
      prevLibero2Name:         prevLibero2Name,
      prevLibero2Jersey:       prevLibero2Jersey,
      prevReplacedId:          prevReplacedId,
      prevReplacedName:        prevReplacedName,
      prevReplacedJersey:      prevReplacedJersey,
      prevReplacedPositionLabel,
    });

    const write = db.substitutions.add({
      set_id:            s.currentSetId,
      rally_number:      0,
      player_out:        subPlayerOut,
      player_in:         subPlayerIn,
      position:          subPosition,
      libero_swap:       true,
      in_position_label: subInPositionLabel,
      timestamp:         Date.now(),
    }).catch(() => null);
    pendingSwapWrites.set(actionKey, write);
    const subId = await write;
    pendingSwapWrites.delete(actionKey);

    if (subId == null) {
      useUiStore.getState().showToast('Libero swap failed. Check device storage.', 'error');
      const { actionHistory } = get();
      if (!actionHistory.some((a) => a._actionKey === actionKey)) return; // already undone
      set({
        actionHistory:               actionHistory.filter((a) => a._actionKey !== actionKey),
        lineup:                      prevLineup,
        liberoOnCourt:               prevLiberoOnCourt,
        liberoId:                    prevLiberoId,
        liberoName:                  prevLiberoName,
        liberoJersey:                prevLiberoJersey,
        libero2Id:                   prevLibero2Id,
        libero2Name:                 prevLibero2Name,
        libero2Jersey:               prevLibero2Jersey,
        liberoReplacedPlayerId:      prevReplacedId,
        liberoReplacedName:          prevReplacedName,
        liberoReplacedJersey:        prevReplacedJersey,
        liberoReplacedPositionLabel: prevReplacedPositionLabel,
      });
      return;
    }

    set((cur) => ({
      actionHistory: cur.actionHistory.map((a) => (a._actionKey === actionKey ? { ...a, subId } : a)),
    }));
  },

  recordHomeRotError: async () => {
    const s = get();
    const currentRally = s.rallyCount;
    const point = get().addPoint(SIDE.THEM);
    setFeed(set, 'ROT Violation');
    const contactFull = {
      match_id:         s.matchId,
      set_id:           s.currentSetId,
      player_id:        null,
      rally_number:     currentRally,
      rotation_num:     s.rotationNum,
      serve_side:       s.serveSide,
      action:           'error',
      result:           'rotation_error',
      opponent_contact: false,
      timestamp:        Date.now(),
    };
    const { ids, undone } = await pushWhileSaving(get, set,
      { type: 'opp_contact', contactId: null, causedPoint: SIDE.THEM },
      async () => ({ contactId: await db.contacts.add(contactFull) }));
    if (!ids) {
      useUiStore.getState().showToast('Rotation error not recorded. Try again.', 'error');
    } else if (!undone) {
      set((cur) => ({ committedContacts: [...cur.committedContacts, { ...contactFull, id: ids.contactId }] }));
    }
    await point;
  },

  addOppPoint: async (reason) => {
    const s = get();
    const { action, result, pointSide, feedLabel } = OPP_REASON[reason];
    const contactFull = {
      match_id:         s.matchId,
      set_id:           s.currentSetId,
      player_id:        null,
      rally_number:     s.rallyCount,
      rotation_num:     s.rotationNum,
      serve_side:       s.serveSide,
      action,
      result,
      opponent_contact: true,
      timestamp:        Date.now(),
    };
    // Score update is independent of the DB write — call it first so the
    // scoreboard always reflects the tap even if the contact write fails.
    const point = get().addPoint(pointSide);
    setFeed(set, feedLabel);
    const { ids, undone } = await pushWhileSaving(get, set,
      { type: 'opp_contact', contactId: null, causedPoint: pointSide },
      async () => ({ contactId: await db.contacts.add(contactFull) }));
    // Contact write failed — score already applied, not worth surfacing mid-rally.
    if (ids && !undone) {
      set((cur) => ({ committedContacts: [...cur.committedContacts, { ...contactFull, id: ids.contactId }] }));
    }
    await point;
  },

  useTimeout: async (side) => {
    const s = get();
    if (side === SIDE.US) {
      if (s.ourTimeouts >= NFHS.MAX_TIMEOUTS_PER_SET) return;
      set({ ourTimeouts: s.ourTimeouts + 1 });
    } else {
      if (s.oppTimeouts >= NFHS.MAX_TIMEOUTS_PER_SET) return;
      set({ oppTimeouts: s.oppTimeouts + 1 });
    }
    await pushWhileSaving(get, set, { type: 'timeout', side, timeoutId: null }, async () => {
      try {
        return { timeoutId: await db.timeouts.add({
          match_id:     s.matchId,
          set_id:       s.currentSetId,
          rally_number: s.rallyCount,
          our_score:    s.ourScore,
          opp_score:    s.oppScore,
          side,
        }) };
      } catch {
        // Timeout write failed — local state still tracks it, so it stays undoable;
        // the DB row just won't exist for history.
        return { timeoutId: null };
      }
    });
  },

  // Restores the set's true starting rotation, lineup, and serving side (not
  // hardcoded rot-1/US/whatever's-currently-on-court) by re-reading the same
  // db.sets/db.lineups rows the initial LiveMatchPage load uses.
  resetCurrentSet: async () => {
    const s = get();
    const [setRow, lineupRows] = await Promise.all([
      db.sets.get(s.currentSetId),
      db.lineups.where('set_id').equals(s.currentSetId).toArray(),
    ]);
    await db.contacts.where('set_id').equals(s.currentSetId).delete();
    await db.rallies.where('set_id').equals(s.currentSetId).delete();
    await db.substitutions.where('set_id').equals(s.currentSetId).delete();
    await db.timeouts.where('set_id').equals(s.currentSetId).delete();
    await db.sets.update(s.currentSetId, { our_fudge: 0, opp_fudge: 0, libero_pending: null, manual_rotation: null, lineup_reset_at: null });

    // Rotation number is derived purely from where Player I starts (serve-order-1
    // row's court zone), not the stored start_rotation — keeps the pill honest to
    // the lineup even for a set that was set up before this became the rule.
    const so1Row      = lineupRows.find((r) => r.serve_order === 1);
    const sz          = so1Row?.position ?? 1;
    const rotationNum = ((1 - sz + 6) % 6) + 1;

    let lineup = s.lineup;
    if (lineupRows.length > 0) {
      const players = await db.players.bulkGet(lineupRows.map((r) => r.player_id));
      lineup = lineupRows
        .map((row, i) => ({
          position:      row.position,
          serveOrder:    row.serve_order ?? row.position,
          playerId:      row.player_id,
          playerName:    players[i]?.name ?? '',
          jersey:        players[i]?.jersey_number ?? '',
          positionLabel: row.position_label || players[i]?.position || '',
          year:          players[i]?.year ?? '',
        }))
        .sort((a, b) => a.position - b.position);
    }

    set({
      ...makeSetResetState(),
      lineup,
      rotationNum,
      serveSide:              setRow?.serving_first ?? SIDE.US,
      pendingSetWin:          null,
      liberoOnCourt:          false,
      liberoReplacedPlayerId: null,
      liberoReplacedName:     '',
      liberoReplacedJersey:   '',
      serveReceiveFormations: null,
      plannedSubs:            [],
    });
  },

  endSet: async (winner) => {
    const s = get();
    try {
      await db.sets.update(s.currentSetId, {
        status:    SET_STATUS.COMPLETE,
        our_score: s.ourScore,
        opp_score: s.oppScore,
        winner,
      });

      const newSetsUs   = s.ourSetsWon + (winner === SIDE.US   ? 1 : 0);
      const newSetsThem = s.oppSetsWon + (winner === SIDE.THEM ? 1 : 0);
      const nextSetNum  = s.setNumber + 1;

      const newSetId = await db.sets.add({
        match_id:   s.matchId,
        set_number: nextSetNum,
        status:     SET_STATUS.IN_PROGRESS,
        our_score:  0,
        opp_score:  0,
      });

      set({
        ...makeSetResetState(),
        currentSetId:  newSetId,
        setNumber:     nextSetNum,
        ourSetsWon:    newSetsUs,
        oppSetsWon:    newSetsThem,
        pendingSetWin: null,
      });
    } catch (err) {
      useUiStore.getState().showToast('Failed to end set. Please try again.', 'error');
      throw err;
    }
  },

  confirmServeZone: async (contactId, court_x, court_y, zone) => {
    await db.contacts.update(contactId, { court_x, court_y, zone });
    set(s => {
      const contact = s.committedContacts.find(c => c.id === contactId);
      return {
        pendingServeContact: null,
        serveReticles: [...s.serveReticles, { contactId, result: contact?.result, court_x, court_y, zone }],
        committedContacts: replaceOneContact(s.committedContacts, contactId, { court_x, court_y, zone }),
      };
    });
  },

  // Tags a DigRTG/FreeRTG rating onto an already-recorded dig/freeball contact
  // (PlayerTile's X/1/2/3 row, shown after tapping DIG or FREE). Which stat it
  // counts toward is determined at read time by the contact's own result
  // ('success' = dig, 'freeball' = free) — see accumContact in stats/engine.js.
  setDigRating: async (contactId, rating) => {
    await db.contacts.update(contactId, { dig_rating: rating });
    set(s => ({ committedContacts: replaceOneContact(s.committedContacts, contactId, { dig_rating: rating }) }));
  },

  // Free ball rated 0 = their point. The point remembers the dig it came from, so
  // undoing it also takes the 0 back off.
  scoreZeroRating: async (contactId) => {
    const point = get().addPoint(SIDE.THEM);
    set((cur) => ({ actionHistory: cur.actionHistory.map((a, i) => (i === 0 ? { ...a, ratedContactId: contactId } : a)) }));
    await get().setDigRating(contactId, 0);
    await point;
  },

  dismissServeZoneModal: () => set({ pendingServeContact: null }),

  // Attack shot chart: PlayerTile asks for a location once an attack's own
  // follow-up steps (kill type, assist picker, error reason) are finished.
  // needsLanding=false for NET/BLK errors — only the hit-from spot is asked.
  requestAttackShot: (contactId, { needsLanding = true } = {}) => {
    if (!contactId || !getBoolStorageDefaultTrue(STORAGE_KEYS.ATTACK_SHOT_PROMPT)) return;
    const contact = get().committedContacts.find((c) => c.id === contactId);
    if (!contact) return; // undone before the prompt opened
    set({ pendingAttackContact: { contactId, result: contact.result, player_id: contact.player_id, needsLanding } });
  },

  confirmAttackShot: async (contactId, patch) => {
    // patch: { from_x, from_y, court_x?, court_y?, zone? } — all 0–1 fractions
    set((s) => ({
      pendingAttackContact: null,
      committedContacts: replaceOneContact(s.committedContacts, contactId, patch),
    }));
    try { await db.contacts.update(contactId, patch); } catch { /* location is optional — stat already saved */ }
  },

  dismissAttackShot: () => set({ pendingAttackContact: null }),

  // One-screen kill: K saves the kill (as PURE) right away, then this opens
  // the kill pop-up — setter + kill type, plus the shot court when the shot
  // chart setting is on. `lineup` = who was on court for the rally.
  requestKillPopup: (contactId, { lineup, liberoId = null }) => {
    const contact = get().committedContacts.find((c) => c.id === contactId);
    if (!contact) return;
    set({ pendingAttackContact: {
      contactId, result: contact.result, player_id: contact.player_id, needsLanding: true,
      kill: { lineup: lineup ?? [], liberoId, shotOn: getBoolStorageDefaultTrue(STORAGE_KEYS.ATTACK_SHOT_PROMPT) },
    } });
  },

  // One-screen attack error: AE saves the error at once, then this opens the
  // pop-up with reason pills (OB / NET / BLK / BRA) + the shot court when on.
  requestAttackErrorPopup: (contactId) => {
    const contact = get().committedContacts.find((c) => c.id === contactId);
    if (!contact) return;
    set({ pendingAttackContact: {
      contactId, result: contact.result, player_id: contact.player_id, needsLanding: true,
      aerr: { shotOn: getBoolStorageDefaultTrue(STORAGE_KEYS.ATTACK_SHOT_PROMPT) },
    } });
  },

  // Saves the attack-error pop-up's choices. errorType null = not classified.
  finishAttackError: async (contactId, { errorType = null, shot = null } = {}) => {
    set({ pendingAttackContact: null });
    if (!get().committedContacts.some((c) => c.id === contactId)) return; // undone meanwhile
    const patch = { ...(shot ?? {}), ...(errorType ? { error_type: errorType } : {}) };
    let saved = null;
    if (Object.keys(patch).length) {
      set((cur) => ({ committedContacts: replaceOneContact(cur.committedContacts, contactId, patch) }));
      saved = db.contacts.update(contactId, patch).catch(() => {}); // stat already saved
    }
    // Their block, same undo step. Started before waiting, so an UNDO can't slip in between.
    if (errorType === 'blk') await get().recordOppBlock(contactId);
    await saved;
  },

  // Saves the kill pop-up's choices. shot = location patch or null (skipped).
  finishKill: async (contactId, { killType = 'pure', assistId = null, shot = null } = {}) => {
    set({ pendingAttackContact: null });
    if (!get().committedContacts.some((c) => c.id === contactId)) return; // undone meanwhile
    const patch = { ...(shot ?? {}), ...(killType !== 'pure' ? { kill_type: killType } : {}) };
    let saved = null;
    if (Object.keys(patch).length) {
      set((cur) => ({ committedContacts: replaceOneContact(cur.committedContacts, contactId, patch) }));
      saved = db.contacts.update(contactId, patch).catch(() => {}); // stat already saved
    }
    // Started before waiting, so an UNDO can't slip in between.
    if (assistId) await get().recordAssistForKill(contactId, assistId);
    await saved;
  },

  loadSetFormationData: (setRecord) => {
    set({
      serveReceiveFormations: setRecord?.serve_receive_formations ?? null,
      plannedSubs:            setRecord?.planned_subs            ?? [],
    });
  },

  loadServeReticles: async (setId) => {
    const contacts = await db.contacts
      .where('set_id').equals(setId)
      .filter(c => c.action === 'serve' && c.court_x != null)
      .toArray();
    set({
      serveReticles: contacts.map(c => ({
        contactId: c.id, result: c.result,
        court_x: c.court_x, court_y: c.court_y, zone: c.zone,
      })),
    });
  },

  resetToRotation: async (rotNum, serving) => {
    const s = get();
    if (!s.currentSetId) return;

    const lineupRows = await db.lineups.where('set_id').equals(s.currentSetId).toArray();
    if (!lineupRows.length) return;

    const playerIds = lineupRows.map((r) => r.player_id);
    const players   = await db.players.bulkGet(playerIds);

    // Reconstruct the starting lineup (same shape as LiveMatchPage hydration)
    let lineup = lineupRows
      .map((row, i) => ({
        position:      row.position,
        serveOrder:    row.serve_order ?? row.position,
        playerId:      row.player_id,
        playerName:    players[i]?.name ?? '',
        jersey:        players[i]?.jersey_number ?? '',
        positionLabel: row.position_label || players[i]?.position || '',
      }))
      .sort((a, b) => a.position - b.position);

    // The set may have started in any rotation: advance from that one.
    const startRotation = rotationFromStartZone(lineup.find((sl) => sl.serveOrder === 1)?.position);
    for (let i = (rotNum - startRotation + 6) % 6; i > 0; i--) lineup = rotateFwd(lineup);

    const manualRotation = { rotation: rotNum, rallies: s.rallyCount, serve_side: serving ? SIDE.US : SIDE.THEM };
    saveOnSet(s.currentSetId, { manual_rotation: manualRotation, libero_pending: null, lineup_reset_at: Date.now() });
    set({
      manualRotation,
      liberoPending:               null,
      lineup,
      rotationNum:                 rotNum,
      serveSide:                   serving ? SIDE.US : SIDE.THEM,
      rallyPhase:                  'pre_serve',
      pendingHblk:                 null,
      actionHistory:               [],
      liberoOnCourt:               false,
      liberoReplacedPlayerId:      null,
      liberoReplacedName:          '',
      liberoReplacedJersey:        '',
      liberoReplacedPositionLabel: '',
    });
  },

  endMatch: async (winner) => {
    const s = get();
    try {
      await db.sets.update(s.currentSetId, {
        status:    SET_STATUS.COMPLETE,
        our_score: s.ourScore,
        opp_score: s.oppScore,
        winner,
      });

      const newSetsUs   = s.ourSetsWon + (winner === SIDE.US   ? 1 : 0);
      const newSetsThem = s.oppSetsWon + (winner === SIDE.THEM ? 1 : 0);

      await db.matches.update(s.matchId, {
        status:       MATCH_STATUS.COMPLETE,
        our_sets_won: newSetsUs,
        opp_sets_won: newSetsThem,
      });
      // Auto-scout this finished match for its opponent (background, never blocks).
      import('../stats/autoScout').then((m) => m.autoScoutMatch(s.matchId)).catch(() => {});

      // Delete any orphan in-progress sets (created by old endSet() calls that were never played)
      await db.sets
        .where('match_id').equals(s.matchId)
        .filter((row) => row.status === SET_STATUS.IN_PROGRESS)
        .delete();

      set({ ourSetsWon: newSetsUs, oppSetsWon: newSetsThem });
    } catch (err) {
      useUiStore.getState().showToast('Failed to end match. Please try again.', 'error');
      throw err;
    }
  },

  // ── Set Revision ──────────────────────────────────────────────────────────

  // Clear all data for a set and put it back to IN_PROGRESS so it can be re-entered.
  // Match status goes back to IN_PROGRESS until finishRevisedSet is called.
  reviseSet: async (setId) => {
    await db.contacts.where('set_id').equals(setId).delete();
    await db.rallies.where('set_id').equals(setId).delete();
    await db.substitutions.where('set_id').equals(setId).delete();
    await db.timeouts.where('set_id').equals(setId).delete();
    await db.lineups.where('set_id').equals(setId).delete();
    const setRow = await db.sets.get(setId);
    await db.sets.update(setId, {
      status:           SET_STATUS.IN_PROGRESS,
      our_score:        0,
      opp_score:        0,
      winner:           null,
      libero_player_id: null,
      our_fudge:        0,
      opp_fudge:        0,
      libero_pending:   null,
      manual_rotation:  null,
      lineup_reset_at:  null,
      revising:         true, // cleared by finishRevisedSet; lets Resume land back in the redo
    });
    if (setRow?.match_id) {
      await db.matches.update(setRow.match_id, { status: MATCH_STATUS.IN_PROGRESS });
    }
  },

  // Permanently delete a set and all its associated data.
  deleteSet: async (setId) => {
    const setRow = await db.sets.get(setId);
    await db.contacts.where('set_id').equals(setId).delete();
    await db.rallies.where('set_id').equals(setId).delete();
    await db.substitutions.where('set_id').equals(setId).delete();
    await db.timeouts.where('set_id').equals(setId).delete();
    await db.lineups.where('set_id').equals(setId).delete();
    await db.sets.delete(setId);
    // Recount set wins from remaining sets and restore match to complete if warranted
    if (setRow?.match_id) {
      const remaining = await db.sets.where('match_id').equals(setRow.match_id).toArray();
      const usWins  = remaining.filter(s => s.winner === SIDE.US).length;
      const oppWins = remaining.filter(s => s.winner === SIDE.THEM).length;
      const winner  = usWins > oppWins ? SIDE.US : oppWins > usWins ? SIDE.THEM : null;
      // Close the gap in the numbering (2, 3 → 1, 2): the set number decides which
      // set is the last one, and so what score it's played to.
      const inOrder = [...remaining].sort((a, b) => (a.set_number ?? 0) - (b.set_number ?? 0));
      for (const [i, row] of inOrder.entries()) {
        if (row.set_number !== i + 1) await db.sets.update(row.id, { set_number: i + 1 });
      }
      // A match still being played stays open until a team has really won it. One
      // that was already finished stays finished unless the delete leaves a tie.
      const match = await db.matches.get(setRow.match_id);
      const open  = remaining.some(s => s.status === SET_STATUS.IN_PROGRESS);
      const done  = !!winner && !open
        && (match?.status === MATCH_STATUS.COMPLETE || matchOutcome(remaining, match?.format).over);
      await db.matches.update(setRow.match_id, {
        status:       done ? MATCH_STATUS.COMPLETE : MATCH_STATUS.IN_PROGRESS,
        winner,
        our_sets_won: usWins,
        opp_sets_won: oppWins,
      });
      if (done) import('../stats/autoScout').then((m) => m.autoScoutMatch(setRow.match_id)).catch(() => {});
    }
  },

  // Directly correct a completed set's final score (e.g. it actually ended 24-26, not 25-23)
  // without touching any stats, contacts, or lineups. Recounts match set-wins in case the
  // winner of the set changes as a result.
  correctSetScore: async (setId, ourScore, oppScore) => {
    const setRow = await db.sets.get(setId);
    if (!setRow) return;
    if (ourScore === oppScore) return; // a finished set always has a winner
    const winner = ourScore > oppScore ? SIDE.US : SIDE.THEM;
    await db.sets.update(setId, { our_score: ourScore, opp_score: oppScore, winner });

    // The set changed hands: the match may no longer be won (the summary then asks
    // what's next), or may be won now.
    const oldWinner = setRow.winner
      ?? (setRow.our_score > setRow.opp_score ? SIDE.US : setRow.opp_score > setRow.our_score ? SIDE.THEM : null);
    if (setRow.match_id && winner !== oldWinner) { await settleMatch(setRow.match_id); return; }

    if (setRow.match_id) {
      const allComplete = await db.sets
        .where('match_id').equals(setRow.match_id)
        .filter((row) => row.status === SET_STATUS.COMPLETE)
        .toArray();
      const newSetsUs   = allComplete.filter((row) => row.winner === SIDE.US).length;
      const newSetsThem = allComplete.filter((row) => row.winner === SIDE.THEM).length;
      await db.matches.update(setRow.match_id, {
        our_sets_won: newSetsUs,
        opp_sets_won: newSetsThem,
      });
    }
  },

  // Finalize a revised set — called by LiveMatchPage when the re-entered set ends.
  // Ends the match only if a team has won it. Returns { done, nextSetId } (settleMatch).
  finishRevisedSet: async (winner) => {
    const s = get();
    await db.sets.update(s.currentSetId, {
      status:    SET_STATUS.COMPLETE,
      revising:  false,
      our_score: s.ourScore,
      opp_score: s.oppScore,
      winner,
    });

    return settleMatch(s.matchId);
  },
}));
