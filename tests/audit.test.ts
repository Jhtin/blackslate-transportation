import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../src/index';
import { computePublicBusySlots } from '../src/lib/availability';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  createSessionCookie,
  isAuthenticatedAdmin,
  LOGIN_MAX_ATTEMPTS,
  recordFailedLogin,
} from '../src/lib/auth';
import {
  buildBookingEmailHtml,
  buildCompletionEmailHtml,
  escapeHtml,
  normalizeUsPhone,
  toGsm7SingleSegment,
} from '../src/lib/dispatch';
import {
  BOOKINGS_CSV_HEADERS,
  formatBookingsCsv,
  validatePricingUpdate,
  validateReturnLegTiming,
} from '../src/lib/export';
import { generateBookingIcs } from '../src/lib/ics';
import { calculateEstimate, validateFlatZoneBnaEndpoint, validateServiceArea } from '../src/lib/pricing';
import { renderCorporateReceiptHtml } from '../src/lib/receipt';
import { evaluateBookingSchedule } from '../src/lib/scheduling';
import type {
  AppEnv,
  BookingRecord,
  DriverRecord,
  FlatZone,
  FleetVehicle,
  PricingConfig,
  SiteSettings,
  Voucher,
} from '../src/types';

// ============================================================================
// Fixtures & Stateful In-Memory Mock D1
// ============================================================================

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
  public_email: 'concierge@blackslatetransportation.com',
  dispatch_email: 'dispatch@blackslatetransportation.com',
  dispatch_phone: '(615) 440-6254',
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
  name: 'Downtown Nashville <-> BNA',
  origin_label: 'Downtown Nashville',
  destination_label: 'Nashville International Airport (BNA)',
  flat_rate: 75,
  direction: 'Both Ways',
  active: 1,
  sort_order: 1,
  created_at: '2026-01-01T00:00:00Z',
};

