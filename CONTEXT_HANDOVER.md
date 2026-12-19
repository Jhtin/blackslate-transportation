# BlackSlate Transportation — Context & Turnover Notes

**Last Updated:** December 20, 2026  
**Live Production URL:** https://blackslate-transportation.builtbyjstin.workers.dev  
**Live Admin Portal:** https://blackslate-transportation.builtbyjstin.workers.dev/admin  
**Live Rider Status Lookup:** https://blackslate-transportation.builtbyjstin.workers.dev/track  
**Live Business Card Refresh:** https://blackslate-transportation.builtbyjstin.workers.dev/business-card  
**Cloudflare D1 Database:** `blackslate-db` (`0aa0d184-8033-4013-b1e0-7984e280dfb9`, region `ENAM`)  
**Repository:** https://github.com/Jhtin/blackslate-transportation (`main`)  
**Local Directory:** `C:\Users\Jtin\.gemini\antigravity\scratch\blackslate-transportation`  
**Prepared by:** Built by Jstin.

---

## 0. Quick-Start on Another Device (Morning Resume)

### Branch & Auto-Deploy Workflow (Cloudflare Workers Builds — Connected)
- **`main` branch = Live Production** (`https://blackslate-transportation.builtbyjstin.workers.dev`) — every push/merge to `main` automatically triggers Cloudflare Workers Builds (`npx wrangler deploy`).
- **`dev` branch = Safe Preview Sandbox** — non-production branch builds are enabled, so pushing to `dev` generates a private Cloudflare preview URL without touching the live site; fast-forward/merge `dev` → `main` when ready to go live.

```powershell
# 1. Clone (first time) or pull latest main
git clone https://github.com/Jhtin/blackslate-transportation.git
cd blackslate-transportation
git pull origin main

# 2. Install dependencies
npm.cmd install

# 3. Create local dev secrets file (.dev.vars — gitignored)
@"
ADMIN_PASSWORD=blackslate-admin-2026
SESSION_SECRET=local-dev-session-secret-change-in-prod
"@ | Out-File -Encoding utf8 .dev.vars

# 4. Apply all 3 local D1 migrations & start local server
npm.cmd run db:migrate:local
npx.cmd wrangler dev --port 8787 --local
```

**Local URLs once running:**
- Public Customer Site: `http://127.0.0.1:8787/`
- Admin Portal: `http://127.0.0.1:8787/admin` (Password: `blackslate-admin-2026`)
- Rider Status Lookup: `http://127.0.0.1:8787/track`
- Business Card Preview: `http://127.0.0.1:8787/business-card`

---

## 1. Client & Commercial Context

- **Client:** Kyle Blackshere — **BlackSlate Transportation** (Nashville, Tennessee)
- **Proposal Reference:** https://blackslate-proposal.builtbyjstin.workers.dev/
- **Signed Approval:** Ref `0F80FC91` (Signed Dec 14, 2026, 8:43 PM CST)
- **Selected Plan:** **Essential Hosting ($29/month)** — Optional Add-Ons: **None**
- **Financial Summary:**
  - Phase 1 Website Package: **$450.00** ($225.00 deposit paid; $225.00 remaining)
  - First Month Essential Hosting: **$29.00**
  - `.com` Domain Registration: **$20.00/year** (billed separately under Essential Hosting)
  - **Total Due at Launch:** **$274.00**
  - Includes 7 days of unlimited revisions within Phase 1 scope from first draft delivery.
- **Contact & Dispatch Routing:**
  - **Public Phone:** `(615) 440-6254`
  - **Public Email:** `BlackSlate615@icloud.com`
  - **Private Calendar / Dispatch Sync Email:** `06auxin-filters@icloud.com` *(private — never expose in public API responses)*
  - **Dispatch SMS Phone:** `+16154406254` (**SMS Activated**; under Essential Hosting, Twilio SMS usage & A2P 10DLC registration fees are billed separately at provider cost)

---

## 2. Current Implementation & Architecture

