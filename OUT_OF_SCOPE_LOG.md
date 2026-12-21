# Out-of-Scope & Value-Add Feature Log — BlackSlate Transportation

> **Living Document Rule:** Any feature, integration, or custom asset built outside the signed **Phase 1 Proposal (`Ref 0F80FC91`, Dec 14, 2026 — \$450 Phase 1 + Essential Hosting \$29/mo)** MUST be logged here with date, commit hash, scope comparison, and billing disposition (Complimentary Value-Add vs. Billable / Pass-Through).

---

## Summary Table

| # | Date | Feature Added | Agreed Phase 1 Baseline | Status / Billing Disposition | Commit(s) |
|---|---|---|---|---|---|
| 1 | 2026-12-15 | **Interactive GPS Pin-on-Map Modal & Auto Driving Mileage** (Leaflet + OSM + OSRM + GPS links in SMS/Email/`.ics`/Admin + D1 `0002_gps_pins.sql`) | Standard smart fare estimator & text address booking form | **Complimentary Value-Add** (\$0/mo OSM stack; Google Maps Places upgrade quoted/billed separately if requested) | `abb183a`, `ef3dbca` |
| 2 | 2026-12-15 | **Twilio SMS Dispatch Engine & Status-Change Rider Alerts** (Driver SMS + Rider SMS + Admin Confirm/Cancel SMS + `dispatch_logs` audit table) | Essential Hosting (\$29/mo) includes Email + `.ics` only; SMS billed separately at cost | **Build Included / Usage Pass-Through** (Twilio usage & US A2P 10DLC registration/campaign fees billed separately at provider cost) | `8e37298` |
| 3 | 2026-12-15 | **Bespoke 4-Angle 2025 Suburban Photography Suite & Transparent Logo Processing** (Studio halo profile, Nashville hotel twilight, executive cabin interior, BNA curbside canopy + alpha-cutout logo PNG) | Onboarding specified *"Use executive stock photos for now"* | **Complimentary Value-Add** | `8e37298`, `1e23cc6`, `12292fe`, `08acfc0` |
| 4 | 2026-12-16 | **In-Dashboard Admin Dispatch Calendar & Day Agenda** (Monthly visual calendar with color-coded status markers + chronological daily schedule with quick Confirm/GPS/`.ics`) | Phase 1 included `.ics` calendar invites + bookings list | **Complimentary Value-Add** (\$0/mo, uses existing D1 bookings) | `9f23283` |
| 5 | 2026-12-16 | **Chauffeur Blackout Dates / Unavailable Blocking** (`0003_blackout_dates.sql` + Admin Calendar blocker + client & server booking conflict enforcement) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | `d600d71` |
| 6 | 2026-12-16 | **Corporate-Ready Printable / PDF Trip Receipt** (`/api/bookings/:ref/receipt` with BlackSlate crest, itemized breakdown & `window.print()`) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | `d600d71` |
| 7 | 2026-12-16 | **One-Tap Chauffeur Quick-Text Buttons (`En Route` & `Arrived`)** (Native pre-filled `sms:` links on Admin booking cards for \$0 Twilio cost) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | `d600d71` |
| 8 | 2026-12-16 | **Self-Service Rider Status Lookup (`/track`)** (`POST /api/bookings/lookup` verified by email or last 4 phone digits + `.ics` & PDF Receipt) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | `d600d71` |
| 9 | 2026-12-16 | **One-Click CSV Accounting Export** (`GET /api/admin/bookings/export.csv` button in Admin Bookings toolbar) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | `d600d71` |
| 10 | 2026-12-16 | **Customer Concierge Suite (Round-Trip Booking, Save Chauffeur `.vcf`, Executive Assistant Mode, Share Itinerary, Executive FAQ)** | Single-leg booking form | **Complimentary Value-Add** (\$0/mo) | `46dc418` |
| 11 | 2026-12-16 | **Daily Operations Polish (Smart BNA Direction Toggle, PWA Home Screen App, `+ New Phone Booking` Modal, `Next Upcoming Pickup` Card)** | Standard web form & admin list | **Complimentary Value-Add** (\$0/mo) | `98fd68a` |
| 12 | 2026-12-16 | **Fleet-Aware Automatic Double-Booking Guard, Concierge Date-Time Modal & Executive Custom Dropdowns** (`src/lib/availability.ts`, `GET /api/availability`, zero-PII busy windows + `HTTP 409` + 24-hr Timeline & Frameless Ledger modal + Obsidian/Gold custom selects + auto multi-vehicle selector) | Manual blackout slots & native browser inputs | **Complimentary Value-Add** (\$0/mo) | `f92db66`, `f43d436`, `8cb0966` |
| 13 | 2026-12-16 | **Mobile-First App Experience & Shared Executive Design System** (`bs-ui.css`, `bs-ui.js`, adaptive sticky mobile concierge bar, bottom-sheet modals, Admin iOS-style 5-tab bar + `More` sheet, horizontal mobile swipe strips) | Standard responsive layout | **Complimentary Value-Add** (\$0/mo) | `4444a3b`, `92c04ea`, `c4b74ec` |
| 14 | 2026-12-19 | **Universal Table Column Sorters, Bookings Card/Table View Switcher & Pagination** (`BlackSlateUI.sortItems`, `sortHeaderHtml`, `paginateItems`, `renderPagination` across Dispatch Logs, Bookings Cards + Sortable Table, Calendar Agenda, Blackouts, Fleet, Flat BNA Zones, Vouchers, and Public Zones) | Static list views | **Complimentary Value-Add** (\$0/mo) | `f2cf0d6` |
| 15 | 2026-12-19 | **Minimalist Executive Customer Flow & Prioritized Section Architecture** (Reordered sections to `Fleet → Rates → Reserve → How It Works → Standards → Regional → About → FAQ`, uncluttered Suburban gallery, hairline dividers, Lucide icon polish on business card) | Standard Phase 1 landing layout | **Complimentary Value-Add** (\$0/mo) | `6c2dd85` |
| 16 | 2026-12-20 | **Smart Travel-Time Scheduling Engine & Independent Driver/Vehicle Dispatch Validation** (`0004_smart_scheduling.sql`, `src/lib/scheduling.ts`, OSRM road travel-time + configurable turnaround buffer + alternative resource suggestions + auto-validating Dispatch modal + Trip Brief Live Route Map) | Basic booking confirmation list | **Complimentary Value-Add** (\$0/mo OSRM stack) | `835ff98`, `999c615` |
| 17 | 2026-12-21 | **1-Tap Business Card Promo Code (1-Use) Generator & Full Voucher Editing** (`PUT /api/admin/vouchers/:id`, pen-friendly `BS-XXXX` codes excluding `0/O/1/I/L`, quick-selectable + custom discounts, 1/5/10 batch mode, recipient tracking notes) | Basic promo code creation | **Complimentary Value-Add** (\$0/mo) | `b8ffdcd`, `0e25f2e`, `8a82145` |
| 18 | 2026-12-21 | **Upgraded Admin Direct Dispatch Modal (4-Row Progressive Disclosure, Autocomplete, 1-Tap Route Swap, Inline Pin-on-Map, OSRM Auto-Fare, GPS Persistence & Pending Fallback)** + **Apple iOS Frameless Calendar & 3-Column Scroll-Wheel Date/Time Picker (Customer & Admin)** + **Promo Codes Search & Filter Bar** + **API/SMS/Email Budget & Toll-Fraud Guardrails (GSM-7 1-Segment SMS, US-Only Filter, 40/day SMS & 90/day Email Caps, Free Completion Receipt Email)** + **Full-Stack E2E QA (39/39 tests)** (`0007_perf_indexes.sql`, `.github/workflows/ci.yml`) | Basic manual phone-booking form, native browser inputs & unthrottled SMS/Email dispatch | **Complimentary Value-Add** (\$0/mo) | `1a83fe9`, `e1f6453`, `c86f494`, `4bdb6ed`, `ce2f00d`, `a14abb4`, `f5da778`, `8446d52`, `9acbb61`, `441b9f8` |
| 19 | 2026-12-21 | **Grab / Uber-Style Chauffeur Trip Brief Modal (Addresses-First A→B Route Card, Per-Stop 1-Tap `Go` GPS + `Copy`, Persistent Apple/Google Maps Switcher, Passenger Contact Bar & Sticky Status CTA)** + **Executive `/track` Lookup Redesign & End-to-End `/track?ref=` Deep-Links (Email, Confirmation, Navbar & SMS)** + **True Compass Emblem Preloader & Option A Overview Hierarchy** | Basic booking detail popup & footer-only lookup page | **Complimentary Value-Add** (\$0/mo) | `3382f8e`, `43071cc`, `56117d0`, `7877d76` |
| 20 | 2026-12-21 | **Live In-Trip Extension, Overtime & Drop-off Reroute Engine + Grab/Uber Payment Collection & Complete Trip Modal** (`0008_trip_adjustments.sql`, `POST /api/admin/bookings/:id/adjust`, price-labeled `+15m/+30m/+1h/+2h`, `Replace` vs `Add Stop`, 1-tap `Pin on Map`, on-demand `From My GPS` mid-ride math, uniform `$3/mi` extra-mileage pricing across Hourly/P2P/BNA, VIP `Comp $0`, automatic next-booking conflict check, itemized Corporate PDF Receipts, CSV `Adjustments` column, `#completeTripModal` payment method selector & `$0` 1-tap `Text Client Updated Fare`) | Static pre-booked fare & route only | **Complimentary Value-Add** (\$0/mo) | `b6fb841`, `02702ea`, `7a4260d`, `c6a96ea`, `a24783d` |
| 21 | 2026-12-21 | **GSAP 3.12 Luxury Motion Engine, High-Contrast Semantic Alerts & Decluttered Customer Booking UX** (Deferred GSAP + ScrollTrigger with `gsap.matchMedia()` mobile optimization, scrubbed desktop hero/fleet zoom-settle & journey route line, odometer fare counter, unified Brushed-Gold Hourly Duration Slider + `−/+` stepper, connected `A → B` route card with inline Step 1 autocomplete + mobile `92dvh` Pin-on-Map modal auto-advancing `Pickup → Drop-off` with inside-map `Pickup/Drop-off` & `My Location · Theme · Reset` controls, tactile `−/+` party steppers, and Crimson Rose / Amber warning banners) | Basic CSS transitions & manual text-only booking inputs | **Complimentary Value-Add** (\$0/mo) | `a23c2f7`, `85b7160`, `8912ee1`, `56ed766`, `a42c0b9`, `63c6d2c`, `0f2cfc6`, `d1fdf85`, `509535e`, `cb354aa`, `1947800`, `f889830`, `cf53a8e` |
| 22 | 2026-12-21 | **Native iOS App-Style Mobile Booking Shell, BNA Pin-Lock & Live County/P2P Auto-Pricing, and Live-Synced Legal/Policy System** (Phone `< 768px` straight-to-booking app with 5-tab iOS bottom bar `Book · Rates · Info · Track · Call`, compact skyline banner & live top-bar `Est.` pill; BNA endpoint pin lock + Trip Route `Swap` + live Nominatim/Photon county-zone auto-matching & automatic Point-to-Point handoff + backend `validateFlatZoneBnaEndpoint` guard; `/api/config`-hydrated `/terms` & `/privacy` with full overtime/reroute/settlement/cancellation coverage synced to UI, `/track`, PDF receipts & emails) | Responsive landing page & static legal pages | **Complimentary Value-Add** (\$0/mo) | `9b19d63`, `cd79352`, `5b2899e`, `0f97fbd` |