function makeBooking(overrides: Partial<BookingRecord> = {}): BookingRecord {
  return {
    id: 1,
    reference_code: 'BS-TEST01',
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
    pickup_datetime: '2026-12-24T18:00:00.000Z',
    estimated_end_datetime: '2026-12-24T22:00:00.000Z',
    duration_hours: 4,
    distance_miles: 21.5,
    passengers: 2,
    luggage: 2,
    flight_number: null,
    airport_code: null,
    airport_pickup_style: null,
    vehicle_id: 1,
    vehicle_name: '2025 Black Chevrolet Suburban',
    driver_id: 1,
    driver_name: 'Kyle Blackshere',
    customer_name: 'Jane Executive',
    customer_email: 'jane@example.com',
    customer_phone: '(615) 555-0199',
    special_requests: '',
    voucher_code: null,
    voucher_restored: 0,
    subtotal: 260,
    discount_amount: 0,
    estimated_total: 260,
    payment_method: 'in_person',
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

interface MockLoginAttempt {
  ip: string;
  failed_count: number;
  first_failed_at: string;
  locked_until: string | null;
}

function createMockDb(initial?: {
  bookings?: BookingRecord[];
  vouchers?: Voucher[];
  drivers?: DriverRecord[];
  fleet?: FleetVehicle[];
  pricing?: PricingConfig;
}) {
  const state = {
    bookings: [...(initial?.bookings || [])],
    vouchers: [...(initial?.vouchers || [])],
    drivers: [...(initial?.drivers || [BASE_DRIVER])],
    fleet: [...(initial?.fleet || [BASE_VEHICLE])],
    zones: [BASE_ZONE],
    pricing: { ...(initial?.pricing || BASE_PRICING) },
    settings: { ...BASE_SETTINGS },
    loginAttempts: new Map<string, MockLoginAttempt>(),
    nextBookingId: (initial?.bookings?.length || 0) + 10,
  };

  const makeStmt = (sql: string, params: unknown[] = []) => ({
    bind(...args: unknown[]) {
      return makeStmt(sql, args);
    },
    async first<T = unknown>(): Promise<T | null> {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('SELECT * FROM site_settings')) return state.settings as unknown as T;
      if (q.startsWith('SELECT * FROM pricing_config')) return state.pricing as unknown as T;
      if (q.includes('FROM bookings WHERE') && q.includes('reference_code')) {
        const ref = String(params[0]).toUpperCase();
        return (state.bookings.find((b) => b.reference_code.toUpperCase() === ref) || null) as unknown as T;
      }
      if (q.startsWith('SELECT * FROM bookings WHERE id = ?')) {
        const id = Number(params[0]);
        return (state.bookings.find((b) => b.id === id) || null) as unknown as T;
      }
      if (q.startsWith('SELECT * FROM vouchers WHERE UPPER(code) = ?')) {
        const code = String(params[0]).toUpperCase();
        return (state.vouchers.find((v) => v.code.toUpperCase() === code) || null) as unknown as T;
      }
      if (q.startsWith('SELECT * FROM vouchers WHERE id = ?')) {
        const id = Number(params[0]);
        return (state.vouchers.find((v) => v.id === id) || null) as unknown as T;
      }
      if (q.startsWith('SELECT COUNT(*) AS cnt FROM fleet WHERE active = 1 AND id != ?')) {
        const id = Number(params[0]);
        return { cnt: state.fleet.filter((v) => v.active === 1 && v.id !== id).length } as unknown as T;
      }
      if (q.startsWith('SELECT COUNT(*) AS cnt FROM drivers WHERE active = 1 AND id != ?')) {
        const id = Number(params[0]);
        return { cnt: state.drivers.filter((d) => d.active === 1 && d.id !== id).length } as unknown as T;
      }
      if (q.startsWith('SELECT COUNT(*) AS cnt FROM drivers WHERE active = 1')) {
        return { cnt: state.drivers.filter((d) => d.active === 1).length } as unknown as T;
      }
      if (q.startsWith('SELECT id, active FROM drivers WHERE id = ?')) {
        const id = Number(params[0]);
        return (state.drivers.find((d) => d.id === id) || null) as unknown as T;
      }
      if (q.includes('FROM admin_login_attempts WHERE ip = ?')) {
        const ip = String(params[0]);
        return (state.loginAttempts.get(ip) || null) as unknown as T;
      }
      return null;
    },
    async all<T = unknown>(): Promise<{ results: T[] }> {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('SELECT * FROM drivers')) {
        return { results: state.drivers as unknown as T[] };
      }
      if (q.startsWith('SELECT * FROM fleet')) {
        return { results: state.fleet as unknown as T[] };
      }
      if (q.startsWith('SELECT * FROM flat_zones')) {
        return { results: state.zones as unknown as T[] };
      }
      if (q.startsWith('SELECT * FROM blackout_slots')) {
        return { results: [] };
      }
      if (q.includes('FROM bookings') && q.includes("status = 'confirmed'")) {
        return {
          results: state.bookings.filter((b) => b.status === 'confirmed') as unknown as T[],
        };
      }
      if (q.startsWith('SELECT * FROM bookings')) {
        return { results: [...state.bookings] as unknown as T[] };
      }
      return { results: [] };
    },
    async run(): Promise<{ meta: { changes: number; last_row_id: number } }> {
      const q = sql.replace(/\s+/g, ' ').trim();

      // Admin login rate limiting table
      if (q.startsWith('INSERT INTO admin_login_attempts')) {
        const ip = String(params[0]);
        const failed_count = Number(params[1]);
        const first_failed_at = String(params[2]);
        const locked_until = params[3] ? String(params[3]) : null;
        state.loginAttempts.set(ip, { ip, failed_count, first_failed_at, locked_until });
        return { meta: { changes: 1, last_row_id: 1 } };
      }
      if (q.startsWith('DELETE FROM admin_login_attempts WHERE ip = ?')) {
        const deleted = state.loginAttempts.delete(String(params[0])) ? 1 : 0;
        return { meta: { changes: deleted, last_row_id: 0 } };
      }

      // Atomic conditional voucher claim (uses_count + 1)
      if (q.startsWith('UPDATE vouchers SET uses_count = uses_count + 1 WHERE UPPER(code) = ?')) {
        const code = String(params[0]).toUpperCase();
        const v = state.vouchers.find((item) => item.code.toUpperCase() === code);
        if (!v || v.active !== 1) return { meta: { changes: 0, last_row_id: 0 } };
        if (v.expires_at && new Date(v.expires_at).getTime() <= Date.now()) {
          return { meta: { changes: 0, last_row_id: 0 } };
        }
        if (v.max_uses !== null && v.uses_count >= v.max_uses) {
          return { meta: { changes: 0, last_row_id: 0 } };
        }
        v.uses_count += 1;
        return { meta: { changes: 1, last_row_id: v.id } };
      }

      // Atomic voucher restore flag on bookings
      if (q.startsWith('UPDATE bookings SET voucher_restored = 1 WHERE id = ? AND voucher_restored = 0')) {
        const id = Number(params[0]);
        const bk = state.bookings.find((b) => b.id === id);
        if (!bk || Number(bk.voucher_restored || 0) !== 0) {
          return { meta: { changes: 0, last_row_id: 0 } };
        }
        bk.voucher_restored = 1;
        return { meta: { changes: 1, last_row_id: id } };
      }

      // Voucher decrement on cancellation
      if (q.startsWith('UPDATE vouchers SET uses_count = MAX(0, uses_count - 1) WHERE UPPER(code) = ?')) {
        const code = String(params[0]).toUpperCase();
        const v = state.vouchers.find((item) => item.code.toUpperCase() === code);
        if (!v) return { meta: { changes: 0, last_row_id: 0 } };
        v.uses_count = Math.max(0, v.uses_count - 1);
        return { meta: { changes: 1, last_row_id: v.id } };
      }

      // In-trip extension / reroute adjustment update
      if (q.startsWith('UPDATE bookings SET dropoff_address = ?, dropoff_lat = ?, dropoff_lng = ?,')) {
        const id = Number(params[params.length - 1]);
        const bk = state.bookings.find((b) => b.id === id);
        if (!bk) return { meta: { changes: 0, last_row_id: 0 } };
        bk.dropoff_address = params[0] as string | null;
        bk.dropoff_lat = params[1] as number | null;
        bk.dropoff_lng = params[2] as number | null;
        bk.distance_miles = params[3] as number | null;
        bk.duration_hours = params[4] as number | null;
        bk.estimated_end_datetime = String(params[5]);
        bk.adjustment_amount = Number(params[6]);
        bk.adjustments_json = params[7] as string | null;
        bk.estimated_total = Number(params[8]);
        bk.scheduling_status = params[9] as BookingRecord['scheduling_status'];
        return { meta: { changes: 1, last_row_id: id } };
      }

      // PATCH bookings update
      if (q.startsWith('UPDATE bookings SET status = ?, admin_notes = ?,')) {
        const id = Number(params[params.length - 1]);
        const bk = state.bookings.find((b) => b.id === id);
        if (!bk) return { meta: { changes: 0, last_row_id: 0 } };
        bk.status = params[0] as BookingRecord['status'];
        bk.admin_notes = String(params[1] ?? '');
        bk.driver_id = params[2] as number | null;
        bk.driver_name = params[3] as string | null;
        bk.vehicle_id = params[4] as number | null;
        bk.vehicle_name = String(params[5] ?? '');
        bk.pickup_datetime = String(params[6]);
        bk.pickup_address = String(params[7]);
        bk.dropoff_address = params[8] as string | null;
        bk.duration_hours = params[13] as number | null;
        bk.distance_miles = params[14] as number | null;
        bk.subtotal = Number(params[15]);
        bk.discount_amount = Number(params[16]);
        bk.estimated_total = Number(params[17]);
        if (Number(params[18]) === 1) {
          bk.voucher_restored = 0;
        }
        if (params[19]) bk.estimated_end_datetime = String(params[19]);
        if (params[20]) bk.scheduling_status = String(params[20]);
        return { meta: { changes: 1, last_row_id: id } };
      }

      // Pricing update
      if (q.startsWith('UPDATE pricing_config SET')) {
        state.pricing = {
          ...state.pricing,
          p2p_base_fare: Number(params[0]),
          p2p_per_mile: Number(params[1]),
          p2p_min_fare: Number(params[2]),
          hourly_rate: Number(params[3]),
          hourly_min_hours: Number(params[4]),
          min_advance_notice_hours: Number(params[5]),
          operational_buffer_minutes: Number(params[6]),
          traffic_safety_multiplier: Number(params[7]),
        };
        return { meta: { changes: 1, last_row_id: 1 } };
      }

      return { meta: { changes: 1, last_row_id: state.nextBookingId++ } };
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

function makeMockCtx(): ExecutionContext {
  return {
    waitUntil() {},
    passThroughOnException() {},
  } as unknown as ExecutionContext;
}

function makeMockEnv(db: D1Database, overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    DB: db,
    ASSETS: { fetch: async () => new Response('Not Found', { status: 404 }) } as unknown as Fetcher,
    APP_URL: 'https://blackslate.test',
    RESEND_FROM_EMAIL: 'dispatch@blackslatetransportation.com',
    ...overrides,
  } as unknown as AppEnv;
}

// ============================================================================
// 1. ICS Calendar Verification, Authorization & Unauthorized Access
// ============================================================================

test('1. ICS endpoint requires customer verification or authenticated admin session', async () => {
  const bk = makeBooking({
    reference_code: 'BS-ICS001',
    customer_email: 'vip@example.com',
    customer_phone: '(615) 555-9876',
  });
  const { db } = createMockDb({ bookings: [bk] });
  const env = makeMockEnv(db, {
    ADMIN_PASSWORD: 'test-admin-password',
    SESSION_SECRET: 'test-session-secret-32-chars-minimum',
  });
  const ctx = makeMockCtx();

  // Unauthenticated without ?verify -> 401
  const resNoAuth = await worker.fetch(new Request('https://blackslate.test/api/bookings/BS-ICS001/ics'), env, ctx);
  assert.equal(resNoAuth.status, 401);

  // Wrong ?verify -> 401
  const resWrong = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/BS-ICS001/ics?verify=attacker@evil.com'),
    env,
    ctx
  );
  assert.equal(resWrong.status, 401);

  // Valid customer email ?verify -> 200 ICS
  const resEmail = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/BS-ICS001/ics?verify=vip@example.com'),
    env,
    ctx
  );
  assert.equal(resEmail.status, 200);
  const icsText = await resEmail.text();
  assert.match(icsText, /BEGIN:VCALENDAR/);
  assert.match(icsText, /BS-ICS001/);

  // Valid customer phone last 4 digits ?verify -> 200 ICS
  const resPhone = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/BS-ICS001/ics?verify=9876'),
    env,
    ctx
  );
  assert.equal(resPhone.status, 200);

  // Authenticated admin session bypasses ?verify -> 200 ICS
  const cookieHeader = await createSessionCookie(env, true);
  const cookiePair = cookieHeader.split(';')[0];
  const resAdmin = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/BS-ICS001/ics', {
      headers: { Cookie: cookiePair },
    }),
    env,
    ctx
  );
  assert.equal(resAdmin.status, 200);
});

