// The record saved on a player when a coach adds a photo: who confirmed
// they have permission (and a parent/guardian's, for minors), when, and
// which Terms version they agreed to. Synced with the player in backups.
export function photoConsentRecord(user, termsVersion, now = new Date()) {
  return {
    at: now.toISOString(),
    user_id: user?.id ?? null,
    email: user?.email ?? null,
    terms: termsVersion ?? null,
    statement: 'permission-from-player-and-guardian; follows photo rules',
  };
}
