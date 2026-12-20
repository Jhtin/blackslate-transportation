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

# 4. Apply all 5 local D1 migrations, run tests & start local server
npm.cmd run db:migrate:local
npm.cmd test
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
- **Database:** Cloudflare D1 (`DB` binding, `blackslate-db`, migrations `0001_init.sql`, `0002_gps_pins.sql`, `0003_blackout_dates.sql`, `0004_smart_scheduling.sql`, `0005_audit_hardening.sql`)
- **Static Assets:** Cloudflare Workers Assets (`./public` bound to `ASSETS`) + PWA manifest (`public/manifest.json`)
- **Email & Calendar Dispatch:** Resend REST API (`dry_run` mode when unconfigured; logged in `dispatch_logs`) with HTML-escaped templates, auto-generated RFC 5545 `.ics` attachment, verified `/api/bookings/:ref/ics?verify=<email-or-last4>` (admin session bypass), and printable corporate PDF receipt `/api/bookings/:ref/receipt`
- **SMS Dispatch:** Twilio REST API (`dry_run` mode when unconfigured) for driver dispatch alerts, rider confirmations, and optional Admin Confirm/Cancel alerts + native `sms:` quick-text buttons (`En Route`, `Arrived`)
- **Maps, Autocomplete & Smart Routing (\$0/mo):** Keyless Leaflet + OpenStreetMap tiles (CSS dark theme) + Photon Nashville-biased autocomplete + Nominatim geocoding + OSRM real road mileage & drive-time routing (with `User-Agent` header + configurable `operational_buffer_minutes` and `traffic_safety_multiplier`)
- **Automated Tests:** Node native test runner (`npm.cmd test` — 23 tests across `tests/scheduling.test.ts` and `tests/audit.test.ts`) + `npm.cmd run typecheck` (`tsc --noEmit`)
- **Analytics:** Chart.js 4 in `/admin` (14-day revenue bar chart + service-mix doughnut chart)

### Project File Map
- `wrangler.jsonc` — Worker config, D1 binding, static assets, observability logs & traces
- `migrations/`:
  - `0001_init.sql` — Core schema + pre-seeded settings, pricing, 4 BNA flat zones, 2025 Suburban, `BLACKSLATE10` voucher
  - `0002_gps_pins.sql` — `pickup_lat`, `pickup_lng`, `dropoff_lat`, `dropoff_lng` on `bookings`
  - `0003_blackout_dates.sql` — `blackout_slots` table for unavailable chauffeur windows
  - `0004_smart_scheduling.sql` — `drivers` table (independent chauffeur resource tracking), scheduling/routing evaluation columns on `bookings` (`driver_id`, `driver_name`, `estimated_end_datetime`, `scheduling_status`, `scheduling_evaluation_json`, `scheduling_evaluated_at`, `route_*`), and `operational_buffer_minutes` / `traffic_safety_multiplier` on `pricing_config`
  - `0005_audit_hardening.sql` — `admin_login_attempts` table (persistent D1 IP rate limiting) and `bookings.voucher_restored` flag (exactly-once voucher restoration on cancellation)