// ============================================================================
// 2. HTML Injection Prevention in Dispatch Emails
// ============================================================================

test('2. Dispatch email HTML escapes all untrusted dynamic fields', () => {
  assert.equal(escapeHtml(`<script>alert("xss")</script>`), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');

  const malicious = makeBooking({
    customer_name: '<script>alert(1)</script>',
    pickup_address: '100 Main St <img src=x onerror=alert(2)>',
    special_requests: `"VIP" & <b>injected</b>`,
  });
  const html = buildBookingEmailHtml(malicious, BASE_SETTINGS, true);
  assert.doesNotMatch(html, /<script>/i);
  assert.doesNotMatch(html, /<img\s/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(2\)&gt;/);
  assert.match(html, /&quot;VIP&quot; &amp; &lt;b&gt;injected&lt;\/b&gt;/);
});

// ============================================================================
// 3. Resource Capacity & Scheduling Buffers in Public Availability
// ============================================================================

test('3. Public availability uses effective capacity, estimated_end_datetime, and operational buffer', () => {
  const bk = makeBooking({
    pickup_datetime: '2026-12-25T14:00:00.000Z',
    estimated_end_datetime: '2026-12-25T18:00:00.000Z',
    duration_hours: 4,
  });

  // Capacity = 1 (e.g., 2 vehicles but only 1 active driver => min(2,1) = 1)
  const slotsCap1 = computePublicBusySlots([bk], [], 1, 20);
  assert.equal(slotsCap1.length, 1);
  // 14:00 - 20 min buffer = 13:40; 18:00 + 20 min buffer = 18:20
  assert.equal(slotsCap1[0].start_datetime, '2026-12-25T13:40:00.000Z');
  assert.equal(slotsCap1[0].end_datetime, '2026-12-25T18:20:00.000Z');

  // Capacity = 2 with only 1 confirmed booking => still available (0 busy windows)
  const slotsCap2 = computePublicBusySlots([bk], [], 2, 20);
  assert.equal(slotsCap2.length, 0);
});

// ============================================================================
// 4. Calendar .ics Durations & Booking Statuses
// ============================================================================

test('4. Calendar .ics honors estimated_end_datetime and maps pending/cancelled/confirmed statuses', () => {
  const pendingBk = makeBooking({
    status: 'pending',
    pickup_datetime: '2026-12-25T14:00:00.000Z',
    estimated_end_datetime: '2026-12-25T18:30:00.000Z',
  });
  const pendingIcs = generateBookingIcs(pendingBk, BASE_SETTINGS);
  assert.match(pendingIcs, /DTSTART:20261225T140000Z/);
  assert.match(pendingIcs, /DTEND:20261225T183000Z/);
  assert.match(pendingIcs, /STATUS:TENTATIVE/);

  const cancelledIcs = generateBookingIcs(makeBooking({ status: 'cancelled' }), BASE_SETTINGS);
  assert.match(cancelledIcs, /STATUS:CANCELLED/);

  const confirmedIcs = generateBookingIcs(makeBooking({ status: 'confirmed' }), BASE_SETTINGS);
  assert.match(confirmedIcs, /STATUS:CONFIRMED/);
});

// ============================================================================
// 5. Session Security & Persistent D1 Login Rate Limiting
// ============================================================================

test('5a. Session auth fails closed when SESSION_SECRET and ADMIN_PASSWORD are missing', async () => {
  const { db } = createMockDb();
  const emptyEnv = makeMockEnv(db, { ADMIN_PASSWORD: '', SESSION_SECRET: '' });
  await assert.rejects(
    () => createSessionCookie(emptyEnv, true),
    /Admin session secret is not configured/
  );
  const authed = await isAuthenticatedAdmin(
    new Request('https://blackslate.test/api/admin/bookings', {
      headers: { Cookie: 'bs_admin_session=1999999999999.deadbeef' },
    }),
    emptyEnv
  );
  assert.equal(authed, false);
});

test('5b. Persistent D1 login rate limiter locks IP after 5 failed attempts and clears on success', async () => {
  const { db } = createMockDb();
  const ip = '203.0.113.42';

  for (let i = 1; i < LOGIN_MAX_ATTEMPTS; i++) {
    const res = await recordFailedLogin(db, ip);
    assert.equal(res.locked, false);
    assert.equal(res.failedCount, i);
  }

  // 5th failed attempt triggers lockout
  const fifth = await recordFailedLogin(db, ip);
  assert.equal(fifth.locked, true);
  assert.ok((fifth.retryAfterSeconds || 0) > 0);

  // Subsequent check blocks login
  const checkBlocked = await checkLoginRateLimit(db, ip);
  assert.equal(checkBlocked.allowed, false);
  assert.ok((checkBlocked.retryAfterSeconds || 0) > 0);

  // Clearing rate limit restores access
  await clearLoginRateLimit(db, ip);
  const checkCleared = await checkLoginRateLimit(db, ip);
  assert.equal(checkCleared.allowed, true);
});

// ============================================================================
// 6. Outbound & Return Trip Overlap Validation
// ============================================================================

test('6. Return trip validation blocks overlapping return legs and enforces turnaround buffer', () => {
  const outboundEnd = '2026-12-25T16:00:00.000Z';

  // Return at 15:30 (overlaps outbound) -> rejected
  const overlap = validateReturnLegTiming(outboundEnd, new Date('2026-12-25T15:30:00.000Z'), 15);
  assert.equal(overlap.valid, false);

  // Return at 16:10 (within 15-min buffer) -> rejected
  const insideBuffer = validateReturnLegTiming(outboundEnd, new Date('2026-12-25T16:10:00.000Z'), 15);
  assert.equal(insideBuffer.valid, false);

  // Return at 16:15 (exact buffer boundary) -> allowed
  const ok = validateReturnLegTiming(outboundEnd, new Date('2026-12-25T16:15:00.000Z'), 15);
  assert.equal(ok.valid, true);
});

// ============================================================================
// 7. Voucher Redemption, Cancellation Restoration, Idempotency & Concurrency
// ============================================================================

test('7a. Cancelling a booking restores voucher usage exactly once (even on repeated cancellations)', async () => {
  const voucher: Voucher = {
    id: 1,
    code: 'VIP20',
    description: '20% off',
    discount_type: 'percent',
    discount_value: 20,
    min_fare: 0,
    max_uses: 5,
    uses_count: 3,
    expires_at: null,
    active: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
  const bk = makeBooking({
    id: 42,
    status: 'confirmed',
    voucher_code: 'VIP20',
    voucher_restored: 0,
  });
  const { db, state } = createMockDb({ bookings: [bk], vouchers: [voucher] });
  const env = makeMockEnv(db, {
    ADMIN_PASSWORD: 'secret',
    SESSION_SECRET: 'secret-session-key',
  });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();

  // First cancellation -> uses_count 3 -> 2
  const res1 = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/42', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ status: 'cancelled' }),
    }),
    env,
    ctx
  );
  assert.equal(res1.status, 200);
  assert.equal(state.vouchers[0].uses_count, 2);
  assert.equal(state.bookings[0].voucher_restored, 1);

  // Repeated cancellation -> uses_count MUST remain 2 (restored exactly once)
  const res2 = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/42', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ status: 'cancelled' }),
    }),
    env,
    ctx
  );
  assert.equal(res2.status, 200);
  assert.equal(state.vouchers[0].uses_count, 2);
});

