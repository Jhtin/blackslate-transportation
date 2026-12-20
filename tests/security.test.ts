import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../src/index';
import {
  createSessionCookie,
  getClientIp,
  LOGIN_GLOBAL_MAX_ATTEMPTS,
  PUBLIC_VERIFY_MAX_ATTEMPTS,
  verifySameOrigin,
} from '../src/lib/auth';
import { csvCell, formatBookingsCsv } from '../src/lib/export';
import { renderCorporateReceiptHtml } from '../src/lib/receipt';
import type {
  AppEnv,
  BookingRecord,
  DriverRecord,
  FlatZone,
  FleetVehicle,
  PricingConfig,
  SiteSettings,
} from '../src/types';

const BASE_PRICING: PricingConfig = {
  id: 1,
  p2p_base_fare: 25,
  p2p_per_mile: 3,
  p2p_min_fare: 50,
  hourly_rate: 65,
  hourly_min_hours: 2,
  min_advance_notice_hours: 2,
  operational_buffer_minutes: 15,
  traffic_safety_multiplier: 1.15,
  updated_at: '2026-12-20T00:00:00Z',
};

const BASE_SETTINGS: SiteSettings = {
  id: 1,
  business_name: 'BlackSlate Transportation',
  tagline: 'Private Executive Chauffeur',
  public_phone: '(615) 440-6254',
  public_email: 'BlackSlate615@icloud.com',
  dispatch_email: 'private-dispatch-secret@icloud.com',
  dispatch_phone: '+16150009999',
  operating_hours: '24/7',
  service_area: 'Nashville & Middle Tennessee',
  airport_pickup_styles: 'Curbside,Meet & Greet',
  cancellation_policy: '24 hours notice',
  wait_time_policy: '15 min complimentary',
  payment_policy: 'Pay in person',
  executive_bio: 'Executive chauffeur',
  sms_enabled: 0,
  email_enabled: 0,
  updated_at: '2026-12-20T00:00:00Z',
};

const BASE_DRIVER: DriverRecord = {
  id: 1,
  name: 'Kyle Blackshere',
  phone: '6154406254',
  email: 'kyle@blackslatetransportation.com',
  license_class: 'Chauffeur',
  active: 1,
  notes: '',
  created_at: '2026-01-01T00:00:00Z',
};

const BASE_VEHICLE: FleetVehicle = {
  id: 1,
  name: '2025 Black Chevrolet Suburban',
  year: 2025,
  make_model: 'Chevrolet Suburban',
  color: 'Obsidian Black',
  max_passengers: 7,
  max_luggage: 6,
  image_url: '/assets/suburban-hero.jpg',
  description: 'Executive SUV',
  amenities_json: '[]',
  active: 1,
  created_at: '2026-01-01T00:00:00Z',
};

const BASE_ZONE: FlatZone = {
  id: 1,
  name: 'Davidson County <-> BNA',
  origin_label: 'Davidson County',
  destination_label: 'Nashville International Airport (BNA)',
  flat_rate: 60,
  direction: 'Both Ways',
  active: 1,
  sort_order: 1,
  created_at: '2026-01-01T00:00:00Z',
};

function makeBooking(overrides: Partial<BookingRecord> = {}): BookingRecord {
  return {
    id: 1,
    reference_code: 'BS-SEC001',
    status: 'confirmed',
    service_type: 'hourly_charter',
    pricing_mode: 'hourly',
    flat_zone_id: null,
    flat_zone_name: null,
    pickup_address: 'Downtown Nashville, TN',
    dropoff_address: 'Franklin, TN',
    pickup_lat: 36.1627,
    pickup_lng: -86.7816,
    dropoff_lat: 35.9251,
    dropoff_lng: -86.8689,
    pickup_datetime: '2026-12-28T18:00:00.000Z',
    estimated_end_datetime: '2026-12-28T21:00:00.000Z',
    duration_hours: 3,
    distance_miles: 21.5,
    passengers: 2,
    luggage: 2,
    airport_code: null,
    flight_number: null,
    airport_pickup_style: null,
    vehicle_id: 1,
    vehicle_name: '2025 Black Chevrolet Suburban',
    driver_id: 1,
    driver_name: 'Kyle Blackshere',
    customer_name: 'Alice Client',
    customer_email: 'alice@example.com',
    customer_phone: '(615) 555-4321',
    special_requests: '',
    voucher_code: null,
    voucher_restored: 0,
    subtotal: 195,
    discount_amount: 0,
    estimated_total: 195,
    payment_method: 'pay_later_in_person',
    sms_dispatch_status: 'dry_run',
    email_dispatch_status: 'dry_run',
    admin_notes: '',
    scheduling_status: 'AVAILABLE',
    scheduling_evaluation_json: null,
    scheduling_evaluated_at: '2026-12-20T00:00:00Z',
    route_distance_miles: 21.5,
    route_duration_minutes: 28,
    route_provider: 'osrm',
    route_calculated_at: '2026-12-20T00:00:00Z',
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    ...overrides,
  };
}