---

## Detailed Notes

### 1. Interactive GPS Pin-on-Map & Driving Mileage (`2026-12-15`)
- **What was built:**
  - Optional `Pin on Map` modal on Pickup & Drop-off fields in Step 1 (`public/index.html`, `public/app.js`).
  - Keyless Leaflet + OpenStreetMap tiles, draggable Pickup/Drop-off pins, `Use My GPS` browser geolocation, and Nashville landmark quick-jumps (`BNA Airport`, `Downtown`, `Gaylord`, `Franklin`).
  - Automatic reverse-geocoding (Nominatim) to populate street addresses and free OSRM driving-route calculation (with polyline + Haversine fallback) to auto-fill Point-to-Point miles and update the live fare.
  - Additive D1 migration (`migrations/0002_gps_pins.sql`) storing `pickup_lat`, `pickup_lng`, `dropoff_lat`, `dropoff_lng`.
  - One-tap `https://maps.google.com/?q=lat,lng` GPS links injected into Kyle's **SMS alert**, **Email dispatch**, **`.ics` calendar invite**, and **Admin Portal** booking cards.
- **Why it is out of scope:** Interactive mapping, GPS coordinate capture, route polylines, and reverse geocoding were not included in the \$450 Phase 1 package.
- **Upgrade Path for Client:** If Kyle wants instant business/hotel name autocomplete and an enterprise SLA later, upgrading to **Google Maps Places Autocomplete + Distance Matrix** is a separate add-on + pass-through Google API usage.