- `src/index.ts` — Public API (`/api/config`, `/api/availability`, `/api/estimate`, `/api/distance`, `/api/bookings`, `/api/bookings/:ref/ics`, `/api/bookings/:ref/receipt`, `/api/bookings/lookup`, `/api/contact.vcf`), Admin Auth (`/api/admin/login`, `/logout`, `/me`), and Protected Admin CRUD (`/api/admin/overview`, `/bookings`, `/bookings/:id/validate-schedule`, `/bookings/export.csv`, `/drivers`, `/blackouts`, `/fleet`, `/pricing`, `/zones`, `/vouchers`, `/settings`, `/dispatch-logs`)
- `src/types.ts` — Typed DB/API interfaces (`export type AppEnv = Env;` backed by `worker-configuration.d.ts`)
- `src/lib/auth.ts` — Timing-safe SHA-256 password verification, fail-closed HMAC-SHA256 signed HttpOnly session cookie, and persistent D1 admin login rate limiter (`5` attempts / `15m` lockout)
- `src/lib/pricing.ts` — Server-side fare engine, 2-hour notice guardrail, Nashville 6-hr radius (`420` air mi / `480` road mi) & BNA flat-zone (`75` mi) geofence, promo validation, cryptographic booking ref generator
- `src/lib/routing.ts` — OSRM + Nominatim road-routing estimator (with `User-Agent` header and optional Google Maps fallback)
- `src/lib/scheduling.ts` — Independent Driver + Vehicle travel-time scheduling engine (`Earliest Availability = Previous End + Adjusted Travel Time + Operational Buffer`), conflict outcomes (`AVAILABLE`, `TRAVEL_CONFLICT`, `TIME_OVERLAP`, `ESTIMATION_UNAVAILABLE`, `ALTERNATIVE_AVAILABLE`, `MANUAL_REVIEW`), and alternative resource suggestions
- `src/lib/availability.ts` — Effective-capacity (`min(drivers, vehicles)`) sweep-line double-booking guard using `estimated_end_datetime` + configurable `operational_buffer_minutes` + manual blackouts, returning zero-PII anonymous busy slots
- `src/lib/ics.ts` — RFC 5545 `.ics` calendar invite builder honoring `estimated_end_datetime`, booking status mapping (`TENTATIVE`/`CONFIRMED`/`CANCELLED`), 30-min VALARM reminder, and GPS links
- `src/lib/receipt.ts` — Branded Corporate Printable / PDF Trip Receipt HTML renderer
- `src/lib/dispatch.ts` — HTML-escaped (`escapeHtml`) Resend & Twilio adapters with `dry_run` fallback and `dispatch_logs` persistence
- `src/lib/export.ts` — Complete RFC 4180 CSV exporter (`formatBookingsCsv` with Driver, Vehicle, Scheduling Status, Estimated End), round-trip overlap guard (`validateReturnLegTiming`), and pricing config validator (`validatePricingUpdate`)
- `tests/scheduling.test.ts` & `tests/audit.test.ts` — 23 automated regression & acceptance tests covering smart scheduling, ICS auth, email XSS escaping, capacity/buffers, `.ics` durations/statuses, fail-closed sessions, D1 login rate limiting, round-trip overlap, atomic vouchers & exactly-once restoration, booking reopening revalidation, routing failures, service-area/pricing validation, and CSV export
- `public/bs-ui.css` & `public/bs-ui.js` — **Shared BlackSlate Executive UI Design System** (sculptural dark elevation shadows, recessed inputs, hairline dark scrollbars, `.btn-gold-sheen`, pure-CSS Compass loader, Obsidian & Gold custom dropdowns `BlackSlateUI.enhanceSelects()`, rolling counters `BlackSlateUI.animateNumber()`, universal table column sorters `sortItems`/`sortHeaderHtml`, and pagination `paginateItems`/`renderPagination`)
- `public/index.html` & `public/app.js` — All-Obsidian Midnight public customer website in **Minimalist Executive** layout with full-width header navbar (`w-full`) and **prioritized customer section flow**: Full-screen VIP Nashville skyline hero + Quick-Booking Bar (cleanly clearing BNA locks/pins and restoring Pickup `Pin on Map` when switching to Point-to-Point or Hourly) → **1. Flagship Vehicle (`#fleet`)** → **2. Flat BNA Zone Rates & Service Rates (`#bna-routes`)** → **3. Reserve Your Chauffeur (`#reserve`)** → **4. How It Works (`#how-it-works`)** → **5. Chauffeur Standards (`#policies`)** → **6. Regional 6-Hour Coverage (`#destinations`)** → **7. About (`#about`)** & **8. FAQ (`#faq`)** + sticky mobile concierge bottom bar
- `public/admin.html` & `public/admin.js` — **Desktop-to-iPhone Optimized Executive Admin Portal (`/admin`)**: desktop sidebar, iOS-style mobile 5-tab fixed bottom bar + `More` sheet, Next Upcoming Pickup card, Bookings Card/Sortable Table switcher with pagination, **Live Route Map & Driver Brief modal** (interactive Leaflet road route, Google/Apple Maps turn-by-turn launch, Lucide icons), **Smart Dispatch & Auto-Validation modal** (auto-validates on open and on every driver/vehicle/date/address change), Dispatch Calendar with Day Schedule shortcut straight to Driver Brief + Blackout blocker, collapsed-by-default Create drawers across Fleet/Drivers/Zones/Vouchers, `+ New Phone Booking` modal, CSV export, and shared Obsidian dropdowns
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

