// Automatic scouting notes about rotations are measured from OUR rotation (the
// app never tracks which rotation the opponent is in), but they were saved under
// the opponent's "Strong / Weak Rotation". They are relabeled when shown, not
// rewritten: that covers notes already saved, and the stored text stays the same
// on every device so sync doesn't see them as new notes.
const HELD = /^R([1-6]) held us to (\d+)% SR \((\d+\/\d+)\)$/;
const GOOD = /^R([1-6]) — we sideout (\d+)% \((\d+\/\d+)\)$/;

// Auto notes about their serving ("6 aces on us, 14 serve err") were filed under
// "Serve Target", but they don't say where to serve. Hand-typed targets stay put.
const SERVING = /^\d+ aces? on us(, \d+ serve err)?$/;

export const AUTO_NOTE_TYPES = [
  { type: 'their_serving',     label: 'Their Serving',                 icon: '🏐' },
  { type: 'our_rotation_low',  label: 'Our Toughest Rotation vs Them', icon: '🔻' },
  { type: 'our_rotation_high', label: 'Our Best Rotation vs Them',     icon: '🔺' },
];

export function scoutNoteView(note) {
  const text = String(note?.value ?? '').trim();
  if (note?.type === 'serve_target' && SERVING.test(text)) return { ...note, type: 'their_serving' };
  const low = note?.type === 'rotation_strength' && text.match(HELD);
  const high = note?.type === 'rotation_weakness' && text.match(GOOD);
  const m = low || high;
  if (!m) return note;
  return { ...note, type: low ? 'our_rotation_low' : 'our_rotation_high', value: `Our Rotation ${m[1]}: ${m[2]}% sideout (${m[3]})` };
}
