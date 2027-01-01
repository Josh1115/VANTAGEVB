import { useState } from 'react';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ACCENT_COLORS } from '../../constants';
import { STORAGE_KEYS } from '../../utils/storage';
import { useAuth } from '../../contexts/AuthContext';
import { getTipsEnabled, setTipsEnabled, resetSeenTips } from '../../utils/tips';
import {
  useTrimSetting, useStrSetting,
  useSidelineMode, useAccentColor, useProjectedSeasonMatches,
  DEFAULT_PROJECTED_MATCHES,
} from '../../hooks/useSettingsStorage';
import { Section, Row, ToggleRow, ChoiceGroup, INPUT } from './SettingsUI';

export function PersonalizationTab() {
  const [programName,  saveProgramName] = useTrimSetting(STORAGE_KEYS.PROGRAM_NAME);
  const [coachName,    saveCoachName]   = useTrimSetting(STORAGE_KEYS.COACH_NAME);
  const [playoffOrg,   savePlayoffOrg]  = useTrimSetting(STORAGE_KEYS.PLAYOFF_ORG);
  const [winMessage,   saveWinMessage]  = useTrimSetting(STORAGE_KEYS.WIN_MESSAGE);
  const [scoreDetail,  saveScoreDetail] = useStrSetting(STORAGE_KEYS.SCORE_DETAIL, 'scores');
  const [projectedMatches, saveProjectedMatches] = useProjectedSeasonMatches();
  const [projectedMatchesDraft, setProjectedMatchesDraft] = useState(String(projectedMatches));
  const [sidelineMode, saveSidelineMode] = useSidelineMode();
  const [accent,       saveAccent]       = useAccentColor();

  const [confirmResetPersonalization, setConfirmResetPersonalization] = useState(false);
  const { session } = useAuth();
  const [tipsOn, setTipsOn] = useState(() => getTipsEnabled(session?.user?.created_at ?? null));
  const [tipsResetDone, setTipsResetDone] = useState(false);

  return (
    <div className="p-4 space-y-6">
      <Section title="Your Program">
        <Row label="Program Name" description="Shown on PDF reports and export file names." htmlFor="program-name">
          <input id="program-name" type="text" value={programName} onChange={(e) => saveProgramName(e.target.value)} placeholder="ex: Lincoln Wildcats" maxLength={60} className={`w-full max-w-md ${INPUT}`} />
        </Row>
        <Row label="Coach Name" description="Shown on PDF reports and CSV exports." htmlFor="coach-name">
          <input id="coach-name" type="text" value={coachName} onChange={(e) => saveCoachName(e.target.value)} placeholder="ex: Coach Johnson" maxLength={60} className={`w-full max-w-md ${INPUT}`} />
        </Row>
        <Row label="Playoff Organization" description="Your state association, e.g. IHSA." htmlFor="playoff-org">
          <input id="playoff-org" type="text" value={playoffOrg} onChange={(e) => savePlayoffOrg(e.target.value)} placeholder="IHSA" maxLength={20} className={`w-full max-w-md ${INPUT}`} />
          {playoffOrg.trim() && (
            <p className="text-sm text-slate-400 mt-1">Displays as: <span className="text-slate-300">{playoffOrg.trim()} Playoffs</span></p>
          )}
        </Row>
        <Row label="Win Message" description="Shown on the win screen. Blank = team name + WIN MATCH." htmlFor="win-message">
          <textarea
            id="win-message"
            rows={2}
            value={winMessage}
            onChange={(e) => saveWinMessage(e.target.value)}
            placeholder={'WILDCATS\nWIN MATCH'}
            maxLength={60}
            className={`block w-full max-w-md resize-none ${INPUT}`}
          />
        </Row>
      </Section>

      <Section title="Look & Feel">
        <Row label="Theme" description="Light is easier to read in full sun.">
          <ChoiceGroup label="Theme" options={[{ id: false, label: 'Dark' }, { id: true, label: 'Light' }]} value={sidelineMode} onChange={saveSidelineMode} />
        </Row>
        <Row label="Accent Color" description="Color of buttons and highlights.">
          <div className="flex flex-wrap gap-3 pt-1">
          {ACCENT_COLORS.map((c) => (
            <button
              key={c.id}
              onClick={() => saveAccent(c.id)}
              className="flex flex-col items-center gap-1.5"
              title={c.label}
            >
              <span
                className="w-9 h-9 rounded-full block transition-transform"
                style={{
                  background: c.hex,
                  boxShadow: accent === c.id ? `0 0 0 3px #000, 0 0 0 5px ${c.hex}` : 'none',
                  transform: accent === c.id ? 'scale(1.15)' : 'scale(1)',
                }}
              />
              <span className={`text-xs font-semibold ${accent === c.id ? 'text-white' : 'text-slate-400'}`}>
                {c.label}
              </span>
            </button>
          ))}
          </div>
        </Row>
        <Row label="Match Card Scores" description="How scores show on match cards.">
          <ChoiceGroup
            label="Match Card Scores"
            options={[{ id: 'sets', label: 'Set Count', hint: 'Example: ●●○' }, { id: 'scores', label: 'Set Scores', hint: 'Example: 25-18 · 25-22' }]}
            value={scoreDetail}
            onChange={saveScoreDetail}
          />
        </Row>
      </Section>

      <Section title="Defaults">
        <Row label="Projected Season Length" description={`Matches in a full season, used for projected stats. Default ${DEFAULT_PROJECTED_MATCHES}.`} htmlFor="projected-matches">
          <input
            id="projected-matches"
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            value={projectedMatchesDraft}
            onChange={(e) => setProjectedMatchesDraft(e.target.value)}
          onBlur={() => {
            saveProjectedMatches(projectedMatchesDraft);
            const saved = Math.max(1, Math.min(200, Math.round(Number(projectedMatchesDraft)) || DEFAULT_PROJECTED_MATCHES));
            setProjectedMatchesDraft(String(saved));
          }}
            className={`w-24 ${INPUT}`}
          />
        </Row>
      </Section>

      <Section title="Tips & Help">
        <ToggleRow
          label="Show tips for new users"
          description="A short tip pops up the first time you open each page."
          checked={tipsOn}
          onChange={(next) => { setTipsOn(next); setTipsEnabled(next); }}
        >
          <button
            type="button"
            onClick={() => { resetSeenTips(); setTipsOn(true); setTipsEnabled(true); setTipsResetDone(true); }}
            className="mt-1 py-1 text-sm font-semibold text-primary hover:text-orange-300 transition-colors"
          >
            {tipsResetDone ? 'Tips reset — you’ll see them again' : 'Reset tips (see them all again)'}
          </button>
        </ToggleRow>
      </Section>

      {/* Reset personalization */}
      <button
        onClick={() => setConfirmResetPersonalization(true)}
        className="block mx-auto !mt-10 text-sm text-slate-400 underline underline-offset-2 hover:text-slate-300"
      >
        Reset to defaults
      </button>

      {confirmResetPersonalization && (
        <ConfirmDialog
          title="Restore Defaults"
          message="This will reset your program name, coach name, accent color, theme, and all other personalization settings back to their defaults."
          confirmLabel="Restore Defaults"
          onConfirm={async () => {
            saveProgramName('');
            saveCoachName('');
            savePlayoffOrg('');
            saveWinMessage('');
            saveScoreDetail('scores');
            saveProjectedMatches(DEFAULT_PROJECTED_MATCHES);
            setProjectedMatchesDraft(String(DEFAULT_PROJECTED_MATCHES));
            saveSidelineMode(false);
            saveAccent('orange');
            setConfirmResetPersonalization(false);
          }}
          onCancel={() => setConfirmResetPersonalization(false)}
        />
      )}

    </div>
  );
}
