# 009. Stay on Render's free plan; do not move to Vercel yet
- **Status:** Accepted 2026-12-09
- **Spec:** `docs/superpowers/specs/2026-12-09-premium-install-design.md` (Hosting decision record)

## Context
The `bolkhata` service runs on Render's free plan in Singapore. It is built from the `Dockerfile` and deploys
automatically from `main`, with PR previews off. A free service sleeps when idle and takes about 50 s to wake. The
premium round adds a landing page at `/`, which judges and shop owners see first, so the question came up whether
Vercel would be better.

## Decision
Stay on Render's free plan for now. Revisit when the wake-up delay starts to cost pilot shops or demos. The first
step then is Render Starter (about $7 a month), which removes the sleep with no code change.

## Consequences
- After the service has been idle, the first visit to `/` or `/app` still waits about 50 s. Installed apps and
  repeat visits open at once from the service worker; only `/api/*` calls wait.
- The server stays one Node process with no npm dependencies, so the in-memory rate limits for Gemini and voice
  notes keep working.
- No preview URL per PR: phone testing of a branch means running it locally or merging it.

## Alternatives considered
- **Vercel.** Static files from CDN edges in India, no sleep, and a preview URL for every PR. But the `server.js`
  routes would have to be ported to `api/` functions. The in-memory limits would no longer hold across function
  instances, so they would move to Supabase. And the Hobby plan is for non-commercial use, so a pilot needs Pro
  (about $20 a month).
- **Render Starter now.** The cheapest fix for the wake-up delay; deferred by the owner's choice.
- **A scheduled ping to keep the free service awake.** Rejected: the free plan's 750 instance hours a month are
  shared by all of the account's free services, and three are running.
