// Lead changes, ties and biggest lead/deficit from a set's running score.
// `pts` = [{ us, opp }, ...] in rally order, starting at 0-0.
export function setScoreFlow(pts) {
  let leadChanges = 0, ties = 0, maxLead = 0, maxDeficit = 0, leader = null;
  for (let i = 1; i < (pts?.length ?? 0); i++) {
    const diff = pts[i].us - pts[i].opp;
    if (diff === 0) { ties++; continue; }
    const now = diff > 0 ? 'us' : 'opp';
    if (leader && now !== leader) leadChanges++;
    leader = now;
    if (diff > maxLead) maxLead = diff;
    if (-diff > maxDeficit) maxDeficit = -diff;
  }
  return { leadChanges, ties, maxLead, maxDeficit };
}

// Match totals from [{ setNumber, flow }]: counts add up; biggest lead and
// deficit list every set where that biggest margin happened (ties included).
export function matchScoreFlow(sets) {
  const total = { leadChanges: 0, ties: 0, maxLead: 0, maxLeadSets: [], maxDeficit: 0, maxDeficitSets: [] };
  for (const { setNumber, flow } of sets ?? []) {
    total.leadChanges += flow.leadChanges;
    total.ties += flow.ties;
    if (flow.maxLead > 0 && flow.maxLead > total.maxLead) { total.maxLead = flow.maxLead; total.maxLeadSets = [setNumber]; }
    else if (flow.maxLead > 0 && flow.maxLead === total.maxLead) total.maxLeadSets.push(setNumber);
    if (flow.maxDeficit > 0 && flow.maxDeficit > total.maxDeficit) { total.maxDeficit = flow.maxDeficit; total.maxDeficitSets = [setNumber]; }
    else if (flow.maxDeficit > 0 && flow.maxDeficit === total.maxDeficit) total.maxDeficitSets.push(setNumber);
  }
  return total;
}

// [2] → 'Set 2', [1, 3] → 'Sets 1 & 3', [1, 2, 4] → 'Sets 1, 2 & 4'
export function setsLabel(nums) {
  if (!nums?.length) return null;
  if (nums.length === 1) return `Set ${nums[0]}`;
  return `Sets ${nums.slice(0, -1).join(', ')} & ${nums[nums.length - 1]}`;
}

// Running score for the timeout screen's graph, starting at 0-0. Rally numbers start over
// every set, so sets have to go in order first. setNumbers = { [set_id]: set_number }.
export function scoreTimeline(rallies, setNumbers = {}) {
  const setOf = (r) => setNumbers[r.set_id] ?? r.set_id;
  const pts = [{ x: 0, us: 0, opp: 0 }];
  let us = 0, opp = 0;
  for (const r of [...(rallies ?? [])].sort((a, b) => setOf(a) - setOf(b) || a.set_id - b.set_id || a.rally_number - b.rally_number)) {
    if (r.point_winner === 'us') us++;
    else opp++;
    pts.push({ x: pts.length, us, opp });
  }
  return pts;
}
