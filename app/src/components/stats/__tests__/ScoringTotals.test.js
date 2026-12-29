import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ScoringTotals } from '../ScoringSummaryModal';

const c = (action, result, opp = false, extra = {}) => ({ action, result, opponent_contact: opp, ...extra });

describe('ScoringTotals', () => {
  it('puts every point in the right group, including opponent rotation errors', () => {
    const contacts = [
      c('attack', 'kill'), c('serve', 'ace'),                                        // earned 2
      c('serve', 'error', true), c('error', 'net', true), c('error', 'rotation_error', true), // free 3
      c('serve', 'error'),                                                           // given 1
      c('attack', 'kill', true), c('pass', '0'),                                     // oppo earned 3
      c('attack', 'error', false, { error_type: 'blk' }), c('block', 'solo', true),  // (one blocked swing)
    ];
    const t = renderToStaticMarkup(h(ScoringTotals, { contacts, last: { usScore: 5, themScore: 4 }, usLabel: 'US', themLabel: 'THEM' }))
      .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ');
    expect(t).toContain('US: 5 pts Earned: 2 · Free: 3');
    expect(t).toContain('THEM: 4 pts Given: 1 · Oppo Earned: 3');
  });
});
