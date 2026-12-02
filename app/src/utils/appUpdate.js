/* global __BUILD_ID__ */
// Stops a sync/restore when this device is running an older copy of Vantage
// than the website. An old copy can misread cloud data saved by a newer one
// (e.g. the Storage-file pointer from 2026-12-02), so it must update first.
const BUILD_ID = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : '';

export const APP_UPDATE_ERROR = 'AppUpdateNeeded';
export const APP_UPDATE_MESSAGE = 'Vantage just got an update. Updating now — try again in a few seconds.';

// Ask the browser to fetch the new version; UpdatePrompt then reloads the app
// (or waits until a live match ends).
export function requestAppUpdate() {
  navigator.serviceWorker?.getRegistration()
    .then((reg) => reg?.update())
    .catch(() => {});
}

// Throws APP_UPDATE_ERROR if the website has a newer build than this device.
// Offline / check failed / dev build → let the sync go ahead as before.
export async function assertLatestApp() {
  if (!BUILD_ID || !import.meta.env.PROD) return;
  let latest = null;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    latest = (await res.json())?.build ?? null;
  } catch {
    return;
  }
  if (!latest || String(latest) === BUILD_ID) return;
  requestAppUpdate();
  const err = new Error(APP_UPDATE_MESSAGE);
  err.name = APP_UPDATE_ERROR;
  throw err;
}
