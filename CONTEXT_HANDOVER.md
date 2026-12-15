# BlackSlate Transportation — Context & Turnover Notes

**Last Updated:** December 15, 2026  
**Repository:** https://github.com/Jhtin/blackslate-transportation (`main`)  
**Local Directory:** `C:\Users\Jtin\.gemini\antigravity\scratch\blackslate-transportation`  
**Prepared by:** Built by Jstin.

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
  - **Dispatch SMS Phone:** `+16154406254` (**SMS Activated**; note that under Essential Hosting, Twilio SMS usage & A2P 10DLC registration fees are billed separately at provider cost)

---

## 2. Current Implementation & Architecture

### Tech Stack
- **Runtime:** Cloudflare Workers (TypeScript, `compatibility_date: "2026-12-15"`, Workers Logs + Traces enabled)
- **Database:** Cloudflare D1 (`DB` binding, database name `blackslate-db`, migrations in `migrations/0001_init.sql`)
- **Static Assets:** Cloudflare Workers Assets (`./public` bound to `ASSETS`)
- **Email & Calendar Dispatch:** Resend REST API (`POST https://api.resend.com/emails`) with auto-generated RFC 5545 `.ics` attachment + downloadable `/api/bookings/:ref/ics`
- **SMS Dispatch:** Twilio REST API (`POST https://api.twilio.com/2010-04-01/Accounts/{SID}/Messages.json`) for driver dispatch alerts, rider confirmations, and optional Admin status-change alerts
- **Analytics:** Chart.js 4 in `/admin` (14-day revenue bar chart + service-mix doughnut chart)

### Project File Map
- `wrangler.jsonc` — Worker config, D1 binding, static assets, observability logs & traces
- `migrations/0001_init.sql` — Full D1 schema + pre-seeded settings, rates, 4 BNA flat zones, 2025 Suburban, and sample voucher `BLACKSLATE10`
- `src/index.ts` — Public API (`/api/config`, `/api/estimate`, `/api/distance`, `/api/bookings`, `/api/bookings/:ref/ics`), Admin Auth (`/api/admin/login`, `/logout`, `/me`), and Protected Admin CRUD (`/api/admin/overview`, `/bookings`, `/fleet`, `/pricing`, `/zones`, `/vouchers`, `/settings`, `/dispatch-logs`)
- `src/types.ts` — Typed DB/API interfaces (`export type AppEnv = Env;` backed by `worker-configuration.d.ts`)
- `src/lib/auth.ts` — Timing-safe SHA-256 password verification + HMAC-SHA256 signed HttpOnly session cookie
- `src/lib/pricing.ts` — Server-side fare engine, 2-hour advance-notice guardrail, promo validation, `crypto.getRandomValues()` booking ref generator
- `src/lib/ics.ts` — RFC 5545 `.ics` calendar invite builder with 30-min VALARM reminder
- `src/lib/dispatch.ts` — Resend & Twilio adapters with automatic dry-run fallback and `dispatch_logs` audit persistence
- `public/index.html` & `public/app.js` — Responsive public website (full-screen studio Suburban hero, floating quick-booking bar, mobile nav drawer, 3-step How It Works, interactive Policy Accordion + Post-Booking Dispatch Card, interactive Exterior/Interior Fleet Gallery, clickable BNA Flat-Rate Pills, calm 2-step guided booking wizard, 12-city 6-hour radius grid, Executive Bio, footer)
- `public/admin.html` & `public/admin.js` — Self-service Admin Portal (`/admin`)
- `public/assets/`:
  - `logo.png` — Official BlackSlate compass monogram (transparent PNG, `910×908`, no background)
  - `suburban-studio-profile.jpg` — Full-screen Hero studio halo side profile
  - `suburban-hero.jpg` — Fleet Gallery exterior (downtown Nashville twilight)
  - `suburban-interior.jpg` — Fleet Gallery executive leather cabin interior
  - `suburban-bna-curbside.jpg` — BNA Airport Rates showcase (twilight arrivals canopy)

---

## 3. Website Rules & Guardrails (Must Maintain)

### Business & Pricing Rules
1. **Point-to-Point:** `$25.00` base + `$3.00/mile` (`$50.00` minimum fare).
2. **Hourly Charter:** `$65.00/hour` (2-hour minimum).
3. **Flat BNA Airport Zones (Both Ways):**
   - Gaylord Opryland ↔ BNA: `$40`
   - Davidson County ↔ BNA: `$60`
   - Sumner County ↔ BNA: `$85`
   - Williamson County ↔ BNA: `$85`
4. **2-Hour Advance Notice Guardrail:** Enforced on both client (`public/app.js`) and server (`src/lib/pricing.ts`). Direct urgent riders to `(615) 440-6254`.
5. **Phase 1 Payment Policy:** Request & Pay Later / In-Person only — **no deposit or Stripe checkout** in Phase 1 (Stripe is an optional $150 Phase 2 add-on).
6. **Cancellation & Wait Time:** Free cancellation up to 24 hours prior; 15 minutes complimentary wait time (45 minutes for BNA airport pickups).
7. **Airport Pickup Style:** Always offer both **Curbside** and **Meet & Greet** (client choice).

