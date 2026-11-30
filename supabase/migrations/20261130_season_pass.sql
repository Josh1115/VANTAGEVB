-- Season passes: plans end on a fixed date, not 6 months after purchase.
-- Bought Jun-Nov (Chicago) = Fall pass, ends end of Jan 31.
-- Bought Dec-May = Spring pass, ends end of Jul 31.
-- Same rules as app/src/utils/seasonPass.js (tested there).
-- Existing end dates are not changed.

-- ===== PART 1 =====
CREATE OR REPLACE FUNCTION vantage_pass_ends(p_at timestamptz)
RETURNS SETOF timestamptz LANGUAGE sql STABLE AS $f$
  SELECT make_timestamptz(y, mo, 1, 0, 0, 0, 'America/Chicago')
  FROM generate_series(
         extract(year FROM p_at AT TIME ZONE 'America/Chicago')::int - 1,
         extract(year FROM p_at AT TIME ZONE 'America/Chicago')::int + 1
       ) AS y,
       (VALUES (2), (8)) AS m(mo);
$f$;

CREATE OR REPLACE FUNCTION vantage_pass_end_for_purchase(p_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE AS $f$
  SELECT CASE
    WHEN m BETWEEN 6 AND 11
      THEN make_timestamptz(y + 1, 2, 1, 0, 0, 0, 'America/Chicago')
    WHEN m = 12
      THEN make_timestamptz(y + 1, 8, 1, 0, 0, 0, 'America/Chicago')
    ELSE make_timestamptz(y, 8, 1, 0, 0, 0, 'America/Chicago')
  END
  FROM (SELECT
    extract(month FROM p_at AT TIME ZONE 'America/Chicago')::int AS m,
    extract(year FROM p_at AT TIME ZONE 'America/Chicago')::int AS y
  ) t;
$f$;

CREATE OR REPLACE FUNCTION vantage_next_pass_end(p_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE AS $f$
  SELECT min(e) FROM vantage_pass_ends(p_at) e WHERE e > p_at;
$f$;

CREATE OR REPLACE FUNCTION vantage_prev_pass_end(p_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE AS $f$
  SELECT max(e) FROM vantage_pass_ends(p_at) e WHERE e < p_at;
$f$;

CREATE OR REPLACE FUNCTION vantage_is_pass_end(p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT EXISTS (
    SELECT 1 FROM vantage_pass_ends(p_at) e WHERE e = p_at
  );
$f$;

-- ===== PART 2 =====
CREATE OR REPLACE FUNCTION add_plan_time(
  p_user_id uuid, p_plan text, p_customer_id text
) RETURNS timestamptz LANGUAGE sql SECURITY INVOKER AS $f$
  UPDATE profiles
  SET plan = p_plan,
      stripe_customer_id = p_customer_id,
      plan_expires_at = CASE
        WHEN plan IN ('1_team','2_teams','3_teams',
                      '4_teams','5plus_teams')
         AND plan_expires_at > now()
         AND plan_expires_at >= vantage_pass_end_for_purchase(now())
        THEN vantage_next_pass_end(plan_expires_at)
        ELSE vantage_pass_end_for_purchase(now())
      END,
      updated_at = now()
  WHERE id = p_user_id
  RETURNING plan_expires_at;
$f$;

CREATE OR REPLACE FUNCTION remove_plan_time(p_customer_id text)
RETURNS TABLE (id uuid, plan text, plan_expires_at timestamptz)
LANGUAGE sql SECURITY INVOKER AS $f$
  WITH t AS (
    SELECT p.id AS pid,
      CASE WHEN vantage_is_pass_end(p.plan_expires_at)
        THEN vantage_prev_pass_end(p.plan_expires_at)
        ELSE p.plan_expires_at - interval '6 months'
      END AS back
    FROM profiles p
    WHERE p.stripe_customer_id = p_customer_id
  )
  UPDATE profiles AS p
  SET plan = CASE WHEN t.back > now()
               THEN p.plan ELSE 'inactive' END,
      plan_expires_at = CASE WHEN t.back > now()
               THEN t.back ELSE NULL END,
      updated_at = now()
  FROM t WHERE p.id = t.pid
  RETURNING p.id, p.plan, p.plan_expires_at;
$f$;

CREATE OR REPLACE FUNCTION restore_plan_time(
  p_customer_id text, p_plan text
) RETURNS TABLE (id uuid, plan text, plan_expires_at timestamptz)
LANGUAGE sql SECURITY INVOKER AS $f$
  UPDATE profiles AS p
  SET plan = CASE
        WHEN p.plan IN ('1_team','2_teams','3_teams',
                        '4_teams','5plus_teams')
         AND p.plan_expires_at > now()
        THEN p.plan
        ELSE p_plan
      END,
      plan_expires_at = CASE
        WHEN p.plan IN ('1_team','2_teams','3_teams',
                        '4_teams','5plus_teams')
         AND p.plan_expires_at > now()
        THEN vantage_next_pass_end(p.plan_expires_at)
        ELSE vantage_pass_end_for_purchase(now())
      END,
      updated_at = now()
  WHERE p.stripe_customer_id = p_customer_id
  RETURNING p.id, p.plan, p.plan_expires_at;
$f$;

-- ===== PART 3 =====
REVOKE ALL ON FUNCTION vantage_pass_ends(timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION vantage_pass_end_for_purchase(timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION vantage_next_pass_end(timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION vantage_prev_pass_end(timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION vantage_is_pass_end(timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION add_plan_time(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION remove_plan_time(text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION restore_plan_time(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION vantage_pass_ends(timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION vantage_pass_end_for_purchase(timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION vantage_next_pass_end(timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION vantage_prev_pass_end(timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION vantage_is_pass_end(timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION add_plan_time(uuid, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION remove_plan_time(text)
  TO service_role;
GRANT EXECUTE ON FUNCTION restore_plan_time(text, text)
  TO service_role;
