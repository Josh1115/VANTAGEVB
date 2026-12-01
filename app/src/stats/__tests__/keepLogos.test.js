import { describe, it, expect } from 'vitest';
import { keepLogos } from '../merge';

describe('keepLogos (sync never wipes a logo with a blank copy)', () => {
  it('keeps the existing logo when the newer copy has none', () => {
    expect(keepLogos({ name: 'P', logo_data_url: null }, { logo_data_url: 'data:x' }, ['logo_data_url']).logo_data_url).toBe('data:x');
    expect(keepLogos({ name: 'P' }, { logo_data_url: 'data:x' }, ['logo_data_url']).logo_data_url).toBe('data:x');
  });
  it('a deliberate removal (empty string) still syncs', () => {
    expect(keepLogos({ logo_data_url: '' }, { logo_data_url: 'data:x' }, ['logo_data_url']).logo_data_url).toBe('');
  });
  it('a newer logo replaces the old one', () => {
    expect(keepLogos({ logo_data: 'data:new' }, { logo_data: 'data:old' }, ['logo_data']).logo_data).toBe('data:new');
  });
  it('nothing to keep when neither copy has a logo', () => {
    expect(keepLogos({ logo_data_url: null }, { logo_data_url: null }, ['logo_data_url']).logo_data_url).toBe(null);
  });
});
