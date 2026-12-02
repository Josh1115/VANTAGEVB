// "Remove background" for uploaded logos (college commits).
// Finds the solid background colour touching the image edges and makes it
// see-through, flood-filling inward from the edges only — so white letters
// INSIDE a logo stay, because the fill can't reach them past the logo's
// outline. Pixels on the logo's outline that are only partly background
// colour (anti-aliasing) are faded instead of cut, so there's no white halo.
// Works on plain/solid backgrounds; photos and gradients aren't supported.

const TOL = 48;        // colour distance still counted as "background"
const SOFT = TOL * 2;  // up to here, edge pixels are faded instead of erased

const dist = (d, i, c) => Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);

// Most common (roughly grouped) colour among the opaque edge pixels.
function edgeColor(d, w, h) {
  const counts = new Map();
  let opaque = 0;
  const add = (x, y) => {
    const i = (y * w + x) * 4;
    if (d[i + 3] < 128) return;
    opaque++;
    const key = `${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`;
    const e = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += d[i]; e.g += d[i + 1]; e.b += d[i + 2];
    counts.set(key, e);
  };
  for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { add(0, y); add(w - 1, y); }
  const edgeTotal = 2 * w + 2 * Math.max(0, h - 2);
  if (opaque < edgeTotal * 0.5) return null; // edges already mostly see-through
  let best = null;
  for (const e of counts.values()) if (!best || e.n > best.n) best = e;
  return [best.r / best.n, best.g / best.n, best.b / best.n];
}

// Works on an ImageData-like { data, width, height } in place.
// Returns how many pixels were erased (0 = nothing to remove).
export function removeBackgroundPixels(img) {
  const { data: d, width: w, height: h } = img;
  const bg = edgeColor(d, w, h);
  if (!bg) return 0;
  const seen = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (seen[p]) return;
    const i = p * 4;
    if (d[i + 3] > 0 && dist(d, i, bg) > TOL) return;
    seen[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  let erased = 0;
  while (stack.length) {
    const p = stack.pop();
    if (d[p * 4 + 3] > 0) erased++;
    d[p * 4 + 3] = 0;
    const x = p % w, y = (p - x) / w;
    push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
  }
  if (!erased) return 0;
  // Outline pixels next to erased background are a blend of logo colour and
  // background colour (anti-aliasing). Work out how much is logo — compare with
  // the strongest logo colour nearby — and turn the rest see-through, so no
  // light fringe is left around the logo.
  const src = new Uint8ClampedArray(d);
  for (let p = 0; p < w * h; p++) {
    if (seen[p]) continue;
    const x = p % w, y = (p - x) / w;
    const nearBg = (x > 0 && seen[p - 1]) || (x < w - 1 && seen[p + 1])
      || (y > 0 && seen[p - w]) || (y < h - 1 && seen[p + w]);
    if (!nearBg) continue;
    let f = -1, fd = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (seen[q]) continue;
      const qd = dist(src, q * 4, bg);
      if (qd > fd) { fd = qd; f = q; }
    }
    const i = p * 4;
    if (f < 0 || fd < SOFT) {
      // Thin pale bit with no solid logo colour nearby: fade by closeness to bg.
      const dd = dist(src, i, bg);
      if (dd < SOFT) d[i + 3] = Math.round(src[i + 3] * Math.max(0, (dd - TOL) / (SOFT - TOL)));
      continue;
    }
    const fi = f * 4;
    let num = 0, den = 0;
    for (let k = 0; k < 3; k++) {
      const fb = src[fi + k] - bg[k];
      num += (src[i + k] - bg[k]) * fb;
      den += fb * fb;
    }
    const a = Math.min(1, Math.max(0, num / den));
    d[i] = src[fi]; d[i + 1] = src[fi + 1]; d[i + 2] = src[fi + 2];
    d[i + 3] = Math.round(src[i + 3] * a);
  }
  return erased;
}

// Data URL in → PNG data URL out with the background removed.
// Resolves to null when there was no solid background to remove.
export function removeLogoBackground(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (!removeBackgroundPixels(pixels)) { resolve(null); return; }
      ctx.putImageData(pixels, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Could not read the image'));
    img.src = dataUrl;
  });
}
