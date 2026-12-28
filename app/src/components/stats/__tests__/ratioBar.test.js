import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RatioBar } from '../RatioBar';

const html = (left, right) => renderToStaticMarkup(h(RatioBar, { left, right, leftName: 'In System', rightName: 'Out of System' }));
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().replace(/^In System % of attacks Out of System /, '');

describe('RatioBar', () => {
  it('shows both shares and always adds up to 100', () => {
    expect(text(html(627, 705))).toBe('47% 53%');
    expect(text(html(1, 7))).toBe('13% 87%');
    expect(html(627, 705)).toMatch(/>In System<.*>% of attacks<.*>Out of System</);
    expect(html(627, 705)).toContain('aria-label="In System 47%, Out of System 53%"');
  });
  it('a tiny or empty side keeps its number, outside the bar', () => {
    expect(text(html(3, 97))).toBe('3% 97%');
    expect(html(3, 97)).toMatch(/shrink-0[^>]*>3%/);
    expect(text(html(0, 5))).toBe('0% 100%');
    expect(text(html(5, 0))).toBe('100% 0%');
  });
  it('no attacks = no bar', () => expect(html(0, 0)).toBe(''));
});