### Tech Stack
- **Runtime:** Cloudflare Workers (TypeScript, `compatibility_date: "2026-12-15"`, Workers Logs + Traces enabled)
- **Database:** Cloudflare D1 (`DB` binding, `blackslate-db`, migrations `0001_init.sql`, `0002_gps_pins.sql`, `0003_blackout_dates.sql`)
- **Static Assets:** Cloudflare Workers Assets (`./public` bound to `ASSETS`) + PWA manifest (`public/manifest.json`)
- **Email & Calendar Dispatch:** Resend REST API with auto-generated RFC 5545 `.ics` attachment + `/api/bookings/:ref/ics` + printable corporate PDF receipt `/api/bookings/:ref/receipt`
- **SMS Dispatch:** Twilio REST API for driver dispatch alerts, rider confirmations, and optional Admin Confirm/Cancel alerts + native `sms:` quick-text buttons (`En Route`, `Arrived`)
- **Maps, Autocomplete & Routing (\$0/mo):** Keyless Leaflet + OpenStreetMap tiles (CSS dark theme) + Photon Nashville-biased autocomplete + Nominatim geocoding + OSRM real road mileage & drive-time routing
- **Analytics:** Chart.js 4 in `/admin` (14-day revenue bar chart + service-mix doughnut chart)

### Project File Map
- `wrangler.jsonc` — Worker config, D1 binding, static assets, observability logs & traces
- `migrations/`:
  - `0001_init.sql` — Core schema + pre-seeded settings, pricing, 4 BNA flat zones, 2025 Suburban, `BLACKSLATE10` voucher
  - `0002_gps_pins.sql` — `pickup_lat`, `pickup_lng`, `dropoff_lat`, `dropoff_lng` on `bookings`
  - `0003_blackout_dates.sql` — `blackout_slots` table for unavailable chauffeur windows
- `src/index.ts` — Public API (`/api/config`, `/api/availability`, `/api/estimate`, `/api/distance`, `/api/bookings`, `/api/bookings/:ref/ics`, `/api/bookings/:ref/receipt`, `/api/bookings/lookup`, `/api/contact.vcf`), Admin Auth (`/api/admin/login`, `/logout`, `/me`), and Protected Admin CRUD (`/api/admin/overview`, `/bookings`, `/bookings/export.csv`, `/blackouts`, `/fleet`, `/pricing`, `/zones`, `/vouchers`, `/settings`, `/dispatch-logs`)
- `src/types.ts` — Typed DB/API interfaces (`export type AppEnv = Env;` backed by `worker-configuration.d.ts`)
- `src/lib/auth.ts` — Timing-safe SHA-256 password verification + HMAC-SHA256 signed HttpOnly session cookie
- `src/lib/pricing.ts` — Server-side fare engine, 2-hour notice guardrail, Nashville 6-hr radius (`420` air mi / `480` road mi) & BNA flat-zone (`75` mi) geofence, promo validation, cryptographic booking ref generator
- `src/lib/availability.ts` — Fleet-aware sweep-line double-booking guard (confirmed bookings + 30-min turnaround buffer + manual blackouts vs active fleet count) + zero-PII anonymous busy slots
- `src/lib/ics.ts` — RFC 5545 `.ics` calendar invite builder with 30-min VALARM reminder + GPS links
- `src/lib/receipt.ts` — Branded Corporate Printable / PDF Trip Receipt HTML renderer
- `src/lib/dispatch.ts` — Resend & Twilio adapters with dry-run fallback and `dispatch_logs` persistence
- `public/bs-ui.css` & `public/bs-ui.js` — **Shared BlackSlate Executive UI Design System** (sculptural dark elevation shadows, recessed inputs, hairline dark scrollbars, `.btn-gold-sheen`, pure-CSS Compass loader, Obsidian & Gold custom dropdowns `BlackSlateUI.enhanceSelects()`, rolling counters `BlackSlateUI.animateNumber()`, universal table column sorters `sortItems`/`sortHeaderHtml`, and pagination `paginateItems`/`renderPagination`)
- `public/index.html` & `public/app.js` — All-Obsidian Midnight public customer website in **Minimalist Executive** layout with full-width header navbar (`w-full`) and **prioritized customer section flow**: Full-screen VIP Nashville skyline hero + Quick-Booking Bar (cleanly clearing BNA locks/pins and restoring Pickup `Pin on Map` when switching to Point-to-Point or Hourly) → **1. Flagship Vehicle (`#fleet`)** (uncluttered Suburban exterior/cabin gallery + hairline spec grid) → **2. Flat BNA Zone Rates & Service Rates (`#bna-routes`)** (paginated clickable flat-rate pills + P2P/Hourly pricing) → **3. Reserve Your Chauffeur (`#reserve`)** (2-step wizard with Round-Trip, Executive Assistant mode, auto multi-vehicle selector, Hourly drive-time guardrail, Concierge 24-Hr Timeline Date-Time modal, Dark Pin-on-Map modal) → **4. How It Works (`#how-it-works`)** → **5. Chauffeur Standards (`#policies`)** → **6. Regional 6-Hour Coverage (`#destinations`)** → **7. About (`#about`)** & **8. FAQ (`#faq`)** + sticky mobile concierge bottom bar
- `public/admin.html` & `public/admin.js` — Executive Admin Portal (`/admin`) with desktop sidebar, iOS-style mobile 5-tab fixed bottom bar + `More` sheet, Next Upcoming Pickup card, Bookings Card/Sortable Table switcher with pagination, Dispatch Calendar + Blackout blocker, `+ New Phone Booking` modal, CSV export, universal column sorters & pagination across all Admin tables, and shared Obsidian dropdowns
- `public/track.html` — Self-service Rider Status Lookup (`/track`)
- `public/business-card.html` — Print-ready **Single-Sided 3.5"×2" Business Card** combining the BlackSlate brand header, Kyle's name/contact with Lucide stroke icons, and live Direct Booking QR code (vehicle info removed per client feedback `89eccf2`) (`/business-card`)
- `deliverables/PHASE1_BRAND_DELIVERABLES.md` — 3 Executive Bio options, `.com` domain ideas, and ready-to-send client review message
- `OUT_OF_SCOPE_LOG.md` — Living log of all 15 complimentary value-add upgrades & future paid upsell roadmap
- `public/assets/` — `logo.png` (transparent compass monogram), `vip-skyline-hero.jpg` (active full-screen hero), `suburban-studio-profile.jpg`, `suburban-hero.jpg`, `suburban-interior.jpg`, `suburban-bna-curbside.jpg`