### 2. Twilio SMS Dispatch & Rider Status Alerts (`2026-12-15`)
- **What was built:** Full Twilio REST integration (`src/lib/dispatch.ts`) sending driver dispatch SMS to `+16154406254`, customer confirmation SMS, and optional Confirm/Cancel status SMS from `/admin`, with full audit logging in `dispatch_logs`.
- **Scope / Plan Clarification:** Kyle signed for **Essential Hosting (\$29/mo)** (which covers Email + `.ics` dispatch and excludes bundled SMS segments). Per Section 2 & Section 4 of the proposal, all third-party Twilio SMS usage, carrier surcharges, and US A2P 10DLC brand/campaign registration fees are billed separately at provider cost.

### 3. Bespoke 2025 Suburban Photography Suite & Logo Cutout (`2026-12-15`)
- **What was built:** 4 custom-generated, consistent 2025 Black Chevrolet Suburban scenes (`suburban-studio-profile.jpg`, `suburban-hero.jpg`, `suburban-interior.jpg`, `suburban-bna-curbside.jpg`) plus transparent background removal and auto-cropping of Kyle's compass monogram (`logo.png`).
- **Why it is out of scope:** Client onboarding requested standard stock photography for launch. Included as a complimentary polish for Phase 1 presentation.

### 4. In-Dashboard Admin Dispatch Calendar & Day Agenda (`2026-12-16`)
- **What was built:** Interactive monthly Dispatch Calendar tab inside `/admin` (`public/admin.html`, `public/admin.js`) with color-coded status markers (Pending/Confirmed/Completed), month navigation (`Prev`/`Today`/`Next`), and a chronological selected-day agenda panel featuring quick `Confirm`, `.ics` download, and clickable GPS pin links.
- **Why it is out of scope:** Phase 1 included `.ics` calendar email attachments and a bookings list rather than an interactive in-app scheduling calendar. Built at \$0/mo ongoing cost as a complimentary Phase 1 value-add.

