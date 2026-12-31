import clsx from 'clsx';

// `espn` = ESPN player-page look: gray inactive tabs, bold white active tab with a
// thick underline in `accent` (hex; defaults to the app's primary orange).
export function TabBar({ tabs, active, onChange, espn = false, accent = null }) {
  return (
    <div className="flex overflow-x-auto no-scrollbar border-b border-slate-700">
      <div className="flex items-center">
        {tabs.map((tab) => (
          <button
            key={tab.value}
            onClick={() => onChange(tab.value)}
            className={clsx(
              'px-4 py-2 text-sm whitespace-nowrap transition-colors',
              espn ? 'border-b-[3px]' : 'font-medium border-b-2',
              active === tab.value
                ? clsx('text-white', espn ? 'font-bold' : 'border-primary', espn && !accent && 'border-primary')
                : clsx('border-transparent hover:text-white', espn ? 'font-semibold text-slate-400' : 'text-white')
            )}
            style={espn && accent && active === tab.value ? { borderColor: accent } : undefined}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
}
