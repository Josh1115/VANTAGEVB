// Stable empty fallbacks — hoisted to avoid recreation on every render
const _emptyISSlot  = () => ({ ta:0, k:0, ae:0, win:0, k_pct:null, hit_pct:null, win_pct:null });
const _emptyISGroup = () => ({ is: _emptyISSlot(), oos: _emptyISSlot() });
export const EMPTY_ISVSOOS = { byRotation: Object.fromEntries(Array.from({length:6},(_,i)=>[i+1,_emptyISGroup()])), total: _emptyISGroup() };
export const EMPTY_FREEDIG  = { byRotation: Object.fromEntries(Array.from({length:6},(_,i)=>[i+1,{fb_dig:0,fb_won:0}])), total: {fb_dig:0,fb_won:0} };
const _emptyAtkSlot  = () => ({ ta:0, k:0, ae:0, win:0, hit_pct:null, k_pct:null, win_pct:null });
const _emptyAtkGroup = () => ({ total: _emptyAtkSlot(), byRotation: Object.fromEntries(Array.from({length:6},(_,i)=>[i+1,_emptyAtkSlot()])) });
export const EMPTY_TRANSATK = { free: _emptyAtkGroup(), transition: _emptyAtkGroup() };
