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
// deficit keep the set they happened in (first set wins a tie).
export function matchScoreFlow(sets) {
  const total = { leadChanges: 0, ties: 0, maxLead: 0, maxLeadSet: null, maxDeficit: 0, maxDeficitSet: null };
  for (const { setNumber, flow } of sets ?? []) {
    total.leadChanges += flow.leadChanges;
    total.ties += flow.ties;
    if (flow.maxLead > total.maxLead) { total.maxLead = flow.maxLead; total.maxLeadSet = setNumber; }
    if (flow.maxDeficit > total.maxDeficit) { total.maxDeficit = flow.maxDeficit; total.maxDeficitSet = setNumber; }
  }
  return total;
}
