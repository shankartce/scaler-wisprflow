# Premium BolKhata: landing page, installable app and visual polish (Design + Implementation Plan)

**Spec:** `docs/superpowers/specs/2026-12-09-premium-install-design.md`

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline, sequential, TDD), as in the last round. Use the frontend-design skill for Tasks 3 and 5. Steps use checkbox (`- [ ]`) syntax.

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

## Global Constraints
- No runtime npm dependencies and no build step. Fonts, SVGs and PNGs are static files. Dev scripts use only `node:*` and headless Chrome, like `scripts/smoke-browser.mjs`.
- No change to reply text, balances or the engine. Smoke README steps stay identical, with the script now opening `/app`.
- Every user value placed in HTML goes through `esc`, including sign-ups shown on the admin page. Views stay pure.
- New modules go into `tsconfig.json`, and every new file into SHELL in `sw.js`. The landing page's files get their own cache entry, so the app never waits for them. Bump `CACHE`.
- Sign-up data (phone numbers) is never logged. `withRequestLog` already omits bodies.
- No secrets in the browser. `/api/interest` uses the service role on the server only.
- Windows CRLF: use the Edit tool, and normalise `\r\n` in any scripted edit.
- **Git:** work on branch `ux/premium-install`, cut from `bolkhata-pilot`. Commit once per task, ending with the attribution lines. **Never push, merge, or apply the migration to the live Supabase project without asking.**

## Review Focus
1. **An old install** (`start_url "/"`, standalone) opens `/` and must land in `/app` without a flash of the landing page.
   - *Test:* the landing script's `shouldOpenApp({ standalone: true })` returns true, and the smoke test emulates standalone.
2. **Offline after the first visit:** both `/` and `/app` open offline.
   - *Test:* the smoke test sets the network offline, then reloads `/app` and `/`.
3. **A sign-up with HTML or script in its fields,** or 5,000-character values.
   - *Test:* the server returns 400 for over-long input and stores clean text; the admin list escapes it.
4. **`/app/` with a trailing slash and deep links** (`/app?x`, the shortcut URLs) still load the app's assets.
   - *Fix:* asset paths become absolute (`/styles.css`, `/js/app.js`).
   - *Test:* a server test fetches `/app/` and checks the HTML.
5. **Long Tamil text in the hero, on a 360 px phone,** doesn't overflow.
   - *Test:* a smoke step at width 360 with `ta` checks `scrollWidth <= innerWidth`.

---

### Task 0: Branch, save the design, plan and hosting ADR
- [ ] `git switch -c ux/premium-install bolkhata-pilot`.
- [ ] Save:
  - the Context and Design sections as `docs/superpowers/specs/2026-12-09-premium-install-design.md`;
  - this file as `docs/superpowers/plans/2026-12-09-premium-install.md`;
  - `docs/adr/009-hosting-render-free.md`, the hosting decision record above, with the trigger for revisiting it. List it in `docs/adr/README.md`.
- [ ] Commit with `docs: premium landing and install design, plan, ADR 009 hosting`.

### Task 1: Move the app to `/app`, put a landing page at `/`, keep it offline
**Files:**
- `server.js`: route `/` to `landing.html` and `/app` plus `/app/` to `index.html`. Every other extensionless path keeps falling back to the app.
- `public/index.html`: make every asset path absolute.
- New `public/landing.html`: a minimal placeholder for now. Task 4 fills it in.
- New `public/js/landing/route.js`: `shouldOpenApp({ standalone, hasSession })`. True when standalone; otherwise the page shows the banner.
- `public/sw.js`: navigation key is `/landing.html` for `/` and `/index.html` for any other non-admin navigation. Precache both, and bump `CACHE`.
- `scripts/smoke-browser.mjs`: navigate to `/app`, and add an offline step for both URLs.
- `tests/server.test.js`.

**Steps:**
- [ ] Write the failing tests:
  - `GET / serves the landing page; /app and /app/ serve the app with absolute asset paths`;
  - `shouldOpenApp is true in standalone mode and false in a browser`.
- [ ] Implement. Then run `npm test && npm run typecheck && npm run smoke`.
  - Expected: green, README steps identical, and the offline step shows the app and landing titles.
- [ ] Commit with `feat(routing): landing page at /, app at /app, both offline`.

### Task 2: Make it properly installable
**Files:**
- New `scripts/make-icons.mjs`: renders `public/icon.svg` (and a maskable variant with a safe-zone background) to PNGs in headless Chrome over CDP, reusing the smoke driver's launch code. Outputs:
  - `public/icons/icon-192.png`, `icon-512.png`, `maskable-512.png`;
  - `apple-touch-icon-180.png`;
  - three iOS splash images (common iPhone sizes).
