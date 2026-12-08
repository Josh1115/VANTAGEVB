// Remembers the coach's answer to the Home page school logo pop-up, per school
// on this device: 'never', or the time it may be shown again.
const KEY = 'vantage_logo_popup';
export const LOGO_POPUP_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

const read = () => {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') ?? {}; } catch { return {}; }
};

export function isLogoPopupHidden(school, now = Date.now()) {
  const v = read()[school];
  return v === 'never' || (typeof v === 'number' && now < v);
}

export function hideLogoPopup(school, never, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [school]: never ? 'never' : now + LOGO_POPUP_SNOOZE_MS }));
  } catch { /* private mode: it just asks again */ }
}
