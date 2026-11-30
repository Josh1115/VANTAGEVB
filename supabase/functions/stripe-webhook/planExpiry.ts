// Season passes: a plan ends on a fixed date, not 6 months after purchase.
//   Bought Jun 1 – Nov 30 (Chicago time) → Fall pass,   ends end of Jan 31
//   Bought Dec 1 – May 31                → Spring pass, ends end of Jul 31
// "End of Jan 31" = Feb 1 00:00 Chicago = 06:00 UTC (always CST);
// "end of Jul 31" = Aug 1 00:00 Chicago = 05:00 UTC (always CDT).
// MUST match app/src/utils/seasonPass.js (tested side by side there) and the
// SQL in supabase/migrations/20261130_season_pass.sql, which the webhook calls.

const fallEnd   = (y: number) => new Date(Date.UTC(y, 1, 1, 6));   // Feb 1 06:00Z
const springEnd = (y: number) => new Date(Date.UTC(y, 7, 1, 5));   // Aug 1 05:00Z

function chicagoYearMonth(d: Date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: 'numeric' }).formatToParts(d);
  return { y: Number(parts.find(p => p.type === 'year')!.value), m: Number(parts.find(p => p.type === 'month')!.value) };
}

// The pass bought on this date ends at...
export function passEndForPurchase(now: Date = new Date()): Date {
  const { y, m } = chicagoYearMonth(now);
  if (m >= 6 && m <= 11) return fallEnd(y + 1);
  if (m === 12) return springEnd(y + 1);
  return springEnd(y);
}

const ends = (y: number) => [fallEnd(y - 1), springEnd(y - 1), fallEnd(y), springEnd(y), fallEnd(y + 1), springEnd(y + 1)];

// First pass end strictly after d.
export function nextPassEnd(d: Date): Date {
  return ends(d.getUTCFullYear()).find(e => e > d)!;
}

// Last pass end strictly before d.
export function prevPassEnd(d: Date): Date {
  return ends(d.getUTCFullYear()).reverse().find(e => e < d)!;
}

export const isPassEnd = (d: Date): boolean => ends(d.getUTCFullYear()).some(e => e.getTime() === d.getTime());

// New end date for a purchase. With paid time still left that already reaches
// this pass's end (renewing early), the next pass is added after it.
export function nextPlanExpiry(currentExpiresAt: string | null | undefined, now: Date = new Date(), hasPaidPlan = true): Date {
  const base = passEndForPurchase(now);
  const current = currentExpiresAt ? new Date(currentExpiresAt) : null;
  if (hasPaidPlan && current && current > now && current >= base) return nextPassEnd(current);
  return base;
}

// End date after one payment is fully refunded: one pass comes off. Plans bought
// before season passes (end date not on a pass end) lose 6 months as before.
// null = no time left, switch the plan off.
export function refundedPlanExpiry(currentExpiresAt: string | null | undefined, now: Date = new Date()): Date | null {
  if (!currentExpiresAt) return null;
  const cur = new Date(currentExpiresAt);
  let next: Date;
  if (isPassEnd(cur)) next = prevPassEnd(cur);
  else { next = new Date(cur); next.setMonth(next.getMonth() - 6); }
  return next > now ? next : null;
}
