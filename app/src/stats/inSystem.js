import { STORAGE_KEYS, getStorageItem } from '../utils/storage';

// Coaches disagree on whether a 2 is "in system", so it's their call, separately for
// serve-receive passes and digs (Settings → Match Rules). Default: only a perfect 3.
// Read when stats are computed, so changing it updates old matches too; nothing saved changes.
const min = (key) => (getStorageItem(key) === '2' ? 2 : 3);
export const inSystemMin = () => ({ pass: min(STORAGE_KEYS.IN_SYSTEM_MIN), dig: min(STORAGE_KEYS.IN_SYSTEM_DIG_MIN) });

export function inSystemLabels({ pass, dig } = inSystemMin()) {
  const is  = (m) => (m === 2 ? '2–3' : '3');
  const oos = (m) => (m === 2 ? '1' : '1–2');
  const text = (f) => (pass === dig ? `${f(pass)} pass or dig` : `${f(pass)} pass, ${f(dig)} dig`);
  return { is: text(is), oos: text(oos) };
}

export const unratedNote = (n) =>
  `${n} ${n === 1 ? "hit isn't" : "hits aren't"} counted here because the dig before ${n === 1 ? "it wasn't" : "them wasn't"} rated.`;
