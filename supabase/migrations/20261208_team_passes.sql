-- Season Passes: 1 pass = 1 team for 9 months from payment.
-- Sits beside today's packages (profiles.plan / plan_expires_at), which are never
-- changed here; the one thing a purchase does to profiles is end a free trial. Nothing writes here until create-checkout's PASSES_ON
-- switch is turned on. Safe to run more than once.

-- ===== PART 1: one row per pass =====
CREATE TABLE IF NOT EXISTS season_passes (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payment_id     text        NOT NULL,  -- Stripe payment intent (or 'manual-...' when given by hand)
  slot           integer     NOT NULL CHECK (slot BETWEEN 1 AND 5),  -- 1st, 2nd... pass of that payment
  team_uid       text,                  -- NULL until attached to a team
  starts_at      timestamptz NOT NULL,
  ends_at        timestamptz NOT NULL CHECK (ends_at > starts_at),
  removed_at     timestamptz,           -- set by a full refund or chargeback
  removed_reason text        CHECK (removed_reason IN ('refund', 'dispute')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id, slot)             -- a payment can never create its passes twice
);
CREATE INDEX IF NOT EXISTS season_passes_user_idx ON season_passes (user_id);

-- Coaches can read their own passes. Only the server can add or change them.
ALTER TABLE season_passes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON season_passes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON season_passes TO authenticated;
GRANT ALL ON season_passes TO service_role;
DROP POLICY IF EXISTS "season_passes_select_own" ON season_passes;
CREATE POLICY "season_passes_select_own" ON season_passes
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- ===== PART 2: server-only functions =====
-- All three return how many passes that payment has, so 0 means "unknown payment".

-- Safe to repeat: a second call for the same payment adds nothing.
-- A pass works through the END of its last day (9 months after the Chicago date
-- it was paid), so it can't run out mid-match. "End of day" is midnight in Hawaii,
-- the last US state to get there. To show the date, format (ends_at - 1 ms) in
-- the Pacific/Honolulu time zone, or it can read as the next day.
CREATE OR REPLACE FUNCTION grant_season_passes(
  p_user_id uuid, p_payment_id text, p_quantity integer, p_paid_at timestamptz
) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $f$
DECLARE
  v_added integer;
BEGIN
  IF p_quantity IS NULL OR p_quantity NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'bad pass quantity: %', p_quantity;
  END IF;
  INSERT INTO season_passes (user_id, payment_id, slot, starts_at, ends_at)
  SELECT p_user_id, p_payment_id, s, p_paid_at,
    (date_trunc('day', p_paid_at AT TIME ZONE 'America/Chicago')
      + interval '9 months' + interval '1 day') AT TIME ZONE 'Pacific/Honolulu'
  FROM generate_series(1, p_quantity) AS s
  ON CONFLICT (payment_id, slot) DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;
  -- Buying a pass ends the trial (matches are kept). First delivery only.
  IF v_added > 0 THEN
    UPDATE profiles SET plan = 'inactive', plan_expires_at = NULL, updated_at = now()
    WHERE id = p_user_id AND plan = 'trial';
  END IF;
  RETURN (SELECT count(*)::integer FROM season_passes WHERE payment_id = p_payment_id);
END;
$f$;

-- Refund or chargeback: takes off only this payment's passes. A refund is final,
-- so it also overrides an open dispute (winning that dispute won't bring them back).
CREATE OR REPLACE FUNCTION remove_season_passes(
  p_payment_id text, p_reason text
) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $f$
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('refund', 'dispute') THEN
    RAISE EXCEPTION 'bad removal reason: %', p_reason;
  END IF;
  UPDATE season_passes
  SET removed_at = COALESCE(removed_at, now()), removed_reason = p_reason
  WHERE payment_id = p_payment_id
    AND (removed_at IS NULL OR p_reason = 'refund');
  RETURN (SELECT count(*)::integer FROM season_passes WHERE payment_id = p_payment_id);
END;
$f$;

-- Won chargeback: gives the passes back with their original team and end date.
CREATE OR REPLACE FUNCTION restore_season_passes(
  p_payment_id text
) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $f$
BEGIN
  UPDATE season_passes
  SET removed_at = NULL, removed_reason = NULL
  WHERE payment_id = p_payment_id AND removed_reason = 'dispute';
  RETURN (SELECT count(*)::integer FROM season_passes WHERE payment_id = p_payment_id);
END;
$f$;

REVOKE ALL ON FUNCTION grant_season_passes(uuid, text, integer, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION remove_season_passes(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION restore_season_passes(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION grant_season_passes(uuid, text, integer, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION remove_season_passes(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION restore_season_passes(text) TO service_role;
