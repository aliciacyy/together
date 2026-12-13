-- Shared activity log. Run as an administrator in the Supabase SQL Editor.
-- After running, add the two existing Together users using the instructions below.
begin;

create table if not exists public.activity_members (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.activity_members enable row level security;
revoke all on public.activity_members from public, anon, authenticated;
grant select (user_id) on public.activity_members to authenticated;
drop policy if exists "Members can see their own membership" on public.activity_members;
create policy "Members can see their own membership" on public.activity_members
  for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid references auth.users(id) on delete set null default auth.uid(),
  event_type text not null check (event_type in ('album_created', 'album_updated', 'photos_added', 'photo_removed')),
  album_id text not null check (char_length(album_id) between 1 and 255),
  album_title text not null check (char_length(album_title) between 1 and 255),
  photo_count integer check (photo_count is null or photo_count > 0),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 4096)
);
create index if not exists activity_log_created_at_idx on public.activity_log (created_at desc, id desc);
alter table public.activity_log enable row level security;
revoke all on public.activity_log from public, anon, authenticated;
grant select on public.activity_log to authenticated;
grant insert (event_type, album_id, album_title, photo_count, details) on public.activity_log to authenticated;
grant usage on sequence public.activity_log_id_seq to authenticated;
drop policy if exists "Members can read activity" on public.activity_log;
create policy "Members can read activity" on public.activity_log for select to authenticated
  using (exists (select 1 from public.activity_members where user_id = (select auth.uid())));
drop policy if exists "Members can add their own activity" on public.activity_log;
create policy "Members can add their own activity" on public.activity_log for insert to authenticated
  with check (actor_id = (select auth.uid()) and exists (select 1 from public.activity_members where user_id = (select auth.uid())));

commit;

-- Then, in a separate query, replace the two placeholders with the email
-- addresses used to sign in to Together (not necessarily the Google accounts):
-- insert into public.activity_members (user_id)
-- select id from auth.users
-- where lower(email) in (lower('FIRST_TOGETHER_EMAIL'), lower('SECOND_TOGETHER_EMAIL'))
-- on conflict (user_id) do nothing;
--
-- Check that exactly the intended users were added:
-- select u.email from auth.users u join public.activity_members m on m.user_id = u.id;
