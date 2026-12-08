// Season Pass notes must stay out of backups: an old "free this pass" note coming
// back would take a pass off its team.
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

it('pass notes are never saved in or loaded from a backup', () => {
  const src = readFileSync(new URL('../backup.js', import.meta.url), 'utf8');
  const blocked = src.match(/BLOCKED_SETTINGS_KEYS = new Set\(\[([\s\S]*?)\]\)/)[1];
  for (const key of ['PASSES_CACHE', 'PASS_RELEASES', 'PASS_FOR_NEW_TEAM']) expect(blocked).toContain(`STORAGE_KEYS.${key}`);
});
