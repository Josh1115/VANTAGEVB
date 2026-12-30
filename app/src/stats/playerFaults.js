// Points a player's own mistakes gave the other team. One list for every page that
// shows it, so Offensive Production and the Report Card can't disagree.
export const playerFaults = (r) =>
  ['se', 'ae', 'net', 'lift', 'dbl', 'bhe', 'fbe', 'p0', 'free0'].reduce((sum, k) => sum + (r?.[k] ?? 0), 0);
