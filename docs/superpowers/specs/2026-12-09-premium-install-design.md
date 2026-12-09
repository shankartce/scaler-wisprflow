# Premium BolKhata: landing page, installable app and visual polish (design)

Plan: `docs/superpowers/plans/2026-12-09-premium-install.md`.

## Context
The counter UX round is merged into `bolkhata-pilot` (`7c6f503`). The user now wants three things:
- BolKhata as a properly installable web app;
- a premium look with visuals and a 3D scrolling experience;
- advice on whether moving to Vercel is worth it.

### The user's decisions
- **Where 3D goes:** a new landing page gets the premium, 3D-scroll treatment. The ledger app gets polish (illustrations, icons, transitions) but **no 3D**, so it stays fast on cheap Android phones.
- **Imagery:** custom SVG illustrations, made in-house. No photos and no stock images.
- **3D method:** CSS only (3D transforms plus scroll-driven animations). No 3D library, keeping the no-runtime-dependency rule.
- **Install scope:** a proper PWA install: PNG and maskable icons, an in-app Install button, iOS home-screen icon and splash, app shortcuts, and manifest screenshots. No Play Store.
- **Look:** "Kirana ledger, elevated". Built on the red-ruled khata notebook, hand-painted signboard lettering, a brass weighing scale and warm shop light. BolKhata's green stays.
- **Landing page jobs:** pitch to judges and investors, convince shop owners, and take pilot sign-ups. A live demo was not chosen.
- **Language:** English first. The landing page gets an en/ta/hi switch; app labels stay English.
- **Hosting:** stay on Render's free plan for now. Vercel is not adopted; the reasoning is recorded in an ADR (Task 0).
- **URLs:** the landing page moves to `/` and the app to `/app`.
- **Sign-ups:** a Supabase table written through the server, which staff see on the admin page.

### Hosting decision record (for ADR 009)
The facts behind the call:
- **Render today:** the `bolkhata` service is on the free plan, in Singapore, built with Docker, and deploys automatically from `main` with PR previews off. It sleeps when idle and takes about 50 s to wake.
- **Vercel's advantages:** India CDN edges for static files, no sleep, and a preview URL for every PR.
- **Vercel's costs:**
  - the `server.js` routes must be ported to `api/` functions;
  - the in-memory Gemini and TTS rate limits stop holding across function instances, so they would have to move to Supabase;
  - the Hobby plan is non-commercial, so a pilot needs Pro (about $20 a month).
- **Render Starter (about $7 a month):** removes the sleep with no code change.
- **Decision:** stay on Render free for now. Upgrade to Starter when the wake-up delay starts to hurt.
- **Known cost of staying free:** the new landing page (the first impression for judges) also waits about 50 s after the service has been idle.
- **Free workaround, not adopted:** a scheduled ping keeps the service awake. It is rejected because free instance hours (750 a month) are shared across all three of the user's Render services.

## Design

### Goals
1. **A landing page at `/`** whose sections tell the story in order:
   - **Hero:** a khata notebook in CSS 3D that opens as you scroll and turns into a BolKhata entry card on a phone.
   - **The problem:** the paper khata.
   - **How it works:** speak, hear it read back, say "sari", saved. Scripted bubbles tilt in as you scroll.
   - **Safety promises:** nothing is saved without confirmation; entries over ₹3,000 need a second confirmation; it works offline; reminders are only sent by a tap.
   - **Three languages,** with example phrases.
   - **The pilot:** 50 Tamil Nadu shops. Plan facts only; no invented results.
   - **A sign-up form.**
   - **Buttons:** "Try the demo" (opens `/app`) and "Install".
   - **Language switch:** en/ta/hi.
2. **An installable app at `/app`:**
   - manifest `id` and `start_url` set to `/app`;
   - PNG icons (192, 512, maskable 512) and an iOS touch icon and splash;
   - shortcuts to Home and Customers;
   - narrow screenshots in the manifest;
   - an Install button (Android prompt, or iOS instructions) on the landing page and in Settings.
3. **App polish:**
   - SVG tab icons in place of emoji;
   - illustrated empty states;
   - the reply card styled as a ledger page with a "saved" stamp;
   - View Transitions between tabs.
   - **Limits:** no 3D, no images heavier than inline SVG, and `prefers-reduced-motion` and Large text respected.
4. **Pilot sign-up:**
   - `POST /api/interest` writes to a new `interest` table, with per-IP limits and a honeypot field;
   - the admin page lists sign-ups for staff.

### Non-goals and anti-goals
- **Not this round:**
  - moving to Vercel or Render Starter;
  - a Play Store listing;
  - a live voice demo on the landing page;
  - Tamil/Hindi labels inside the app;
  - photos, stock images or Three.js.
- **Must not change:**
  - any reply or balance (the smoke README steps stay identical);
  - `engine.js`, `replies.js`, `parser.js` and the seed data;
  - confirm-before-save;
  - `#typein` stays `type="text"`;
  - the public demo keeps working (now at `/app`).
- **Must not slow the ledger:**
  - no new JavaScript on app screens beyond small icon and illustration strings;
  - no scroll handlers;
  - the landing page's assets are never in the app's shell path.
- **Must not lose installed users:**
  - a copy installed with the old `start_url: "/"` opens in standalone mode, and the landing page redirects it to `/app` at once;
  - a browser with a pilot session sees a "Continue to your shop" banner.

### Visual system (my proposal; frontend-design refines it in Task 3)
- **Palette:**

  | Name | Hex | Note |
  |---|---|---|
  | khata green | `#1c8160` | existing |
  | ledger paper | `#f7f5ef` | existing |
  | margin red | `--ledger-red` | existing |
  | ballpoint indigo | `#22306b` | ledger rules and ink |
  | brass | `#b8892b` | scale and highlights |
  | dusk shop green | `#0f2a22` | hero night scene |

- **Type:**
  - The app keeps the system fonts.
  - The landing page uses one self-hosted signboard-style display face. A candidate is the OFL Baloo family, which also has Tamil and Devanagari cuts.
  - Fonts are subset WOFF2, Latin loaded first; a Tamil or Devanagari cut loads only when that language is picked.
- **Motion:**
  - one orchestrated hero moment (the book opening);
  - section reveals through `animation-timeline: view()`, inside `@supports`;
  - pointer tilt on desktop only.
  - Without support, or with reduced motion, the page is a complete static layout.
