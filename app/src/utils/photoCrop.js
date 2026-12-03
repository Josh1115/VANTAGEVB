// Square crop math for the profile photo editor (pure, unit-tested).
// The crop window is a square of `box` px on screen. The image is scaled so
// its SHORT side fills the box at zoom 1 ("cover"), times `zoom`, and moved by
// (dx, dy) screen px from centered. Returns the source rectangle to draw.
export const PHOTO_OUT = 320;       // saved photo is 320×320
export const PHOTO_QUALITY = 0.82;  // JPEG quality → ~20–40 KB
export const MAX_ZOOM = 4;

// Optional `boxH` (defaults to `box`) makes the window a rectangle — used by
// the wide team-photo crop. Square callers are unchanged.
export function coverScale(imgW, imgH, box, boxH = box) {
  return Math.max(box / imgW, boxH / imgH);
}

// Keep the image covering the whole crop window (no empty edges).
export function clampOffset(imgW, imgH, box, zoom, dx, dy, boxH = box) {
  const s = coverScale(imgW, imgH, box, boxH) * zoom;
  const maxX = Math.max(0, (imgW * s - box) / 2);
  const maxY = Math.max(0, (imgH * s - boxH) / 2);
  return { dx: Math.min(maxX, Math.max(-maxX, dx)), dy: Math.min(maxY, Math.max(-maxY, dy)) };
}

// Source rectangle for any window shape.
export function cropRectWH(imgW, imgH, box, boxH, zoom, dx, dy) {
  const s = coverScale(imgW, imgH, box, boxH) * zoom;
  const { dx: cx, dy: cy } = clampOffset(imgW, imgH, box, zoom, dx, dy, boxH);
  const sw = box / s, sh = boxH / s; // source px visible across the window
  return { sx: imgW / 2 - sw / 2 - cx / s, sy: imgH / 2 - sh / 2 - cy / s, sw, sh };
}

export function cropRect(imgW, imgH, box, zoom, dx, dy) {
  const { sx, sy, sw } = cropRectWH(imgW, imgH, box, box, zoom, dx, dy);
  return { sx, sy, size: sw };
}

// Draw the crop to a JPEG data URL (browser only). Square by default (profile
// photo); pass boxH/outH/quality for a rectangle (team photo).
export function renderCrop(img, box, zoom, dx, dy, out = PHOTO_OUT, { boxH = box, outH = out, quality = PHOTO_QUALITY } = {}) {
  const { sx, sy, sw, sh } = cropRectWH(img.naturalWidth, img.naturalHeight, box, boxH, zoom, dx, dy);
  const canvas = document.createElement('canvas');
  canvas.width = out; canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, out, outH);
  return canvas.toDataURL('image/jpeg', quality);
}
