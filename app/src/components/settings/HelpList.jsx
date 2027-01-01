import { Link } from 'react-router-dom';
import { LIST, LIST_ROW, LineIcon } from './SettingsUI';

const ICONS = {
  start:  <><circle cx="12" cy="12" r="10" /><path d="M10 8l6 4-6 4z" /></>,
  record: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  after:  <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 2h6v4H9zM9 11h6M9 15h6" /></>,
  chart:  <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  season: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  tools:  <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6" />,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  faq:    <><circle cx="12" cy="12" r="10" /><path d="M9.2 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4M12 17.5h.01" /></>,
};

export function HelpList({ title, note, children }) {
  return (
    <section>
      <h2 className="text-lg font-bold text-white">{title}</h2>
      {note && <p className="text-sm text-slate-300 mt-0.5">{note}</p>}
      <div className={`mt-2 ${LIST}`}>{children}</div>
    </section>
  );
}

// A guide (to = its page) or a question (onClick opens it).
export function HelpRow({ to, onClick, icon, label, desc }) {
  const inner = (
    <>
      <span className="flex items-center gap-3 min-w-0">
        <LineIcon>{ICONS[icon]}</LineIcon>
        <span className="min-w-0">
          {label}
          {desc && <span className="block text-sm font-normal text-slate-300">{desc}</span>}
        </span>
      </span>
      <span aria-hidden="true" className="text-slate-400 text-lg leading-none">›</span>
    </>
  );
  return to
    ? <Link to={to} className={LIST_ROW}>{inner}</Link>
    : <button type="button" onClick={onClick} className={LIST_ROW}>{inner}</button>;
}
