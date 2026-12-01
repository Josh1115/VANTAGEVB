import clsx from 'clsx';
import { Fragment } from 'react';

// `centered` centers the tabs (still scrolls sideways if they don't fit);
// `dividers` puts a small '|' between each tab.
// `espn` = ESPN player-page look: gray inactive tabs, bold white active tab with a
// thick underline in `accent` (hex; defaults to the app's primary orange).
export function TabBar({ tabs, active, onChange, centered = false, dividers = false, espn = false, accent = null }) {
  return (
    <div className="flex overflow-x-auto scrollbar-none border-b border-slate-700">
      <div className={clsx('flex items-center', centered && 'w-max mx-auto')}>
        {tabs.map((tab, i) => (
          <Fragment key={tab.value}>
            {dividers && i > 0 && <span aria-hidden className="text-slate-600 select-none">|</span>}
            <button
              onClick={() => onChange(tab.value)}
              className={clsx(
                'px-4 py-2 text-sm whitespace-nowrap transition-colors',
                espn ? 'border-b-[3px] -mb-px' : 'font-medium border-b-2',
                active === tab.value
                  ? clsx('text-white', espn ? 'font-bold' : 'border-primary', espn && !accent && 'border-primary')
                  : clsx('border-transparent hover:text-white', espn ? 'font-semibold text-slate-400' : 'text-white')
              )}
              style={espn && accent && active === tab.value ? { borderColor: accent } : undefined}
            >
              {tab.label}
            </button>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
