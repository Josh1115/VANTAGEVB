-- Login page counter: total programs (all states) + how many joined in the last 30 days.
-- Same "program" rule as get_program_count: an account with a school state set.
-- Read-only, returns only two numbers; safe to call logged out.
CREATE OR REPLACE FUNCTION public.get_program_stats()
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT json_build_object(
    'total',     count(*)::integer,
    'added_30d', (count(*) FILTER (WHERE u.created_at >= now() - interval '30 days'))::integer
  )
  FROM profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.school_state IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.get_program_stats() FROM public;
GRANT EXECUTE ON FUNCTION public.get_program_stats() TO anon, authenticated;