test('7b. Concurrent atomic voucher claims allow only max_uses redemptions', async () => {
  const voucher: Voucher = {
    id: 2,
    code: 'ONEUSE',
    description: 'Single use',
    discount_type: 'fixed',
    discount_value: 25,
    min_fare: 0,
    max_uses: 1,
    uses_count: 0,
    expires_at: null,
    active: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
  const { db, state } = createMockDb({ vouchers: [voucher] });

  const claimSql = `UPDATE vouchers
     SET uses_count = uses_count + 1
     WHERE UPPER(code) = ?
       AND active = 1
       AND (expires_at IS NULL OR expires_at = '' OR datetime(expires_at) > datetime('now'))
       AND (max_uses IS NULL OR uses_count < max_uses)`;

  const [r1, r2, r3] = await Promise.all([
    db.prepare(claimSql).bind('ONEUSE').run(),
    db.prepare(claimSql).bind('ONEUSE').run(),
    db.prepare(claimSql).bind('ONEUSE').run(),
  ]);

  const succeeded = [r1, r2, r3].filter((r) => Number(r.meta.changes || 0) === 1).length;
  assert.equal(succeeded, 1);
  assert.equal(state.vouchers[0].uses_count, 1);
});

// ============================================================================
// 8. Booking Reopening & Full Revalidation
// ============================================================================

test('8. Reopening a cancelled booking revalidates schedule, recalculates pricing, and re-claims voucher', async () => {
  const voucher: Voucher = {
    id: 3,
    code: 'REOPEN10',
    description: '$10 off',
    discount_type: 'fixed',
    discount_value: 10,
    min_fare: 0,
    max_uses: 1,
    uses_count: 0,
    expires_at: null,
    active: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
  const bk = makeBooking({
    id: 55,
    status: 'cancelled',
    voucher_code: 'REOPEN10',
    voucher_restored: 1,
    duration_hours: 3,
    subtotal: 195,
    discount_amount: 10,
    estimated_total: 185,
  });
  const { db, state } = createMockDb({ bookings: [bk], vouchers: [voucher] });
  const env = makeMockEnv(db, {
    ADMIN_PASSWORD: 'secret',
    SESSION_SECRET: 'secret-session-key',
  });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();

  // Reopen as pending with updated duration (4h -> $260 subtotal - $10 voucher = $250)
  const reopenRes = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/55', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ status: 'pending', duration_hours: 4 }),
    }),
    env,
    ctx
  );
  assert.equal(reopenRes.status, 200);
  const body = (await reopenRes.json()) as { ok: boolean; booking: BookingRecord; scheduling: unknown };
  assert.equal(body.ok, true);
  assert.equal(body.booking.status, 'pending');
  assert.equal(body.booking.subtotal, 260);
  assert.equal(body.booking.discount_amount, 10);
  assert.equal(body.booking.estimated_total, 250);
  assert.equal(state.vouchers[0].uses_count, 1);
  assert.equal(state.bookings[0].voucher_restored, 0);
  assert.ok(body.scheduling, 'Reopening must run full scheduling evaluation');

  // If cancelled again and voucher gets exhausted by someone else, reopening must fail with 409
  await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/55', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ status: 'cancelled' }),
    }),
    env,
    ctx
  );
  state.vouchers[0].uses_count = 1; // Exhausted by another customer

  const blockedReopen = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/55', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ status: 'pending' }),
    }),
    env,
    ctx
  );
  assert.equal(blockedReopen.status, 409);
});

