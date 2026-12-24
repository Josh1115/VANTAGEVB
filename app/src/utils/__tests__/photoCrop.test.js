import { describe, it, expect } from 'vitest';
import { coverScale, clampOffset, cropRectWH } from '../photoCrop';

describe('photo crop math', () => {
  it('short side fills the window at zoom 1', () => {
    expect(coverScale(1000, 500, 250)).toBe(0.5);   // landscape: height fits
    expect(coverScale(400, 800, 200)).toBe(0.5);    // portrait: width fits
  });
  it('centered, zoom 1 = centered square of the short side', () => {
    expect(cropRectWH(1000, 500, 250, 250, 1, 0, 0)).toEqual({ sx: 250, sy: 0, sw: 500, sh: 500 });
  });
  it('zoom 2 = half as much of the photo, still centered', () => {
    expect(cropRectWH(1000, 500, 250, 250, 2, 0, 0)).toEqual({ sx: 375, sy: 125, sw: 250, sh: 250 });
  });
  it('dragging right shows more of the left side', () => {
    const r = cropRectWH(1000, 500, 250, 250, 1, 50, 0); // 50 screen px = 100 source px
    expect(r.sx).toBe(150);
  });
  it('can’t drag past the edge (no empty space in the circle)', () => {
    expect(clampOffset(1000, 500, 250, 1, 9999, 9999)).toEqual({ dx: 125, dy: 0 });
    expect(cropRectWH(1000, 500, 250, 250, 1, 9999, 0).sx).toBe(0);
    expect(cropRectWH(1000, 500, 250, 250, 1, -9999, 0).sx).toBe(500);
  });
  it('wide 16:9 window: centered crop of a 4:3 photo keeps full width', () => {
    // 1200×900 photo in a 320×180 window → width fills (scale 320/1200)
    const r = cropRectWH(1200, 900, 320, 180, 1, 0, 0);
    expect(r.sx).toBeCloseTo(0); expect(r.sw).toBeCloseTo(1200);
    expect(r.sh).toBeCloseTo(675); expect(r.sy).toBeCloseTo(112.5);
  });
  it('wide window: can’t drag past the top/bottom edge', () => {
    expect(clampOffset(1200, 900, 320, 1, 0, 9999, 180).dy).toBeCloseTo(30);
    expect(cropRectWH(1200, 900, 320, 180, 1, 0, 9999).sy).toBeCloseTo(0);
  });
});
