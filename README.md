# BlackSlate Transportation — Phase 1 Website & Admin Portal

Built on **Cloudflare Workers + D1** with **Resend** (Email + `.ics` calendar invites) and **Twilio** (SMS dispatch & rider notifications).

## Local Development & Verification

```powershell
npm.cmd install
npm.cmd run db:migrate:local
npm.cmd run typecheck
npm.cmd test
npm.cmd run dev
```

- Public Website: `http://127.0.0.1:8787/`
- Admin Portal: `http://127.0.0.1:8787/admin` (local dev password in `.dev.vars`: `blackslate-admin-2026`)
- Rider Lookup: `http://127.0.0.1:8787/track`
- Business Card Designs: `http://127.0.0.1:8787/business-card`

## Production Deployment (Cloudflare Workers + D1)

1. **Create the remote D1 database** and paste its `database_id` into `wrangler.jsonc`:
   ```powershell
   npx.cmd wrangler d1 create blackslate-db
   ```
2. **Apply migrations to remote D1**:
   ```powershell
   npm.cmd run db:migrate:remote
   ```
3. **Configure production secrets**:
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
4. **Deploy**:
   ```powershell
   npm.cmd run deploy
   ```

## Pre-Seeded Client Configuration
- **Public Contact:** `(615) 440-6254` · `BlackSlate615@icloud.com`
- **Calendar / Dispatch Sync Email:** `06auxin-filters@icloud.com`
- **Dispatch SMS:** `+16154406254` (enabled by default)
- **Fleet:** 2025 Black Chevrolet Suburban (7 passengers, 6 luggage — editable in Admin)
- **Rates:** Point-to-Point (`$25` base + `$3.00/mi`, `$50` min), Hourly (`$65/hr`, 2-hr min), Flat BNA Routes (Gaylord `$40`, Davidson `$60`, Sumner `$85`, Williamson `$85`)
- **Guardrail:** 2-hour minimum advance notice enforced on both frontend and Worker API