- New `scripts/make-screenshots`, a mode of the smoke script (`--manifest-shots`): saves `public/screenshots/home.png` and `customers.png` at 412×915.
- `public/manifest.webmanifest`:
  - `id: "/app"`, `start_url: "/app"`, `scope: "/"`;
  - the PNG icons, including `purpose: "maskable"`;
  - `shortcuts` for Home and Customers (`/app#customers`);
  - `screenshots` (`form_factor: "narrow"`), plus `lang` and `categories`.
- `public/index.html` and `public/landing.html`: Apple meta tags (touch icon, startup images, status bar style).
- New `public/js/install.js`: `createInstall({ win })` returns `{ state(): 'prompt'|'ios'|'installed'|'unsupported', prompt(): Promise<'accepted'|'dismissed'|null>, onChange(fn) }`. It listens for `beforeinstallprompt` and `appinstalled`, and detects iOS Safari and standalone mode, all through the injected `win`.
- `ui/screens/settings.js`: an "Install BolKhata" row, or iOS instructions ("Share → Add to Home Screen"). Hidden once installed.
- `app.js`: on boot, `#customers` in the URL opens that tab (for the shortcut).
- **Tests:**
  - `tests/install.test.js` with a fake `win`: each state, `prompt()` resolving accepted or dismissed, and `appinstalled` moving to `installed`;
  - `tests/manifest.test.js`: the required fields, and every icon or screenshot file exists;
  - a view test for the Settings row.

**Steps:**
- [ ] Write the failing tests, then implement. Run `node scripts/make-icons.mjs` and commit the PNGs.
- [ ] Verify in headless Chrome over CDP: `Page.getAppManifest` reports no errors, and `Page.getInstallabilityErrors` returns `[]` (added to the smoke script as a step). Read the icon PNGs to check how they look.
- [ ] Commit with `feat(pwa): PNG and maskable icons, shortcuts, screenshots, install button and iOS hint`.

### Task 3: Polish the app (no 3D)
Use the frontend-design skill for this task.

**Files:**
- New `public/js/ui/icons.js`: inline SVG strings for the tabs, mic, undo and install, all `aria-hidden`.
- New `public/js/ui/illustrations.js`: small SVG scenes for empty states:
  - no entries yet;
  - no customers;
  - no search match;
  - all reminders done;
  - pilot setup.
- `index.html` tabs: SVG icons instead of emoji.
- Views (`ui/views/home.js`, `ui/views/reply.js`, `ui/screens/*.js`): use the illustrations in the empty states. The reply card gets the ledger-page styling: a red margin rule and indigo lines. A saved card gets a stamp mark, CSS only.
- `app.js` `render()`: wrap the tab swap in `document.startViewTransition` when it exists.
- `styles.css`: the new tokens (indigo, brass), the ledger page, the stamp, and transitions. Reduced motion and Large text are respected.
- **Tests:**
  - the views render the illustration when the list is empty, still escape user values, and show no emoji in tabs;
  - every existing view test stays green unchanged.

**Steps:**
- [ ] Write the failing tests, then implement.
- [ ] Take smoke screenshots of every screen at 412×915, with normal and large text. Read them and compare with the previous round's screenshots.
- [ ] Budget: `public/js/ui/icons.js` plus `illustrations.js` stay at or under 25 KB together. The smoke step logs the size.
- [ ] Commit with `feat(ui): SVG icons, illustrated empty states, ledger reply card and tab transitions`.

### Task 4: Landing page content, language switch and install button
**Files:**
- `public/landing.html`: semantic sections in the order given in Goal 1. Text comes from `data-i18n` keys.
- New `public/js/landing/copy.js`: `COPY = { en: {...}, ta: {...}, hi: {...} }`.
- New `public/js/landing/landing.js`, which wires up:
  - the language switch, saved in `localStorage` and applied to `lang` and the text;
  - the Install button through `install.js`;
  - `shouldOpenApp`, and the "Continue to your shop" banner when a pilot session exists.
- New `public/landing.css`.
- Self-hosted fonts in `public/fonts/`, subset WOFF2 files under the OFL licence, with the licence file included.
- **Tests:**
  - `tests/landing.test.js`: every `data-i18n` key in `landing.html` exists in all three languages, and no value is empty;
  - pilot facts match the plan: 50 shops, Tamil Nadu, ₹3,000;
  - the language switch's pure helper `applyCopy(dict, lang)` returns the right strings.

**Steps:**
- [ ] Write the failing tests, then implement.
- [ ] Note in the final message that the Tamil and Hindi copy needs a native speaker's review before the pitch.
- [ ] Commit with `feat(landing): story sections, en/ta/hi switch and install button`.

### Task 5: Landing visuals and CSS-only 3D scrolling
Use the frontend-design skill for this task.

**Files:**
- `public/landing.css`.
- Inline SVG scene layers in `landing.html`: shelves, jars, the brass scale and the khata.
- `public/js/landing/tilt.js`: pointer tilt that sets CSS variables. Desktop only; it is skipped for touch and reduced motion.