---

## 3. Website Rules & Guardrails (Must Maintain)

### Business & Pricing Rules
1. **Point-to-Point:** `$25.00` base + `$3.00/mile` (`$50.00` minimum fare), auto-synced via OSRM road mileage on tab switch or pin placement; capped at `480` road miles (`420` air miles from Nashville).
2. **Hourly Charter:** `$65.00/hour` (2-hour minimum); enforces **Hourly Drive-Time Minimum Guardrail** (auto-upgrades duration if OSRM drive time exceeds selected hours; blocks >12 hrs online).
3. **Flat BNA Airport Zones (Both Ways):**
   - Gaylord Opryland ↔ BNA: `$40`
   - Davidson County ↔ BNA: `$60`
   - Sumner County ↔ BNA: `$85`
   - Williamson County ↔ BNA: `$85`
   - Includes BNA address lock + automatic county-mismatch zone upgrade.
4. **2-Hour Advance Notice & Fleet-Aware Double-Booking Guard:** Enforced on both client (`public/app.js`) and server (`src/lib/pricing.ts`, `src/lib/availability.ts`, `HTTP 409`). Only `confirmed` bookings & manual blackouts block slots; scales automatically with `fleet.length`.
5. **Phase 1 Payment Policy:** Request & Pay Later / In-Person only — **no deposit or Stripe checkout** in Phase 1.
6. **Cancellation & Wait Time:** Free cancellation up to 24 hours prior; 15 min complimentary wait (45 min for BNA airport pickups).
7. **Airport Pickup Style:** Client choice of **Curbside** or **Meet & Greet**.