### 5–9. Solo-Chauffeur Concierge & Accounting Suite (`2026-12-16`)
- **What was built:**
  - **#5 Blackout Dates / Unavailable Blocking:** `migrations/0003_blackout_dates.sql`, `/api/admin/blackouts` CRUD, Calendar tab blocker form, and client + server `HTTP 409` conflict guardrails on `POST /api/bookings`.
  - **#6 Corporate Printable / PDF Receipt:** `src/lib/receipt.ts` + `GET /api/bookings/:ref/receipt` (accessible to Admin and verified riders) with BlackSlate crest and print stylesheet.
  - **#7 One-Tap Chauffeur Quick-Text Buttons:** `Text: En Route` and `Text: Arrived` native `sms:` links on Admin booking cards (\$0 Twilio cost).
  - **#8 Self-Service Rider Status Page (`/track`):** `public/track.html` + `POST /api/bookings/lookup` (verified via email or last 4 digits of phone) with live status, `.ics`, and PDF receipt links.
  - **#9 One-Click CSV Accounting Export:** `GET /api/admin/bookings/export.csv` + `↓ Export CSV` button in Admin Bookings.
- **Why it is out of scope:** All 5 features are workflow, corporate-traveler, and solo-driver upgrades beyond the \$450 Phase 1 package, delivered at \$0/mo ongoing cost as complimentary value-adds.

