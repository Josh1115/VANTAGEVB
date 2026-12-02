// Cloud backup file storage.
//
// The whole-database backup used to live inside one giant `backups.payload`
// database row. Every sync rewrote that row, and the database had to keep the
// old copy around until clean-up ran — syncing a few times in a row made the
// server time out. Now the data goes to a compressed (gzip) file in Supabase
// Storage, and the row only holds a tiny pointer to it:
//   { storage_path, encoding: 'gzip' | 'none', bytes, version }
// The row is still the "lock" (created_at optimistic lock) and the source of
// truth for which file is current. Rows written the old way (full payload
// inline) are still read as-is.

export const BACKUP_BUCKET = 'backups';

export const isStoragePointer = (p) =>
  !!p && typeof p === 'object' && typeof p.storage_path === 'string';

async function gzip(text) {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}

async function gunzip(blob) {
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

// Uploads the backup as a new file (never overwrites — each upload gets its own
// name, so losing the lock race can't clobber the file another device just
// pointed the row at). Returns the pointer to store in the row.
export async function uploadPayloadFile(supabase, userId, payload) {
  const json = JSON.stringify(payload);
  const gz = await gzip(json);
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json${gz ? '.gz' : ''}`;
  const path = `${userId}/${name}`;
  const body = gz ?? new Blob([json], { type: 'application/json' });
  const { error } = await supabase.storage.from(BACKUP_BUCKET).upload(path, body, {
    contentType: gz ? 'application/gzip' : 'application/json',
    upsert: false,
  });
  if (error) throw error;
  return { storage_path: path, encoding: gz ? 'gzip' : 'none', bytes: json.length, version: payload.version };
}

export async function downloadPayloadFile(supabase, pointer) {
  const { data, error } = await supabase.storage.from(BACKUP_BUCKET).download(pointer.storage_path);
  if (error) throw error;
  const text = pointer.encoding === 'gzip' ? await gunzip(data) : await data.text();
  return JSON.parse(text);
}

// Best effort — a left-over file only costs a little storage.
export async function removePayloadFile(supabase, path) {
  if (!path) return;
  try {
    await supabase.storage.from(BACKUP_BUCKET).remove([path]);
  } catch { /* ignore */ }
}

// Row payload → the actual backup data (downloads the file when it's a pointer).
export async function resolveCloudPayload(supabase, payload) {
  return isStoragePointer(payload) ? downloadPayloadFile(supabase, payload) : payload;
}
