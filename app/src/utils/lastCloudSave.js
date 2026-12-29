// When was this account last saved to the cloud? { status: 'found', at } | 'none' | 'failed'.
// Plain fetch with the token we already hold: see AuthContext on iOS and getSession().
export async function lastCloudSave(session) {
  try {
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/backups?select=created_at&user_id=eq.${encodeURIComponent(session.user.id)}&order=created_at.desc&limit=1`,
      { headers: { Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Accept: 'application/json' } },
    );
    if (!res.ok) return { status: 'failed' };
    const rows = await res.json();
    return rows?.[0]?.created_at ? { status: 'found', at: rows[0].created_at } : { status: 'none' };
  } catch {
    return { status: 'failed' };
  }
}

// The dashboard's line under Sync Now. `cloud` = lastCloudSave() result (null while
// checking), `deviceAt` = this device's own last sync in ms, `ago` = time formatter.
// Never says "not yet synced" unless the cloud itself said there is no save.
export function cloudSaveLine(cloud, deviceAt, ago) {
  if (cloud?.status === 'found') return `Last saved to the cloud ${ago(new Date(cloud.at).getTime())}`;
  if (cloud?.status === 'none') return 'Not yet synced to the cloud';
  if (deviceAt) return `Last synced on this device ${ago(deviceAt)}`;
  return cloud ? "Couldn't check your last cloud save" : 'Checking your last cloud save…';
}
