import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudSaveLine, lastCloudSave } from '../lastCloudSave';

const ago = (ms) => `@${ms}`;
const session = { access_token: 't', user: { id: 'u' } };
afterEach(() => vi.unstubAllGlobals());

describe('cloudSaveLine', () => {
  it('uses the cloud time even when this device never synced from the dashboard', () => {
    expect(cloudSaveLine({ status: 'found', at: new Date(5000).toISOString() }, null, ago)).toBe('Last saved to the cloud @5000');
  });
  it('says not synced only when the cloud has no save', () => {
    expect(cloudSaveLine({ status: 'none' }, null, ago)).toMatch(/Not yet synced/);
    expect(cloudSaveLine({ status: 'failed' }, null, ago)).toMatch(/Couldn't check/);
    expect(cloudSaveLine(null, null, ago)).toMatch(/Checking/);
  });
  it('falls back to this device\'s time when offline', () => {
    expect(cloudSaveLine({ status: 'failed' }, 7, ago)).toBe('Last synced on this device @7');
  });
});

describe('lastCloudSave', () => {
  it('tells found, none and failed apart', async () => {
    const reply = (ok, rows) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => rows })));
    reply(true, [{ created_at: 'x' }]); expect(await lastCloudSave(session)).toEqual({ status: 'found', at: 'x' });
    reply(true, []);                    expect(await lastCloudSave(session)).toEqual({ status: 'none' });
    reply(false, null);                 expect(await lastCloudSave(session)).toEqual({ status: 'failed' });
  });
});
