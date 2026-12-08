// Kept apart from TermsContent so screens that only need the version
// don't pull the full terms text into the startup download.
import { PASSES_ENABLED } from '../../constants';

// Season Pass terms: set the first date to the day passes are turned on. A new date
// makes every coach accept again.
export const TERMS_VERSION = PASSES_ENABLED ? 'December 9, 2026' : 'December 8, 2026';