**The effects:**
- **Hero:** a `preserve-3d` khata whose cover rotates open on `animation-timeline: scroll()`. The page shows an inked entry, which then becomes the phone card.
- **Shop scene:** parallax through layered `translateZ` depths.
- **How it works:** steps tilt in on `view()`.
- **Safety:** cards fan out in 3D.
- **Fallback and reduced motion:** everything sits flat and readable.

**Budgets:**
- landing transfer at or under 250 KB, fonts included;
- no long tasks over 200 ms at load;
- no layout shift from the fonts (`font-display: swap` plus size-adjusted fallbacks).
- The smoke test measures these through CDP Network and `PerformanceObserver`.

**Steps:**
- [ ] Take smoke screenshots of the landing page at 360, 412 and 1440 wide, at 0%, 30%, 60% and 100% scroll, in en and ta, plus reduced motion through `Emulation.setEmulatedMedia`. Read them all.
- [ ] Commit with `feat(landing): khata hero, layered shop scene and CSS-only 3D scroll`.

### Task 6: Pilot sign-ups
**Files:**
- New `supabase/migrations/002_interest.sql`:
  - table `interest` with columns `id uuid` default `gen_random_uuid()`, `created_at`, `shop_name`, `area`, `phone`, `lang`, `role` (`owner|staff|other`) and `note`;
  - check constraints on length;
  - RLS on, a staff-only `select` policy through `is_staff()`, and no insert, update or delete policies (the server writes with the service role).
- New `server/interest.js`: `createInterestHandler({ supabase, limiter })`.
  - It validates input: trimmed; shop name 2–80 characters; area at most 80; phone exactly 10 digits after stripping non-digits; `lang` in en/ta/hi; note at most 300.
  - Response codes:
    - a filled honeypot field returns 204 and stores nothing;
    - invalid input returns 400 `{ field }`;
    - more than 5 per IP per 15 minutes returns 429;
    - Supabase unset returns 503.
  - It uses `createLimiter` from `server/limiter.js` and the `server/supabase.js` helpers, following `server/admin.js`.
- `server.js`: add the `/api/interest` route and update the header comment.
- New `public/js/landing/signup.js`: `validateSignup(fields)`, the same rules on the client.
- The landing form:
  - shows a success state;
  - on a 503 response, shows "Sign-ups open soon — ask your BolKhata field staff", so the demo deploy degrades gracefully.
- Admin page (`public/js/admin.js` and `admin-data.js`): a "Pilot sign-ups" list, newest first, every field through `esc`.
- **Tests:**
  - `tests/interest.test.js` with a fake Supabase: valid input stores trimmed fields; the 400 cases; the honeypot; the limit; the 503;
  - `validateSignup` cases;
  - an admin-data escaping test;
  - a server test that `/api/interest` returns 503 with no env set and 413 when the body is too large.

**Steps:**
- [ ] Write the failing tests, then implement.
- [ ] **Do not apply the migration to the live project.** Ask the user first: it is additive, but it changes their database.
- [ ] Commit with `feat(signup): pilot interest form, server route with limits, admin list`.

### Task 7: Docs, cache and full verification
- [ ] `public/sw.js`: bump `CACHE`, update SHELL, and run the SHELL existence check from the earlier plan.
- [ ] Update `CLAUDE.md`:
  - routes (`/` landing, `/app` app, `/api/interest`);
  - the landing modules, `install.js`, `icons.js` and `illustrations.js`;
  - the migration 002 table;
  - the rule "landing assets never in the app path".
- [ ] Update the README: the live demo is now `…onrender.com/app`, plus an install section. Also update the pilot handbook (install steps for field staff).
- [ ] Run `npm test && npm run typecheck && npm run smoke`.
  - Expected: all green, README replies identical, and no console errors on `/`, `/app` and `/admin`.
- [ ] Commit with `docs: landing, install and sign-ups in CLAUDE.md, README and handbook; sw: cache`.
- [ ] Do a final whole-branch self-review against the Review Focus list. Then use finishing-a-development-branch. **No push, merge or migration without asking.**

## Verification (end of round)
- **Commands:** `npm test` and `npm run typecheck` both green. `npm run smoke` drives `/app` with the README replies identical, the landing page in en/ta at 360/412/1440, offline reloads of `/` and `/app`, `getInstallabilityErrors` empty, and the budgets logged.
- **Screenshots read:**
  - every app screen, normal and large text;
  - the landing page at several scroll depths;
  - the icons, maskable included;
  - the reduced-motion landing page.
- **Untouched files:** `git diff bolkhata-pilot -- public/js/engine.js public/js/replies.js public/js/parser.js` is empty.
- **Manual checks for the user:**
  - on a real Android phone, install from the landing page, open the shortcut, and use it offline;
  - on an iPhone, Add to Home Screen;
  - have someone fluent in Tamil and Hindi read the landing copy.

## Left to the builder
- The exact illustrations, spacing and type scale within the visual system.
- Copy wording, subject to the facts rule (no invented pilot results).
- The iOS splash sizes, within the three most common iPhones.
