export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

// Visual cell order (top-left → bottom-right) → zone number
// Front row: 4 | 3 | 2     Back row: 5 | 6 | 1
export const ZONE_VISUAL = [4, 3, 2, 5, 6, 1];

// Given serve order k (0-based) and the zone where Player I starts,
// return which court zone that player occupies.
export function serveOrderToZone(serveOrderIdx, startZone) {
  return ((startZone - 1 + serveOrderIdx) % 6) + 1;
}

// The rotation number (1-6) for a set, derived purely from the court zone
// where Player I starts. Zone 1 (serving) = ROT 1, zone 6 = ROT 2, … zone 2 = ROT 6.
// This is the single source of truth for the rotation shown on the live match
// pill, set resets, and mid-match reloads.
export function rotationFromStartZone(startZone) {
  return ((1 - (startZone ?? 1) + 6) % 6) + 1;
}