### Security & Engineering Rules
1. **Never leak private dispatch contacts:** `GET /api/config` must continue using `sanitizePublicSettings()` so `dispatch_email` (`06auxin-filters@icloud.com`) and `dispatch_phone` stay private.
2. **Never commit secrets:** Keep `.dev.vars`, `.wrangler/`, and `node_modules/` in `.gitignore`. Use `wrangler secret put` in production.
3. **Keep Cloudflare Worker bindings & types synced:** After editing `wrangler.jsonc`, always run `npx.cmd wrangler types` and `npm.cmd run typecheck`. Never hand-write a duplicate `Env` interface.
4. **Keep observability enabled:** Maintain `observability.enabled: true` and `observability.traces.enabled: true` in `wrangler.jsonc`.
5. **Cryptographic randomness & timing-safe auth:** Always use Web Crypto (`crypto.getRandomValues` / `crypto.subtle`) — never `Math.random()` or plain `===` string comparison on secrets.
6. **Windows PowerShell CLI rule:** On this host, PowerShell execution policy blocks `npm.ps1`/`npx.ps1`; always invoke `npm.cmd` and `npx.cmd`.

### Brand & UX Rules
1. **Palette:** Obsidian (`#0B0F17`), Deep Navy (`#101827`), Crisp White (`#FFFFFF`), Ice Slate (`#F4F6FA`), and Champagne Gold (`#C8A96A` / `#A68646`).
2. **Logo Treatment:** Always render `logo.png` cleanly with **no white box or circle background** (use subtle light drop-shadow on dark obsidian surfaces).
3. **No Image Redundancy:** Keep each section's 2025 Suburban visual distinct (Hero studio profile vs. Fleet Exterior/Interior switcher vs. BNA Curbside canopy).
4. **No Copy Redundancy or Form Overload:** Keep the booking form as a calm **2-step guided wizard** with a single **3-way tab switch** (`BNA Airport` · `Point-to-Point` · `Hourly`) — do not stack separate service + pricing + preset button grids.
5. **Responsive Standard:** Maintain zero horizontal overflow (`scrollWidth <= innerWidth`) across Mobile (`375px`), Tablet (`768px`), and Desktop (`1440px+`), with `>= 44px` touch targets and working mobile navigation drawer (`#mobileMenuBtn`).
6. **Out-of-Scope Tracking Rule:** Whenever a feature or custom asset is added beyond the signed Phase 1 proposal (`Ref 0F80FC91`), **always log it in `OUT_OF_SCOPE_LOG.md`** (with date, commit, scope delta, and billing/upgrade status) before pushing.
7. **Executive Icon Language Rule:** Prefer crisp Lucide-style stroke icons (`1.8`–`2` stroke-width with `title`/`aria-label`) over text-heavy utility buttons (e.g., Dark/Light map toggle, GPS locate, Clear/Reset, Close, Refresh) to preserve a minimal, executive UI.

---

## 4. Recommended Agent Skills & Rules for Future Sessions

When continuing work on this repository in Antigravity, load and follow these skills/rules as needed:

| Skill / Rule | When to Use |
|---|---|
| `cloudflare/rules/workers.md` *(Rule)* | Always active when editing Worker code or `wrangler.jsonc` (compatibility dates, observability logs+traces, `wrangler types`). |
| `workers-best-practices` | Reviewing or extending `src/` Workers code, bindings, security, and error handling. |
| `wrangler` | Running local dev, creating/migrating D1 databases, managing secrets, and deploying to Cloudflare. |
| `workers-development` | Inspecting local D1 data, traces, and logs via Wrangler Local Explorer. |
| `cloudflare-app-bootstrap` | Connecting remote D1, setting production secrets, and verifying live production requests. |
| `web-perf` | Auditing Core Web Vitals, image sizing, and Lighthouse scores before final launch. |
| `a11y-debugging` / `chrome-devtools` | Running accessibility checks, focus/keyboard audits, and responsive verification. |

---

## 5. Production Launch & Remaining Phase 1 Checklist

### Deployment Steps
1. Create remote D1 database and update `database_id` in `wrangler.jsonc`:
   ```powershell
   npx.cmd wrangler d1 create blackslate-db
   ```
2. Apply remote schema migration:
   ```powershell
   npm.cmd run db:migrate:remote
   ```
3. Set production secrets:
   ```powershell
   npx.cmd wrangler secret put ADMIN_PASSWORD
   npx.cmd wrangler secret put SESSION_SECRET
   npx.cmd wrangler secret put RESEND_API_KEY
   npx.cmd wrangler secret put TWILIO_ACCOUNT_SID
   npx.cmd wrangler secret put TWILIO_AUTH_TOKEN
   npx.cmd wrangler secret put TWILIO_FROM_NUMBER
   # Optional:
   npx.cmd wrangler secret put TWILIO_MESSAGING_SERVICE_SID
   npx.cmd wrangler secret put GOOGLE_MAPS_API_KEY
   ```
4. Update `APP_URL` and `RESEND_FROM_EMAIL` in `wrangler.jsonc` once Kyle's `.com` domain is registered and verified in Resend.
5. Deploy:
   ```powershell
   npm.cmd run deploy
   ```

### Pending Client & Phase 1 Deliverables
- [ ] **Domain Selection & Registration:** Propose `.com` domain options to Kyle and register selected domain ($20/yr).
- [ ] **Twilio A2P 10DLC Registration:** Submit US 10DLC brand & campaign registration for production SMS (allow ~1–2 weeks carrier approval).
- [ ] **Executive Bio Approval:** Review/approve the draft bio currently seeded in `site_settings.executive_bio` (editable anytime in `/admin`).
- [ ] **Business Card Refresh:** Deliver refreshed print-ready business card layout with website URL, direct booking QR code, official compass logo, and updated contact details.
- [ ] **Fleet Luggage Confirmation:** Confirm max luggage count for the 2025 Suburban with Kyle (currently seeded as `6`, editable in `/admin`).
