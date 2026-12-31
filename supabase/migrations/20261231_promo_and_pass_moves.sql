-- Two fixes. Run after 20261209_pass_lock.sql. Safe to run more than once.
-- Doesn't change any coach's plan, pass, team or end date.

-- ===== PART 1: promo codes work again =====
-- 20260904_match_count_reset.sql rewrote this guard and dropped the line that lets
-- redeem_promo_code() change a plan, so every code failed. Same guard, line restored.
CREATE OR REPLACE FUNCTION prevent_plan_tampering()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $f$
BEGIN
  -- Set only inside redeem_promo_code(), for that one change. Coaches can't set it.
  IF current_setting('vbstat.allow_plan_write', true) = '1' THEN
    RETURN NEW;
  END IF;

  IF auth.role() = 'authenticated' THEN
    IF NEW.plan IS DISTINCT FROM OLD.plan THEN
      RAISE EXCEPTION 'Unauthorized: plan cannot be modified by the client';
    END IF;
    IF NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at THEN
      RAISE EXCEPTION 'Unauthorized: plan_expires_at cannot be modified by the client';
    END IF;
    IF NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id THEN
      RAISE EXCEPTION 'Unauthorized: stripe_customer_id cannot be modified by the client';
    END IF;
    IF COALESCE(NEW.matches_created, 0) < COALESCE(OLD.matches_created, 0) THEN
      RAISE EXCEPTION 'Unauthorized: matches_created cannot be lowered by the client';
    END IF;
    IF NEW.match_count_reset_at IS DISTINCT FROM OLD.match_count_reset_at THEN
      RAISE EXCEPTION 'Unauthorized: match_count_reset_at cannot be modified by the client';
    END IF;
  END IF;
  RETURN NEW;
END;
$f$;

-- ===== PART 2: a locked pass can only be moved by a merge once =====
-- The server can't see teams, so it has to take the app's word that a release is a
-- merge. Before, saying so freed a pass any number of times. Now a locked pass (used,
-- or attached 24+ hours ago) gets one merge move, and stays locked on its next team.
-- If a second one is refused, the app still matches the pass to the kept copy by
-- school, name, gender, level and age group.
ALTER TABLE season_passes ADD COLUMN IF NOT EXISTS merge_moved_at timestamptz;

CREATE OR REPLACE FUNCTION release_season_passes(p_pass_ids uuid[], p_merge boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
DECLARE
  v_count integer;
BEGIN
  UPDATE season_passes SET team_uid = NULL, team_key = NULL, attached_at = NULL, used_at = NULL,
    merge_moved_at = CASE
      WHEN used_at IS NULL AND attached_at > now() - interval '24 hours' THEN merge_moved_at
      ELSE now() END
  WHERE id = ANY (p_pass_ids) AND user_id = auth.uid() AND team_uid IS NOT NULL
    AND ((used_at IS NULL AND attached_at > now() - interval '24 hours')
      OR (p_merge AND merge_moved_at IS NULL));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$f$;

CREATE OR REPLACE FUNCTION attach_season_pass(
  p_pass_id uuid, p_team_uid text, p_team_key text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF COALESCE(p_team_uid, '') = '' OR length(p_team_uid) > 100 OR length(p_team_key) > 500 THEN
    RAISE EXCEPTION 'bad team';
  END IF;
  UPDATE season_passes
  SET team_uid = p_team_uid, team_key = p_team_key, attached_at = now(),
    used_at = CASE WHEN merge_moved_at IS NULL THEN NULL ELSE now() END
  WHERE id = p_pass_id AND user_id = auth.uid()
    AND team_uid IS NULL AND removed_at IS NULL AND ends_at > now();
  IF FOUND THEN RETURN true; END IF;
  RETURN EXISTS (
    SELECT 1 FROM season_passes
    WHERE id = p_pass_id AND user_id = auth.uid() AND team_uid = p_team_uid AND removed_at IS NULL
  );
END;
$f$;

REVOKE ALL ON FUNCTION attach_season_pass(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION release_season_passes(uuid[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION attach_season_pass(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION release_season_passes(uuid[], boolean) TO authenticated;
