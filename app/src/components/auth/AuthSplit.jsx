// Shared frame for the log-in and sign-up screens: the app on one side, the
// form on the other. Phones get just the logo and the form.
export function AuthSplit({ title, points = [], footer, onHome, visual, showBack = false, children }) {
  const logo = (
    <button type="button" onClick={onHome} aria-label="Vantage home" className="block w-44 shrink-0 py-2">
      <img src="/logo.png" alt="Vantage" className="block h-auto w-full" />
    </button>
  );
  return (
    <div className="min-h-screen bg-slate-950 text-white flex animate-fade-in" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <section className="hidden md:flex md:w-[53%] flex-col justify-between gap-8 bg-slate-900 p-8 lg:p-12">
        {logo}
        <div className="flex flex-col gap-7">
          {visual ?? (
            <img
              src="/screenshots/live-demo.webp"
              alt="Live match screen in Vantage"
              className="block w-full rounded-xl border border-slate-600"
              style={{ aspectRatio: '1280 / 670' }}
            />
          )}
          <h2 className="brand-heading text-2xl lg:text-[32px] leading-tight">{title}</h2>
          {points.length > 0 && (
            <ul className="flex flex-col gap-3 text-lg text-slate-200">
              {points.map((p) => (
                <li key={p} className="flex items-center gap-3">
                  <svg aria-hidden="true" className="w-5 h-5 shrink-0 text-primary" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 11.5l4.5 4.5L18 6.5" />
                  </svg>
                  {p}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-base text-slate-400">{footer}</p>
      </section>
      <main className="flex-1 min-w-0 flex flex-col px-6 py-6 md:p-8 lg:p-12">
        <div className="flex items-center justify-between gap-4">
          <div className="md:hidden">{logo}</div>
          {showBack && (
            <button type="button" onClick={onHome} className="ml-auto shrink-0 py-3 text-base text-slate-300 hover:text-white transition-colors">← Back to home</button>
          )}
        </div>
        <div className="flex-1 flex items-center justify-center py-8 md:py-0">
          <div className="w-full max-w-[420px]">{children}</div>
        </div>
      </main>
    </div>
  );
}
