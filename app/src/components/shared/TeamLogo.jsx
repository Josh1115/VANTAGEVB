import { useTrimmedLogo } from '../../utils/trimLogo';

// A team logo scaled to fit one fixed-size box, with empty/background edges
// trimmed first — so every school's logo looks the same size in a list.
export function TeamLogo({ src, className = '' }) {
  const trimmed = useTrimmedLogo(src ?? null);
  if (!src) return null;
  return <img src={trimmed} alt="" className={`inline-block object-contain ${className}`} />;
}
