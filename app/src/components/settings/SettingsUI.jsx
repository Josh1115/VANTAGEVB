// Shared look for the Settings tabs: sections, rows, switches, choices and text boxes.
export const INPUT = 'bg-bg border border-slate-600 rounded-lg px-3 py-2 min-h-[44px] text-white text-base focus:outline-none focus:border-primary placeholder:text-slate-500';

export function Section({ title, note, children }) {
  return (
    <section>
      <h2 className="text-lg font-bold text-white">{title}</h2>
      {note && <p className="text-sm text-slate-300 mt-0.5">{note}</p>}
      <div className="mt-1 divide-y divide-slate-700/60">{children}</div>
    </section>
  );
}

// Label and description on top, control underneath. Pass htmlFor when the control is a text box.
export function Row({ label, description, htmlFor, children }) {
  const Label = htmlFor ? 'label' : 'div';
  return (
    <div className="py-4">
      <Label htmlFor={htmlFor} className="block text-base font-medium">{label}</Label>
      {description && <p className="text-sm text-slate-300 mt-0.5">{description}</p>}
      <div className="mt-2.5">{children}</div>
    </div>
  );
}

export function ToggleRow({ label, description, checked, onChange, children }) {
  return (
    <div className="flex items-center justify-between py-4">
      <div className="flex-1 min-w-0 pr-3">
        <div className="text-base font-medium">{label}</div>
        <p className="text-sm text-slate-300 mt-0.5">{description}</p>
        {children}
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${checked ? 'bg-primary' : 'bg-slate-600'}`}
        aria-checked={checked}
        role="switch"
        aria-label={label}
      >
        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );
}

// Pick one of a few. options: [{ id, label, hint }]; the picked option's hint shows underneath.
export function ChoiceGroup({ label, options, value, onChange }) {
  const hint = options.find((o) => o.id === value)?.hint;
  return (
    <>
      <div role="group" aria-label={label} className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg border border-slate-600 bg-bg p-1 lg:gap-1">
        {options.map((o) => (
          <button
            key={String(o.id)}
            type="button"
            onClick={() => onChange(o.id)}
            aria-pressed={value === o.id}
            className={`min-h-[40px] min-w-[84px] rounded-md px-2 lg:px-3 text-base font-medium whitespace-nowrap transition-colors ${
              value === o.id ? 'bg-primary text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {hint && <p className="text-sm text-slate-300 mt-2">{hint}</p>}
    </>
  );
}

// What a button does on the left, the button itself on the right.
export function ActionRow({ label, description, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-4">
      <div className="flex-1 basis-56 min-w-0">
        <div className="text-base font-medium">{label}</div>
        {description && <div className="text-sm text-slate-300 mt-0.5">{description}</div>}
      </div>
      {children}
    </div>
  );
}

// Boxed list of links (Help, About).
export const LIST = 'rounded-xl bg-slate-800/60 border border-slate-700 overflow-hidden divide-y divide-slate-700/60';
export const LIST_ROW = 'w-full min-h-[48px] flex items-center justify-between gap-3 px-4 py-2.5 text-left text-base font-medium text-slate-200 hover:bg-slate-700/40 active:bg-slate-700/60 transition-colors';

export function LineIcon({ children }) {
  return (
    <svg aria-hidden="true" className="w-5 h-5 shrink-0 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}
