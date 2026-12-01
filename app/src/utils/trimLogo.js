import { useEffect, useState } from 'react';

// Crops away empty edges around a logo — fully transparent pixels, or a solid
// background color matching the corners — so the visible mark starts right at
// the image edge. Used where spacing must be measured from the logo itself.
const cache = new Map(); // src -> trimmed data URL (or original on failure)

export function trimLogo(src) {
  if (!src) return Promise.resolve(src);
  if (cache.has(src)) return Promise.resolve(cache.get(src));
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, w, h).data;
        const px = (x, y) => (y * w + x) * 4;
        // Solid background = all four corners opaque and the same color.
        const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
        const near = (i, j) => Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) < 40;
        const solidBg = corners.every((i) => d[i + 3] > 240 && near(i, corners[0]));
        const isBg = (i) => d[i + 3] < 16 || (solidBg && near(i, corners[0]));
        let top = h, left = w, right = -1, bottom = -1;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (!isBg(px(x, y))) {
              if (x < left) left = x;
              if (x > right) right = x;
              if (y < top) top = y;
              if (y > bottom) bottom = y;
            }
          }
        }
        let out = src;
        if (right >= left && bottom >= top && (left > 0 || top > 0 || right < w - 1 || bottom < h - 1)) {
          const cw = right - left + 1, ch = bottom - top + 1;
          const o = document.createElement('canvas');
          o.width = cw; o.height = ch;
          o.getContext('2d').drawImage(c, left, top, cw, ch, 0, 0, cw, ch);
          out = o.toDataURL('image/png');
        }
        cache.set(src, out);
        resolve(out);
      } catch {
        cache.set(src, src);
        resolve(src);
      }
    };
    img.onerror = () => { cache.set(src, src); resolve(src); };
    img.src = src;
  });
}

// Trimmed version of `src` (shows the original until trimming finishes).
export function useTrimmedLogo(src) {
  const [state, setState] = useState({ src: null, out: null });
  useEffect(() => {
    let alive = true;
    if (src) trimLogo(src).then((out) => { if (alive) setState({ src, out }); });
    return () => { alive = false; };
  }, [src]);
  if (!src) return null;
  return state.src === src ? state.out : (cache.get(src) ?? src);
}