interface RateRow {
  key: string;
  failed_count: number;
  first_failed_at: string;
  locked_until: string | null;
}

function createSecurityMockDb(initialBookings: BookingRecord[] = []) {
  const state = {
    bookings: [...initialBookings],
    loginAttempts: new Map<string, RateRow>(),
    publicLimits: new Map<string, RateRow>(),
    revokedSessions: new Map<string, number>(),
  };

  const makeStmt = (sql: string, params: unknown[] = []) => ({
    bind(...args: unknown[]) {
      return makeStmt(sql, args);
    },
    async first<T = unknown>(): Promise<T | null> {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('SELECT * FROM site_settings')) return BASE_SETTINGS as unknown as T;
      if (q.startsWith('SELECT * FROM pricing_config')) return BASE_PRICING as unknown as T;
      if (q.includes('FROM bookings WHERE') && q.includes('reference_code')) {
        const ref = String(params[0]).toUpperCase();
        return (state.bookings.find((b) => b.reference_code.toUpperCase() === ref) || null) as unknown as T;
      }
      if (q.includes('FROM admin_login_attempts WHERE ip = ?')) {
        const r = state.loginAttempts.get(String(params[0]));
        return (r ? { ...r } : null) as unknown as T;
      }
      if (q.includes('FROM public_rate_limits WHERE bucket = ?')) {
        const r = state.publicLimits.get(String(params[0]));
        return (r ? { ...r } : null) as unknown as T;
      }
      if (q.startsWith('SELECT nonce FROM revoked_sessions WHERE nonce = ?')) {
        const nonce = String(params[0]);
        return (state.revokedSessions.has(nonce) ? { nonce } : null) as unknown as T;
      }
      return null;
    },
    async all<T = unknown>(): Promise<{ results: T[] }> {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('SELECT * FROM drivers')) return { results: [BASE_DRIVER] as unknown as T[] };
      if (q.startsWith('SELECT * FROM fleet')) return { results: [BASE_VEHICLE] as unknown as T[] };
      if (q.startsWith('SELECT * FROM flat_zones')) return { results: [BASE_ZONE] as unknown as T[] };
      if (q.startsWith('SELECT * FROM blackout_slots')) return { results: [] };
      if (q.includes('FROM bookings')) return { results: [...state.bookings] as unknown as T[] };
      return { results: [] };
    },
    async run(): Promise<{ meta: { changes: number; last_row_id: number } }> {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('INSERT INTO admin_login_attempts')) {
        const key = String(params[0]);
        state.loginAttempts.set(key, {
          key,
          failed_count: Number(params[1]),
          first_failed_at: String(params[2]),
          locked_until: params[3] ? String(params[3]) : null,
        });
        return { meta: { changes: 1, last_row_id: 1 } };
      }
      if (q.startsWith('DELETE FROM admin_login_attempts WHERE ip = ?')) {
        state.loginAttempts.delete(String(params[0]));
        return { meta: { changes: 1, last_row_id: 0 } };
      }
      if (q.startsWith('INSERT INTO public_rate_limits')) {
        const key = String(params[0]);
        state.publicLimits.set(key, {
          key,
          failed_count: Number(params[1]),
          first_failed_at: String(params[2]),
          locked_until: params[3] ? String(params[3]) : null,
        });
        return { meta: { changes: 1, last_row_id: 1 } };
      }
      if (q.startsWith('DELETE FROM public_rate_limits WHERE bucket = ?')) {
        state.publicLimits.delete(String(params[0]));
        return { meta: { changes: 1, last_row_id: 0 } };
      }
      if (q.startsWith('INSERT OR REPLACE INTO revoked_sessions')) {
        state.revokedSessions.set(String(params[0]), Number(params[1]));
        return { meta: { changes: 1, last_row_id: 1 } };
      }
      if (q.startsWith('DELETE FROM revoked_sessions WHERE expires_at < ?')) {
        const now = Number(params[0]);
        for (const [k, exp] of state.revokedSessions.entries()) {
          if (exp < now) state.revokedSessions.delete(k);
        }
        return { meta: { changes: 0, last_row_id: 0 } };
      }
      return { meta: { changes: 1, last_row_id: 1 } };
    },
  });

  return {
    state,
    db: {
      prepare(sql: string) {
        return makeStmt(sql);
      },
    } as unknown as D1Database,
  };
}