// ============================================================================
// 9. Routing API Failure -> Pending Manual Review (Never Auto-Confirmed)
// ============================================================================

test('9. Routing failure returns ESTIMATION_UNAVAILABLE and blocks automatic confirmation', async () => {
  const existing = makeBooking({
    id: 1,
    pickup_datetime: '2026-12-26T13:00:00.000Z',
    estimated_end_datetime: '2026-12-26T15:00:00.000Z',
  });
  const candidate = makeBooking({
    id: 2,
    status: 'pending',
    pickup_datetime: '2026-12-26T16:00:00.000Z',
    estimated_end_datetime: '2026-12-26T18:00:00.000Z',
  });

  const ev = await evaluateBookingSchedule({
    candidate,
    existingConfirmedBookings: [existing],
    blackouts: [],
    drivers: [BASE_DRIVER],
    vehicles: [BASE_VEHICLE],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.15 },
    routeEstimator: async () => ({
      ok: false,
      provider: 'osrm',
      error: 'Simulated OSRM 503 outage',
      calculated_at: new Date().toISOString(),
    }),
  });

  assert.equal(ev.outcome, 'ESTIMATION_UNAVAILABLE');
  assert.equal(ev.can_confirm, false);
});

// ============================================================================
// 10. Service-Area & Pricing Input Validation
// ============================================================================

test('10a. Service-area validation rejects out-of-radius pins and >480 road miles', () => {
  // Out-of-radius pin (Los Angeles)
  const la = validateServiceArea({
    pricingMode: 'distance',
    pickupLat: 36.1627,
    pickupLng: -86.7816,
    dropoffLat: 34.0522,
    dropoffLng: -118.2437,
    distanceMiles: 2000,
  });
  assert.equal(la.valid, false);

  // Distance > 480 road miles even without pins
  const tooFar = validateServiceArea({
    pricingMode: 'distance',
    pickupLat: null,
    pickupLng: null,
    dropoffLat: null,
    dropoffLng: null,
    distanceMiles: 520,
  });
  assert.equal(tooFar.valid, false);

  // Valid Nashville -> Franklin
  const valid = validateServiceArea({
    pricingMode: 'distance',
    pickupLat: 36.1627,
    pickupLng: -86.7816,
    dropoffLat: 35.9251,
    dropoffLng: -86.8689,
    distanceMiles: 21.5,
  });
  assert.equal(valid.valid, true);
});

test('10b. Pricing update validation rejects negative/NaN/out-of-range values and accepts valid config', () => {
  assert.equal(
    validatePricingUpdate({
      p2p_base_fare: -10,
      p2p_per_mile: 3,
      p2p_min_fare: 50,
      hourly_rate: 65,
      hourly_min_hours: 2,
      min_advance_notice_hours: 2,
    }).ok,
    false
  );

  assert.equal(
    validatePricingUpdate({
      p2p_base_fare: Number.NaN,
      p2p_per_mile: 3,
      p2p_min_fare: 50,
      hourly_rate: 65,
      hourly_min_hours: 2,
      min_advance_notice_hours: 2,
    }).ok,
    false
  );

  assert.equal(
    validatePricingUpdate({
      p2p_base_fare: 25,
      p2p_per_mile: 3,
      p2p_min_fare: 50,
      hourly_rate: 65,
      hourly_min_hours: 2,
      min_advance_notice_hours: 2,
      traffic_safety_multiplier: 5.0,
    }).ok,
    false
  );

  const valid = validatePricingUpdate({
    p2p_base_fare: 25,
    p2p_per_mile: 3.5,
    p2p_min_fare: 55,
    hourly_rate: 75,
    hourly_min_hours: 3,
    min_advance_notice_hours: 2,
    operational_buffer_minutes: 20,
    traffic_safety_multiplier: 1.2,
  });
  assert.equal(valid.ok, true);

  // Estimate calculation sanity check
  const est = calculateEstimate(
    { service_type: 'point_to_point', pricing_mode: 'distance', distance_miles: 20 },
    BASE_PRICING,
    [BASE_ZONE],
    null
  );
  assert.equal(est.ok, true);
  if (est.ok) {
    assert.equal(est.breakdown.estimated_total, 85); // $25 + 20 * $3
  }
});

// ============================================================================
// 11. CSV Export Completeness & Escaping
// ============================================================================

