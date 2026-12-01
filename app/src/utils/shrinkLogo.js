// Shrink a logo image (data URL) so its longest side is at most `max` px,
// returned as a PNG data URL. Keeps stored logos (and backups/sync) small.
export function shrinkLogo(dataUrl, max = 128) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth;
      let h = img.naturalHeight;
      if (w > max || h > max) {
        const scale = max / Math.max(w, h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Could not read logo image'));
    img.src = dataUrl;
  });
}

// Opponent record for a match: by linked id, else by name (case-insensitive).
export async function findMatchOpponent(db, match, name) {
  let opp = match?.opponent_id ? await db.opponents.get(match.opponent_id) : null;
  const n = (name ?? match?.opponent_name ?? '').trim();
  if (!opp && n) opp = await db.opponents.where('name').equalsIgnoreCase(n).first();
  return opp ?? null;
}
