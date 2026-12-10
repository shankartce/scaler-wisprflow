-- BolKhata pilot sign-ups from the landing page (POST /api/interest).
-- Written only by the server with the service role; staff read them on the admin page.
-- Additive: one new table, nothing in 001 changes. RLS is on with a staff-only select policy and no insert, update
-- or delete policies, so neither the anon key nor a shop's session can read or write sign-ups.

create table public.interest (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  shop_name text not null check (char_length(shop_name) between 2 and 80),
  area text check (area is null or char_length(area) <= 80),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  lang text not null check (lang in ('en', 'ta', 'hi')),
  role text not null check (role in ('owner', 'staff', 'other')),
  note text check (note is null or char_length(note) <= 300)
);
create index interest_recent on public.interest (created_at desc);

alter table public.interest enable row level security;
create policy interest_staff_read on public.interest for select to authenticated using ((select public.is_staff()));
