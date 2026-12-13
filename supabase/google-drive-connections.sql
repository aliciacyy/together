-- Server-side storage for encrypted Google refresh tokens.
-- Run in the Supabase SQL editor. Only the service role can access this table.
create table if not exists public.google_drive_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  encrypted_refresh_token text not null,
  updated_at timestamptz not null default now()
);
alter table public.google_drive_connections enable row level security;
revoke all on table public.google_drive_connections from public, anon, authenticated;
grant select, insert, update, delete on table public.google_drive_connections to service_role;