function makeEnv(db: D1Database): AppEnv {
  return {
    DB: db,
    ASSETS: { fetch: async () => new Response('<html><body>OK</body></html>', { headers: { 'Content-Type': 'text/html' } }) } as unknown as Fetcher,
    APP_URL: 'https://blackslate.test',
    RESEND_FROM_EMAIL: 'dispatch@blackslatetransportation.com',
    ADMIN_PASSWORD: 'super-secret-admin-pass',
    SESSION_SECRET: 'super-secret-hmac-signing-key-32bytes',
  } as unknown as AppEnv;
}

const mockCtx: ExecutionContext = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext;

// ============================================================================
// SEC-1: Every Admin Endpoint Rejects Unauthenticated Access (BFLA/BAC)
// ============================================================================

test('SEC-1: All admin endpoints return 401 without valid session cookie', async () => {
  const { db } = createSecurityMockDb();
  const env = makeEnv(db);

  const endpoints: Array<[string, string]> = [
    ['GET', '/api/admin/overview'],
    ['GET', '/api/admin/bookings'],
    ['POST', '/api/admin/bookings'],
    ['PATCH', '/api/admin/bookings/1'],
    ['GET', '/api/admin/bookings/export.csv'],
    ['GET', '/api/admin/drivers'],
    ['POST', '/api/admin/drivers'],
    ['GET', '/api/admin/fleet'],
    ['POST', '/api/admin/fleet'],
    ['GET', '/api/admin/pricing'],
    ['PUT', '/api/admin/pricing'],
    ['GET', '/api/admin/zones'],
    ['POST', '/api/admin/zones'],
    ['GET', '/api/admin/vouchers'],
    ['POST', '/api/admin/vouchers'],
    ['GET', '/api/admin/settings'],
    ['PUT', '/api/admin/settings'],
    ['GET', '/api/admin/blackouts'],
    ['POST', '/api/admin/blackouts'],
    ['GET', '/api/admin/dispatch-logs'],
  ];

  for (const [method, path] of endpoints) {
    const res = await worker.fetch(
      new Request(`https://blackslate.test${path}`, {
        method,
        headers: { Origin: 'https://blackslate.test', 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : '{}',
      }),
      env,
      mockCtx
    );
    assert.equal(res.status, 401, `Expected 401 for ${method} ${path}, got ${res.status}`);
  }
});

// ============================================================================
// SEC-2: Session Replay After Logout Blocked via Server-Side Revocation
// ============================================================================

test('SEC-2: Admin session cookie is revoked server-side on logout and cannot be replayed', async () => {
  const { db } = createSecurityMockDb();
  const env = makeEnv(db);

  const cookieHeader = await createSessionCookie(env, true);
  const cookiePair = cookieHeader.split(';')[0];

  // Valid before logout
  const before = await worker.fetch(
    new Request('https://blackslate.test/api/admin/me', { headers: { Cookie: cookiePair } }),
    env,
    mockCtx
  );
  assert.deepEqual(await before.json(), { authenticated: true });

  // Logout revokes token nonce in D1
  const logoutRes = await worker.fetch(
    new Request('https://blackslate.test/api/admin/logout', {
      method: 'POST',
      headers: { Cookie: cookiePair, Origin: 'https://blackslate.test' },
    }),
    env,
    mockCtx
  );
  assert.equal(logoutRes.status, 200);

  // Replaying the exact same cookie must now fail
  const afterMe = await worker.fetch(
    new Request('https://blackslate.test/api/admin/me', { headers: { Cookie: cookiePair } }),
    env,
    mockCtx
  );
  assert.deepEqual(await afterMe.json(), { authenticated: false });

  const afterAdmin = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/export.csv', { headers: { Cookie: cookiePair } }),
    env,
    mockCtx
  );
  assert.equal(afterAdmin.status, 401);
});

// ============================================================================
// SEC-3: CSRF Protection on State-Changing Admin Endpoints
// ============================================================================

