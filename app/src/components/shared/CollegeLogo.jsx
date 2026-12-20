import { useEffect, useState } from 'react';
import { loadColleges, findCollege, espnLogoUrl } from '../../utils/collegeLogos';

// Uploaded logo → picked ESPN logo → exact name match from the college list.
// Shows nothing if there is no logo or the image fails to load (e.g. offline).
// `fill` = stretch to the parent box (parent sets the size) instead of `size` px.
export function CollegeLogo({ commit, size = 36, fill = false }) {
  const [matchId, setMatchId] = useState(null);
  const [failedSrc, setFailedSrc] = useState(null);
  const needsLookup = !commit?.logo_data && !commit?.logo_espn_id && !!commit?.college;

  useEffect(() => {
    if (!needsLookup) return undefined;
    let alive = true;
    loadColleges().then((list) => { if (alive) setMatchId(findCollege(list, commit.college)?.id ?? null); });
    return () => { alive = false; };
  }, [needsLookup, commit?.college]);


  const espnId = commit?.logo_espn_id ?? matchId;
  const src = commit?.logo_data || (espnId ? espnLogoUrl(espnId) : null);
  if (!src || failedSrc === src) return null;
  if (fill) {
    return <img src={src} alt="" loading="lazy" onError={() => setFailedSrc(src)} className="absolute inset-0 w-full h-full object-contain" />;
  }
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailedSrc(src)}
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
    />
  );
}
