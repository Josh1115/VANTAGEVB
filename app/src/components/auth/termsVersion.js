// Kept apart from TermsContent so screens that only need the version
// don't pull the full terms text into the startup download.
import { PASSES_ENABLED } from '../../constants';

// Season Pass terms. Any change to this text makes every coach accept again; the label
// is there because the terms before passes have the same date.
export const TERMS_VERSION = PASSES_ENABLED ? 'December 8, 2026 (Season Passes)' : 'December 8, 2026';
