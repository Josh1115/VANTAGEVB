-- get_program_stats: count every account with a school name OR state.
-- (State is optional at sign-up, so the first version missed coaches who skipped it.)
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
  WHERE p.school_name IS NOT NULL OR p.school_state IS NOT NULL;
$$;