test('11. CSV export includes Driver, Vehicle, Scheduling_Status, Estimated_End_DateTime and quotes commas/quotes', () => {
  const bk = makeBooking({
    reference_code: 'BS-CSV01',
    scheduling_status: 'AVAILABLE',
    driver_name: 'Kyle Blackshere',
    vehicle_name: '2025 Black Chevrolet Suburban',
    pickup_address: '100 Broadway, Suite "A", Nashville, TN',
    admin_notes: 'VIP, gate code 1234',
  });
  const csv = formatBookingsCsv([bk]);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0], BOOKINGS_CSV_HEADERS.join(','));
  assert.match(lines[0], /Scheduling_Status/);
  assert.match(lines[0], /Estimated_End_DateTime/);
  assert.match(lines[0], /Driver/);
  assert.match(lines[0], /Vehicle/);
  assert.match(lines[1], /Kyle Blackshere/);
  assert.match(lines[1], /2025 Black Chevrolet Suburban/);
  assert.match(lines[1], /"100 Broadway, Suite ""A"", Nashville, TN"/);
  assert.match(lines[1], /"VIP, gate code 1234"/);
});

// ============================================================================
// 12–15. Full-Stack QA Audit Regression Tests (Status Flow, Reopen, Validation)
// ============================================================================

test('12. Strict status transitions reject pending->completed and cancelled->completed with 409', async () => {
  const pendingBk = makeBooking({ id: 70, status: 'pending' });
  const cancelledBk = makeBooking({ id: 71, status: 'cancelled' });
  const { db } = createMockDb({ bookings: [pendingBk, cancelledBk] });
  const env = makeMockEnv(db, {
    ADMIN_PASSWORD: 'secret',
    SESSION_SECRET: 'secret-session-key',
  });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();

  const resPending = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/70', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://blackslate.test' },
      body: JSON.stringify({ status: 'completed' }),
    }),
    env,
    ctx
  );
  assert.equal(resPending.status, 409);

  const resCancelled = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/71', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://blackslate.test' },
      body: JSON.stringify({ status: 'completed' }),
    }),
    env,
    ctx
  );
  assert.equal(resCancelled.status, 409);
});

test('13. Reopening a cancelled manual phone booking (flat_zone_id: null) succeeds and preserves custom fare', async () => {
  const manualBk = makeBooking({
    id: 72,
    status: 'cancelled',
    service_type: 'airport_transfer',
    pricing_mode: 'flat_zone',
    flat_zone_id: null,
    flat_zone_name: null,
    subtotal: 95,
    discount_amount: 0,
    estimated_total: 95,
    voucher_code: null,
  });
  const { db, state } = createMockDb({ bookings: [manualBk] });
  const env = makeMockEnv(db, {
    ADMIN_PASSWORD: 'secret',
    SESSION_SECRET: 'secret-session-key',
  });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();

  const res = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/72', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://blackslate.test' },
      body: JSON.stringify({ status: 'pending' }),
    }),
    env,
    ctx
  );
  assert.equal(res.status, 200);
  assert.equal(state.bookings[0].status, 'pending');
  assert.equal(state.bookings[0].estimated_total, 95);
});

test('14. Admin creation endpoints reject >100% vouchers, negative flat-zone rates, and NaN manual fares', async () => {
  const { db } = createMockDb();
  const env = makeMockEnv(db, {
    ADMIN_PASSWORD: 'secret',
    SESSION_SECRET: 'secret-session-key',
  });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();
  const headers = { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://blackslate.test' };

  const badPct = await worker.fetch(
    new Request('https://blackslate.test/api/admin/vouchers', {
      method: 'POST',
      headers,
      body: JSON.stringify({ code: 'BAD500', discount_type: 'percent', discount_value: 500 }),
    }),
    env,
    ctx
  );
  assert.equal(badPct.status, 400);

  const badMaxUses = await worker.fetch(
    new Request('https://blackslate.test/api/admin/vouchers', {
      method: 'POST',
      headers,
      body: JSON.stringify({ code: 'BADUSE', discount_type: 'percent', discount_value: 10, max_uses: 0 }),
    }),
    env,
    ctx
  );
  assert.equal(badMaxUses.status, 400);

  const badZone = await worker.fetch(
    new Request('https://blackslate.test/api/admin/zones', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Neg Zone', flat_rate: -50 }),
    }),
    env,
    ctx
  );
  assert.equal(badZone.status, 400);

  const badManualFare = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        customer_name: 'Test',
        pickup_address: 'BNA',
        pickup_datetime: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
        estimated_total: -10,
        status: 'pending',
      }),
    }),
    env,
    ctx
  );
  assert.equal(badManualFare.status, 400);
});

test('15. Hourly estimator rejects >12h online charters (prevents unbounded fares)', () => {
  const res = calculateEstimate(
    { service_type: 'hourly_charter', pricing_mode: 'hourly', duration_hours: 500 },
    BASE_PRICING,
    [BASE_ZONE],
    null
  );
  assert.equal(res.ok, false);
  const okRes = calculateEstimate(
    { service_type: 'hourly_charter', pricing_mode: 'hourly', duration_hours: 12 },
    BASE_PRICING,
    [BASE_ZONE],
    null
  );
  assert.equal(okRes.ok, true);
  if (okRes.ok) assert.equal(okRes.breakdown.estimated_total, 780);
});

test('16. SMS/Email cost guardrails enforce GSM-7 1-segment cap, US-only phones, and completion receipt HTML', () => {
  // Unicode middot, em-dash, arrow, emoji stripped/converted so Twilio never bills 70-char UCS-2
  const seg = toGsm7SingleSegment(
    'BlackSlate · Confirmed — BNA → Downtown 🚘 ' + 'A'.repeat(200),
    155
  );
  assert.ok(seg.length <= 155, `Expected <= 155 chars, got ${seg.length}`);
  assert.ok(/^[\x20-\x7E]+$/.test(seg), `Expected pure ASCII GSM-7, got: ${seg}`);

  // US/Canada NANP allowed; international toll-fraud numbers blocked
  assert.equal(normalizeUsPhone('(615) 440-6254'), '+16154406254');
  assert.equal(normalizeUsPhone('+1-615-555-0199'), '+16155550199');
  assert.equal(normalizeUsPhone('+44 7911 123456'), null);
  assert.equal(normalizeUsPhone('+63 917 123 4567'), null);
  assert.equal(normalizeUsPhone('000-000-0000'), null);

  // Completion receipt email escapes untrusted input and embeds verified receipt link
  const bk = makeBooking({
    reference_code: 'BS-COMP01',
    status: 'completed',
    customer_name: '<script>x</script>VIP',
    customer_email: 'vip@example.com',
  });
  const html = buildCompletionEmailHtml(bk, BASE_SETTINGS, 'https://blackslate.test');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('/api/bookings/BS-COMP01/receipt?verify=vip%40example.com'));
});

