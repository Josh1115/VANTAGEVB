// One-line summaries shown under each History section title (readable even
// while the section is closed).
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function commitsSummary(sortedCommits) {
  const list = sortedCommits ?? [];
  if (!list.length) return 'No commits yet — tap + Commit to add one';
  const c = list[0];
  const latest = c.player_name && c.college ? ` · Latest: ${c.player_name} → ${c.college}` : '';
  return `${plural(list.length, 'commit')}${latest}`;
}

export function awardsSummary(types, winners) {
  const t = types ?? [];
  if (!t.length) return 'No awards yet — tap + Award to add one';
  const typeName = Object.fromEntries(t.map((x) => [x.id, x.name]));
  const latest = [...(winners ?? [])]
    .filter((w) => typeName[w.type_id])
    .sort((a, b) => String(b.year ?? '').localeCompare(String(a.year ?? '')) || (b.id ?? 0) - (a.id ?? 0))[0];
  const tail = latest ? ` · Latest: ${typeName[latest.type_id]} — ${latest.player_name}${latest.year ? ` (${latest.year})` : ''}` : '';
  return `${plural(t.length, 'award')}${tail}`;
}

export function programSummary(seasonCount, record) {
  if (!seasonCount) return 'No seasons yet — tap + Season to add one';
  const rec = record?.total > 0 ? ` · ${record.wins}–${record.losses} all-time` : '';
  return `${plural(seasonCount, 'season')}${rec}`;
}
