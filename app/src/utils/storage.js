// Centralized localStorage key constants and typed get/set helpers.
// Import STORAGE_KEYS instead of using raw strings to prevent typos and
// make key usage searchable across the codebase.

export const STORAGE_KEYS = {
  ACCOUNT_TOKEN: 'vbstat_account_token',
  ACCOUNT_EMAIL: 'vbstat_account_email',
  AMOLED:             'vbstat_amoled',
  ACCENT:             'vbstat_accent',
  COACH_NAME:         'vbstat_coach_name',
  PROGRAM_NAME:       'vbstat_program_name',
  SOUNDS:             'vbstat_sounds',
  TIPS_ENABLED:       'vbstat_tips_enabled',
  TIPS_SEEN:          'vbstat_tips_seen',
  MAX_SUBS:           'vbstat_max_subs',
  DEFAULT_FORMAT:     'vbstat_default_format',
  PLAYER_NAME_FORMAT: 'vbstat_player_name_format',
  SCORE_DETAIL:       'vbstat_score_detail',
  MATCH_VIEW_DEFAULT: 'vbstat_match_view_default',
  RECENT_NEWEST_FIRST: 'vbstat_recent_newest_first',
  DEFAULT_TEAM_ID:    'vbstat_default_team_id',
  DEFAULT_SEASON_ID:  'vbstat_default_season_id',
  WAKE_LOCK:          'vbstat_wake_lock',
  HAPTIC:             'vbstat_haptic',
  FLIP_LAYOUT:        'vbstat_flip_layout',
  LAST_SET_SCORE:     'vbstat_last_set_score',
  IN_SYSTEM_MIN:      'vbstat_in_system_min',
  IN_SYSTEM_DIG_MIN:  'vbstat_in_system_dig_min',
  MAXPREPS_TEAM_ID:   'vbstat_maxpreps_id',
  WIN_MESSAGE:        'vbstat_win_message',
  ROSTER_SORT:        'vbstat_roster_sort',
  PLAYOFF_ORG:        'vbstat_playoff_org',
  SIMPLE_ROTATION_VIEW: 'vbstat_simple_rotation_view',
  COURT_VIEW_MODE:      'vbstat_court_view_mode',
  HISTORY_COMMITS_OPEN: 'vbstat_history_commits_open',
  HISTORY_AWARDS_OPEN:  'vbstat_history_awards_open',
  HISTORY_PROGRAM_OPEN: 'vbstat_history_program_open',
  HELP_GUIDE_SEEN:      'vbstat_help_guide_seen',
  SIDELINE_MODE:        'vbstat_sideline_mode',
  SERVE_ZONE_PROMPT:    'vbstat_serve_zone_prompt',
  ATTACK_SHOT_PROMPT:   'vbstat_attack_shot_prompt',
  ATTACK_SHOT_FLIP:     'vbstat_attack_shot_flip',
  ARCHIVED_OPPONENTS:   'vbstat_archived_opponents',
  PROFILE_CACHE:        'vbstat_profile_cache',
  PROJECTED_SEASON_MATCHES: 'vbstat_projected_season_matches',
  LAST_CLOUD_SYNC:      'vbstat_last_cloud_sync',
  SYNC_STEPS_SEEN:      'vbstat_sync_steps_seen',
  PASSES_CACHE:         'vbstat_passes_cache',
  PASS_RELEASES:        'vbstat_pass_releases',
  PASS_RELEASES_MERGE:  'vbstat_pass_releases_merge',
  PASS_FOR_NEW_TEAM:    'vbstat_pass_for_new_team',
};

export function getStorageItem(key, defaultValue = null) {
  try {
    const v = localStorage.getItem(key);
    return v !== null ? v : defaultValue;
  } catch {
    return defaultValue;
  }
}

export function setStorageItem(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch { /* quota exceeded or private mode — ignore */ }
}

export function getBoolStorage(key) {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

// Like getBoolStorage but defaults to true when the key is absent.
export function getBoolStorageDefaultTrue(key) {
  try {
    const v = localStorage.getItem(key);
    return v !== '0';
  } catch {
    return true;
  }
}

export function setBoolStorage(key, value) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch { /* quota exceeded or private mode — ignore */ }
}

// Parse a JSON draft blob from localStorage. Returns null on missing key or parse error.
// Used by tool pages (ServeTracker, PracticeGame, ServeReceive) that share this pattern.
export function readDraftJson(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

export function getIntStorage(key, defaultValue = NaN) {
  try {
    const v = parseInt(localStorage.getItem(key), 10);
    return isNaN(v) ? defaultValue : v;
  } catch {
    return defaultValue;
  }
}

// Returns the playoff label: "Postseason" if no org is set, otherwise "<org> Playoffs".
export function getPlayoffLabel() {
  const org = getStorageItem(STORAGE_KEYS.PLAYOFF_ORG, '').trim();
  return org ? `${org} Playoffs` : 'Postseason';
}
