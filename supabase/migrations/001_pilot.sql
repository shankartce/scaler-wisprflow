-- BolKhata pilot schema. One row-level-security boundary: shop_id.
-- Shop users see and write only their own shop; staff (app_metadata.role = 'staff') see all shops.
-- Entries are append-only: there is no delete policy for anyone (the service role bypasses RLS).
-- Timestamps written by phones are epoch milliseconds (bigint), matching the browser store.
-- updated_at is the writer's clock (used for last-write-wins); synced_at is the server's clock, set by a
-- trigger on every write, and is the only thing phones pull by (device clocks can be wrong or late).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- helpers
create or replace function public.auth_shop_id() returns uuid
language sql stable
set search_path = ''
as $$ select nullif(auth.jwt() -> 'app_metadata' ->> 'shop_id', '')::uuid $$;

create or replace function public.is_staff() returns boolean
language sql stable
set search_path = ''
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
  updated_at bigint not null default 0,
  synced_at bigint not null default 0
);

create table public.items (
  id text primary key,
  shop_id uuid not null references public.shops(id),
  name text not null,
  aliases jsonb not null default '[]'::jsonb,
  unit text,
  price numeric,
  price_status text not null default 'unconfirmed' check (price_status in ('confirmed', 'unconfirmed')),
  deleted_at bigint,
  updated_at bigint not null default 0,
  synced_at bigint not null default 0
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
  updated_at bigint not null default 0,
  synced_at bigint not null default 0
);

create table public.events (
  id text primary key,
  shop_id uuid not null references public.shops(id),
  type text not null,
  source text,
  ts bigint not null,
  device_id text,
  updated_at bigint not null default 0,
  synced_at bigint not null default 0
);

create table public.settings (
  shop_id uuid primary key references public.shops(id),
  data jsonb not null default '{}'::jsonb,
  updated_at bigint not null default 0,
  synced_at bigint not null default 0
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

create index customers_sync on public.customers (shop_id, synced_at, id);
create index items_sync on public.items (shop_id, synced_at, id);
create index entries_sync on public.entries (shop_id, synced_at, id);
create index events_sync on public.events (shop_id, synced_at, id);

-- A confirmed price must be a real price: a ₹0 or missing price never reaches a bill.
alter table public.items add constraint items_price_confirmed
  check (price_status = 'unconfirmed' or coalesce(price, 0) > 0);

-- ---------------------------------------------------------------- triggers
-- Server clock for the pull cursor (clock_timestamp, not now(), so rows in one long transaction differ).
create or replace function public.set_synced_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.synced_at := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['customers', 'items', 'entries', 'events', 'settings'] loop
    execute format('create trigger %1$s_synced_at before insert or update on public.%1$s
      for each row execute function public.set_synced_at()', t);
  end loop;
end $$;

-- Entries are append-only for everyone (shops and staff): after insert only the outcome and the void
-- can change, and a void is permanent. Changed values are quietly kept as they were (not raised as an
-- error), so a stale copy pushed by an offline phone can never un-void or rewrite an entry.
create or replace function public.entries_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.shop_id := old.shop_id;
  new.customer_id := old.customer_id;
  new.type := old.type;
  new.items := old.items;
  new.amount := old.amount;
  new.method := old.method;
  new.ts := old.ts;
  new.source := old.source;
  new.transcript := old.transcript;
  new.confidence := old.confidence;
  new.parser := old.parser;
  new.device_id := old.device_id;
  new.recorded_by := old.recorded_by;
  new.note := old.note;
  if old.voided_at is not null then
    new.voided_at := old.voided_at;
    new.void_reason := old.void_reason;
  end if;
  return new;
end $$;

create trigger entries_append_only before update on public.entries
  for each row execute function public.entries_append_only();

-- Failed shop sign-ins (written and read by the server with the service role only; no policies).
create table public.login_failures (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('code', 'ip')),
  key text not null,
  at bigint not null
);
create index login_failures_recent on public.login_failures (kind, key, at);
alter table public.login_failures enable row level security;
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
  using (id = (select public.auth_shop_id()) or (select public.is_staff()));
create policy shops_staff_update on public.shops for update to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

do $$
declare t text;
begin
  foreach t in array array['customers', 'items', 'entries', 'events', 'settings'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated
      using (shop_id = (select public.auth_shop_id()) or (select public.is_staff()))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated
      with check (shop_id = (select public.auth_shop_id()) or (select public.is_staff()))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated
      using (shop_id = (select public.auth_shop_id()) or (select public.is_staff()))
      with check (shop_id = (select public.auth_shop_id()) or (select public.is_staff()))', t);
  end loop;
end $$;

-- Check-ins are filled in by field staff only.
create policy checkins_staff_read on public.checkins for select to authenticated using ((select public.is_staff()));
create policy checkins_staff_insert on public.checkins for insert to authenticated with check ((select public.is_staff()));
create policy checkins_staff_update on public.checkins for update to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
