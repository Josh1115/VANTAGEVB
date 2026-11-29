// Games played = wins + losses (null when neither is entered).
export function gamesFromRecord(wins, losses) {
  if ((wins === '' || wins == null) && (losses === '' || losses == null)) return null;
  return (Number(wins) || 0) + (Number(losses) || 0);
}
