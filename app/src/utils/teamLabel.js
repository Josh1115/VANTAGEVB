// Short name for OUR side on charts, tables and score boxes: the team's
// abbreviation, else the first 3 letters of its name (same rule as the Live
// Match scoreboard). '' when there's no team — callers keep their own fallback.
export function ourShortName(team) {
  const abbr = String(team?.abbreviation ?? '').trim();
  if (abbr) return abbr;
  const name = String(team?.name ?? '').trim();
  return name ? name.slice(0, 3).toUpperCase() : '';
}
