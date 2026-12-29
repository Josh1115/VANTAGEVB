// Short labels for how a point was won, on the timeout screen and in the
// Scoring pop-up.
import { isFreeZero } from './engine';

// Classify the decisive contact of a rally into a short label
export function classifyPoint(lastContact, pointWinner) {
  if (!lastContact) return { label: '?', ours: pointWinner === 'us' };
  const { action, result, opponent_contact: opp } = lastContact;
  const ours = pointWinner === 'us';

  let label = '?';
  if (!opp) {
    if (action === 'serve'  && result === 'ace')   label = 'ACE';
    else if (action === 'serve'  && result === 'error')  label = 'SE';
    else if (action === 'attack' && result === 'kill')   label = 'K';
    else if (action === 'attack' && result === 'error')  label = 'AE';
    else if (action === 'block'  && (result === 'solo' || result === 'assist')) label = 'BLK';
    else if (action === 'set'    && result === 'ball_handling_error') label = 'BHE';
    else if (action === 'pass'   && result === '0')      label = 'OPP ACE'; // our 0 pass is their ace
    else if (action === 'freeball_receive' && result === 'free_ball_error') label = 'DROP';
    else if (isFreeZero(lastContact))                    label = 'FREE 0';
    else if (action === 'error')                         label = 'ERR';
  } else {
    if (action === 'serve'  && result === 'error')  label = 'OPP SE';
    else if (action === 'attack' && result === 'error')  label = 'OPP AE';
    else if (action === 'attack' && result === 'kill')   label = 'OPP K';
    else if (action === 'block'  && result === 'solo')   label = 'OPP BLK';
    else if (action === 'set'    && result === 'ball_handling_error') label = 'OPP BHE';
    else if (action === 'error')                         label = 'OPP ERR';
  }
  return { label, ours };
}

// Same idea for a whole rally: the first touch that decided it.
export function detectMethod(rallyContacts) {
  for (const c of rallyContacts) {
    if (c.opponent_contact) {
      if (c.action === 'serve'  && c.result === 'ace')                          return { label: 'OPP ACE', us: false };
      if (c.action === 'attack' && c.result === 'kill')                         return { label: 'OPP K',   us: false };
      if (c.action === 'block'  && (c.result === 'solo' || c.result === 'assist')) return { label: 'OPP BLK', us: false };
      if (c.action === 'serve'  && c.result === 'error')                        return { label: 'OPP SE',  us: true,  playerId: c.player_id };
      if (c.action === 'attack' && c.result === 'error')                        return { label: 'OPP AE',  us: true  };
      if (c.action === 'error')                                                  return { label: 'OPP ERR', us: true  };
      if (c.result === 'ball_handling_error')                                    return { label: 'OPP BHE', us: true  };
    } else {
      if (c.action === 'pass'   && c.result === '0')      return { label: 'OPP ACE', us: false }; // our 0 pass is their ace
      if (c.action === 'set'    && c.result === 'ball_handling_error') return { label: 'BHE', us: false };
      if (c.action === 'freeball_receive' && c.result === 'free_ball_error') return { label: 'DROP', us: false };
      if (isFreeZero(c))                                  return { label: 'FREE 0', us: false };
      if (c.action === 'error'  && c.result === 'rotation_error') return { label: 'ROT', us: false };
      if (c.action === 'serve'  && c.result === 'ace')    return { label: 'ACE',  us: true,  playerId: c.player_id };
      if (c.action === 'attack' && c.result === 'kill')   return { label: 'K',    us: true,  playerId: c.player_id };
      if (c.action === 'block'  && c.result === 'solo')   return { label: 'SBLK', us: true,  playerId: c.player_id };
      if (c.action === 'block'  && c.result === 'assist') return { label: 'BLK',  us: true,  playerId: c.player_id };
      if (c.action === 'serve'  && c.result === 'error')  return { label: 'SE',   us: false };
      if (c.action === 'attack' && c.result === 'error')  return { label: 'AE',   us: false };
      if (c.action === 'error'  && c.result === 'lift')   return { label: 'LIFT', us: false };
      if (c.action === 'error'  && c.result === 'double') return { label: 'DBL',  us: false };
      if (c.action === 'error'  && c.result === 'net')    return { label: 'NET',  us: false };
    }
  }
  return { label: '—', us: null };
}
