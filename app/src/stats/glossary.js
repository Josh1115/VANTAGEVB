/**
 * Stat abbreviation glossary — keyed by the `key` field from columns.jsx.
 * Each entry: { abbr, full, def }
 * Used by StatGlossaryDrawer to show definitions for columns in a given table.
 */
export const STAT_GLOSSARY = {
  // ── General ──────────────────────────────────────────────────────────────
  sp:           { abbr: 'SP',       full: 'Sets Played',                def: 'Total sets this player appeared in.' },
  mp:           { abbr: 'MP',       full: 'Matches Played',             def: 'Total matches this player appeared in.' },

  // ── Serving (all / float / topspin) ──────────────────────────────────────
  sa:           { abbr: 'SA',       full: 'Serve Attempts',             def: 'Total serves attempted.' },
  srv_pt:       { abbr: 'SRV PT',   full: 'Serving Points',             def: 'Rallies won by our team while this player was the server. Counts sideouts held AND serving points earned.' },
  att_pt:       { abbr: 'ATT:PT',   full: 'Attempts per Serving Point', def: 'SA ÷ SRV PT. How many serve attempts it takes this player to earn one serving point. Lower is better.' },
  ace:          { abbr: 'ACE',      full: 'Aces',                       def: 'Serves that score a point directly, untouched by the opponent.' },
  se:           { abbr: 'SE',       full: 'Serve Errors',               def: 'Total serves resulting in a point for the opponent.' },
  se_ob:        { abbr: 'SOB',      full: 'Serve Out of Bounds',        def: 'Serve errors landing outside the court.' },
  se_net:       { abbr: 'SNET',     full: 'Serve into Net',             def: 'Serve errors that contact the net.' },
  se_foot:      { abbr: 'FOOT',     full: 'Footfault',                  def: 'Service error: server stepped on or over the end line.' },
  ace_pct:      { abbr: 'ACE%',     full: 'Ace Percentage',             def: 'ACE ÷ SA.' },
  se_pct:       { abbr: 'SE%',      full: 'Serve Error %',              def: 'SE ÷ SA.' },
  si_pct:       { abbr: 'S%',       full: 'Serve In %',                 def: '(SA − SE) ÷ SA. Rate of serves that land in bounds.' },
  sob_pct:      { abbr: 'SOB%',     full: 'Out-of-Bounds Serve %',      def: 'SOB ÷ SA.' },
  snet_pct:     { abbr: 'SNET%',    full: 'Net Serve %',                def: 'SNET ÷ SA.' },

  f_sa:         { abbr: 'SA',       full: 'Float Serve Attempts',       def: 'Total float (knuckleball) serves attempted.' },
  f_ace:        { abbr: 'ACE',      full: 'Float Aces',                 def: 'Aces on float serves.' },
  f_se:         { abbr: 'SE',       full: 'Float Serve Errors',         def: 'Errors on float serves.' },
  f_ace_pct:    { abbr: 'ACE%',     full: 'Float Ace %',                def: 'ACE ÷ SA on float serves.' },
  f_se_pct:     { abbr: 'SE%',      full: 'Float SE %',                 def: 'SE ÷ SA on float serves.' },
  f_si_pct:     { abbr: 'S%',       full: 'Float Serve In %',           def: '(SA − SE) ÷ SA on float serves.' },

  t_sa:         { abbr: 'SA',       full: 'Topspin Serve Attempts',     def: 'Total topspin (jump) serves attempted.' },
  t_ace:        { abbr: 'ACE',      full: 'Topspin Aces',               def: 'Aces on topspin serves.' },
  t_se:         { abbr: 'SE',       full: 'Topspin Serve Errors',       def: 'Errors on topspin serves.' },
  t_ace_pct:    { abbr: 'ACE%',     full: 'Topspin Ace %',              def: 'ACE ÷ SA on topspin serves.' },
  t_se_pct:     { abbr: 'SE%',      full: 'Topspin SE %',               def: 'SE ÷ SA on topspin serves.' },
  t_si_pct:     { abbr: 'S%',       full: 'Topspin Serve In %',         def: '(SA − SE) ÷ SA on topspin serves.' },

  // ── Passing ───────────────────────────────────────────────────────────────
  pa:           { abbr: 'REC',      full: 'Serve Receptions',           def: 'Total serve-receive contacts.' },
  p0:           { abbr: 'P0',       full: 'Pass Rating 0',              def: 'Ace against — ball was not playable.' },
  p1:           { abbr: 'P1',       full: 'Pass Rating 1',              def: 'Poor pass — significantly limits offensive options. Always out of system.' },
  p2:           { abbr: 'P2',       full: 'Pass Rating 2',              def: 'Good pass — setter has some attack options, not all. Counts as out of system unless you change it in Settings → Match Rules.' },
  p3:           { abbr: 'P3',       full: 'Pass Rating 3 (Perfect)',    def: 'Perfect pass — setter has the full offense available.' },
  apr:          { abbr: 'APR',      full: 'Average Pass Rating',        def: '(0·P0 + 1·P1 + 2·P2 + 3·P3) ÷ rated passes. Scale: 0–3.\n\nRating scale:\n  3 — Perfect: setter has full offense\n  2 — Good: limited attack options\n  1 — Poor: severely limits offense\n  0 — Ace against: ball was not playable\n\nAPR feeds into VER. Each pass is scored relative to the neutral value of 2.0:\n  P3 = +1 per pass · P2 = 0 (neutral) · P1 = −1 per pass · P0 = −2 per pass' },
  f_apr:        { abbr: 'FLT APR', full: 'APR vs Float Serve',         def: 'Average pass rating on float (knuckleball) serves only. Null when no float receptions recorded.' },
  t_apr:        { abbr: 'TOP APR', full: 'APR vs Topspin Serve',       def: 'Average pass rating on topspin (jump) serves only. Null when no topspin receptions recorded.' },
  pp_pct:       { abbr: '3OPT%',   full: 'Perfect Pass %',             def: 'P3 ÷ rated passes. Rate of passes rated "perfect".' },

  // ── Attacking ─────────────────────────────────────────────────────────────
  ta:           { abbr: 'ATT',      full: 'Total Attacks',              def: 'Total attack attempts (kills + errors + in-play attempts).' },
  k:            { abbr: 'K',        full: 'Kills',                      def: 'Attacks that score a point directly.' },
  ae:           { abbr: 'AE',       full: 'Attack Errors',              def: 'Attacks that result in a point for the opponent (out, blocked).' },
  hit_pct:      { abbr: 'HIT%',     full: 'Hitting Percentage',         def: '(K − AE) ÷ TA. Ranges −1.000 to 1.000. The primary attacking efficiency stat.\n\nFeeds into VER at ×13.3 (before the final ÷4 scale), on top of — not instead of — the raw K/AE counts already in the formula. This rewards efficiency independent of volume: a high-volume hitter still scores highest overall, but two hitters with the same net kills get separated by how efficient they were.' },
  k_pct:        { abbr: 'K%',       full: 'Kill Percentage',            def: 'K ÷ TA. Kill rate, ignoring errors.' },
  att_k:        { abbr: 'ATT:K',    full: 'Attempts Per Kill',          def: 'TA ÷ K. How many swings it takes to get one kill — lower is better.' },
  kps:          { abbr: 'KPS',      full: 'Kills Per Set',              def: 'K ÷ SP.' },
  aeps:         { abbr: 'AE/S',     full: 'Attack Errors Per Set',      def: 'AE ÷ SP.' },

  // ── Kill-type breakdown ───────────────────────────────────────────────────
  k_pure:       { abbr: 'PURE',     full: 'Pure Kills',                 def: 'Kills that land cleanly on the opponent\'s floor without touching a blocker.' },
  k_pure_pct:   { abbr: 'PURE%',    full: 'Pure Kill %',                def: 'PURE ÷ K.' },
  k_tool:       { abbr: 'TOOL',     full: 'Tool Kills',                 def: 'Kills intentionally deflected off the blocker\'s hands and out of bounds.' },
  k_tool_pct:   { abbr: 'TOOL%',    full: 'Tool Kill %',                def: 'TOOL ÷ K.' },
  k_over:       { abbr: 'OVER',     full: 'Overpass Kills',             def: 'Kills scored by attacking an opponent\'s overpass or a ball set close to the net.' },
  k_over_pct:   { abbr: 'OVER%',    full: 'Overpass Kill %',            def: 'OVER ÷ K.' },
  k_tip:        { abbr: 'TIP',      full: 'Tip Kills',                  def: 'Soft-touch kills (dinks/tips) placed over or around the block.' },
  k_tip_pct:    { abbr: 'TIP%',     full: 'Tip Kill %',                 def: 'TIP ÷ K.' },
  k_bk:         { abbr: 'BK',       full: 'Back-Set Kills',             def: 'Kills on back-set attacks (attacker behind the setter).' },
  k_bk_pct:     { abbr: 'BK%',      full: 'Back-Set Kill %',            def: 'BK ÷ K.' },
  k_touch:      { abbr: 'TOUCH',    full: 'Touch Kills',                def: 'Kills credited after the ball deflects off the block but stays in play and lands.' },
  k_touch_pct:  { abbr: 'TOUCH%',   full: 'Touch Kill %',               def: 'TOUCH ÷ K.' },

  // ── Attack-error type breakdown ───────────────────────────────────────────
  ae_ob:        { abbr: 'OB',       full: 'Attack Errors — Out of Bounds', def: 'Attack errors where the ball landed out of bounds.' },
  ae_ob_pct:    { abbr: 'OB%',      full: 'OB Error %',                 def: 'OB ÷ AE.' },
  ae_net:       { abbr: 'NET',      full: 'Attack Errors — Into Net',   def: 'Attack errors where the ball contacted the net.' },
  ae_net_pct:   { abbr: 'NET%',     full: 'Net Error %',                def: 'NET ÷ AE.' },
  ae_blk:       { abbr: 'BLK',      full: 'Attack Errors — Blocked',    def: 'Attacks blocked by the opponent for a point (ball driven straight down).' },
  ae_blk_pct:   { abbr: 'BLK%',     full: 'Blocked Error %',            def: 'BLK ÷ AE.' },
  ae_bra:       { abbr: 'BRA',      full: 'Attack Errors — Brought Around', def: 'Attacks deflected off the block back onto the attacker\'s side for a point.' },
  ae_bra_pct:   { abbr: 'BRA%',     full: 'Brought-Around Error %',     def: 'BRA ÷ AE.' },

  // ── VER ───────────────────────────────────────────────────────────────────
  ver_raw:      { abbr: 'VER',      full: 'Raw Volleyball Efficiency Rating', def: 'Same formula as wVER, but WITHOUT the position multiplier applied. This is a player\'s pure output — everything they contributed, unadjusted for how many stat categories their position gives them access to.\n\nNot comparable across positions on its own: a Libero\'s raw ceiling is naturally far lower than an OH\'s, since a Libero can only ever draw from digs and passing, while an OH draws from attacking, serving, passing, digging, and blocking. A great Libero season and a great OH season can look very different in raw terms despite being equally valuable to the team — that\'s exactly what the position multiplier (see wVER) exists to correct for.\n\nUse VER to see a player\'s pure per-set production; use wVER to compare that production fairly across different positions.' },
  ver:          { abbr: 'wVER',     full: 'Position-Weighted Volleyball Efficiency Rating', def: 'Position-adjusted composite efficiency rating per set — VER (see above) multiplied by a position multiplier, so players in different roles can be compared on one shared scale.\n\nFormula:\nwVER = Multiplier × { (1 ÷ SP) × [\n  +4.00 × K\n  +4.00 × ACE\n  +5.00 × BS\n  +2.50 × BA\n  +1.00 × AST\n  +2.00 × (DIG + FREE)   ← freeball digs count equally, unless rated 0\n  +(P1 + 2·P2 + 3·P3 − 2 × rated passes)   ← APR component\n  −3.00 × AE\n  −3.00 × SE\n  −3.00 × BE\n  −3.00 × BHE\n  −3.00 × DROP\n  −3.00 × L\n  −3.00 × NET\n] + 13.3 × HIT% } ÷ 4\n\nBE (Block Errors) is included at the same −3.00 weight as every other error — a blocking mistake now costs a player just like an attack or service error does.\n\nHIT% Component: (K − AE) ÷ TA, added at ×13.3, outside the per-set division (it\'s already a rate, so it isn\'t diluted by playing time). A realistic hit% swing (.100 to .400) is worth about one kill\'s (4.00) worth of VER. Zero when the player has no attack attempts.\n\nThe whole formula is then divided by 4 — this is purely to keep the final numbers smaller and easier to read; it doesn\'t change how any stat compares to any other.\n\nAPR Component: (P1 + 2·P2 + 3·P3 − 2 × rated passes)\n  Scores each pass relative to a neutral APR of 2.0:\n  P3 = +1 per pass (perfect)\n  P2 =  0 per pass (neutral)\n  P1 = −1 per pass (out of system)\n  P0 = −2 per pass (ace against)\n  Zero when the player has no pass attempts.\n\nPosition Multipliers (calibrated against real season data — each position\'s best real player was tested against their actual raw stats, and the multiplier solved so that season landed in its deserved tier; no longer round-number guesses, and OH is no longer a fixed "1.00 baseline"):\n  OH  2.70\n  OPP 2.70\n  RS  2.70\n  MB  4.75 (fewer stat categories available — rarely passes or digs)\n  S   4.00 (assists are weighted lower than kills per-action, needs the boost to compare fairly)\n  DS  5.00 (no offensive stats at all — must build VER entirely from digs and passing)\n  L   4.75 (no offensive stats at all — must build VER entirely from digs and passing)\n\nGrades (all positions — posMult already normalizes wVER cross-position):\n  ELITE   20.00 +\n  GREAT   13.00 – 19.99\n  GOOD    9.00 – 12.99\n  AVG     5.00 – 8.99\n  LOW     2.00 – 4.99\n  BENCH   0.01 – 1.99\n  NEG      < 0\n\nHigher is better. A wVER of 0 means the player broke even.' },

  // ── WPA ───────────────────────────────────────────────────────────────────
  wpa:          { abbr: 'WPA',      full: 'Win Probability Added',        def: 'Sum of win-probability deltas attributed to this player across all rallies. Each rally is worth (WP_after − WP_before); that delta is assigned to the terminal-contact player.\n\nPositive actions credited: ACE (server), K (attacker), BS/BA (blocker).\nNegative actions charged: SE (server), AE (attacker), P0 (passer), BHE/L/DBL/NET/DROP errors, a free ball rated 0, BE (blocker).\nOpponent errors and unattributed rallies are excluded.\n\nHigher is better. A WPA of 0 means the player broke even relative to the baseline win expectancy.' },
  wpa_pos:      { abbr: 'WPA+',     full: 'Positive WPA',                def: 'Sum of only the positive WPA contributions — rallies where this player was the terminal contact and their team won. Measures clutch scoring value.' },
  wpa_neg:      { abbr: 'WPA−',     full: 'Negative WPA',                def: 'Sum of only the negative WPA contributions — rallies where this player was the terminal contact and their team lost the point. Measures error cost in high-leverage situations. Shown as a negative number; closer to 0 is better.' },

  // ── Blocking ──────────────────────────────────────────────────────────────
  blk:          { abbr: 'BLK',      full: 'Blocks',                     def: 'Composite block total: BS + 0.5·BA. Block assists are split equally between all participating players.' },
  bs:           { abbr: 'BS',       full: 'Block Solos',                def: 'Blocks where only one player contacts the ball.' },
  ba:           { abbr: 'BA',       full: 'Block Assists',              def: 'Blocks where 2+ players contact the ball. Each participant shares 0.5 in the BLK composite.' },
  bt:           { abbr: 'TOUCH',    full: 'Block Touches',             def: 'Times a player got a hand on an opponent\'s attack at the net and slowed it down, without ending the rally. Doesn\'t score a point or count toward BLK.' },
  be:           { abbr: 'BE',       full: 'Block Errors',               def: 'Blocking attempts that give a point to the opponent. Penalized at −0.75 per set in VER, same as the other error types.' },
  bps:          { abbr: 'BPS',      full: 'Blocks Per Set',             def: '(BS + 0.5·BA) ÷ SP.' },

  // ── Setting ───────────────────────────────────────────────────────────────
  ast:          { abbr: 'AST',      full: 'Assists',                    def: 'Sets immediately followed by a kill (back-assigned).' },
  set_att:      { abbr: 'ATT',      full: 'Set Attempts',               def: 'Total setting contacts.' },
  bhe:          { abbr: 'BHE',      full: 'Ball Handling Error',        def: 'Double contact, lift, or carry on a setting attempt.' },
  lift:         { abbr: 'L',        full: 'Lifts',                      def: 'Contact where the ball is visibly lifted or carried. Penalized at −0.75 per set in VER.' },
  dbl:          { abbr: 'DBL',      full: 'Doubles',                    def: 'Illegal double-contact error. Penalized at −0.75 per set in VER, same as the other error types.' },
  net:          { abbr: 'NET',      full: 'Net Violations',             def: 'Contacts where the player touches the net during play. Penalized at −0.75 per set in VER.' },
  aps:          { abbr: 'APS',      full: 'Assists Per Set',            def: 'AST ÷ SP.' },

  // ── Defense ───────────────────────────────────────────────────────────────
  dig:          { abbr: 'DIG',      full: 'Digs',                       def: 'Successful defensive contacts keeping the ball in play (not freeballs).' },
  dig_rtg:      { abbr: 'DIG RTG',  full: 'Dig Rating',                 def: '(1·1 + 2·2 + 3·3) ÷ number of rated digs. Scale: 1–3, tagged optionally right after a DIG.\n\nRating scale:\n  3 — All offensive options open\n  2 — Some offensive options open\n  1 — Only one offensive option open\n\nDigs left untagged (no rating tapped) still count toward DIG but are not included in this average. Does not feed into VER.' },
  fbs:          { abbr: 'FBS',      full: 'Freeball Sent',              def: 'Balls sent over as a freeball instead of an attack — gives the opponent an easy offensive opportunity.' },
  fb_dig:       { abbr: 'FREE',     full: 'Freeball Digs',              def: 'Successful defensive contacts on an opponent freeball. Counts equally with DIG in VER (+0.50 per dig/free dig per set).' },
  free_rtg:     { abbr: 'FREE RTG', full: 'Freeball Dig Rating',        def: 'Same scale and calculation as DIG RTG, tracked separately for freeball digs tagged after a FREE instead of a DIG. Scale: 0–3.\n\n0 is FREE-only: an unplayable freeball dig, scored as an unearned point for the opponent right when it\'s tapped (same as Pass Rating 0). Counts in the FreeRTG average like any other rating. A 0 earns no VER; otherwise the rating does not feed into VER.' },
  de:           { abbr: 'DE',       full: 'Dig Errors',                 def: 'Defensive contacts resulting in a dead ball or opponent point.' },
  dips:         { abbr: 'DiPS',     full: 'Digs Per Set',               def: 'DIG ÷ SP. Does not include freeball digs.' },
  fbr:          { abbr: 'FBR',      full: 'Freeball Receives',          def: 'Controlled passes of an opponent freeball.' },
  fbe:          { abbr: 'DROP',     full: 'Drop Error',                 def: 'An error where the ball hit the floor and the player was responsible. Penalized at −0.75 per set in VER.' },
  dg_k_pct:    { abbr: 'DG K%',   full: 'Dig-to-Kill %',              def: 'Rate at which a player\'s successful transition digs lead to a kill on the next attack. DG K ÷ DG (digs with a subsequent attack).' },
  bcr:         { abbr: 'BCR',     full: 'Ball Control Rater',         def: 'Measures how effective a defender is at keeping every offensive option alive off their serve-receive passes, digs, and freeball digs. Passed on by a Division I women\'s head coach.\n\nFormula:\nBCR = [(P3 × 1.45) + (Perfect FREE × 0.16) + (Perfect DIG × 0.03)] ÷ [(REC × 1.45) + (FREE × 0.16) + (DIG × 0.03)]\n\n  P3 — perfect (3-rated) serve-receive passes\n  Perfect FREE — freeball digs rated 3\n  Perfect DIG — digs rated 3\n  REC — total serve-receive attempts\n  FREE — total freeball digs (rated or not)\n  DIG — total digs (rated or not)\n\nEach category is weighted by difficulty (serve receive hardest at 1.45, freeballs at 0.16, digs at 0.03) and every dig/freeball counts toward the total whether or not it was tagged with a rating — an untagged dig still counts as an attempt, it just can\'t count as "perfect."\n\nScale: 0–1, not scaled ×100. Higher is better.' },
  dg_win_pct:  { abbr: 'DG Win%', full: 'Dig-to-Win %',               def: 'Win rate on rallies where the player recorded a transition dig.' },

  // ── Rotation (SO% / SP%) ─────────────────────────────────────────────────
  so_pct:       { abbr: 'SO%',      full: 'Sideout %',                  def: 'Win rate when receiving serve. SO Win ÷ SO Opp.' },
  so_opp:       { abbr: 'SO Opp',   full: 'Sideout Opportunities',      def: 'Total rallies where your team received serve.' },
  so_win:       { abbr: 'SO Win',   full: 'Sideout Wins',               def: 'Rallies where you received serve and won the point.' },
  bp_pct:       { abbr: 'SP%',      full: 'Serve Point %',              def: 'Win rate when serving. SP Win ÷ SP Opp.' },
  bp_opp:       { abbr: 'SP Opp',   full: 'Serve Point Opportunities',  def: 'Total rallies where your team served.' },
  bp_win:       { abbr: 'SP Win',   full: 'Serve Point Wins',           def: 'Rallies where you served and won the point.' },

  // ── IS / OOS ─────────────────────────────────────────────────────────────
  is_ta:        { abbr: 'IS',       full: 'In-System Attacks',          def: 'Hits where the pass or dig right before was in system. By default that means rated 3. You can count 2s too, separately for passes and digs, in Settings → Match Rules. Digs with no rating are left out.' },
  is_k_pct:     { abbr: 'IS K%',    full: 'In-System Kill %',           def: 'K ÷ TA on in-system attacks.' },
  is_hit_pct:   { abbr: 'IS HIT%',  full: 'In-System Hitting %',        def: '(K − AE) ÷ TA on in-system attacks.' },
  is_win_pct:   { abbr: 'IS Win%',  full: 'In-System Win %',            def: 'Win rate on rallies containing an in-system attack.' },
  oos_ta:       { abbr: 'OOS',      full: 'Out-of-System Attacks',      def: 'Hits where the pass or dig right before was rated, but not high enough to be in system.' },
  oos_k_pct:    { abbr: 'OOS K%',   full: 'OOS Kill %',                 def: 'K ÷ TA on out-of-system attacks.' },
  oos_hit_pct:  { abbr: 'OOS HIT%', full: 'OOS Hitting %',              def: '(K − AE) ÷ TA on OOS attacks.' },
  oos_win_pct:  { abbr: 'OOS Win%', full: 'OOS Win %',                  def: 'Win rate on rallies containing an OOS attack.' },

  // ── Transition / Freeball offense ────────────────────────────────────────
  free_ta:      { abbr: 'FB ATK',   full: 'Freeball Attack Attempts',   def: 'Attacks after receiving an opponent freeball.' },
  free_k_pct:   { abbr: 'FB K%',    full: 'Freeball Kill %',            def: 'K ÷ TA on freeball offense.' },
  free_hit_pct: { abbr: 'FB HIT%',  full: 'Freeball Hitting %',         def: '(K − AE) ÷ TA on freeball offense.' },
  free_win_pct: { abbr: 'FB Win%',  full: 'Freeball Win %',             def: 'Win rate on rallies containing a freeball attack.' },
  trans_ta:     { abbr: 'TR ATK',   full: 'Transition Attack Attempts', def: 'Attacks after a successful dig (transition offense).' },
  trans_k_pct:  { abbr: 'TR K%',    full: 'Transition Kill %',          def: 'K ÷ TA in transition.' },
  trans_hit_pct:{ abbr: 'TR HIT%',  full: 'Transition Hitting %',       def: '(K − AE) ÷ TA in transition.' },
  trans_win_pct:{ abbr: 'TR Win%',  full: 'Transition Win %',           def: 'Win rate on rallies containing a transition attack.' },

  // ── Run streaks ───────────────────────────────────────────────────────────
  max_run:      { abbr: 'Best',     full: 'Best Run',                   def: 'Longest consecutive scoring run that started in this rotation.' },
  avg_run:      { abbr: 'Avg Run',     full: 'Average Run',                def: 'Average length of scoring runs (2+ consecutive points) from this rotation. Single-point stints are not counted as runs, so they\'re excluded here.' },
  avg_stint:    { abbr: 'Avg Pts/ROT', full: 'Average Points Per Rotation', def: 'Points your team scores, on average, each time this rotation comes up. Each point counts for the rotation it was won in, and trips with no points count as 0.' },
  runs_3plus:   { abbr: '3+',       full: 'Runs of 3+',                 def: 'Number of times your team scored 3 or more consecutive points from this rotation.' },
  runs_5plus:   { abbr: '5+',       full: 'Runs of 5+',                 def: 'Number of times your team scored 5 or more consecutive points from this rotation.' },
};
