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
| 5 | 2026-12-16 | **Chauffeur Blackout Dates / Unavailable Blocking** (`0003_blackout_dates.sql` + Admin Calendar blocker + client & server booking conflict enforcement) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | Pending commit |
| 6 | 2026-12-16 | **Corporate-Ready Printable / PDF Trip Receipt** (`/api/bookings/:ref/receipt` with BlackSlate crest, itemized breakdown & `window.print()`) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | Pending commit |
| 7 | 2026-12-16 | **One-Tap Chauffeur Quick-Text Buttons (`En Route` & `Arrived`)** (Native pre-filled `sms:` links on Admin booking cards for \$0 Twilio cost) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | Pending commit |
| 8 | 2026-12-16 | **Self-Service Rider Status Lookup (`/track`)** (`POST /api/bookings/lookup` verified by email or last 4 phone digits + `.ics` & PDF Receipt) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | Pending commit |
| 9 | 2026-12-16 | **One-Click CSV Accounting Export** (`GET /api/admin/bookings/export.csv` button in Admin Bookings toolbar) | Not in Phase 1 scope | **Complimentary Value-Add** (\$0/mo) | `d600d71` |
| 10 | 2026-12-16 | **Customer Concierge Suite (Round-Trip Booking, Save Chauffeur `.vcf`, Executive Assistant Mode, Share Itinerary, Executive FAQ)** | Single-leg booking form | **Complimentary Value-Add** (\$0/mo) | Pending commit |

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

---

## Template for Future Entries
```markdown
### [N]. [Feature Name] (`YYYY-MM-DD`)
- **What was built:** ...
- **Why it is out of scope:** ...
- **Billing / Upgrade Status:** Complimentary Value-Add | Quoted Fixed Fee ($___) | Hourly ($50/hr, pre-approved)
- **Commit(s):** `...`
```
