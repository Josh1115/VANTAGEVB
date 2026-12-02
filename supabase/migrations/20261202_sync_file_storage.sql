-- Sync speed-ups (2026-12-02)
-- 1) Private "backups" file bucket: each user can only
--    touch files inside their own folder (<user id>/...).
-- 2) Raise the time limit for app requests 8s -> 30s.

insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;

drop policy if exists "backup files read own"
  on storage.objects;
create policy "backup files read own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'backups'
    and (storage.foldername(name))[1]
      = auth.uid()::text
  );

drop policy if exists "backup files add own"
  on storage.objects;
create policy "backup files add own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'backups'
    and (storage.foldername(name))[1]
      = auth.uid()::text
  );

drop policy if exists "backup files delete own"
  on storage.objects;
create policy "backup files delete own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'backups'
    and (storage.foldername(name))[1]
      = auth.uid()::text
  );

alter role authenticated
  set statement_timeout = '30s';

notify pgrst, 'reload config';
