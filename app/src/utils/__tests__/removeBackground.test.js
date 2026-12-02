import { describe, it, expect } from 'vitest';
import { removeBackgroundPixels } from '../removeBackground';

// Tiny fake image: fill with bg, then draw rects [x0,y0,x1,y1,color].
function img(w, h, bg, rects = []) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) data.set([...bg, 255], p * 4);
  for (const [x0, y0, x1, y1, c] of rects)
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data.set([...c, 255], (y * w + x) * 4);
  return { data, width: w, height: h };
}
const alpha = (im, x, y) => im.data[(y * im.width + x) * 4 + 3];
const WHITE = [255, 255, 255], RED = [200, 0, 0], NAVY = [10, 20, 80];

describe('removeBackgroundPixels', () => {
  it('erases a white background around a red logo, keeps the logo', () => {
    const im = img(10, 10, WHITE, [[3, 3, 6, 6, RED]]);
    expect(removeBackgroundPixels(im)).toBe(84);
    expect(alpha(im, 0, 0)).toBe(0);
    expect(alpha(im, 9, 9)).toBe(0);
    expect(alpha(im, 4, 4)).toBe(255);
  });

  it('keeps white letters inside the logo (not reachable from the edges)', () => {
    const im = img(12, 12, WHITE, [[2, 2, 9, 9, RED], [5, 5, 6, 6, WHITE]]);
    removeBackgroundPixels(im);
    expect(alpha(im, 0, 0)).toBe(0);
    expect(alpha(im, 5, 5)).toBe(255);
    expect(alpha(im, 3, 3)).toBe(255);
  });

  it('works on a coloured (navy) background too', () => {
    const im = img(8, 8, NAVY, [[2, 2, 5, 5, WHITE]]);
    expect(removeBackgroundPixels(im)).toBeGreaterThan(0);
    expect(alpha(im, 0, 0)).toBe(0);
    expect(alpha(im, 3, 3)).toBe(255);
  });

  it('does nothing when the background is already see-through', () => {
    const im = img(6, 6, WHITE, [[2, 2, 3, 3, RED]]);
    for (let p = 0; p < 36; p++) if (im.data[p * 4] === 255) im.data[p * 4 + 3] = 0;
    expect(removeBackgroundPixels(im)).toBe(0);
  });

  it('near-background outline pixels are faded, not left as a halo', () => {
    const im = img(10, 10, WHITE, [[3, 3, 6, 6, RED], [2, 4, 2, 4, [215, 215, 215]]]);
    removeBackgroundPixels(im);
    const a = alpha(im, 2, 4);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);
  });
});
