import { db } from '../db/schema';
import { parseOldLeaderName, leaderTypeName } from './awardPresets';

const low = (s) => String(s ?? '').trim().toLowerCase();

// Old stat-leader awards were one award per place ("2nd in Conference in Kills").
// Fold each into a single award per stat + level ("Conference Kills Leader") and
// move the place onto the winner. Safe to run repeatedly (e.g. if sync brings an
// old award back from another device). Returns how many old awards were folded.
export async function convertLeaderAwards(teamId) {
  if (teamId == null) return 0;
  const types = await db.accolade_types.where('team_id').equals(teamId).toArray();
  const old = types.map(t => ({ t, p: parseOldLeaderName(t.name) })).filter(x => x.p);
  if (old.length === 0) return 0;
  await db.transaction('rw', [db.accolade_types, db.accolade_winners], async () => {
    const byName = new Map(types.map(t => [low(t.name), t]));
    for (const { t, p } of old) {
      const name = leaderTypeName(p.stat, p.level);
      let target = byName.get(low(name));
      if (!target) {
        const id = await db.accolade_types.add({ team_id: teamId, name, sort_order: t.sort_order ?? Date.now() });
        target = { id, name };
        byName.set(low(name), target);
      }
      const have = await db.accolade_winners.where('type_id').equals(target.id).toArray();
      const winners = await db.accolade_winners.where('type_id').equals(t.id).toArray();
      for (const w of winners) {
        const same = have.find(h => String(h.year ?? '').trim() === String(w.year ?? '').trim() && (
          (w.player_uid && h.player_uid === w.player_uid) || low(h.player_name) === low(w.player_name)));
        if (same) {
          if (same.place == null) await db.accolade_winners.update(same.id, { place: p.place });
          await db.accolade_winners.delete(w.id);
        } else {
          await db.accolade_winners.update(w.id, { type_id: target.id, place: p.place });
          have.push({ ...w, type_id: target.id, place: p.place });
        }
      }
      await db.accolade_types.delete(t.id);
    }
  });
  return old.length;
}
