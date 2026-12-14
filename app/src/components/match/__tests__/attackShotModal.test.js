// Opens the live attack "where did the hit go" pop-up. Guards against the
// Dec 5 crash (ourName used in AttackShotModal but only defined in KillOptions).
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttackShotModal } from '../AttackShotModal';

const render = (pending) => renderToStaticMarkup(createElement(AttackShotModal, {
  pending, playerLabel: '#12 Smith', onConfirm: () => {}, onDismiss: () => {},
}));

describe('AttackShotModal', () => {
  it('opens for a plain attack without crashing', () => {
    expect(render({ contactId: 1, result: 'attempt', player_id: 5, needsLanding: true })).toContain('#12 Smith');
  });
  it('opens for an attack error without crashing', () => {
    expect(() => render({ contactId: 2, result: 'error', player_id: 5, needsLanding: false })).not.toThrow();
  });
  it('opens for a one-screen kill without crashing', () => {
    const kill = { lineup: [{ playerId: 7, positionLabel: 'S', playerName: 'Amy Setter', jersey: 3 }] };
    expect(() => render({ contactId: 3, result: 'kill', player_id: 5, needsLanding: true, kill })).not.toThrow();
  });
});
