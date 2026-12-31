import { describe, expect, it, vi } from 'vitest';
import { keepStorage } from '../keepStorage';

describe('keepStorage', () => {
  it('asks once, and not again when already protected', async () => {
    const persist = vi.fn(async () => true);
    expect(await keepStorage({ persisted: async () => false, persist })).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(await keepStorage({ persisted: async () => true, persist })).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
  });
  it('never throws when the browser says no, fails, or is too old', async () => {
    expect(await keepStorage({ persisted: async () => false, persist: async () => false })).toBe(false);
    expect(await keepStorage({ persisted: async () => { throw new Error('x'); }, persist: async () => true })).toBe(false);
    expect(await keepStorage({})).toBe(false);
    expect(await keepStorage(undefined)).toBe(false);
  });
});
