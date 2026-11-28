create table if not exists public.upbit_local_sync_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  positions jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  complete boolean not null default true,
  observed_at timestamptz not null,
  synced_at timestamptz not null default now()
);
alter table public.upbit_local_sync_state enable row level security;
revoke all on table public.upbit_local_sync_state from anon, authenticated;
-- Reads and writes go through owner-authenticated functions. API keys are never stored here.
grant all on table public.upbit_local_sync_state to service_role;