### 10. Customer Concierge Suite (`2026-12-16`)
- **What was built:**
  - **One-Tap Round-Trip Booking:** Optional `+ Add Return Trip` checkbox in Step 1 (`public/index.html`, `public/app.js`, `src/index.ts`) that calculates combined outbound + return pricing, auto-swaps Pickup ↔ Drop-off & GPS pins, validates return date against blackouts, and dispatches both linked legs with separate `.ics` invites.
  - **Save Chauffeur Contact (`.vcf`):** `GET /api/contact.vcf` returning a live iPhone/Android vCard (`BlackSlate-Transportation.vcf`) linked in the footer, confirmation screen, and `/track`.
  - **Executive Assistant / Book for Another Passenger Mode:** Optional checkbox in Step 2 capturing VIP Passenger Name & Mobile while routing `.ics` and Corporate PDF Receipt to the assistant's email.
  - **One-Tap Share Itinerary:** Native mobile Share Sheet / clipboard copy button on Booking Confirmation and `/track`.
  - **Concise 4-Question Executive FAQ:** High-conversion BNA/payment/policy FAQ band above the footer.
- **Why it is out of scope:** Customer conversion & repeat-client concierge enhancements beyond the \$450 Phase 1 package, delivered at \$0/mo ongoing cost as complimentary value-adds.

### 11. Daily Operations & Mobile Polish (`2026-12-16`)
- **What was built:**
  - **Smart BNA Direction Toggle:** `Arriving at BNA` vs. `Heading to BNA` toggle inside Step 1 (`public/index.html`, `public/app.js`) that auto-fills `Nashville International Airport (BNA)` into Pickup/Drop-off and shows `Curbside / Meet & Greet` only for arrivals.
  - **PWA Home Screen App Support:** `public/manifest.json` + `apple-touch-icon` across `/`, `/admin`, and `/track` so Kyle and repeat riders can add BlackSlate to their iPhone/Android home screen.
  - **Quick `+ New Phone Booking` Modal:** `POST /api/admin/bookings` + modal in `/admin` allowing Kyle to log phone/text bookings (bypassing the 2-hr public guardrail) directly onto his Dispatch Calendar, Charts, and CSV Export with optional rider `.ics`/SMS confirmation.
  - **Next Upcoming Pickup Card:** Highlighted chauffeur quick-action card at the top of Admin Overview (`Call`, `Open GPS`, `Text: En Route`, `Text: Arrived`, `Complete`).
- **Why it is out of scope:** Mobile chauffeur workflow & booking speed enhancements beyond the \$450 Phase 1 package, delivered at \$0/mo ongoing cost as complimentary value-adds.

### 12. Fleet-Aware Automatic Double-Booking Guard & Live Customer Availability Indicator (`2026-12-16`)
- **What was built:**
  - **Fleet-Aware Availability Engine (`src/lib/availability.ts`):** Computes occupied time windows for all `confirmed` bookings (using booked hourly duration, 90-min BNA window, or mileage-based P2P duration) plus a 30-minute chauffeur turnaround buffer, evaluated via sweep-line against the active fleet count (`fleet.length`, scaling automatically as Kyle adds vehicles).
  - **Backend `HTTP 409` Guard (`POST /api/bookings`) & Anonymous Feed (`GET /api/availability`, `/api/config`):** Exposes zero-PII busy windows (`start_datetime`, `end_datetime`, `kind`) and blocks both outbound and round-trip return conflicts before writing to D1.
  - **Live Customer Availability Bar (`public/index.html`, `public/app.js`):** Displays real-time green/rose availability status under Pickup Date & Time, lists anonymous booked windows for the chosen date (`Booked on Dec 16: ...`), checks Round-Trip return slots, and blocks Step 1 progression on conflict.
