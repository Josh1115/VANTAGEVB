// Dotted "POSTSEASON" line between postseason and regular-season match cards
// (same look as the player Game Log divider). `below`: list runs oldest-first,
// so the postseason games are under the line — arrows point down.
export function PostseasonDivider({ below = false }) {
  const arrow = below ? '▼' : '▲';
  return (
    <div className="flex items-center gap-2 py-1" role="separator" aria-label={below ? 'Regular season above, postseason below' : 'Postseason above, regular season below'}>
      <span className="flex-1 border-t-2 border-dotted border-slate-500" />
      <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">{arrow} Postseason {arrow}</span>
      <span className="flex-1 border-t-2 border-dotted border-slate-500" />
    </div>
  );
}
