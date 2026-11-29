import { describe, it, expect } from 'vitest';
import { photoConsentRecord } from '../photoConsent';

describe('photoConsentRecord', () => {
  it('records who, when and which terms', () => {
    const r = photoConsentRecord({ id: 'u1', email: 'c@x.com' }, '2026-11-29', new Date('2026-11-29T12:00:00Z'));
    expect(r).toMatchObject({ at: '2026-11-29T12:00:00.000Z', user_id: 'u1', email: 'c@x.com', terms: '2026-11-29' });
    expect(r.statement).toBeTruthy();
  });
  it('still saves when signed-out details are missing', () => {
    expect(photoConsentRecord(null, null).user_id).toBeNull();
  });
});