### Security & Engineering Rules
1. **Never leak private dispatch contacts or rider PII:** `GET /api/config` uses `sanitizePublicSettings()`, and `GET /api/availability` returns only anonymous `{ start_datetime, end_datetime, kind }`.
2. **Never commit secrets:** Keep `.dev.vars`, `.wrangler/`, and `node_modules/` in `.gitignore`. Use `wrangler secret put` in production.
3. **Cloudflare Worker hygiene:** Maintain `observability.enabled: true` and `observability.traces.enabled: true` in `wrangler.jsonc`; run `npx.cmd wrangler types` and `npx.cmd tsc --noEmit` after config or Worker changes.
4. **Windows PowerShell CLI rule:** Always invoke `npm.cmd` and `npx.cmd` on Windows hosts where `.ps1` execution policy blocks `npm`/`npx`.

### Brand & UX Rules (Finalized Preferences)
1. **Unified Palette — All-Obsidian Midnight & Brushed Gold:** Base Obsidian (`#090B10`), Midnight Slate (`#0D1119`), Graphite (`#11151E`), Ivory/White text, and Brushed Gold (`#C8A96A` / `#E3CC9A`). No Light/Dark toggle.
2. **Shadows & Motion Preferences:** Keep sculptural dark elevation shadows (`.bs-elev-card`, `.bs-elev-luxe`, `.bs-elev-pill`), seamless hero opacity fade (never downward `translate3d` parallax that clips sections below), staggered reveals, rolling fare/KPI counters, and `.btn-gold-sheen`. **Do NOT re-add mouse-reactive gold spotlight** (removed per user preference).
3. **Custom Executive Controls:** All `<select>` dropdowns use `BlackSlateUI.enhanceSelects()` (Obsidian & Gold menus); Date & Time uses the Concierge 24-Hr Timeline + Frameless Hairline Ledger modal (`Morning`, `Afternoon`, `Evening`, `Overnight`) with disabled grayed-out booked slots.
4. **Executive Icon Language:** Prefer crisp Lucide-style stroke icons (`1.8`–`2` stroke-width with `title`/`aria-label`) over text-heavy utility buttons.
5. **Concise Copy & Mobile Rhythm:** Keep copy scannable (collapsed Policies & FAQ by default, 4-tile Fleet specs, horizontal mobile Experience swipe strip, 2-col mobile Regional/Services grids, sticky mobile bottom bars & bottom-sheet modals).
6. **Out-of-Scope Tracking:** Always log any new feature beyond Phase 1 (`Ref 0F80FC91`) in `OUT_OF_SCOPE_LOG.md`.

---

## 4. Production Launch & Remaining Phase 1 Checklist

### Completed Live Infrastructure
- [x] **Remote D1 Database & Migrations:** `blackslate-db` (`0aa0d184-8033-4013-b1e0-7984e280dfb9`, region `ENAM`) created and migrations `0001`–`0003` applied.
- [x] **Live Cloudflare Worker Deployed:** `https://blackslate-transportation.builtbyjstin.workers.dev` (Admin: `/admin`, Rider Lookup: `/track`, Business Card: `/business-card`).
- [x] **GitHub Auto-Deploy Connected:** `Jhtin/blackslate-transportation` (`main` → Production, non-production branches → Preview).
- [x] **Mockup & Minimalist Executive UI Finalized:** Prioritized customer flow (`Fleet → Rates → Reserve → How It Works → Standards → Regional → About → FAQ`), universal sorters & pagination, and Lucide-icon business card pushed (`6c2dd85`).
- [x] **Brand Deliverables Drafted:** 3 Executive Bio options + `.com` domain shortlist ready in `deliverables/PHASE1_BRAND_DELIVERABLES.md`.

### Remaining Items Before Client Handoff
- [ ] **Production Secrets Verification:** Confirm `ADMIN_PASSWORD`, `SESSION_SECRET`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` are all set in Cloudflare Worker Variables & Secrets (`npx.cmd wrangler secret put ...`).
- [ ] **Client Mockup Review:** Send live preview link & review message to Kyle for bio, domain, luggage count, and design sign-off.
- [ ] **Custom `.com` Domain & Resend DNS:** Purchase Kyle's chosen `.com` (e.g., Hostinger or Cloudflare Registrar), attach Custom Domain in Cloudflare Workers Settings, update `APP_URL` & `RESEND_FROM_EMAIL` in `wrangler.jsonc`, and verify SPF/DKIM in Resend.
- [ ] **Twilio A2P 10DLC Registration:** Submit US 10DLC brand & campaign registration for live SMS delivery.
