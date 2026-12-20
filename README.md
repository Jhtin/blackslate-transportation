# BlackSlate Transportation

Executive private chauffeur booking platform, smart travel-time dispatch engine, and mobile-first Admin Portal for Nashville, TN.

Built on **Cloudflare Workers + D1 (SQLite)** with **OSRM + Nominatim** road routing, **Cloudflare Edge Caching**, and pluggable **Resend** (email + `.ics`) and **Twilio** (SMS) dispatch adapters.

---

## Architecture & Repository Layout

```text
├── src/
│   ├── index.ts              # Cloudflare Worker HTTP router, security headers & edge cache
│   ├── types.ts              # Shared TypeScript domain & Worker binding types
│   └── lib/
│       ├── auth.ts           # HMAC-SHA256 sessions, D1 revocation, CSRF & rate limiting
│       ├── availability.ts   # Effective capacity, slot windows & turnaround buffers
│       ├── dispatch.ts       # Escaped HTML email + SMS notification adapters
│       ├── export.ts         # Formula-safe CSV export serializer
│       ├── ics.ts            # RFC 5545 calendar invite generator
│       ├── pricing.ts        # Authoritative server-side fare & surcharge calculator
│       ├── receipt.ts        # Branded printable HTML receipt renderer
│       ├── routing.ts        # OSRM/Nominatim road distance, duration & radius checks
│       └── scheduling.ts     # Travel-time feasibility & conflict resolution engine
├── migrations/               # Ordered D1 SQL migrations (0001_init.sql .. 0008_trip_adjustments.sql)
├── public/
│   ├── index.html            # Public booking site & interactive fare estimator
│   ├── admin.html            # Executive Admin & Dispatch Command Center
│   ├── track.html            # Rider reservation lookup, receipt & .ics download
│   ├── business-card.html    # Print-ready 3.5" × 2" single-sided business card proofs
│   ├── privacy.html          # Privacy Policy (/privacy)
│   ├── terms.html            # Terms of Service & Cancellation Policy (/terms)
│   ├── app.js / admin.js     # Client controllers (vanilla ES2022, zero build step)
│   ├── bs-ui.css / bs-ui.js  # Shared design system, icons, dropdowns & table controls
│   └── _headers              # Static asset CSP, HSTS & immutable CDN cache rules
├── tests/
│   ├── scheduling.test.ts    # Smart travel-time & dispatch acceptance tests
│   ├── audit.test.ts         # Phase 2 business-logic & integrity regression tests
│   └── security.test.ts      # Phase 3 OWASP & penetration regression tests
└── .github/workflows/ci.yml  # Automated CI quality gate (typecheck, JS syntax, tests, dry-run)
```

---

## Quick Start (Local Development)

1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Create local secrets file** (git-ignored)
   ```bash
   cp .dev.vars.example .dev.vars
   # Edit .dev.vars and set ADMIN_PASSWORD and SESSION_SECRET
   ```
3. **Apply D1 migrations locally**
   ```bash
   npm run db:migrate:local
   ```
4. **Run the full quality gate**
   ```bash
   npm run check
   ```
5. **Start the local Worker + D1 dev server**
   ```bash
   npm run dev
   ```

| Route | Purpose |
|---|---|
| `/` | Customer website, instant fare estimator & reservation engine |
| `/admin` | Authenticated Admin & Chauffeur Dispatch Portal |
| `/track` | Rider reservation status lookup, corporate receipt & `.ics` invite |
| `/business-card` | Single-sided print-ready business card proofs |
| `/privacy` · `/terms` | Privacy Policy & Terms of Service |

---

## SDLC & Release Workflow

1. **Branching Strategy**
   - `main` — Production branch (auto-deployed via Cloudflare Workers Builds).
   - `dev` — Staging / preview branch (generates isolated Cloudflare preview URLs).
   - All changes should be developed on `dev` (or feature branches targeting `dev`) and verified before promoting to `main`.
2. **Mandatory Pre-Merge Quality Gate**
   Every push and pull request to `main` or `dev` runs `.github/workflows/ci.yml`:
   - `npm run typecheck` (`tsc --strict --noEmit`)
   - `npm run check:js` (`node --check` on all frontend JS modules)
   - `npm test` (43 automated unit, scheduling, audit, and security tests)
   - `npm run build:dry-run` (`wrangler deploy --dry-run`)
3. **Database Migration Discipline**
   - Migrations in `migrations/` are append-only and numbered sequentially (`0009_...sql`).
   - Always test locally with `npm run db:migrate:local` first.
   - **Critical:** Apply new migrations to remote D1 (`npm run db:migrate:remote`) **before** merging/deploying Worker code that depends on the new schema.
4. **Secrets Management**
   - Never commit `.dev.vars`, `.env`, API keys, or admin passwords to Git.
   - Manage production secrets exclusively via `wrangler secret put <NAME>`:
     `ADMIN_PASSWORD`, `SESSION_SECRET`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` (and optional `TWILIO_MESSAGING_SERVICE_SID`, `GOOGLE_MAPS_API_KEY`).

---

## Security & Reliability Controls

- **Authentication & Sessions:** Fail-closed HMAC-SHA256 signed cookies (`HttpOnly`, `Secure`, `SameSite=Lax`), constant-time password verification, server-side logout revocation (`revoked_sessions`), and persistent D1 IP + global login rate limiting (`CF-Connecting-IP`).
- **CSRF & Headers:** Origin/Referer + `Sec-Fetch-Site` enforcement (`verifySameOrigin`) on all state-changing admin routes; strict CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`.
- **Customer Privacy:** Uniform `401` responses with D1 rate limiting on `/api/bookings/:ref/ics` and `/receipt` (customer email/phone verification required; authenticated admin bypass).
- **Data Integrity:** Authoritative server-side pricing, atomic voucher redemptions and exactly-once cancellation restorations, strict 64 KiB payload caps, HTML escaping on dispatch emails/receipts, and CSV formula-injection neutralization.
- **Performance:** Cloudflare Edge Cache (`caches.default`) on `/api/config` and `/api/availability` with instant invalidation on admin mutations, backed by composite D1 indexes (`0007_perf_indexes.sql`).
