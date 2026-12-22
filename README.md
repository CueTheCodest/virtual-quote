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

## Live co-drive (built)

Goal: customer on speakerphone opens a link on their smartphone; rep opens
the same session; both see one build, live. Either the customer builds it
themselves or the rep walks them through it.

How it works:

- `worker.js` — a Cloudflare Worker that serves `index.html` for every
  non-API route, plus two endpoints: `POST /api/session` allocates a
  short room code, and `/api/ws?code=…` upgrades to a WebSocket on that
  room's Durable Object (`BuildSession`). State is persisted in the DO, so
  late joiners and reconnects converge on the same build.
- Session = short code in the link the rep shares mid-call
  (`…/session/ABC123`). Customer taps the text; no address to type,
  no app to install, no login.
- State sync: the whole build state (answers, hard questions, mode,
  question index, outage toggle) broadcasts to both screens on every
  change. Either side can answer; last write wins.
- Deploy: `npm install` once, then `npx wrangler deploy`. `wrangler.toml`
  pins the Worker, the `SESSIONS` Durable Object binding, and the v1
  migration. `package.json` pins wrangler to a version that runs on
  Node 22.12+.
- No prices, no customer data stored beyond the live session state.
  The finished build spec is what the accurate quote gets written from.

## Working on it

- This repo is the cross-reference copy for a coding-specific editor
  (Devin Desktop, formerly Windsurf).
- Keep the rules: no prices, bone-dry start, prompt-then-picture,
  fixed order (never recency-sorted), POTP = difficult questions only.
