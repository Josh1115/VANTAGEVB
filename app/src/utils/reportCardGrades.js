// Report Card: how much a player must have done before a skill gets a letter
// grade. Without this, one kill on one swing graded as an A.
// Rate stats count tries; per-set stats count sets played.
export const GRADE_MINIMUMS = {
  Serving:   { key: 'sa', min: 20, unit: 'serves' },
  Passing:   { key: 'pa', min: 20, unit: 'rated passes' },
  Attacking: { key: 'ta', min: 20, unit: 'swings' },
  Defense:   { key: 'sp', min: 5,  unit: 'sets' },
  Blocking:  { key: 'sp', min: 5,  unit: 'sets' },
  Setting:   { key: 'sp', min: 5,  unit: 'sets' },
};

// Receptions typed in from a box score have no rating, so they can't be graded.
export const ratedPasses = (row) => (row?.p0 ?? 0) + (row?.p1 ?? 0) + (row?.p2 ?? 0) + (row?.p3 ?? 0);

// null = enough to grade; otherwise progress toward one ("12 of 20 passes").
export function notEnoughToGrade(skill, row) {
  const rule = GRADE_MINIMUMS[skill];
  if (!rule) return null;
  const have = skill === 'Passing' ? ratedPasses(row) : row?.[rule.key] ?? 0;
  return have >= rule.min ? null : `${have} of ${rule.min} ${rule.unit}`;
}

// The three numbers behind each grade, shown on the right side of its box.
const GRADE_DETAILS = {
  Serving:   [['ace', 'Aces'], ['se', 'Errors'], ['sa', 'Serves']],
  Passing:   [['p3', 'Perfect'], ['p0', 'Zeros'], ['pa', 'Passes']],
  Attacking: [['k', 'Kills'], ['ae', 'Errors'], ['ta', 'Swings']],
  Defense:   [['dig', 'Digs'], ['de', 'Errors'], ['sp', 'Sets']],
  Blocking:  [['bs', 'Solo'], ['ba', 'Assists'], ['sp', 'Sets']],
  Setting:   [['ast', 'Assists'], ['bhe', 'Errors'], ['sp', 'Sets']],
};
export function gradeDetails(skill, row) {
  return (GRADE_DETAILS[skill] ?? []).map(([key, label]) => ({ label, value: row?.[key] ?? 0 }));
}
