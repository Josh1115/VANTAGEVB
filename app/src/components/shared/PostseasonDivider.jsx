// Dotted "POSTSEASON" line between postseason and regular-season match cards
// (same look as the player Game Log divider).
export function PostseasonDivider() {
  return (
    <div className="flex items-center gap-2 py-1" role="separator" aria-label="Postseason above, regular season below">
      <span className="flex-1 border-t-2 border-dotted border-slate-500" />
      <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">▲ Postseason ▲</span>
      <span className="flex-1 border-t-2 border-dotted border-slate-500" />
    </div>
  );
}
