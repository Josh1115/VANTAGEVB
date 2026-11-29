import { describe, it, expect } from 'vitest';
import { coverScale, clampOffset, cropRect } from '../photoCrop';

describe('photo crop math', () => {
  it('short side fills the window at zoom 1', () => {
    expect(coverScale(1000, 500, 250)).toBe(0.5);   // landscape: height fits
    expect(coverScale(400, 800, 200)).toBe(0.5);    // portrait: width fits
  });
  it('centered, zoom 1 = centered square of the short side', () => {
    expect(cropRect(1000, 500, 250, 1, 0, 0)).toEqual({ sx: 250, sy: 0, size: 500 });
  });
  it('zoom 2 = half as much of the photo, still centered', () => {
    expect(cropRect(1000, 500, 250, 2, 0, 0)).toEqual({ sx: 375, sy: 125, size: 250 });
  });
  it('dragging right shows more of the left side', () => {
    const r = cropRect(1000, 500, 250, 1, 50, 0); // 50 screen px = 100 source px
    expect(r.sx).toBe(150);
  });
  it('can’t drag past the edge (no empty space in the circle)', () => {
    expect(clampOffset(1000, 500, 250, 1, 9999, 9999)).toEqual({ dx: 125, dy: 0 });
    expect(cropRect(1000, 500, 250, 1, 9999, 0).sx).toBe(0);
    expect(cropRect(1000, 500, 250, 1, -9999, 0).sx).toBe(500);
  });
});
