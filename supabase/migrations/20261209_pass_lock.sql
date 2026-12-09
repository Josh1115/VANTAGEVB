-- Season Passes, step 3: a pass can only be freed from a deleted team within 24 hours
-- of attaching it, and never once the server has seen a match on it. Merging two
-- copies of the same team still frees it. Run after 20261209_pass_teams.sql.
-- Safe to run more than once. Doesn't change any pass's team or end date.

ALTER TABLE season_passes ADD COLUMN IF NOT EXISTS attached_at timestamptz;
ALTER TABLE season_passes ADD COLUMN IF NOT EXISTS used_at timestamptz;

-- Passes already on a team get their 24 hours from now.
UPDATE season_passes SET attached_at = now() WHERE team_uid IS NOT NULL AND attached_at IS NULL;

CREATE OR REPLACE FUNCTION attach_season_pass(
  p_pass_id uuid, p_team_uid text, p_team_key text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF COALESCE(p_team_uid, '') = '' OR length(p_team_uid) > 100 OR length(p_team_key) > 500 THEN
    RAISE EXCEPTION 'bad team';
  END IF;
  UPDATE season_passes
  SET team_uid = p_team_uid, team_key = p_team_key, attached_at = now(), used_at = NULL
  WHERE id = p_pass_id AND user_id = auth.uid()
    AND team_uid IS NULL AND removed_at IS NULL AND ends_at > now();
  IF FOUND THEN RETURN true; END IF;
  RETURN EXISTS (
    SELECT 1 FROM season_passes
    WHERE id = p_pass_id AND user_id = auth.uid() AND team_uid = p_team_uid AND removed_at IS NULL
  );
END;
$f$;

-- The old one-argument version freed any pass; remove it so only the new rule exists.
DROP FUNCTION IF EXISTS release_season_passes(uuid[]);

-- The coach deleted these passes' team. p_merge = the team was a duplicate copy
-- being merged into the one that stays, so the pass is freed whatever its age.
CREATE OR REPLACE FUNCTION release_season_passes(p_pass_ids uuid[], p_merge boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
DECLARE
  v_count integer;
BEGIN
  UPDATE season_passes SET team_uid = NULL, team_key = NULL, attached_at = NULL, used_at = NULL
  WHERE id = ANY (p_pass_ids) AND user_id = auth.uid() AND team_uid IS NOT NULL
    AND (p_merge OR (used_at IS NULL AND attached_at > now() - interval '24 hours'));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$f$;

-- Same as before, plus: a match on a pass locks that pass to its team.
CREATE OR REPLACE FUNCTION consume_pass_match_slot(p_pass_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
BEGIN
  IF EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND plan = 'master') THEN
    RETURN jsonb_build_object('allowed', true);
  END IF;
  IF EXISTS (
    SELECT 1 FROM season_passes
    WHERE user_id = auth.uid() AND removed_at IS NULL AND ends_at > now()
      AND (p_pass_id IS NULL OR id = p_pass_id)
  ) THEN
    IF p_pass_id IS NOT NULL THEN
      UPDATE season_passes SET used_at = COALESCE(used_at, now())
      WHERE id = p_pass_id AND user_id = auth.uid() AND team_uid IS NOT NULL;
    END IF;
    RETURN jsonb_build_object('allowed', true);
  END IF;
  RETURN consume_match_slot();
END;
$f$;

REVOKE ALL ON FUNCTION release_season_passes(uuid[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION release_season_passes(uuid[], boolean) TO authenticated;
