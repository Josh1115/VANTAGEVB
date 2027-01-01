import { useState } from 'react';
import { FORMAT } from '../../constants';
import { STORAGE_KEYS } from '../../utils/storage';
import { useDefaultFormat, useLastSetScore, useMaxSubs, useStrSetting, DEFAULT_MAX_SUBS } from '../../hooks/useSettingsStorage';
import { Section, Row, ChoiceGroup, INPUT } from './SettingsUI';

export function MatchRulesTab() {
  const [defaultFormat, saveDefaultFormat] = useDefaultFormat();
  const [lastSetScore,  saveLastSetScore]  = useLastSetScore();
  const [maxSubs,       saveMaxSubs]       = useMaxSubs();
  const [inSystem,      saveInSystem]      = useStrSetting(STORAGE_KEYS.IN_SYSTEM_MIN, '3');
  const [inSystemDig,   saveInSystemDig]   = useStrSetting(STORAGE_KEYS.IN_SYSTEM_DIG_MIN, '3');
  const [subsDraft, setSubsDraft] = useState(String(maxSubs));
  const commitSubs = (val) => {
    const n = Math.round(Number(val));
    const saved = val === '' || isNaN(n) ? maxSubs : Math.max(1, Math.min(99, n));
    saveMaxSubs(saved);
    setSubsDraft(String(saved));
  };

  return (
    <div className="p-4 space-y-6">
      <Section title="Match Format" note="Applied to all future matches.">
        <Row label="Best of Sets" description="How many sets a match is.">
          <ChoiceGroup
            label="Best of Sets"
            options={[{ id: FORMAT.BEST_OF_3, label: 'Best of 3' }, { id: FORMAT.BEST_OF_5, label: 'Best of 5' }]}
            value={defaultFormat}
            onChange={saveDefaultFormat}
          />
        </Row>
        <Row label="Last Set Plays To" description={`The deciding set win score (sets 1–${defaultFormat === FORMAT.BEST_OF_3 ? '2' : '4'} always play to 25)`}>
          <ChoiceGroup label="Last Set Plays To" options={[{ id: 15, label: '15' }, { id: 25, label: '25' }]} value={lastSetScore} onChange={saveLastSetScore} />
        </Row>
        <Row label="Max Substitutions per Set" htmlFor="max-subs">
          <div className="flex items-center gap-3">
            <input
              id="max-subs"
              type="number"
              inputMode="numeric"
              className={`w-24 ${INPUT}`}
              value={subsDraft}
              min={1}
              max={99}
              onChange={(e) => setSubsDraft(e.target.value)}
              onBlur={() => commitSubs(subsDraft)}
            />
            <span className="text-base text-slate-300">per set</span>
            {maxSubs !== DEFAULT_MAX_SUBS && (
              <button type="button" className="text-sm text-slate-400 hover:text-slate-300 underline" onClick={() => commitSubs(String(DEFAULT_MAX_SUBS))}>
                Reset to {DEFAULT_MAX_SUBS}
              </button>
            )}
          </div>
        </Row>
      </Section>

      <Section title="Stats" note="Applied to every match, past and future. You can switch back any time.">
        <Row label="What counts as In System?" description="A hit is in system when the pass or dig right before it had one of these ratings. Digs you don't rate aren't counted either way.">
          <div className="space-y-4">
            {[['Serve-receive passes', 'passes', inSystem, saveInSystem], ['Digs', 'digs', inSystemDig, saveInSystemDig]].map(([name, word, val, save]) => (
              <div key={word}>
                <div className="text-sm font-semibold text-slate-300 mb-1.5">{name}</div>
                <ChoiceGroup label={`In System: ${name}`} options={[{ id: '3', label: `Only 3 ${word}` }, { id: '2', label: `2 and 3 ${word}` }]} value={val} onChange={save} />
              </div>
            ))}
          </div>
        </Row>
      </Section>
    </div>
  );
}
