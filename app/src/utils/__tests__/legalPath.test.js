import { describe, it, expect } from 'vitest';
import { legalPageFor } from '../legalPath';

describe('legalPageFor', () => {
  it('finds the terms and privacy pages', () => {
    expect(['/terms', '/terms/', '/Privacy'].map(legalPageFor)).toEqual(['terms', 'terms', 'privacy']);
  });
  it('leaves every other page alone', () => {
    expect(['/', '/settings', '/terms/extra', '/help/terms', undefined].map(legalPageFor)).toEqual([null, null, null, null, null]);
  });
});
