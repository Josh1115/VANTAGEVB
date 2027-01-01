import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PASSES_ENABLED } from '../../constants';
import { HelpList, HelpRow } from './HelpList';
import { INPUT } from './SettingsUI';
import { FAQ_TOPICS } from './helpContent';

// One list drives both the grouped page and search, so a new guide only has to
// be added here. Each group shares one icon.
const GUIDE_GROUPS = [
  { title: 'Getting Started', icon: 'start', items: [
    { to: '/help/first-match',  label: 'Your First Match'                 },
    { to: '/help/roster',       label: 'Managing Your Roster'             },
    ...(PASSES_ENABLED ? [{ to: '/help/season-passes', label: 'How Season Passes Work' }] : []),
  ] },
  { title: 'Recording a Match', icon: 'record', items: [
    { to: '/help/live-match',    label: 'Live Match Screen Guide'        },
    { to: '/help/serve-receive', label: 'Serve-Receive Formation Setup'  },
    { to: '/help/substitutions', label: 'Substitutions & Lineup Changes' },
    { to: '/help/spray-charts',  label: 'Spray Charts'                   },
    { to: '/help/bench-tools',   label: 'Between Sets & Timeouts'        },
  ] },
  { title: 'After the Match', icon: 'after', items: [
    { to: '/help/match-summary', label: 'Match Summary Walkthrough' },
    { to: '/help/exporting',     label: 'Exporting & Sharing Stats' },
  ] },
  { title: 'Analysis & Reports', icon: 'chart', items: [
    { to: '/help/reports',        label: 'Reading the Reports Page' },
    { to: '/help/player-report',  label: 'Reading Player Reports'   },
    { to: '/help/pre-match-prep', label: 'Pre-Match Prep Workflow'  },
    { to: '/help/scouting',       label: 'Opponent Scouting'        },
  ] },
  { title: 'Season Management', icon: 'season', items: [
    { to: '/help/season-history',  label: 'Season History & Playoff Entry' },
    { to: '/help/end-season',      label: 'How to End a Season'            },
    { to: '/help/records-awards',  label: 'Records, Awards & History'      },
  ] },
  { title: 'More Tools', icon: 'tools', items: [
    { to: '/help/cloud-sync',      label: 'Cloud Sync & Devices'        },
    { to: '/help/whiteboard-tools', label: 'Whiteboard & Practice Tools' },
  ] },
  { title: 'Find Your Vantage', icon: 'target',
    groupDesc: 'Deep-dive guides on using your data to make better coaching decisions.',
    items: [
      { to: '/help/vantage-win-factors', label: 'Reading Your Win Factors', desc: 'Which stats predict your wins'    },
      { to: '/help/vantage-rotations',   label: 'Rotation Intelligence',    desc: 'Find & fix your weak rotations'   },
      { to: '/help/vantage-attack',      label: 'Attack Analytics',          desc: 'Hit%, IS/OOS, pass-to-kill chain' },
    ] },
];
const ALL_GUIDES = GUIDE_GROUPS.flatMap((g) => g.items.map((it) => ({ ...it, icon: g.icon })));

// `onOpenTopic` opens a FAQ topic in <HelpModal>, which is rendered by the
// parent (not here) — it stays mounted across tab switches so it doesn't
// close if the user taps away from Help while it's open.
export function HelpTab({ onOpenTopic }) {
  const [helpSearch, setHelpSearch] = useState('');

  const q = helpSearch.trim().toLowerCase();
  const matchedGuides = q ? ALL_GUIDES.filter((g) => g.label.toLowerCase().includes(q)) : [];
  const matchedFaqs = q ? FAQ_TOPICS.filter((t) =>
    t.label.toLowerCase().includes(q) ||
    t.content?.some((c) => (c.heading ?? '').toLowerCase().includes(q) || (c.body ?? '').toLowerCase().includes(q))
  ) : [];

  const guideRow = (g, icon) => <HelpRow key={g.to} to={g.to} icon={icon} label={g.label} desc={g.desc} />;
  const faqRow = (t) => <HelpRow key={t.id} onClick={() => onOpenTopic(t)} icon="faq" label={t.label} />;

  return (
    <div className="p-4 space-y-6">
      <div>
        <input
          type="search"
          aria-label="Search help topics"
          placeholder="Search help topics…"
          value={helpSearch}
          onChange={(e) => setHelpSearch(e.target.value)}
          className={`w-full ${INPUT}`}
        />
        <p className="mt-3 text-base text-slate-300">
          Can&apos;t find it? Email <a href="mailto:vantagevb@gmail.com" className="text-white underline">vantagevb@gmail.com</a>
        </p>
      </div>

      {q ? (
        <>
          {!matchedGuides.length && !matchedFaqs.length && (
            <p className="text-base text-slate-300 text-center py-4">No results for &ldquo;{helpSearch.trim()}&rdquo;</p>
          )}
          {matchedGuides.length > 0 && <HelpList title="Guides">{matchedGuides.map((g) => guideRow(g, g.icon))}</HelpList>}
          {matchedFaqs.length > 0 && <HelpList title="Questions">{matchedFaqs.map(faqRow)}</HelpList>}
        </>
      ) : (
        <>
          {GUIDE_GROUPS.map((g) => (
            <HelpList key={g.title} title={g.title} note={g.groupDesc}>{g.items.map((it) => guideRow(it, g.icon))}</HelpList>
          ))}
          <HelpList title="Questions">{FAQ_TOPICS.map(faqRow)}</HelpList>
        </>
      )}
    </div>
  );
}
