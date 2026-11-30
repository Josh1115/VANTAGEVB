// "#N All Time" tags: where a season's leaders and team totals sit on the
// Records page's own Season / Team Season top-10 lists (same as the dashboard).
// Shared by the season page and the team page's Schedule tab.
import { useState, useEffect } from 'react';
import { db } from '../db/schema';
import { allTimeRank } from '../utils/seasonUtils';

export function useAllTimeRanks(id, seasonStats) {
  const [allTimeRanks, setAllTimeRanks] = useState(null);
  useEffect(() => {
    if (!seasonStats?.teamId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const season = await db.seasons.get(id);
        const { computeLeaderboards } = await import('../pages/RecordsPage');
        const [playerBoards, teamBoards] = await Promise.all([
          computeLeaderboards('season', seasonStats.teamId),
          computeLeaderboards('team_season', seasonStats.teamId),
        ]);
        const thisYear = (r) => String(r.year) === String(season?.year);
        const playerRank = (statKey, leader) =>
          leader?.id ? allTimeRank(playerBoards[statKey], r => thisYear(r) && r.player_id === leader.id) : null;
        const L = seasonStats.leaders;
        if (cancelled) return;
        setAllTimeRanks({
          players: {
            kills: playerRank('k', L.kills), aces: playerRank('ace', L.aces), blocks: playerRank('blk', L.blocks),
            digs: playerRank('dig', L.digs), assists: playerRank('ast', L.assists),
          },
          team: Object.fromEntries(
            ['k', 'ace', 'blk', 'dig', 'ast', 'hit_pct', 'si_pct', 'ace_pct'].map(k => [k, allTimeRank(teamBoards[k], thisYear)])
          ),
        });
      } catch {
        if (!cancelled) setAllTimeRanks(null); // no tags is better than a broken page
      }
    })();
    return () => { cancelled = true; };
  }, [seasonStats, id]);
  return allTimeRanks;
}

export const allTimeLabel = (rank) => rank != null && (
  <span className="text-[8px] font-bold leading-tight text-amber-400 text-center">#{rank} All Time</span>
);
