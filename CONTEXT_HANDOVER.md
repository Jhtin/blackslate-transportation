# BlackSlate Transportation — Context & Turnover Notes

**Last Updated:** December 21, 2026 (`9b19d63` + Policy & Terms Zero-Gap Sync)  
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

# 3. Copy local dev secrets template (.dev.vars — gitignored)
Copy-Item .dev.vars.example .dev.vars
# Edit .dev.vars with your local ADMIN_PASSWORD & SESSION_SECRET

# 4. Apply all 8 local D1 migrations, run full CI quality gate & start local server
npm.cmd run db:migrate:local
npm.cmd run check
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
- **Database:** Cloudflare D1 (`DB` binding, `blackslate-db`, migrations `0001_init.sql` through `0008_trip_adjustments.sql`)
- **Static Assets & Security Headers:** Cloudflare Workers Assets (`./public` bound to `ASSETS`) + `public/_headers` (CSP allowing `tile.openstreetmap.org` & `*.tile.openstreetmap.org`, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, immutable `/assets/*` caching, and `max-age=0, must-revalidate` on `.js`/`.css` to prevent stale HTML/JS mismatches) + PWA manifest (`public/manifest.json`)
- **Automated CI Quality Gate:** `.github/workflows/ci.yml` + `npm run check` (`tsc --noEmit`, `node --check` on all frontend JS, **43/43 tests** across `scheduling`, `audit`, `security`) + `npm run build:dry-run` (`wrangler deploy --dry-run`)
- **Email & Calendar Dispatch (Budget-Protected Free Tier):** Resend REST API (`dry_run` mode when unconfigured; logged in `dispatch_logs`) with HTML-escaped templates, auto-generated RFC 5545 `.ics` attachment, **90/day email cap** (stays safely inside Resend's 100/day / 3,000/mo **\$0 Free Tier**; driver dispatch prioritized), free **Completed Trip Settled Receipt Email** on drop-off (`$0` SMS cost), verified `/api/bookings/:ref/ics?verify=<email-or-last4>` (admin session bypass), and printable corporate PDF receipt `/api/bookings/:ref/receipt`
- **SMS Dispatch (Strict Cost-Protected Twilio + \$0 Native `sms:`):** Twilio REST API (`dry_run` mode when unconfigured) hardened against runaway bills & SMS-pumping fraud: **strict GSM-7 ASCII sanitization (`<= 155` chars = guaranteed 1 segment, zero UCS-2 3× Unicode billing)**, **US/Canada `+1` NANP-only filter** (blocks international toll fraud), **essential-only SMS triggers** (1 concise driver alert per booking/round-trip — skips redundant rider "request received" SMS & uses free Email + `.ics`; rider SMS only on Confirm/Cancel when enabled), **hard 40 SMS/24h circuit breaker** (`SMS_DAILY_CAP` env override), `POST /api/bookings` IP rate limit + 5-min duplicate-submission dedupe, plus **\$0 native iPhone `sms:` quick-text buttons** (`Confirmed`, `En Route`, `Arrived`)
- **Maps, Autocomplete & Smart Routing (\$0/mo):** Keyless Leaflet + OpenStreetMap tiles (CSS dark theme) + Photon Nashville-biased autocomplete + Nominatim geocoding + OSRM real road mileage & drive-time routing (with `User-Agent` header + configurable `operational_buffer_minutes` and `traffic_safety_multiplier`; `/api/distance` rate-limited if Google Maps is ever added)
- **Automated Tests:** Node native test runner (`npm.cmd test` — **43/43 tests passing** across `tests/scheduling.test.ts`, `tests/audit.test.ts`, and `tests/security.test.ts`) + `npm.cmd run typecheck` (`tsc --noEmit`)
- **Analytics:** Chart.js 4 in `/admin` (14-day revenue bar chart + service-mix doughnut chart)

### Project File Map
- `wrangler.jsonc` — Worker config, D1 binding, static assets, observability logs & traces
- `migrations/`:
  - `0001_init.sql` — Core schema + pre-seeded settings, pricing, 4 BNA flat zones, 2025 Suburban, `BLACKSLATE10` voucher
  - `0002_gps_pins.sql` — `pickup_lat`, `pickup_lng`, `dropoff_lat`, `dropoff_lng` on `bookings`
  - `0003_blackout_dates.sql` — `blackout_slots` table for unavailable chauffeur windows
  - `0004_smart_scheduling.sql` — `drivers` table (independent chauffeur resource tracking), scheduling/routing evaluation columns on `bookings` (`driver_id`, `driver_name`, `estimated_end_datetime`, `scheduling_status`, `scheduling_evaluation_json`, `scheduling_evaluated_at`, `route_*`), and `operational_buffer_minutes` / `traffic_safety_multiplier` on `pricing_config`
  - `0005_audit_hardening.sql` — `admin_login_attempts` table (persistent D1 IP rate limiting) and `bookings.voucher_restored` flag (exactly-once voucher restoration on cancellation)
  - `0006_phase3_security.sql` — `revoked_sessions` table (server-side session revocation on logout) and `public_rate_limits` table (persistent customer lookup/verification rate limiting)
  - `0007_perf_indexes.sql` — 6 composite D1 indexes on `bookings`, `blackout_slots`, `vouchers`, and `dispatch_logs` for high-traffic read performance
  - `0008_trip_adjustments.sql` — Additive `adjustment_amount` and `adjustments_json` columns on `bookings` for live in-trip overtime extensions, drop-off reroutes, itemized receipts, and CSV accounting
- `.github/workflows/ci.yml`, `.dev.vars.example`, `.editorconfig` — SDLC CI pipeline, secret template, and cross-OS formatting rules
- `public/privacy.html` & `public/terms.html` — Live-synced U.S. legal Privacy Policy (Twilio 10DLC non-sharing, GPC respect, verified `/track` lookup privacy, in-trip adjustment/settlement records, on-demand-only GPS disclosure) and comprehensive Terms of Service & Cancellation Policy (`/privacy`, `/terms`) dynamically hydrated from `/api/config` so rates, zones, policies, and contact info never drift from `/admin`
- `public/_headers` — Cloudflare Workers Assets security headers (CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`)
- `src/index.ts` — Public API (`/api/config`, `/api/availability`, `/api/estimate`, `/api/distance`, `/api/bookings`, `/api/bookings/:ref/ics`, `/api/bookings/:ref/receipt`, `/api/bookings/lookup`, `/api/contact.vcf`), Admin Auth (`/api/admin/login`, `/logout`, `/me`), and Protected Admin CRUD (`/api/admin/overview`, `/bookings`, `/bookings/:id/validate`, `/bookings/:id/adjust`, `/bookings/export.csv`, `/drivers`, `/blackouts`, `/fleet`, `/pricing`, `/zones`, `/vouchers`, `/settings`, `/dispatch-logs`), wrapped with `withSecurityHeaders()`, `64 KiB` body cap, `verifySameOrigin()` CSRF protection, and safe Fleet/Driver deletion guards
- `src/types.ts` — Typed DB/API interfaces (`export type AppEnv = Env;` backed by `worker-configuration.d.ts`)
- `src/lib/auth.ts` — Timing-safe SHA-256 password verification, fail-closed HMAC-SHA256 signed HttpOnly session cookie with D1 `revoked_sessions` replay protection, `verifySameOrigin()` CSRF guard, strict `CF-Connecting-IP` + global admin login rate limiter (`5` per-IP / `15` global / `15m` lockout), and D1 public verification rate limiter (`15` / `15m`)
- `src/lib/pricing.ts` — Server-side fare engine, 2-hour notice guardrail, Nashville 6-hr radius (`420` air mi / `480` road mi) & BNA flat-zone (`75` mi) geofence, promo validation, cryptographic booking ref generator
- `src/lib/routing.ts` — OSRM + Nominatim road-routing estimator (with `User-Agent` header and optional Google Maps fallback)
- `src/lib/scheduling.ts` — Independent Driver + Vehicle travel-time scheduling engine (`Earliest Availability = Previous End + Adjusted Travel Time + Operational Buffer`), conflict outcomes (`AVAILABLE`, `TRAVEL_CONFLICT`, `TIME_OVERLAP`, `ESTIMATION_UNAVAILABLE`, `ALTERNATIVE_AVAILABLE`, `MANUAL_REVIEW`), and alternative resource suggestions
- `src/lib/availability.ts` — Effective-capacity (`min(drivers, vehicles)`) sweep-line double-booking guard using `estimated_end_datetime` + configurable `operational_buffer_minutes` + manual blackouts, returning zero-PII anonymous busy slots
- `src/lib/ics.ts` — RFC 5545 `.ics` calendar invite builder honoring `estimated_end_datetime`, booking status mapping (`TENTATIVE`/`CONFIRMED`/`CANCELLED`), 30-min VALARM reminder, and GPS links
- `src/lib/receipt.ts` — Branded Corporate Printable / PDF Trip Receipt HTML renderer with full HTML/quote escaping, itemized in-trip overtime/reroute adjustments (`adjustments_json`), and verified `.ics` link forwarding
- `src/lib/dispatch.ts` — Budget-protected Resend & Twilio adapters (`toGsm7SingleSegment` 155-char ASCII 1-segment guarantee, US/Canada `+1` NANP-only filter, `40`/24h SMS cap & `90`/24h Resend Free Tier cap, essential-only driver SMS + batched round-trips, free `buildCompletionEmailHtml` settled receipt email on completion, `escapeHtml`, `dry_run` fallback, and `dispatch_logs` persistence)
- `src/lib/export.ts` — Formula-injection-safe RFC 4180 CSV exporter (`formatBookingsCsv` with Driver, Vehicle, Scheduling Status, Estimated End), round-trip overlap guard (`validateReturnLegTiming`), and pricing config validator (`validatePricingUpdate`)
- `tests/scheduling.test.ts`, `tests/audit.test.ts`, & `tests/security.test.ts` — **43 automated tests** covering smart scheduling, ICS auth, email/receipt XSS escaping, capacity/buffers, `.ics` durations/statuses, fail-closed sessions, server-side logout revocation, CSRF origin checks, IP-spoof-resistant + global login rate limiting, anti-enumeration uniform `401` + public rate limiting, CSV formula injection, oversized payloads, round-trip overlap, atomic vouchers & exactly-once restoration, booking reopening revalidation (including custom-fare manual bookings), strict status transition state machine (`pending`/`cancelled` cannot jump to `completed`), admin input bounds (`1–100%` / `<= $10k` vouchers on POST & PUT, sole active vehicle/driver hide & delete guards, non-negative zones/fares), hourly `<= 12h` cap & `<= 480 mi` estimator radius parity, blank-email phone-booking privacy guard, service-aware live in-trip overtime/wait-time & `replace`/`extra_stop` + driver-GPS reroute adjustments + next-booking conflict detection + itemized receipts, GSM-7 1-segment SMS & US-only phone cost guardrails, completion receipt email escaping, routing failures, and service-area/pricing validation
- `public/bs-ui.css` & `public/bs-ui.js` — **Shared BlackSlate Executive UI Design System** (sculptural dark elevation shadows, recessed inputs, arrow-free hairline dark scrollbars, `.btn-gold-sheen`, Apple iOS 3-column scroll-wheel drum `.bs-ios-wheel-*`, booking micro-animations `.bs-mode-slider`/`.bs-fare-pulse`/`.bs-modal-panel-in`/`.bs-check-draw`/`.bs-swap-spin`, **True Compass Emblem Preloader** with upright masked `BS` crest and orbiting gold `N·E·S·W` compass dial, authoritative Nashville Central Time `America/Chicago` helpers, Obsidian & Gold auto-expanding custom dropdowns `BlackSlateUI.enhanceSelects()`, rolling counters `BlackSlateUI.animateNumber()`, universal table column sorters & pagination, and **reusable Lucide icon & action button library `BlackSlateUI.icon()` / `BlackSlateUI.actionBtn()`**)
- `public/index.html` & `public/app.js` — All-Obsidian Midnight public customer website in **Minimalist Executive** layout powered by **deferred GSAP 3.12 + ScrollTrigger (`gsap.matchMedia()` desktop/mobile profiles + `ignoreMobileResize: true`)**: scrubbed desktop Hero/Fleet zoom-settle, scrubbed Journey Route line (`01 → 02 → 03`), compass crest scroll rotation, odometer fare counter, staggered `.reveal` batching, directional Step 1 ↔ Step 2 slides, and full `prefers-reduced-motion` fallback; full-width header navbar (including direct `Track Ride` link), clean single-row **Flat BNA Airport Zone selector** (`#flatZoneSelect` + `Arriving / Heading to BNA` toggle), **Unified Brushed-Gold Hourly Duration Slider + Compact `− / +` Stepper (`2–12 hrs`, live price readout)** synced with the Hourly Drive-Time Minimum Guardrail, **Connected `A → B` Route Card with inline Nashville Photon live autocomplete + auto GPS pin & OSRM road mileage sync + always-visible `Pin on Map` (auto-targets editable Pickup/Drop-off even in BNA mode)**, **High-Contrast Semantic Warning & Conflict Alerts** (Crimson Rose banners with 1-tap `Pick Open Time` + rose field border for schedule conflicts/blackouts/errors; Amber for 2-hour advance notice; Emerald for available), **Apple-style 1-Tap `− / +` Party & Luggage Steppers** synced to live fleet capacity, **Live Itinerary Preview + 2×2 Trust Strip** inside the sticky Fare Card, Copy Reference + direct `/track?ref=` `Track Status` button on confirmation, **Apple iOS Frameless Calendar + 3-Column Scroll-Wheel Date & Time Modal** (`#dtPickerModal`), **Mobile-Optimized `92dvh` Pin-on-Map Modal** (auto-advances `Pickup → Drop-off` after pinning, floating inside-map `Pickup | Drop-off` pill + top-right `My Location · Theme · Reset` utility stack, single-row Quick Jump strip, safe-area footer), and sticky mobile concierge bottom bar
- `public/admin.html` & `public/admin.js` — **Desktop-to-iPhone Right-Handed Executive Admin Portal (`/admin`)**: desktop sidebar, right-handed iOS-style bottom app bar (`More · Calendar · Home · Bookings · + Book`), **Option A Executive Overview Hierarchy** (clickable KPIs → clean 2-button **Next Upcoming Pickup** card with full untruncated route → 14-day Revenue & Service Mix charts → quiet bottom `Dispatch, API & Budget Guardrails` + collapsed logs), **Grab / Uber-Style Chauffeur Trip Brief Modal** (`#tripBriefModal` — Pickup A & Drop-off B addresses right at the top with per-stop 1-tap `Go` GPS + `Copy` buttons, persistent `Apple Maps | Google Maps` toggle, Uber/Grab Passenger strip with `Call` + `Text: On My Way` / `Text: I've Arrived`, high-visibility VIP Note banner, compact Live Route Map, collapsed `Trip Details & Docs` drawer, and sticky status-aware bottom CTA), **Direct Dispatch Modal** (4-row progressive disclosure, **Apple iOS Frameless Calendar + Scroll-Wheel Picker `#adminDtModal`**, 1-tap `Swap` + inline Leaflet Pin-on-Map + OSRM auto-fare + collapsed `More Details` drawer), **Smart Dispatch Validation Modal** (wired to `#adminDtModal` with instant auto-validation), **Promo Codes Instant Search & Filter Bar**, **Executive Fleet Cards** (collapsible inline edit, 1-tap show/hide, safe delete), reusable Lucide `actionBtn` controls, and Dispatch Calendar with one-click Trip Brief shortcut
- `public/track.html` — Self-service **Executive Rider Status Lookup (`/track`)** with `?ref=BS-XXXXXX` auto-prefill (linked directly from Confirmation Email CTA, Booking Confirmation screen, Desktop Navbar `Track Ride`, Mobile Drawer/Bar, Footer, and Kyle's 1-tap `Text: Confirmed` SMS), frameless Obsidian & Gold result card, copyable reference, 3-step check stepper, visual gold→emerald route timeline, Lucide metadata chips, and balanced 2-tier pill actions (`Print / Save PDF Receipt`, `Add to Calendar (.ics)`, `Text`, `Call`, `Share`)
- `public/business-card.html` — Print-ready **Single-Sided 3.5"×2" Business Card** combining the BlackSlate brand header, Kyle's name/contact with Lucide stroke icons, and live Direct Booking QR code (vehicle info removed per client feedback `89eccf2`) (`/business-card`)
- `deliverables/PHASE1_BRAND_DELIVERABLES.md` — 3 Executive Bio options, `.com` domain ideas, and ready-to-send client review message
- `OUT_OF_SCOPE_LOG.md` — Living log of all 21 complimentary value-add upgrades & future paid upsell roadmap
- `public/assets/` — `logo-gold-nsew.png` & `logo.png` (approved Champagne Gold `N·S·E·W` compass emblem used site-wide, in preloader, receipts, and PWA icons), `logo-white-nsew.png` (alternate white proof on `/business-card`), `vip-skyline-hero.jpg` (active full-screen hero), `suburban-hero.jpg`, `suburban-interior.jpg`, `suburban-bna-curbside.jpg`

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
2. **Shadows & Motion Preferences:** Keep sculptural dark elevation shadows (`.bs-elev-card`, `.bs-elev-luxe`, `.bs-elev-pill`), seamless hero opacity fade (never downward `translate3d` parallax that clips sections below), GSAP `matchMedia` scroll reveals/zoom-settle, Journey Route line (`01 → 02 → 03`), compass crest scroll rotation, rolling fare/KPI counters, and `.btn-gold-sheen`. **Do NOT re-add mouse-reactive gold spotlight or SVG/cartoon rolling car strips** (both removed per user preference).
3. **Custom Executive Controls & Tailwind Hygiene:** All `<select>` dropdowns use `BlackSlateUI.enhanceSelects()` (auto-expanding `min-w-full w-max` Obsidian & Gold menus with viewport edge flipping and zero text truncation); avoid walls of boxed buttons inside forms (BNA uses 1 clean zone selector + `Swap` inside Trip Route to flip `BNA → Destination` ↔ `Destination → BNA` with BNA locked on both the form & Pin-on-Map modal, live county-zone auto-matching, automatic Point-to-Point switch for outside-county pins, and backend `validateFlatZoneBnaEndpoint` guard; Hourly uses 1 unified Brushed-Gold Duration Slider + compact `− / +` stepper); Date & Time across **both** Customer (`#dtPickerModal`) and Admin (`#adminDtModal`) uses the **Apple iOS Frameless Calendar + 3-Column Scroll-Wheel Time Drum** (`92dvh` mobile-safe); Pin-on-Map modal auto-advances `Pickup → Drop-off` with inside-map `Pickup | Drop-off` & `My Location · Theme · Reset` controls; Chauffeur Standards accordion is frameless hairline rows; and **strictly use valid Tailwind v3 opacity/spacing steps** (no `/12`, `/18`, `/22`, `/92`, or `py-22`).
4. **Executive Icon Language:** Prefer crisp Lucide-style stroke icons (`1.8`–`2` stroke-width with `title`/`aria-label`) over text-heavy utility buttons.
5. **Concise Copy & Mobile Rhythm:** Keep copy scannable (collapsed Policies & FAQ by default, 4-tile Fleet specs, horizontal mobile Experience swipe strip, 2-col mobile Regional/Services grids, sticky mobile bottom bars & bottom-sheet modals).
6. **Out-of-Scope Tracking:** Always log any new feature beyond Phase 1 (`Ref 0F80FC91`) in `OUT_OF_SCOPE_LOG.md`.

---

## 4. Production Launch & Remaining Phase 1 Checklist

### Completed Live Infrastructure
- **Live In-Trip Extension & Reroute + Grab / Uber Payment Collection Modal (`#completeTripModal`)**: Inside `#tripBriefModal` (`POST /api/admin/bookings/:id/adjust`), Hourly charters prioritize `Extend Charter Time` (`+15m/+30m/+1h/+2h` at `$65/hr`), while Point-to-Point & BNA prioritize `Change Drop-off / Add Stop` with `Extra Wait Time` below. **Per-mile reroute pricing (`$3/mi` default via `pricing.p2p_per_mile`) applies uniformly across Hourly, Point-to-Point, and BNA** whenever a reroute or added stop increases road mileage, with **`Replace` | `Add Stop`** fair delta math, 1-tap **`Pin on Map`** directly on `#tbMapCanvas`, 1-tap on-demand **`From My GPS`** mid-ride calculation, and 1-tap **`Comp $0`** VIP waiver. Auto-checks next-pickup conflicts race-safely, updates Drop-off (B), GPS `Go`, Live Map, availability, itemized Corporate PDF Receipt, `/track` total, and CSV export (`Adjustments` column), and provides 1-tap `$0` `Text Client Updated Fare`. Completing any ride opens `#completeTripModal` with hero amount due, itemized breakdown, payment method tag (`Card Reader`, `Cash`, `Zelle / Venmo`, `Corporate Invoice`), and `Payment Collected · Complete Ride`.
- [x] **Remote D1 Database & Migrations:** `blackslate-db` (`0aa0d184-8033-4013-b1e0-7984e280dfb9`, region `ENAM`) created and all 8 migrations (`0001`–`0008`) applied locally and remotely.
- [x] **Live Cloudflare Worker Deployed:** `https://blackslate-transportation.builtbyjstin.workers.dev` (Admin: `/admin`, Rider Lookup: `/track`, Business Card: `/business-card`, Legal: `/privacy` & `/terms`).
- [x] **GitHub Auto-Deploy & CI Connected:** `Jhtin/blackslate-transportation` (`main` → Production, `dev` → Preview, `.github/workflows/ci.yml` quality gate).
- [x] **Phase 2 + Phase 3 Security, Full-Stack E2E QA (52/52 Live), Cost-Protection Guardrails, SDLC, Apple iOS & Grab/Uber Driver UX Polish Complete:** Independent Driver + Vehicle road-routing validation, D1 session revocation, CSRF `verifySameOrigin()`, IP-spoof-resistant + global login lockout, public lookup/verify/booking/distance rate limiting, 5-min duplicate-booking dedupe, explicit over-capacity pax/luggage rejection, `<= 12h` hourly cap, sole active fleet/driver hide & delete guards, **API/SMS/Email Cost Protection** (GSM-7 `<= 155`-char 1-segment SMS, US-only `+1` NANP filter, essential-only SMS routing + batched round-trips, `40`/24h SMS & `90`/24h Email daily caps surfaced on Overview, free completion settled receipt email, `$0` OSM/OSRM routing), Cloudflare Edge Cache (`caches.default`) with post-mutation invalidation + 6 D1 indexes, `max-age=0, must-revalidate` JS/CSS cache policy, full Nashville Central Time (`America/Chicago`) parity across Customer, Admin, Calendar & Track, strict backend booking status state machine, **True Compass Emblem Preloader**, **Option A Executive Admin Overview**, **Grab / Uber-Style Driver Trip Brief Modal** (addresses-first with per-stop `Go` GPS & Apple/Google Maps switcher), **Executive `/track` Lookup Card + End-to-End `/track?ref=` Deep-Links** (Email, Confirmation, Navbar, Mobile Bar, Footer & SMS), CSV `?status=&from=&to=` filters (up to 10k rows), **Apple iOS Frameless Calendar + 3-Column Scroll-Wheel Date & Time Picker** across both Customer (`#dtPickerModal`) and Admin (`#adminDtModal`), Promo Codes search & filter bar + 1-Use Card Code generator, U.S. legal pages + WCAG 2.1 AA polish, and **43/43 passing automated tests** (`npm.cmd run check`).
- [x] **GSAP Luxury Motion, High-Contrast Semantic Alerts & Decluttered Customer Booking UX Complete:** Deferred `gsap@3.12.7` + `ScrollTrigger` with `gsap.matchMedia()` & `ignoreMobileResize: true` driving scrubbed desktop hero/fleet zoom-settle, desktop journey route line, compass crest scroll rotation, odometer fare counter, and directional step slides; decluttered single BNA Zone dropdown + unified Brushed-Gold Hourly Duration Slider (`2–12 hrs`); connected `A → B` route card with inline Step 1 Nashville autocomplete + auto-pin/OSRM mileage sync + mobile `92dvh` Pin-on-Map modal (auto-advancing `Pickup → Drop-off`, inside-map `My Location · Theme · Reset` stack); 1-tap `− / +` passenger & luggage steppers; high-contrast Rose/Amber conflict & error banners; and 100% valid Tailwind v3 utility hygiene (verified via Tailwind class audit `0` invalid utilities, static DOM audit `0` missing IDs, **43/43 automated tests**, **52/52 live E2E checks**, and `wrangler deploy --dry-run`).
- [x] **Mobile Layout Compaction & Zero-Gap Policy Sync Complete (`9b19d63` + Terms/Privacy Sync):** Single-row phone Passengers & Luggage + Flight # & BNA Pickup Style, 2×2 mobile flat zones & service rate grids, compact Hero/section/footer rhythm; full system-wide policy alignment across `/terms` (live `/api/config` hydration covering 2-hr notice, BNA 75-mi county auto-matching, 480-mi P2P / 12-hr Hourly caps, 7-pax/6-bag capacity, `$65/hr` overtime & uniform `$3/mi` reroute/added-stop policy on all ride types, 24-hr free cancellation, late-cancel/no-show handling, reopening/rescheduling, round-trip legs, promo code cancellation restoration, and Card Reader/Cash/Zelle-Venmo/Corporate Invoice settlement), `/privacy`, `index.html` (`#hourlySection`, `#policies` 01–04 + `/terms` link, `#faq`), `/track` (settled method + cancellation note + `/terms` link), Corporate PDF Receipt (`src/lib/receipt.ts`), and Booking/Completion Emails (`src/lib/dispatch.ts`).

### Remaining Items Before Client Handoff
- [ ] **Production Secrets Verification:** Confirm `ADMIN_PASSWORD`, `SESSION_SECRET`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` are all set in Cloudflare Worker Variables & Secrets (`npx.cmd wrangler secret put ...`).
- [ ] **Client Mockup Review:** Send live preview link & review message to Kyle for bio, domain, luggage count, and design sign-off.
- [ ] **Custom `.com` Domain & Resend DNS:** Purchase Kyle's chosen `.com` (e.g., Hostinger or Cloudflare Registrar), attach Custom Domain in Cloudflare Workers Settings, update `APP_URL` & `RESEND_FROM_EMAIL` in `wrangler.jsonc`, and verify SPF/DKIM in Resend.
- [ ] **Twilio A2P 10DLC Registration:** Submit US 10DLC brand & campaign registration for live SMS delivery using the live `/privacy` page and booking-form SMS consent disclosure.

### ⚠️ PRE-LAUNCH U.S. LEGAL, TWILIO 10DLC & ADA REMINDER (MUST REMIND USER BEFORE LAUNCH!)
> **Agent Rule:** Before taking BlackSlate live on Kyle's custom `.com` domain, **always remind the user** to verify these 4 legal items with Kyle:
1. **Kyle's Final Business Mailing Address:** Add Kyle's official business mailing/PO Box address to `public/privacy.html` (`/privacy`) and `public/terms.html` (`/terms`) (and to any future marketing emails if CAN-SPAM ever applies).
2. **Client Legal Approval:** Have Kyle review and approve the drafted `/privacy` (Privacy Policy + Data Access/Deletion process + Twilio 10DLC non-sharing clause) and `/terms` (Terms of Service, 24h Free Cancellation, 15m/45m Wait Time, Pay In-Person) before launch.
3. **Final Domain & Contact Sync:** Update `BlackSlate615@icloud.com` / domain references in `/privacy` and `/terms` if Kyle switches to a branded domain email (e.g., `concierge@BlackSlateNashville.com`).
4. **Already Implemented in Codebase (Dec 21, 2026):**
   - Public `/privacy` (`public/privacy.html`) with Twilio A2P 10DLC mobile non-sharing clause, GPC respect, zero ad-tracking disclosure, and data deletion contact.
   - Public `/terms` (`public/terms.html`) with upfront pricing, 24h cancellation, wait-time, and transactional SMS terms.
   - Booking-form SMS opt-in + Terms/Privacy disclosure right above `Request Reservation · Pay Later`.
   - Footer links to `/privacy` and `/terms`.
   - WCAG 2.1 AA basics: Skip-to-reservation link, visible Brushed Gold `:focus-visible` keyboard outlines, `Escape`-to-close modals, alt text, labeled form controls, and improved footer contrast (`text-slate-400`).