test('SEC-3: Cross-site Origin, null Origin, and Sec-Fetch-Site: cross-site are blocked with 403', async () => {
  const { db } = createSecurityMockDb();
  const env = makeEnv(db);
  const cookiePair = (await createSessionCookie(env, true)).split(';')[0];

  // Evil Origin
  const resEvil = await worker.fetch(
    new Request('https://blackslate.test/api/admin/pricing', {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        Origin: 'https://attacker.evil',
        'Content-Type': 'application/json',
      },
      body: '{}',
    }),
    env,
    mockCtx
  );
  assert.equal(resEvil.status, 403);

  // Null Origin (sandboxed iframe CSRF)
  const resNull = await worker.fetch(
    new Request('https://blackslate.test/api/admin/logout', {
      method: 'POST',
      headers: { Cookie: cookiePair, Origin: 'null' },
    }),
    env,
    mockCtx
  );
  assert.equal(resNull.status, 403);

  // Sec-Fetch-Site: cross-site
  const resCrossSite = await worker.fetch(
    new Request('https://blackslate.test/api/admin/login', {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'cross-site', 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    }),
    env,
    mockCtx
  );
  assert.equal(resCrossSite.status, 403);

  // Same-origin passes CSRF check
  assert.equal(
    verifySameOrigin(
      new Request('https://blackslate.test/api/admin/pricing', {
        method: 'PUT',
        headers: { Origin: 'https://blackslate.test' },
      }),
      env
    ),
    true
  );
});

// ============================================================================
// SEC-4: IP Spoofing Resistance & Global Distributed Brute-Force Lockout
// ============================================================================

test('SEC-4: X-Forwarded-For is ignored and distributed login brute-force triggers global lockout', async () => {
  const { db } = createSecurityMockDb();
  const env = makeEnv(db);

  // Spoofed X-Forwarded-For must NOT override client IP
  const reqSpoof = new Request('https://blackslate.test/api/admin/login', {
    method: 'POST',
    headers: { 'X-Forwarded-For': '1.2.3.4, 5.6.7.8' },
  });
  assert.equal(getClientIp(reqSpoof), 'local-dev');

  // Distributed brute-force across distinct CF-Connecting-IP values still trips global lockout
  let got429 = false;
  for (let i = 1; i <= LOGIN_GLOBAL_MAX_ATTEMPTS + 1; i++) {
    const res = await worker.fetch(
      new Request('https://blackslate.test/api/admin/login', {
        method: 'POST',
        headers: {
          'CF-Connecting-IP': `198.51.100.${i}`,
          Origin: 'https://blackslate.test',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: `wrong-${i}` }),
      }),
      env,
      mockCtx
    );
    if (res.status === 429) {
      got429 = true;
      assert.ok(Number(res.headers.get('Retry-After')) > 0);
      break;
    }
  }
  assert.equal(got429, true, 'Distributed login brute-force must trigger global 429 lockout');
});

// ============================================================================
// SEC-5: Booking Reference Enumeration Oracle Eliminated & Public Rate Limit
// ============================================================================

test('SEC-5: Unverified /ics and /receipt return uniform 401 (no ref enumeration) and rate-limit brute force', async () => {
  const { db } = createSecurityMockDb([makeBooking({ reference_code: 'BS-REAL01' })]);
  const env = makeEnv(db);

  // Existing ref vs non-existent ref both return 401 (no 404 vs 401 oracle)
  const existingIcs = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/BS-REAL01/ics?verify=0000', {
      headers: { 'CF-Connecting-IP': '203.0.113.10' },
    }),
    env,
    mockCtx
  );
  const missingIcs = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/BS-FAKE99/ics?verify=0000', {
      headers: { 'CF-Connecting-IP': '203.0.113.10' },
    }),
    env,
    mockCtx
  );
  assert.equal(existingIcs.status, 401);
  assert.equal(missingIcs.status, 401);

  const existingReceipt = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/BS-REAL01/receipt?verify=0000', {
      headers: { 'CF-Connecting-IP': '203.0.113.10' },
    }),
    env,
    mockCtx
  );
  const missingReceipt = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/BS-FAKE99/receipt?verify=0000', {
      headers: { 'CF-Connecting-IP': '203.0.113.10' },
    }),
    env,
    mockCtx
  );
  assert.equal(existingReceipt.status, 401);
  assert.equal(missingReceipt.status, 401);

  // Brute-forcing 4-digit phone suffixes on /api/bookings/lookup triggers 429
  let lookupLocked = false;
  for (let i = 0; i <= PUBLIC_VERIFY_MAX_ATTEMPTS; i++) {
    const res = await worker.fetch(
      new Request('https://blackslate.test/api/bookings/lookup', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '203.0.113.77', 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference_code: 'BS-REAL01', contact: String(1000 + i) }),
      }),
      env,
      mockCtx
    );
    if (res.status === 429) {
      lookupLocked = true;
      break;
    }
  }
  assert.equal(lookupLocked, true, 'Customer lookup brute-force must trigger 429 lockout');
});

