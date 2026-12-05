import { useEffect, useState } from 'react';

// ── Team color from a logo ───────────────────────────────────────────────────
// Reads a logo's pixels and picks its main color, skipping see-through areas
// and white / black / gray (usually background or outlines).

const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0');
const toHex = (r, g, b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const fromHex = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// pixels = RGBA bytes (canvas getImageData().data). Returns '#rrggbb' or null
// when the logo has no real color (all black/white/gray or nearly empty).
export function pickMainColor(pixels) {
  const buckets = new Map();
  let solid = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], a = pixels[i + 3];
    if (a < 128) continue;
    solid++;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max < 50) continue;                       // black / near-black
    if ((max - min) / max < 0.3) continue;        // white / gray / washed out
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bk = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bk.n++; bk.r += r; bk.g += g; bk.b += b;
    buckets.set(key, bk);
  }
  let best = null;
  for (const bk of buckets.values()) if (!best || bk.n > best.n) best = bk;
  // Ignore specks: the color must cover at least 4% of the logo.
  if (!best || solid === 0 || best.n / solid < 0.04) return null;
  return toHex(best.r / best.n, best.g / best.n, best.b / best.n);
}

const lum = ([r, g, b]) => {
  const c = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};

// Lighten dark colors (navy, maroon) so text and bars stay readable on the
// app's dark background.
export function readableOnDark(hex) {
  let rgb = fromHex(hex);
  if (!rgb) return null;
  for (let i = 0; i < 10 && lum(rgb) < 0.15; i++) rgb = rgb.map((v) => v + (255 - v) * 0.15);
  return toHex(...rgb);
}

// True when two colors would be hard to tell apart side by side.
export function tooClose(a, b) {
  const x = fromHex(a), y = fromHex(b);
  if (!x || !y) return false;
  const [dr, dg, db] = [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  return Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db) < 150;
}

// Final opponent color: the logo's main color made readable, or null (caller
// keeps its default) when there's none or it would clash with our color.
export function opponentColor(logoHex, ourHex) {
  const c = readableOnDark(logoHex);
  if (!c || tooClose(c, ourHex)) return null;
  return c;
}

const cache = new Map();
// Main color of a logo (data URL or same-origin URL), or null. Remembered per logo.
export function useLogoColor(src) {
  const [found, setFound] = useState({ src: null, color: null });
  useEffect(() => {
    if (!src || cache.has(src)) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      let c = null;
      try {
        const S = 48;
        const canvas = document.createElement('canvas');
        canvas.width = S; canvas.height = S;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, S, S);
        c = pickMainColor(ctx.getImageData(0, 0, S, S).data);
      } catch { c = null; }
      cache.set(src, c);
      if (alive) setFound({ src, color: c });
    };
    img.onerror = () => { cache.set(src, null); if (alive) setFound({ src, color: null }); };
    img.src = src;
    return () => { alive = false; };
  }, [src]);
  if (!src) return null;
  if (cache.has(src)) return cache.get(src);
  return found.src === src ? found.color : null;
}
