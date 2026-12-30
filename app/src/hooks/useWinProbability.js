import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMatchStore } from '../store/matchStore';
import { useShallow } from 'zustand/react/shallow';
import { MATCH_STATUS } from '../constants';
import { computePQ } from '../stats/engine';
import { computeLiveWinProb } from '../stats/liveWinProb';
import { getRalliesForMatches } from '../stats/queries';
import { db } from '../db/schema';

// Queries completed season matches (excluding current) and returns Bayesian
// priors: { p, q } — global blended rates used as the season prior.
export function useHistoricalPQ(matchId) {
  return useLiveQuery(async () => {
    if (!matchId) return null;
    const match = await db.matches.get(matchId);
    if (!match?.season_id) return null;

    // Opponents are shared by every team, so past meetings are limited to this
    // team's own seasons (JV's games must not move Varsity's win chance).
    const teamId = (await db.seasons.get(match.season_id))?.team_id;
    const teamSeasonIds = new Set(teamId != null
      ? await db.seasons.where('team_id').equals(teamId).primaryKeys()
      : [match.season_id]);

    // Load season history, H2H matches, and current match completed sets in parallel
    const [seasonMatches, h2hMatches, completedSets] = await Promise.all([
      db.matches
        .where('season_id').equals(match.season_id)
        .filter((m) => m.id !== matchId && m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
        .toArray(),
      match.opponent_id
        ? db.matches
            .where('opponent_id').equals(match.opponent_id)
            .filter((m) => teamSeasonIds.has(m.season_id) && m.id !== matchId && m.status === MATCH_STATUS.COMPLETE && m.match_type !== 'exhibition')
            .toArray()
        : Promise.resolve([]),
      db.sets
        .where('match_id').equals(matchId)
        .filter((s) => s.status === 'complete')
        .toArray(),
    ]);

    const [seasonRallies, currentMatchRallies] = await Promise.all([
      getRalliesForMatches(seasonMatches.map((m) => m.id)),
      completedSets.length
        ? db.rallies.where('set_id').anyOf(completedSets.map((s) => s.id)).toArray()
        : Promise.resolve([]),
    ]);

    // Layer 1: season rates as Bayesian baseline (falls back to global defaults if empty)
    const { p: seasonP, q: seasonQ } = computePQ(seasonRallies);

    // Layer 2: H2H evidence tightens prior toward opponent-specific performance.
    // Exclude matches already counted in seasonRallies to avoid double-counting rallies
    // from H2H games played in the current season.
    const seasonMatchIds = new Set(seasonMatches.map((m) => m.id));
    const uniqueH2hMatches = h2hMatches.filter((m) => !seasonMatchIds.has(m.id));
    let p = seasonP, q = seasonQ;
    if (uniqueH2hMatches.length) {
      const h2hRallies = await getRalliesForMatches(uniqueH2hMatches.map((m) => m.id));
      if (h2hRallies.length) ({ p, q } = computePQ(h2hRallies, seasonP, seasonQ));
    }

    return { p, q, currentMatchRallies };
  }, [matchId]);
}

export function useWinProbability() {
  const {
    matchId,
    committedRallies,
    ourScore,
    oppScore,
    serveSide,
    ourSetsWon,
    oppSetsWon,
    setNumber,
    format,
    lastSetScore,
  } = useMatchStore(useShallow((s) => ({
    matchId:          s.matchId,
    committedRallies: s.committedRallies,
    ourScore:         s.ourScore,
    oppScore:         s.oppScore,
    serveSide:        s.serveSide,
    ourSetsWon:       s.ourSetsWon,
    oppSetsWon:       s.oppSetsWon,
    setNumber:        s.setNumber,
    format:           s.format,
    lastSetScore:     s.lastSetScore,
  })));

  const historicalPQ = useHistoricalPQ(matchId);

  return useMemo(() => computeLiveWinProb({
    rallies: committedRallies, historicalPQ, ourScore, oppScore, serveSide, ourSetsWon, oppSetsWon, setNumber, format, lastSetScore,
  }), [committedRallies, historicalPQ, ourScore, oppScore, serveSide, ourSetsWon, oppSetsWon, setNumber, format, lastSetScore]);
}
