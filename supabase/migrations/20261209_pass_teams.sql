-- Season Passes, step 2: connect a pass to a team. Run after 20261208_team_passes.sql.
-- Safe to run more than once. Nothing calls these until the app's pass switch is on.

-- Backup way to recognise the team (school | name | gender | level | age group):
-- a team's uid can change when two devices' copies are combined.
ALTER TABLE season_passes ADD COLUMN IF NOT EXISTS team_key text;

-- Attach a waiting pass to a team. One time only: a pass that already has a team
-- can't be moved by the coach. True = attached (or already on this same team).
CREATE OR REPLACE FUNCTION attach_season_pass(
  p_pass_id uuid, p_team_uid text, p_team_key text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF COALESCE(p_team_uid, '') = '' OR length(p_team_uid) > 100 OR length(p_team_key) > 500 THEN
    RAISE EXCEPTION 'bad team';
  END IF;
  UPDATE season_passes
  SET team_uid = p_team_uid, team_key = p_team_key
  WHERE id = p_pass_id AND user_id = auth.uid()
    AND team_uid IS NULL AND removed_at IS NULL AND ends_at > now();
  IF FOUND THEN RETURN true; END IF;
  RETURN EXISTS (
    SELECT 1 FROM season_passes
    WHERE id = p_pass_id AND user_id = auth.uid() AND team_uid = p_team_uid AND removed_at IS NULL
  );
END;
$f$;

-- The coach deleted these passes' team: free them for another team, same end date.
CREATE OR REPLACE FUNCTION release_season_passes(p_pass_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
DECLARE
  v_count integer;
BEGIN
  UPDATE season_passes SET team_uid = NULL, team_key = NULL
  WHERE id = ANY (p_pass_ids) AND user_id = auth.uid() AND team_uid IS NOT NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$f$;

-- May this coach create a match? Master and packages first, exactly as before, then
-- an active pass. The app sends the pass covering the team (or NULL when it isn't
-- sure, so a paying coach is never refused). consume_match_slot() itself is
-- unchanged, so older app versions keep working.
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
    RETURN jsonb_build_object('allowed', true);
  END IF;
  RETURN consume_match_slot();
END;
$f$;

REVOKE ALL ON FUNCTION attach_season_pass(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION release_season_passes(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION consume_pass_match_slot(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION attach_season_pass(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION release_season_passes(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION consume_pass_match_slot(uuid) TO authenticated;
