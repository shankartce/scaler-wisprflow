-- BolKhata pilot schema. One row-level-security boundary: shop_id.
-- Shop users see and write only their own shop; staff (app_metadata.role = 'staff') see all shops.
-- Entries are append-only: there is no delete policy for anyone (the service role bypasses RLS).
-- Timestamps written by phones are epoch milliseconds (bigint), matching the browser store.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- helpers
create or replace function public.auth_shop_id() returns uuid
language sql stable
as $$ select nullif(auth.jwt() -> 'app_metadata' ->> 'shop_id', '')::uuid $$;

create or replace function public.is_staff() returns boolean
language sql stable
as $$ select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'staff', false) $$;

-- ---------------------------------------------------------------- tables
create table public.shops (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[a-z0-9]{3,12}$'),
  name text,
  lang text not null default 'ta',
  owner_name text,
  created_at timestamptz not null default now()
);

create table public.customers (
  id text primary key,
  shop_id uuid not null references public.shops(id),
  name text not null,
  honorific text,
  phone text,
  lang text,
  updated_at bigint not null default 0
);

create table public.items (
  id text primary key,
  shop_id uuid not null references public.shops(id),
  name text not null,
  aliases jsonb not null default '[]'::jsonb,
  unit text,
  price numeric,
  price_status text not null default 'confirmed' check (price_status in ('confirmed', 'unconfirmed')),
  updated_at bigint not null default 0
);

create table public.entries (
  id text primary key,
  shop_id uuid not null references public.shops(id),
  customer_id text not null,
  type text not null check (type in ('credit', 'payment', 'opening')),
  items jsonb not null default '[]'::jsonb,
  amount numeric not null,
  method text,
  ts bigint not null,
  source text check (source in ('earpiece', 'wispr', 'typed', 'chip')),
  outcome text check (outcome in ('first_time', 'corrected', 'undone', 'voided')),
  transcript text,
  confidence numeric,
  parser text,
  device_id text,
  recorded_by text,
  voided_at bigint,
  void_reason text,
  note text,
  updated_at bigint not null default 0
);

create table public.events (
  id text primary key,
  shop_id uuid not null references public.shops(id),
  type text not null,
  source text,
  ts bigint not null,
  device_id text,
  updated_at bigint not null default 0
);

create table public.settings (
  shop_id uuid primary key references public.shops(id),
  data jsonb not null default '{}'::jsonb,
  updated_at bigint not null default 0
);

create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  kind text not null check (kind in ('weekly', 'baseline')),
  week_start date,
  notebook_count int,
  bolkhata_count int,
  disputes int,
  notes text,
  staff_id uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create index customers_sync on public.customers (shop_id, updated_at);
create index items_sync on public.items (shop_id, updated_at);
create index entries_sync on public.entries (shop_id, updated_at);
create index events_sync on public.events (shop_id, updated_at);
create index checkins_shop on public.checkins (shop_id, created_at);

-- ---------------------------------------------------------------- row level security
alter table public.shops enable row level security;
alter table public.customers enable row level security;
alter table public.items enable row level security;
alter table public.entries enable row level security;
alter table public.events enable row level security;
alter table public.settings enable row level security;
alter table public.checkins enable row level security;

create policy shops_read on public.shops for select to authenticated
  using (id = public.auth_shop_id() or public.is_staff());
create policy shops_staff_update on public.shops for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

do $$
declare t text;
begin
  foreach t in array array['customers', 'items', 'entries', 'events', 'settings'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated
      using (shop_id = public.auth_shop_id() or public.is_staff())', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated
      with check (shop_id = public.auth_shop_id() or public.is_staff())', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated
      using (shop_id = public.auth_shop_id() or public.is_staff())
      with check (shop_id = public.auth_shop_id() or public.is_staff())', t);
  end loop;
end $$;

-- Check-ins are filled in by field staff only.
create policy checkins_staff_read on public.checkins for select to authenticated using (public.is_staff());
create policy checkins_staff_insert on public.checkins for insert to authenticated with check (public.is_staff());
create policy checkins_staff_update on public.checkins for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