- **Why it is out of scope:** Automated fleet-capacity scheduling and live customer availability UX were not part of the \$450 Phase 1 package; delivered at \$0/mo ongoing cost as a complimentary value-add.

### 13. Mobile-First App Experience — Customer & Admin (`2026-12-16`)
- **What was built:**
  - **Customer Sticky Mobile Concierge Bar (`public/index.html`, `public/app.js`):** Phone-only (`< 768px`) frosted Obsidian bottom bar with one-tap `Call`, `Track`, and `Reserve Chauffeur` while browsing, automatically switching to a live `Est. Fare · No Deposit` + `Breakdown` bar while inside `#reserve`.
  - **Native-Style Mobile Bottom Sheets:** `#dtPickerModal`, `#mapModal`, and `#manualBookingModal` dock smoothly to the bottom edge (`rounded-t-3xl` + drag handle + safe-area padding) on mobile viewports.
  - **Admin iOS-Style Fixed Bottom Tab Bar (`public/admin.html`, `public/admin.js`):** 5-tab one-thumb navigation (`Home`, `Bookings` with live pending badge, elevated gold `+ Book` button, `Calendar`, and `More` bottom sheet for `Fleet`, `Rates & BNA`, `Vouchers`, `Settings`, and `View Live Site`).
- **Why it is out of scope:** Native-app-style mobile bottom navigation, adaptive fare bar, and bottom-sheet modal ergonomics go beyond standard Phase 1 responsive web design; delivered at \$0/mo ongoing cost as a complimentary value-add.

---

## Future Updates & Upsell Roadmap (Not Yet Built)

Features discussed and saved for future Phase 2/3 updates or paid client upgrades:

### Future UX & Retention Enhancements (\$0/mo API cost — quote as Phase 2 or custom work at \$50/hr)
- [ ] **Self-Service Cancel / Reschedule on `/track`:** Enforce the 24-hour free cancellation rule online (auto-cancel + dispatch alert if `>24h`, prompt to call `(615) 440-6254` if `<24h`).
- [ ] **VIP Repeat-Client Directory in `/admin`:** Aggregate past D1 bookings by email/phone to display top repeat clients, total spend, trip history, and saved rider preferences.
- [ ] **Automated Pre-Ride Reminder Cron (24h / 2h before pickup):** Cloudflare Workers Cron Trigger sending automatic reminder SMS/email to rider and chauffeur.
- [ ] **Post-Ride Review & Referral Link:** Automated thank-you email/SMS with Google Review link after Kyle marks a ride `Completed`.

### Paid Proposal Add-Ons (From Signed Proposal Section 3)
- [ ] **Google Maps Places Autocomplete + Live Traffic Distance Matrix:** Upgrade from free OSM/OSRM to Google Maps API (pass-through API usage).
- [ ] **Stripe Deposit / Card-on-File Checkout:** \$150 one-time setup + Stripe processing fees.
- [ ] **Automated BNA Flight Monitoring:** From \$19/month (subject to BNA reliability & commercial terms validation).
- [ ] **24/7 AI Concierge & Booking Bot:** Basic (\$79 + \$19/mo), Standard (\$129 + \$29/mo), or Advanced Web+SMS (\$249 + \$49/mo).
- [ ] **Multi-Driver Dispatch Access:** From \$295 (additional driver logins, assignment, role permissions).
- [ ] **Custom Campaign Landing Pages:** \$125 flat per page (e.g., CMA Fest, Bridgestone Arena, Corporate Accounts).

---

## Template for Future Entries
```markdown
### [N]. [Feature Name] (`YYYY-MM-DD`)
- **What was built:** ...
- **Why it is out of scope:** ...
- **Billing / Upgrade Status:** Complimentary Value-Add | Quoted Fixed Fee ($___) | Hourly ($50/hr, pre-approved)
- **Commit(s):** `...`
```
