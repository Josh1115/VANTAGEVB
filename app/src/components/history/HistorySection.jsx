// One look for every History page section (Commits, Awards, Program History):
// orange left stripe, icon, bold title, one-line summary (readable while
// closed), the same "+ Add" button, and the contents inside the same card.
// `stats`: optional count boxes shown beside the title (below it on phones).
export function HistorySection({ icon, title, summary, stats = null, open, onToggle, addLabel, onAdd, add2Label, onAdd2, children }) {
  return (
    <section className="rounded-xl bg-surface border border-slate-700/70 border-l-4 border-l-primary overflow-hidden">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle?.(); } }}
        className="flex items-center gap-3 px-4 py-3.5 cursor-pointer hover:bg-slate-800/40 transition-colors"
      >
        <span className="text-2xl leading-none shrink-0" aria-hidden="true">{icon}</span>
        <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h3 className="text-base font-black uppercase tracking-wider text-white leading-tight">{title}</h3>
            {summary && <p className="text-xs text-slate-300 mt-0.5 truncate">{summary}</p>}
          </div>
          {stats}
        </div>
        {onAdd2 && (
          <button
            onClick={(e) => { e.stopPropagation(); onAdd2(); }}
            className="shrink-0 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold hover:brightness-110 active:scale-95 transition"
          >
            {add2Label}
          </button>
        )}
        {onAdd && (
          <button
            onClick={(e) => { e.stopPropagation(); onAdd(); }}
            className="shrink-0 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold hover:brightness-110 active:scale-95 transition"
          >
            {addLabel}
          </button>
        )}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          className={`shrink-0 text-slate-400 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} aria-hidden="true">
          <path d="M9 18l6-6-6-6" />
        </svg>
      </div>
      {open && <div className="px-3 pt-3 pb-3 space-y-3 border-t border-slate-800">{children}</div>}
    </section>
  );
}
