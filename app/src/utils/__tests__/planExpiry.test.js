import { describe, it, expect } from 'vitest';
import * as app from '../seasonPass';
import * as hook from '../../../../supabase/functions/stripe-webhook/planExpiry';

const FALL_27   = '2027-02-01T06:00:00.000Z'; // end of Jan 31, 2027 (Chicago)
const SPRING_27 = '2027-08-01T05:00:00.000Z'; // end of Jul 31, 2027
const FALL_28   = '2028-02-01T06:00:00.000Z';
const iso = (d) => d?.toISOString() ?? null;

describe.each([['app', app], ['webhook', hook]])('season passes (%s copy)', (_, P) => {
  it.each([
    ['2026-06-01T12:00:00Z', FALL_27],          // first day of fall window
    ['2026-08-15T12:00:00Z', FALL_27],
    ['2026-11-30T23:00:00Z', FALL_27],          // still Nov 30 in Chicago (Dec 1 05:00Z)
    ['2026-12-01T12:00:00Z', SPRING_27],        // Dec → boys pass
    ['2027-02-20T12:00:00Z', SPRING_27],
    ['2027-05-31T12:00:00Z', SPRING_27],
    ['2027-06-01T12:00:00Z', FALL_28],
  ])('bought %s ends %s', (bought, end) => {
    expect(iso(P.nextPlanExpiry(null, new Date(bought)))).toBe(end);
  });

  it('renewing early adds the next pass after the current one', () => {
    expect(iso(P.nextPlanExpiry(FALL_27, new Date('2026-10-01T12:00:00Z')))).toBe(SPRING_27);
    expect(iso(P.nextPlanExpiry(SPRING_27, new Date('2026-10-01T12:00:00Z')))).toBe(FALL_28);
  });

  it('a fall plan bought for the spring window just gets the spring pass', () => {
    expect(iso(P.nextPlanExpiry(FALL_27, new Date('2027-01-10T12:00:00Z')))).toBe(SPRING_27);
  });

  it('an old 6-month plan ending past this pass rolls to the next pass end', () => {
    expect(iso(P.nextPlanExpiry('2027-03-10T12:00:00Z', new Date('2026-11-01T12:00:00Z')))).toBe(SPRING_27);
  });

  it('expired time or a trial is ignored', () => {
    expect(iso(P.nextPlanExpiry('2026-01-01T00:00:00Z', new Date('2026-09-01T12:00:00Z')))).toBe(FALL_27);
    expect(iso(P.nextPlanExpiry(SPRING_27, new Date('2026-09-01T12:00:00Z'), false))).toBe(FALL_27);
  });

  it('a refund takes off one pass', () => {
    const now = new Date('2026-10-01T12:00:00Z');
    expect(P.refundedPlanExpiry(FALL_27, now)).toBeNull();
    expect(iso(P.refundedPlanExpiry(SPRING_27, now))).toBe(FALL_27);
    const renewed = P.nextPlanExpiry(FALL_27, now);
    expect(iso(P.refundedPlanExpiry(renewed.toISOString(), now))).toBe(FALL_27);
  });

  it('a refund on an old 6-month plan still takes 6 months', () => {
    const now = new Date('2026-10-01T12:00:00Z');
    expect(P.refundedPlanExpiry('2027-02-10T12:00:00Z', now)).toBeNull();
    expect(iso(P.refundedPlanExpiry('2027-08-10T12:00:00Z', now))).toBe('2027-02-10T12:00:00.000Z');
    expect(P.refundedPlanExpiry(null, now)).toBeNull();
  });

  it('does not change the date passed in', () => {
    const now = new Date('2026-10-01T12:00:00Z');
    P.nextPlanExpiry(FALL_27, now);
    expect(now.toISOString()).toBe('2026-10-01T12:00:00.000Z');
  });
});
