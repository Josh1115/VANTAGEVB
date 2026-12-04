import { STORAGE_KEYS, getIntStorage, setStorageItem } from './storage';

// The step-by-step "sync your other devices" pop-up (SyncDoneModal) shows the
// first SYNC_STEPS_LIMIT times per device, or until "Don't show this again";
// after that, callers show SYNC_DONE_TOAST instead.
export const SYNC_STEPS_LIMIT = 3;
export const SYNC_DONE_TOAST = 'Synced! Remember to tap Sync Now on your other devices.';

export function shouldShowSyncSteps() {
  return getIntStorage(STORAGE_KEYS.SYNC_STEPS_SEEN, 0) < SYNC_STEPS_LIMIT;
}

export function markSyncStepsSeen(dontShowAgain) {
  const seen = getIntStorage(STORAGE_KEYS.SYNC_STEPS_SEEN, 0);
  setStorageItem(STORAGE_KEYS.SYNC_STEPS_SEEN, dontShowAgain ? SYNC_STEPS_LIMIT : seen + 1);
}
