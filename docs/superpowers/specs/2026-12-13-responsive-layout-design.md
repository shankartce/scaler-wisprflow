# Responsive layout: a laptop layout for the app, polish for small phones

- **Status:** built 2026-12-13.
- **Why:** the live demo runs on a laptop as well as a phone. On a laptop, `/app` was a 560 px phone column in the
  middle of the screen, under a full-width top bar and above a full-width bottom tab bar (at 1440 px the four tabs sat
  about 360 px apart). Typing on a laptop also hid the tabs, because the phone keyboard rule fired there too.
- **Decided with Shankar:** a sidebar plus two panes from 1024 px up, polish on every screen, and the phone layout
  unchanged.

## Rules
- No reply, balance or engine change.
- Below 1024 px the views render exactly the same HTML as before, so the browser smoke's reply and balance steps do
  not change. Only the new layout steps are added.
- CSS does the styling. JavaScript knows the layout only where markup has to move: the day card, and a customer's
  detail.
- Colours come from the existing tokens, so the dark look needs no new rules. Sizes are in rem, so Large text scales
  the sidebar and panes.

## Breakpoints

| Width | Layout |
|---|---|
| < 380 px | Yes takes a full row with No / Cancel under it (so "Yes / Sari" fits one line), and the mic is 48 px |
| 380–599 | The phone layout, unchanged |
| 600–1023 | One centred 640 px column, with the bottom tabs held to the same width |
| 1024–1279 | Laptop layout with a compact rail (icons over labels), a slimmer Today panel and tighter price rows |
| ≥ 1280 | Laptop layout with a 15rem sidebar (icon beside label) |

## The laptop layout (`@media (min-width: 1024px)`; `app/layout.js` `WIDE_QUERY`)
- **Shell:**
  - `body.app` is a grid: the top bar runs across, the tabs form a sticky sidebar on the left, and `main` sits on the
    right.
  - Only the ledger's `<body>` has the `app` class, so `/admin` (which shares `styles.css`) keeps one column.
  - The keyboard rule that hides the tabs while typing applies only below 1024 px.
- **Home:**
  - `homeView({ wide })` puts the chat and composer on the left and `todayPanel` on the right: the greeting, today's
    numbers, rates, slips, Munshi's brief, and the setup card in a pilot shop.
  - `threadView({ wide })` then leaves the day card out, so every id (`#total-due`, `#brief-remind`, …) appears once.
  - `renderThread` refreshes the panel along with the thread.
  - The composer is sticky at the bottom, and the thread is anchored to the bottom like a chat.
  - Chips wrap to exactly two rows; the rest scroll inside, and a phrase too long for the row ends in an ellipsis.
- **Customers:**
  - `customersSplitView` puts the list (`customerListView`) on the left. The right pane (`#detail-pane`) shows the
    open customer, the reminder or slips queue, or `customerExtrasView` (Last 5 entries, Add customer).
  - Picking a row redraws only the right pane, so the search text and the list's scroll are kept. The row is marked
    `aria-current`.
  - As on the phone, an open customer comes before the queue, and "← Customers" goes back to it.
- **Prices:** `pricesView({ wide })` puts the list beside a sticky Add item form. Each item is one line: name |
  price | aliases | unit | note | Delete. From 1024 to 1279 px the note is hidden, because the price and unit fields
  already say the same.
- **Settings:** one readable column, max 760 px.
- **Voice mode:** still full screen, with wider captions and an orb up to 300 px.
- `layout.onChange` redraws the screen when the window crosses 1024 px.

## Landing and admin
- **Landing:**
  - From 1600 px the content keeps to a 1440 px band, while backgrounds stay full width.
  - The tilted "promise" slips used to widen a 360 px phone's page to 401 px in Tamil. The `.safety` section now
    clips horizontally (`clip`, not `hidden`, so the `view()` animations keep their timeline).
  - The smoke now checks `innerWidth === 360` as well as `scrollWidth`, and checks Hindi too.
- **Admin:** below 700 px, tables scroll inside their own box; on a laptop, `main` is up to 1100 px wide.

## Proof
- `tests/layout.test.js` covers the media query, change events, the old Safari `addListener`, and CSS breakpoints
  that match `WIDE_QUERY`.
- View tests check that wide and narrow output differ only by the moved pieces.
- `npm run smoke` adds `chat: Yes / Sari fits one line at 360 px` and `laptop: layout at 1440×900 / 1280×720`
  (sidebar, Today panel once, composer in view, tabs while typing, a customer beside the list, no sideways scroll on
  any screen).
- A before and after smoke diff shows every reply and balance step unchanged.
