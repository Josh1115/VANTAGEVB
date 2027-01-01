import { STORAGE_KEYS } from '../../utils/storage';
import { previewSound } from '../../utils/sound';
import { useToggleSetting, useStrSetting, useCourtViewMode, usePlayerNameFormat, PLAYER_NAME_FORMATS } from '../../hooks/useSettingsStorage';

import { Section, Row, ToggleRow, ChoiceGroup } from './SettingsUI';

const COURT_VIEW_OPTIONS = [
  { id: 'smart',  label: 'Smart',  hint: 'Players slide into serve-receive and on-court positions automatically' },
  { id: 'base',   label: 'Base',   hint: 'Serving order until the ball is live, then simple base positions, then back' },
  { id: 'simple', label: 'Simple', hint: 'Players never move — always raw serving order' },
];
const NAME_OPTIONS = PLAYER_NAME_FORMATS.map(({ id, label, example }) => ({ id, label, hint: `Example: ${example}` }));
const ROSTER_SORT_OPTIONS = [
  { id: 'jersey', label: 'Jersey #' },
  { id: 'first',  label: 'First Name' },
  { id: 'last',   label: 'Last Name' },
];

export function LiveMatchTab() {
  const [wakeLock,   saveWakeLock]   = useToggleSetting(STORAGE_KEYS.WAKE_LOCK);
  const [hapticOn,   saveHaptic]     = useToggleSetting(STORAGE_KEYS.HAPTIC);
  const [soundsOn,   saveSounds]     = useToggleSetting(STORAGE_KEYS.SOUNDS);
  const [flipLayout, saveFlipLayout] = useToggleSetting(STORAGE_KEYS.FLIP_LAYOUT);
  const [courtViewMode, saveCourtViewMode] = useCourtViewMode();
  const [serveZonePrompt, saveServeZonePrompt] = useToggleSetting(STORAGE_KEYS.SERVE_ZONE_PROMPT, true);
  const [attackShotPrompt, saveAttackShotPrompt] = useToggleSetting(STORAGE_KEYS.ATTACK_SHOT_PROMPT, true);
  const [playerNameFormat, savePlayerNameFormat] = usePlayerNameFormat();
  const [rosterSort,       saveRosterSort]       = useStrSetting(STORAGE_KEYS.ROSTER_SORT, 'jersey');

  return (
    <div className="p-4 space-y-6">
      <p className="text-sm text-slate-300">Applied during active stat recording</p>

      <Section title="Screen & Sound">
        <ToggleRow label="Keep Screen Awake" description="Prevent the screen from sleeping during a match" checked={wakeLock} onChange={saveWakeLock} />
        <ToggleRow label="Haptic Feedback" description="Brief vibration on each contact tap" checked={hapticOn} onChange={saveHaptic} />
        <ToggleRow label="Sound Effects" description="Audio cues for aces, kills, and blocks" checked={soundsOn} onChange={saveSounds}>
          <button type="button" onClick={() => previewSound()} className="mt-1 py-1 text-sm font-semibold text-primary hover:text-orange-300 transition-colors">
            ▶ Preview
          </button>
        </ToggleRow>
      </Section>

      <Section title="Charts">
        <ToggleRow label="Serve Attempt / Ace Spray Chart" description="After each serve that lands in, ask where it landed in the opponent's court to build the spray chart on the match summary" checked={serveZonePrompt} onChange={saveServeZonePrompt} />
        <ToggleRow label="Attack Shot Chart" description="After each attack, tap where the hitter hit from, then where the ball landed, to build shot charts" checked={attackShotPrompt} onChange={saveAttackShotPrompt} />
      </Section>

      <Section title="Layout & Names">
        <ToggleRow label="Flip Team Layout" description="Show your team on the right side of the scoreboard" checked={flipLayout} onChange={saveFlipLayout} />
        <Row label="Court View" description="How players are arranged on the court during a live match">
          <ChoiceGroup label="Court View" options={COURT_VIEW_OPTIONS} value={courtViewMode} onChange={saveCourtViewMode} />
        </Row>
        <Row label="Player Name Format" description="How names appear on the player badge bar during a match">
          <ChoiceGroup label="Player Name Format" options={NAME_OPTIONS} value={playerNameFormat} onChange={savePlayerNameFormat} />
        </Row>
        <Row label="Lineup Roster Sort" description="Order of players in the lineup builder dropdown">
          <ChoiceGroup label="Lineup Roster Sort" options={ROSTER_SORT_OPTIONS} value={rosterSort} onChange={saveRosterSort} />
        </Row>
      </Section>
    </div>
  );
}