test('17. PUT /api/admin/vouchers/:id enforces fixed-discount <=$10,000 cap and max_uses >= 1', async () => {
  const { db } = createMockDb({
    vouchers: [
      {
        id: 1,
        code: 'TEST25',
        description: 'Test',
        discount_type: 'fixed',
        discount_value: 25,
        min_fare: 50,
        max_uses: 5,
        uses_count: 0,
        expires_at: null,
        active: 1,
        created_at: '2026-12-20T00:00:00Z',
      },
    ],
  });
  const env = makeMockEnv(db, { ADMIN_PASSWORD: 'secret', SESSION_SECRET: 'secret-session-key' });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();
  const headers = { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://blackslate.test' };

  const huge = await worker.fetch(
    new Request('https://blackslate.test/api/admin/vouchers/1', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ discount_type: 'fixed', discount_value: 999999 }),
    }),
    env,
    ctx
  );
  assert.equal(huge.status, 400);

  const zeroUses = await worker.fetch(
    new Request('https://blackslate.test/api/admin/vouchers/1', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ max_uses: 0 }),
    }),
    env,
    ctx
  );
  assert.equal(zeroUses.status, 400);
});

test('18. PUT /api/admin/fleet/:id and /drivers/:id block hiding/disabling the sole active resource', async () => {
  const { db } = createMockDb();
  const env = makeMockEnv(db, { ADMIN_PASSWORD: 'secret', SESSION_SECRET: 'secret-session-key' });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();
  const headers = { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://blackslate.test' };

  const hideVeh = await worker.fetch(
    new Request('https://blackslate.test/api/admin/fleet/1', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ...BASE_VEHICLE, active: false }),
    }),
    env,
    ctx
  );
  assert.equal(hideVeh.status, 409);

  const disableDrv = await worker.fetch(
    new Request('https://blackslate.test/api/admin/drivers/1', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ...BASE_DRIVER, active: 0 }),
    }),
    env,
    ctx
  );
  assert.equal(disableDrv.status, 409);

  const deleteDrv = await worker.fetch(
    new Request('https://blackslate.test/api/admin/drivers/1', {
      method: 'DELETE',
      headers,
    }),
    env,
    ctx
  );
  assert.equal(deleteDrv.status, 409);
});

test('19. Distance estimator enforces 480-mile service radius (parity with /api/bookings)', () => {
  const overRadius = calculateEstimate(
    {
      service_type: 'point_to_point',
      pricing_mode: 'distance',
      distance_miles: 550,
    },
    BASE_PRICING,
    [BASE_ZONE],
    null,
    null
  );
  assert.equal(overRadius.ok, false);

  const inRadius = calculateEstimate(
    {
      service_type: 'point_to_point',
      pricing_mode: 'distance',
      distance_miles: 200,
    },
    BASE_PRICING,
    [BASE_ZONE],
    null,
    null
  );
  assert.equal(inRadius.ok, true);
});

test('20. Manual phone booking with blank email cannot be verified via public_email and still verifies via last-4 phone', async () => {
  const phoneOnlyBk = makeBooking({
    id: 77,
    reference_code: 'BS-PHONE77',
    customer_email: '',
    customer_phone: '(615) 555-3210',
  });
  const { db } = createMockDb({ bookings: [phoneOnlyBk] });
  const env = makeMockEnv(db);
  const ctx = makeMockCtx();

  // Attempt to look up with Kyle's public website email must be rejected
  const hijack = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference_code: 'BS-PHONE77', contact: BASE_SETTINGS.public_email }),
    }),
    env,
    ctx
  );
  assert.equal(hijack.status, 404);

  // Legitimate rider verifying with last 4 phone digits succeeds
  const valid = await worker.fetch(
    new Request('https://blackslate.test/api/bookings/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference_code: 'BS-PHONE77', contact: '3210' }),
    }),
    env,
    ctx
  );
  assert.equal(valid.status, 200);
});

