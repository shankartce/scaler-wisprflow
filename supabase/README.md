# Supabase (pilot backend)

- Project ref: `qqsllhdymtgqluvhvnlz`, URL `https://qqsllhdymtgqluvhvnlz.supabase.co`
- Schema: [`migrations/001_pilot.sql`](migrations/001_pilot.sql), applied 2026-12-08 as migration `001_pilot`.
  Changes go in a new numbered file (`002_….sql`), never by editing an applied one.
- [`migrations/002_interest.sql`](migrations/002_interest.sql): pilot sign-ups from the landing page (`interest`
  table; the server writes with the service role, staff read). **Not applied yet.** Until it is, `/api/interest`
  answers 502 on a configured server and the admin page shows a note instead of the sign-ups list.

## What the schema guarantees
- **One boundary: `shop_id`.** A shop user (JWT `app_metadata.shop_id`) reads and writes only its own rows. Staff
  (`app_metadata.role = 'staff'`) read and write every shop. Anonymous visitors see nothing. Nobody has a delete policy.
- **Entries are append-only** (trigger `entries_append_only`). After insert, only `outcome` and the void can change, and a
  void is permanent. Any other change, including from staff, is quietly ignored.
- **The pull cursor is server time.** Trigger `set_synced_at` stamps `synced_at` on every write, and phones pull by it.
- **No ₹0 bills.** `items_price_confirmed` refuses a confirmed item whose price is missing or 0.
- **Wrong PINs** are logged in `login_failures` by the server (service role only; RLS is on and there are no policies).

All of this was checked on 2026-12-08 by impersonating a shop, staff and an anonymous visitor inside a rolled-back
transaction (results in `docs/superpowers/spikes/2026-12-10-field-test.md`, section 7).

## Settings to make in the dashboard
1. **Authentication → Sign In / Providers:** turn off *Allow new users to sign up*. Shop sign-ins are created only
   through `/admin` (the server uses the service role).
2. **Staff accounts:** Authentication → Users → *Add user* (email + password, auto-confirm). Then make it staff in the
   SQL editor:
   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"role":"staff"}'
   where email = 'staff@example.com';
   ```
   The user signs out and in again to get a token with the role.

## Server environment (Render; never commit these)
| Variable | Where to find it |
|---|---|
| `SUPABASE_URL` | `https://qqsllhdymtgqluvhvnlz.supabase.co` |
| `SUPABASE_ANON_KEY` | Project Settings → API keys (the anon / publishable key; it is public, and RLS protects the data) |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings → API keys → `service_role` (**secret**, server only) |
| `PIN_PEPPER` | A long random string you generate once, for example `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. **Never change it during the pilot**, because every shop's password depends on it. |
