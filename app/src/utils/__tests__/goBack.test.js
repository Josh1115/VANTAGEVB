import { describe, it, expect, vi } from 'vitest';
import { goBack } from '../goBack';

describe('goBack', () => {
  it('goes to the previous page when there is in-app history', () => {
    const nav = vi.fn();
    goBack(nav, '/teams/1', { idx: 3 });
    expect(nav).toHaveBeenCalledWith(-1);
  });
  it('falls back to the fixed page when opened directly', () => {
    const nav = vi.fn();
    goBack(nav, '/teams/1', { idx: 0 });
    expect(nav).toHaveBeenCalledWith('/teams/1', { replace: true });
  });
  it('falls back to home when no fixed page and no history', () => {
    const nav = vi.fn();
    goBack(nav, '', null);
    expect(nav).toHaveBeenCalledWith('/', { replace: true });
  });
});