test('21. POST /api/admin/bookings/:id/adjust handles overtime, reroute miles, next-booking conflict warning, and receipt itemization', async () => {
  const trip1 = makeBooking({
    id: 81,
    reference_code: 'BS-ADJ81',
    status: 'confirmed',
    service_type: 'hourly_charter',
    pricing_mode: 'hourly',
    duration_hours: 2,
    pickup_datetime: '2026-12-28T18:00:00.000Z',
    estimated_end_datetime: '2026-12-28T20:00:00.000Z',
    pickup_address: 'Downtown Nashville, TN',
    dropoff_address: 'Downtown Nashville, TN',
    subtotal: 130,
    discount_amount: 0,
    estimated_total: 130,
  });
  // Next confirmed booking starts at 21:00Z — extending trip1 by +90 min (to 21:30Z) must trigger conflict warning!
  const trip2 = makeBooking({
    id: 82,
    reference_code: 'BS-NEXT82',
    status: 'confirmed',
    pickup_datetime: '2026-12-28T21:00:00.000Z',
    estimated_end_datetime: '2026-12-28T22:30:00.000Z',
    pickup_address: 'Nashville International Airport (BNA)',
    dropoff_address: 'Franklin, TN',
  });

  const { db, state } = createMockDb({ bookings: [trip1, trip2] });
  const env = makeMockEnv(db, { ADMIN_PASSWORD: 'secret', SESSION_SECRET: 'secret-session-key' });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();
  const headers = { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://blackslate.test' };

  // 1. Dry-run preview for +90 min extension -> $97.50 suggested AND flags conflict with BS-NEXT82 without mutating DB
  const previewRes = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/81/adjust', {
      method: 'POST',
      headers,
      body: JSON.stringify({ dry_run: true, extra_minutes: 90 }),
    }),
    env,
    ctx
  );
  assert.equal(previewRes.status, 200);
  const previewJson = (await previewRes.json()) as {
    ok: boolean;
    preview: { suggested_amount: number; new_total: number; has_conflict: boolean };
  };
  assert.equal(previewJson.preview.suggested_amount, 97.5);
  assert.equal(previewJson.preview.new_total, 227.5);
  assert.equal(previewJson.preview.has_conflict, true);
  assert.equal(state.bookings[0].estimated_total, 130, 'Dry run must not mutate DB');

  // 2. Apply +30 min overtime + reroute to Franklin (+10 mi) on HOURLY charter -> $32.50 overtime + $30.00 mileage ($3/mi) -> +$62.50 -> $192.50
  const applyRes = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/81/adjust', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        extra_minutes: 30,
        new_dropoff_address: 'Franklin, TN',
        extra_miles: 10,
        note: 'Client added +30m & changed drop-off to Franklin',
      }),
    }),
    env,
    ctx
  );
  assert.equal(applyRes.status, 200);
  const applyJson = (await applyRes.json()) as {
    ok: boolean;
    booking: BookingRecord;
    preview: { is_hourly: boolean; mileage_fee: number; time_fee: number };
  };
  assert.equal(applyJson.preview.is_hourly, true);
  assert.equal(applyJson.preview.mileage_fee, 30, 'Hourly charter reroute charges per-mile rate on added distance');
  assert.equal(applyJson.preview.time_fee, 32.5);
  assert.equal(applyJson.booking.dropoff_address, 'Franklin, TN');
  assert.equal(applyJson.booking.adjustment_amount, 62.5);
  assert.equal(applyJson.booking.estimated_total, 192.5);

  // 3. Verify Corporate Receipt HTML itemizes the in-trip adjustment & new total
  const receiptHtml = renderCorporateReceiptHtml(applyJson.booking, BASE_SETTINGS);
  assert.ok(receiptHtml.includes('In-Trip Adjustment'));
  assert.ok(receiptHtml.includes('Client added +30m &amp; changed drop-off to Franklin'));
  assert.ok(receiptHtml.includes('+$62.50'));
  assert.ok(receiptHtml.includes('$192.50'));
});

test('22. Point-to-Point reroute charges mileage fairly (replace vs extra_stop + extra wait time)', async () => {
  const p2pTrip = makeBooking({
    id: 91,
    reference_code: 'BS-P2P91',
    status: 'confirmed',
    service_type: 'point_to_point',
    pricing_mode: 'distance',
    distance_miles: 10,
    pickup_datetime: '2026-12-29T18:00:00.000Z',
    estimated_end_datetime: '2026-12-29T18:45:00.000Z',
    pickup_address: 'Nashville International Airport (BNA)',
    dropoff_address: 'Downtown Nashville, TN',
    subtotal: 55,
    discount_amount: 0,
    estimated_total: 55,
  });

  const { db } = createMockDb({ bookings: [p2pTrip] });
  const env = makeMockEnv(db, { ADMIN_PASSWORD: 'secret', SESSION_SECRET: 'secret-session-key' });
  const cookie = (await createSessionCookie(env, true)).split(';')[0];
  const ctx = makeMockCtx();
  const headers = { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://blackslate.test' };

  // P2P reroute with +10 added miles + 15 min extra wait -> $30.00 mileage + $16.25 wait = +$46.25 -> $101.25
  const res = await worker.fetch(
    new Request('https://blackslate.test/api/admin/bookings/91/adjust', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        reroute_mode: 'extra_stop',
        new_dropoff_address: 'Franklin, TN',
        extra_miles: 10,
        extra_minutes: 15,
      }),
    }),
    env,
    ctx
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    ok: boolean;
    booking: BookingRecord;
    preview: { is_hourly: boolean; reroute_mode: string; mileage_fee: number; time_fee: number };
  };
  assert.equal(body.preview.is_hourly, false);
  assert.equal(body.preview.reroute_mode, 'extra_stop');
  assert.equal(body.preview.mileage_fee, 30);
  assert.equal(body.preview.time_fee, 16.25);
  assert.equal(body.booking.estimated_total, 101.25);
});

test('23. Flat BNA zone booking rejects non-BNA pickup/drop-off pairs and accepts BNA endpoints', () => {
  // Neither endpoint is BNA -> blocked (must use Point-to-Point)
  const invalid = validateFlatZoneBnaEndpoint({
    pricingMode: 'flat_zone',
    pickupAddress: '2664, Albion Street, Nashville',
    dropoffAddress: '6512, Premier Drive, Charlotte Park',
    pickupLat: 36.16542,
    pickupLng: -86.81736,
    dropoffLat: 36.14601,
    dropoffLng: -86.87777,
  });
  assert.equal(invalid.valid, false);
  assert.match(invalid.error || '', /Point-to-Point/i);

  // Arriving at BNA -> valid
  const arriving = validateFlatZoneBnaEndpoint({
    pricingMode: 'flat_zone',
    pickupAddress: 'Nashville International Airport (BNA)',
    dropoffAddress: '6512, Premier Drive, Charlotte Park',
    pickupLat: 36.1263,
    pickupLng: -86.6774,
    dropoffLat: 36.14601,
    dropoffLng: -86.87777,
  });
  assert.equal(arriving.valid, true);

  // Departing to BNA -> valid
  const departing = validateFlatZoneBnaEndpoint({
    pricingMode: 'flat_zone',
    pickupAddress: 'Franklin, TN',
    dropoffAddress: 'Nashville International Airport (BNA)',
    pickupLat: 35.9251,
    pickupLng: -86.8689,
    dropoffLat: 36.1263,
    dropoffLng: -86.6774,
  });
  assert.equal(departing.valid, true);
});
