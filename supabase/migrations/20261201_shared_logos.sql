-- Shared opponent logo library (2026-12-01).
-- Coaches' uploaded opponent logos are offered to other coaches who add the
-- same school. Table is locked down (RLS on, no policies): the app only uses
-- the three functions below, so uploader ids are never exposed.

create table if not exists public.shared_logos (
  id uuid primary key default gen_random_uuid(),
  name_key text not null,
  display_name text not null,
  state text not null default '',
  logo text not null check (length(logo) < 200000),
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (name_key, state, uploaded_by)
);

create table if not exists public.shared_logo_reports (
  logo_id uuid not null references public.shared_logos(id) on delete cascade,
  reported_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (logo_id, reported_by)
);

alter table public.shared_logos enable row level security;
alter table public.shared_logo_reports enable row level security;

create or replace function public.vantage_logo_key(p text)
returns text language sql immutable as $$
  select lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'));
$$;

-- Add or replace this coach's logo for a school + state.
create or replace function public.share_logo(
  p_name text, p_state text, p_logo text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if public.vantage_logo_key(p_name) = '' then return; end if;
  if (select count(*) from shared_logos
      where uploaded_by = v_uid) >= 500 then
    return;
  end if;
  insert into shared_logos
    (name_key, display_name, state, logo, uploaded_by)
  values (
    public.vantage_logo_key(p_name), trim(p_name),
    upper(coalesce(p_state, '')), p_logo, v_uid
  )
  on conflict (name_key, state, uploaded_by)
  do update set logo = excluded.logo,
    display_name = excluded.display_name;
end $$;

-- Logos for a school name, most-shared first (one row per distinct image
-- per state). Hidden (reported) logos are left out.
create or replace function public.find_shared_logos(p_name text)
returns table (id uuid, state text, logo text, coaches bigint)
language sql security definer set search_path = public as $$
  select (array_agg(s.id order by s.created_at))[1], s.state,
    s.logo, count(distinct s.uploaded_by)
  from shared_logos s
  where s.name_key = public.vantage_logo_key(p_name)
    and not s.hidden
    and auth.uid() is not null
  group by s.state, s.logo
  order by count(distinct s.uploaded_by) desc
  limit 10;
$$;

-- Report a logo; hidden after 3 different coaches report it.
create or replace function public.report_shared_logo(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  insert into shared_logo_reports (logo_id, reported_by)
  values (p_id, v_uid) on conflict do nothing;
  -- Hide every copy of that same image for that school + state.
  if (select count(*) from shared_logo_reports
      where logo_id = p_id) >= 3 then
    update shared_logos s set hidden = true
    from shared_logos r
    where r.id = p_id and s.name_key = r.name_key
      and s.state = r.state and s.logo = r.logo;
  end if;
end $$;

revoke all on function public.share_logo(text, text, text) from public, anon;
revoke all on function public.find_shared_logos(text) from public, anon;
revoke all on function public.report_shared_logo(uuid) from public, anon;
grant execute on function public.share_logo(text, text, text) to authenticated;
grant execute on function public.find_shared_logos(text) to authenticated;
grant execute on function public.report_shared_logo(uuid) to authenticated;
