import { useTrimmedLogo } from '../../utils/trimLogo';

// A team logo scaled to fit one fixed-size box, with empty/background edges
// trimmed first — so every school's logo looks the same size in a list.
export function TeamLogo({ src, className = '' }) {
  const trimmed = useTrimmedLogo(src ?? null);
  if (!src) return null;
  // object-left: the logo starts at the box's left edge, lining up with the
  // HOME/AWAY/NEUTRAL tag under it instead of floating in the middle of the box.
  return <img src={trimmed} alt="" className={`inline-block object-contain object-left ${className}`} />;
}
