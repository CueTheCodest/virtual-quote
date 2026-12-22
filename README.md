# Build-Out — Virtual Quote

Interactive home backup system builder for virtual appointments and
price-over-the-phone (POTP) calls. No prices anywhere in this app.

## What it is today

- `index.html` — the whole app in one file (no build step, no dependencies).
  Open it in any browser and it runs.
- Bone-dry start: house + yard only. No piece appears until its prompt is
  answered (prompt first, picture second).
- **Rehash mode** — the thorough flow. Part 1: the AC (systems, tonnage).
  Part 2: the load build (tap-to-add appliances at standard nameplate watts,
  live running/peak totals, load-shed relief) which recommends the generator
  size, then the build itself (brand multi-select, kW, pad, fuel/tank, ATS,
  panel scope, battery, load shed, surge, monitoring, cold kit, permit).
  Part 3: the eight hard questions. Ends in a copyable build spec in
  ServiceTitan order plus a price-free summary sheet / email draft.
- **POTP mode** — the difficult questions only. Whatever the caller can
  answer goes on the picture; everything still needed stays visible as red
  dashed "info needed" tags. Ends at the wall: book the virtual. Booking
  flips to the rehash flow on the same screen, gaps carried over as the agenda.

## Where it's going: live co-drive

Goal: customer on speakerphone opens a link on their smartphone; rep opens
the same session; both see one build, live. Either the customer builds it
themselves or the rep walks them through it.

Planned architecture (not built yet):

- Host the static app + a small realtime backend on Cloudflare
  (Workers + Durable Objects, ~$5/mo) — one Durable Object per session.
- Session = short code in the link the rep texts mid-call
  (e.g. `…/s/ABC123`). Customer taps the text; no address to type,
  no app to install, no login.
- State sync: every answer/tap broadcasts to both screens. Rep can present
  the current step; customer answers on their phone.
- No prices, no customer data stored beyond the live session.
  The finished build spec is what the accurate quote gets written from.

## Working on it

- This repo is the cross-reference copy for a coding-specific editor
  (Devin Desktop, formerly Windsurf).
- Keep the rules: no prices, bone-dry start, prompt-then-picture,
  fixed order (never recency-sorted), POTP = difficult questions only.