// ============================================================================
// SEC-6: CSV Formula Injection Neutralization
// ============================================================================

test('SEC-6: CSV export neutralizes spreadsheet formula injection payloads', () => {
  assert.equal(csvCell(`=CMD|' /C calc'!A0`), `'=CMD|' /C calc'!A0`);
  assert.equal(csvCell('+1+1'), `'+1+1`);
  assert.equal(csvCell('-2+3'), `'-2+3`);
  assert.equal(csvCell('@SUM(A1:A2)'), `'@SUM(A1:A2)`);

  const malicious = makeBooking({
    customer_name: '=HYPERLINK("https://evil.example","Click")',
    admin_notes: '+cmd|/C calc',
  });
  const csv = formatBookingsCsv([malicious]);
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/evil\.example"",""Click""\)"/);
  assert.match(csv, /'\+cmd\|\/C calc/);
});

// ============================================================================
// SEC-7: Receipt HTML Escaping & Verified .ics Link Forwarding
// ============================================================================

test('SEC-7: Receipt HTML escapes quotes/scripts and forwards ?verify= to Download .ics link', () => {
  const bk = makeBooking({
    customer_name: `O'Reilly <script>alert(1)</script>`,
    pickup_address: `"100 Broadway" <img src=x onerror=alert(1)>`,
  });
  const html = renderCorporateReceiptHtml(bk, BASE_SETTINGS, 'alice@example.com');
  assert.doesNotMatch(html, /<script>/i);
  assert.doesNotMatch(html, /<img\s+src=x/i);
  assert.match(html, /O&#39;Reilly &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /\/api\/bookings\/BS-SEC001\/ics\?verify=alice%40example\.com/);
});

// ============================================================================
// SEC-8: HTTP Security Headers & Public Settings Sanitization
// ============================================================================

test('SEC-8: Responses include security headers and /api/config never leaks private dispatch contacts', async () => {
  const { db } = createSecurityMockDb();
  const env = makeEnv(db);

  const apiRes = await worker.fetch(new Request('https://blackslate.test/api/config'), env, mockCtx);
  assert.equal(apiRes.status, 200);
  assert.equal(apiRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(apiRes.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(apiRes.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.match(apiRes.headers.get('Strict-Transport-Security') || '', /max-age=31536000/);
  assert.match(apiRes.headers.get('Content-Security-Policy') || '', /frame-ancestors 'none'/);
  assert.match(apiRes.headers.get('Cache-Control') || '', /public, max-age=15/);

  // Private/auth endpoints must remain strictly no-store
  const privRes = await worker.fetch(new Request('https://blackslate.test/api/admin/me'), env, mockCtx);
  assert.equal(privRes.headers.get('Cache-Control'), 'no-store');

  const configText = await apiRes.text();
  assert.doesNotMatch(configText, /private-dispatch-secret@icloud\.com/);
  assert.doesNotMatch(configText, /\+16150009999/);

  const htmlRes = await worker.fetch(new Request('https://blackslate.test/'), env, mockCtx);
  assert.match(htmlRes.headers.get('Content-Security-Policy') || '', /default-src 'self'/);
  assert.match(htmlRes.headers.get('Content-Security-Policy') || '', /frame-ancestors 'none'/);
});

// ============================================================================
// SEC-9: Oversized Request Bodies & Field Length Guards
// ============================================================================

test('SEC-9: Oversized JSON payloads (>64 KiB) and overly long fields are rejected with 400', async () => {
  const { db } = createSecurityMockDb();
  const env = makeEnv(db);

  const hugeBody = JSON.stringify({ customer_name: 'A'.repeat(70000) });
  const resHuge = await worker.fetch(
    new Request('https://blackslate.test/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: hugeBody,
    }),
    env,
    mockCtx
  );
  assert.equal(resHuge.status, 400);

  const resLongField = await worker.fetch(
    new Request('https://blackslate.test/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_type: 'hourly_charter',
        pricing_mode: 'hourly',
        pickup_address: 'Downtown Nashville, TN',
        pickup_datetime: '2026-12-29T18:00:00.000Z',
        customer_name: 'X'.repeat(150),
        customer_email: 'test@example.com',
        customer_phone: '6155551234',
      }),
    }),
    env,
    mockCtx
  );
  assert.equal(resLongField.status, 400);
});