### Security, Scheduling & Engineering Rules (Approved Decisions — Dec 20, 2026)
1. **ICS Calendar Security:** `/api/bookings/:ref/ics` requires customer verification (`?verify=<email-or-last4>`); authenticated admin sessions bypass customer verification.
2. **Routing API Failure Policy:** Accept bookings as `pending` and flag for manual review (`ESTIMATION_UNAVAILABLE`). Never auto-confirm unverified routing.
3. **Voucher Atomic Claim & Cancellation Restoration:** Vouchers are claimed atomically against `max_uses` and restored (`uses_count - 1`) **exactly once** when a booking is cancelled (`bookings.voucher_restored = 1`).
4. **Booking Reopening Policy:** Authorized admins may reopen `completed` or `cancelled` bookings subject to full availability, scheduling, pricing, assignment, and voucher re-claim revalidation.
5. **Production Integrations Policy:** Keep free OSRM + Nominatim routing and Email/SMS `dry_run` configuration until client approves paid provider credentials.
6. **Never leak private dispatch contacts or rider PII:** `GET /api/config` uses `sanitizePublicSettings()`, `GET /api/availability` returns only anonymous `{ start_datetime, end_datetime, kind }`, and all email HTML is escaped via `escapeHtml()`.
7. **Session & Login Security:** Session auth fails closed when secrets are absent; `POST /api/admin/login` enforces persistent D1 IP rate limiting (5 attempts / 15-min lockout).
8. **Never commit secrets & always migrate remote D1 before pushing `main`:** Keep `.dev.vars`, `.wrangler/`, `.test-dist/`, and `node_modules/` out of git. Run `npm.cmd run db:migrate:remote` before pushing schema-dependent code to `main`.
9. **Windows PowerShell CLI rule:** Always invoke `npm.cmd` and `npx.cmd` on Windows hosts where `.ps1` execution policy blocks `npm`/`npx`.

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
- [x] **Remote D1 Database & Migrations:** `blackslate-db` (`0aa0d184-8033-4013-b1e0-7984e280dfb9`, region `ENAM`) created and all 5 migrations (`0001`–`0005`) applied locally and remotely.
- [x] **Live Cloudflare Worker Deployed:** `https://blackslate-transportation.builtbyjstin.workers.dev` (Admin: `/admin`, Rider Lookup: `/track`, Business Card: `/business-card`).
- [x] **GitHub Auto-Deploy Connected:** `Jhtin/blackslate-transportation` (`main` → Production, non-production branches → Preview).
- [x] **Smart Scheduling, Admin UI/UX & Phase 2 Audit Hardening Complete (`835ff98`):** Independent Driver + Vehicle road-routing validation, Live Route Map & Driver Brief modal, Desktop-to-iPhone Admin UX optimization, ICS auth, email XSS escaping, persistent D1 login rate limiting, atomic vouchers + exactly-once restoration, booking reopening revalidation, and 23/23 passing automated tests (`npm.cmd test`).
- [x] **Brand Deliverables Drafted:** 3 Executive Bio options + `.com` domain shortlist ready in `deliverables/PHASE1_BRAND_DELIVERABLES.md` + 5 single-sided business card design options in `/business-card`.

### Remaining Items Before Client Handoff
- [ ] **Production Secrets Verification:** Confirm `ADMIN_PASSWORD`, `SESSION_SECRET`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` are all set in Cloudflare Worker Variables & Secrets (`npx.cmd wrangler secret put ...`).
- [ ] **Client Mockup Review:** Send live preview link & review message to Kyle for bio, domain, luggage count, and design sign-off.
- [ ] **Custom `.com` Domain & Resend DNS:** Purchase Kyle's chosen `.com` (e.g., Hostinger or Cloudflare Registrar), attach Custom Domain in Cloudflare Workers Settings, update `APP_URL` & `RESEND_FROM_EMAIL` in `wrangler.jsonc`, and verify SPF/DKIM in Resend.
- [ ] **Twilio A2P 10DLC Registration:** Submit US 10DLC brand & campaign registration for live SMS delivery.
