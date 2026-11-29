// Square crop math for the profile photo editor (pure, unit-tested).
// The crop window is a square of `box` px on screen. The image is scaled so
// its SHORT side fills the box at zoom 1 ("cover"), times `zoom`, and moved by
// (dx, dy) screen px from centered. Returns the source rectangle to draw.
export const PHOTO_OUT = 320;       // saved photo is 320×320
export const PHOTO_QUALITY = 0.82;  // JPEG quality → ~20–40 KB
export const MAX_ZOOM = 4;

export function coverScale(imgW, imgH, box) {
  return box / Math.min(imgW, imgH);
}

// Keep the image covering the whole crop window (no empty edges).
export function clampOffset(imgW, imgH, box, zoom, dx, dy) {
  const s = coverScale(imgW, imgH, box) * zoom;
  const maxX = Math.max(0, (imgW * s - box) / 2);
  const maxY = Math.max(0, (imgH * s - box) / 2);
  return { dx: Math.min(maxX, Math.max(-maxX, dx)), dy: Math.min(maxY, Math.max(-maxY, dy)) };
}

export function cropRect(imgW, imgH, box, zoom, dx, dy) {
  const s = coverScale(imgW, imgH, box) * zoom;
  const { dx: cx, dy: cy } = clampOffset(imgW, imgH, box, zoom, dx, dy);
  const size = box / s; // source px visible across the window
  const sx = imgW / 2 - size / 2 - cx / s;
  const sy = imgH / 2 - size / 2 - cy / s;
  return { sx, sy, size };
}

// Draw the crop to a small JPEG data URL (browser only).
export function renderCrop(img, box, zoom, dx, dy, out = PHOTO_OUT) {
  const { sx, sy, size } = cropRect(img.naturalWidth, img.naturalHeight, box, zoom, dx, dy);
  const canvas = document.createElement('canvas');
  canvas.width = out; canvas.height = out;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, size, size, 0, 0, out, out);
  return canvas.toDataURL('image/jpeg', PHOTO_QUALITY);
}
