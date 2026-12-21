import {
  checkTimeSlotAvailability,
  computePublicBusySlots,
  estimateTripDurationMinutes,
} from './lib/availability';
import {
  checkLoginRateLimit,
  checkPublicRateLimit,
  clearLoginRateLimit,
  clearPublicRateLimit,
  clearSessionCookie,
  createSessionCookie,
  getClientIp,
  isAuthenticatedAdmin,
  recordFailedLogin,
  recordPublicRateLimitFailure,
  revokeSessionToken,
  verifyAdminPassword,
  verifySameOrigin,
} from './lib/auth';
import {
  dispatchBookingNotifications,
  getCostGuardrailCaps,
  getDailyDispatchSentCount,
  notifyBookingStatusChange,
} from './lib/dispatch';
import {
  formatBookingsCsv,
  validatePricingUpdate,
  validateReturnLegTiming,
} from './lib/export';
import { generateBookingIcs } from './lib/ics';
import { renderCorporateReceiptHtml } from './lib/receipt';
import { createRoadRouteEstimator } from './lib/routing';
import { evaluateBookingSchedule } from './lib/scheduling';
import {
  calculateEstimate,
  generateBookingReference,
  validateAdvanceNotice,
  validateFlatZoneBnaEndpoint,
  validateServiceArea,
} from './lib/pricing';
import type {
  AirportPickupStyle,
  AppEnv,
  BlackoutSlot,
  BookingRecord,
  BookingStatus,
  DriverRecord,
  EstimateRequest,
  FlatZone,
  FleetVehicle,
  PricingConfig,
  PricingMode,
  SchedulingEvaluation,
  ServiceType,
  SiteSettings,
  TripAdjustmentEntry,
  Voucher,
} from './types';

const PUBLIC_EDGE_CACHE_CONTROL = 'public, max-age=15, s-maxage=30, stale-while-revalidate=60';

function getEdgeCache(): Cache | null {
  try {
    const c = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    return c || null;
  } catch {
    return null;
  }
}

async function purgePublicEdgeCaches(origin: string): Promise<void> {
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    await Promise.all([
      cache.delete(new Request(`${origin}/api/config`, { method: 'GET' })),
      cache.delete(new Request(`${origin}/api/availability`, { method: 'GET' })),
    ]);
  } catch {
    // Non-fatal in local/test runtimes
  }
}

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

const MAX_JSON_BODY_BYTES = 65536; // 64 KiB
const MAX_MEDIA_UPLOAD_BYTES = 921600; // 900 KiB compressed fleet image cap

function detectImageMimeFromBytes(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function sanitizeFleetImageUrl(raw?: string | null): string | null {
  const val = String(raw || '').trim();
  if (!val) return '/assets/suburban-hero.jpg?v=20261221bench';
  if (val.length > 512 || /[\r\n<>"'`]/.test(val)) return null;
  if (val.startsWith('/assets/') || val.startsWith('/api/media/') || val.startsWith('https://')) {
    return val;
  }
  return null;
}

const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://unpkg.com https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://unpkg.com",
  "connect-src 'self' https://photon.komoot.io https://nominatim.openstreetmap.org https://router.project-osrm.org",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const API_CSP = "default-src 'none'; frame-ancestors 'none'";

function withSecurityHeaders(response: Response, isHttps: boolean, isApi: boolean): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=()');
  if (isHttps) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  const ct = (headers.get('Content-Type') || '').toLowerCase();
  if (!headers.has('Content-Security-Policy')) {
    if (ct.includes('text/html')) {
      headers.set('Content-Security-Policy', HTML_CSP);
    } else if (isApi) {
      headers.set('Content-Security-Policy', API_CSP);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function parseJsonBody<T>(request: Request): Promise<T | null> {
  try {
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
      return null;
    }
    const raw = await request.text();
    if (raw.length > MAX_JSON_BODY_BYTES) {
      return null;
    }
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function getSettings(db: D1Database): Promise<SiteSettings> {
  const row = await db.prepare('SELECT * FROM site_settings WHERE id = 1').first<SiteSettings>();
  if (!row) {
    throw new Error('Site settings not initialized. Run D1 migrations first.');
  }
  return row;
}

async function getPricing(db: D1Database): Promise<PricingConfig> {
  const row = await db.prepare('SELECT * FROM pricing_config WHERE id = 1').first<PricingConfig>();
  if (!row) {
    throw new Error('Pricing configuration not initialized. Run D1 migrations first.');
  }
  return row;
}

async function getFlatZones(db: D1Database, onlyActive = false): Promise<FlatZone[]> {
  const sql = onlyActive
    ? 'SELECT * FROM flat_zones WHERE active = 1 ORDER BY sort_order ASC, id ASC'
    : 'SELECT * FROM flat_zones ORDER BY sort_order ASC, id ASC';
  const res = await db.prepare(sql).all<FlatZone>();
  return res.results || [];
}

async function getFleet(db: D1Database, onlyActive = false): Promise<FleetVehicle[]> {
  const sql = onlyActive
    ? 'SELECT * FROM fleet WHERE active = 1 ORDER BY id ASC'
    : 'SELECT * FROM fleet ORDER BY id ASC';
  const res = await db.prepare(sql).all<FleetVehicle>();
  return res.results || [];
}

async function getDrivers(db: D1Database, onlyActive = false): Promise<DriverRecord[]> {
  try {
    const sql = onlyActive
      ? 'SELECT * FROM drivers WHERE active = 1 ORDER BY id ASC'
      : 'SELECT * FROM drivers ORDER BY id ASC';
    const res = await db.prepare(sql).all<DriverRecord>();
    return res.results || [];
  } catch {
    return [];
  }
}

async function getUpcomingConfirmedBookingsFull(db: D1Database): Promise<BookingRecord[]> {
  try {
    const cutoffIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const res = await db
      .prepare(
        `SELECT * FROM bookings
         WHERE status = 'confirmed' AND pickup_datetime >= ?
         ORDER BY pickup_datetime ASC`
      )
      .bind(cutoffIso)
      .all<BookingRecord>();
    return res.results || [];
  } catch {
    return [];
  }
}

async function persistSchedulingEvaluation(
  db: D1Database,
  bookingId: number,
  ev: SchedulingEvaluation
): Promise<void> {
  await db
    .prepare(
      `UPDATE bookings
       SET estimated_end_datetime = ?,
           scheduling_status = ?,
           scheduling_evaluation_json = ?,
           scheduling_evaluated_at = ?,
           route_distance_miles = COALESCE(?, route_distance_miles),
           route_duration_minutes = COALESCE(?, route_duration_minutes),
           route_provider = COALESCE(?, route_provider),
           route_calculated_at = COALESCE(?, route_calculated_at)
       WHERE id = ?`
    )
    .bind(
      ev.estimated_end_datetime,
      ev.outcome,
      JSON.stringify(ev),
      ev.evaluated_at,
      ev.route_distance_miles,
      ev.route_duration_minutes,
      ev.route_provider,
      ev.route_calculated_at,
      bookingId
    )
    .run();
}

/**
 * Recalculates scheduling evaluations for pending/confirmed bookings affected
 * by a schedule, location, assignment, or status change (never silently alters assignments).
 */
async function recalculateAffectedBookings(
  env: AppEnv,
  changed: BookingRecord,
  previous?: BookingRecord | null
): Promise<void> {
  try {
    const [pricing, drivers, fleet, blackouts, confirmed] = await Promise.all([
      getPricing(env.DB),
      getDrivers(env.DB, false),
      getFleet(env.DB, false),
      getUpcomingBlackouts(env.DB),
      getUpcomingConfirmedBookingsFull(env.DB),
    ]);

    const affectedDriverIds = new Set<number>();
    const affectedVehicleIds = new Set<number>();
    if (changed.driver_id) affectedDriverIds.add(changed.driver_id);
    if (changed.vehicle_id) affectedVehicleIds.add(changed.vehicle_id);
    if (previous?.driver_id) affectedDriverIds.add(previous.driver_id);
    if (previous?.vehicle_id) affectedVehicleIds.add(previous.vehicle_id);

    const anchorMs = new Date(changed.pickup_datetime).getTime();
    const prevAnchorMs = previous ? new Date(previous.pickup_datetime).getTime() : anchorMs;
    const minWindow = Math.min(anchorMs, prevAnchorMs) - 24 * 3600 * 1000;
    const maxWindow = Math.max(anchorMs, prevAnchorMs) + 24 * 3600 * 1000;

    const candidatesRes = await env.DB.prepare(
      `SELECT * FROM bookings
       WHERE status IN ('pending', 'confirmed')
         AND id != ?
         AND pickup_datetime >= ?
         AND pickup_datetime <= ?
       ORDER BY pickup_datetime ASC`
    )
      .bind(changed.id, new Date(minWindow).toISOString(), new Date(maxWindow).toISOString())
      .all<BookingRecord>();

    const candidates = (candidatesRes.results || []).filter(
      (b) =>
        (b.driver_id && affectedDriverIds.has(b.driver_id)) ||
        (b.vehicle_id && affectedVehicleIds.has(b.vehicle_id)) ||
        (!b.driver_id && !b.vehicle_id)
    );

    const routeEstimator = createRoadRouteEstimator({ googleMapsApiKey: env.GOOGLE_MAPS_API_KEY });
    for (const bk of candidates) {
      const ev = await evaluateBookingSchedule({
        candidate: bk,
        existingConfirmedBookings: confirmed,
        blackouts,
        drivers,
        vehicles: fleet,
        config: {
          operational_buffer_minutes: pricing.operational_buffer_minutes,
          traffic_safety_multiplier: pricing.traffic_safety_multiplier,
        },
        routeEstimator,
      });
      await persistSchedulingEvaluation(env.DB, bk.id, ev);
    }
  } catch {
    // Non-fatal background recalculation
  }
}

async function getVoucherByCode(db: D1Database, code?: string | null): Promise<Voucher | null> {
  const cleaned = (code || '').trim().toUpperCase();
  if (!cleaned) return null;
  return await db.prepare('SELECT * FROM vouchers WHERE UPPER(code) = ?').bind(cleaned).first<Voucher>();
}

async function getUpcomingBlackouts(db: D1Database): Promise<BlackoutSlot[]> {
  try {
    const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const res = await db
      .prepare(`SELECT * FROM blackout_slots WHERE end_datetime >= ? ORDER BY start_datetime ASC`)
      .bind(cutoffIso)
      .all<BlackoutSlot>();
    return res.results || [];
  } catch {
    return [];
  }
}

async function getUpcomingConfirmedBookings(
  db: D1Database
): Promise<
  Array<
    Pick<BookingRecord, 'pickup_datetime' | 'pricing_mode' | 'duration_hours' | 'distance_miles'> & {
      estimated_end_datetime?: string | null;
    }
  >
> {
  try {
    const cutoffIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const res = await db
      .prepare(
        `SELECT pickup_datetime, estimated_end_datetime, pricing_mode, duration_hours, distance_miles
         FROM bookings
         WHERE status = 'confirmed' AND pickup_datetime >= ?
         ORDER BY pickup_datetime ASC`
      )
      .bind(cutoffIso)
      .all<
        Pick<BookingRecord, 'pickup_datetime' | 'pricing_mode' | 'duration_hours' | 'distance_miles'> & {
          estimated_end_datetime?: string | null;
        }
      >();
    return res.results || [];
  } catch {
    return [];
  }
}

function matchesContact(booking: BookingRecord, contact: string): boolean {
  const cleaned = contact.trim().toLowerCase();
  if (!cleaned) return false;
  const storedEmail = (booking.customer_email || '').trim().toLowerCase();
  if (storedEmail.length > 0 && storedEmail === cleaned) return true;
  const inputDigits = cleaned.replace(/\D/g, '');
  const phoneDigits = (booking.customer_phone || '').replace(/\D/g, '');
  if (inputDigits.length >= 4 && phoneDigits.length >= 4 && phoneDigits.endsWith(inputDigits.slice(-4))) return true;
  return false;
}

function sanitizePublicSettings(s: SiteSettings) {
  return {
    business_name: s.business_name,
    tagline: s.tagline,
    public_phone: s.public_phone,
    public_email: s.public_email,
    operating_hours: s.operating_hours,
    service_area: s.service_area,
    airport_pickup_styles: s.airport_pickup_styles,
    cancellation_policy: s.cancellation_policy,
    wait_time_policy: s.wait_time_policy,
    payment_policy: s.payment_policy,
    executive_bio: s.executive_bio,
  };
}

export default {
  async fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const isHttps = url.protocol === 'https:';
    const isApi = url.pathname.startsWith('/api/');
    const res = await handleRequest(request, env, ctx, url, isHttps);
    // Purge public edge caches AFTER admin mutations succeed so readers never re-cache stale pre-mutation state
    if (
      url.pathname.startsWith('/api/admin/') &&
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      res.ok
    ) {
      ctx.waitUntil(purgePublicEdgeCaches(url.origin));
    }
    return withSecurityHeaders(res, isHttps, isApi);
  },
} satisfies ExportedHandler<AppEnv>;

async function handleRequest(
  request: Request,
  env: AppEnv,
  ctx: ExecutionContext,
  url: URL,
  isHttps: boolean
): Promise<Response> {
  const { pathname } = url;
  const method = request.method.toUpperCase();

    try {
      // =====================================================================
      // PUBLIC API
      // =====================================================================
      if (pathname === '/api/health' && method === 'GET') {
        return json({ ok: true, service: 'blackslate-transportation', timestamp: new Date().toISOString() });
      }

      if (pathname === '/api/contact.vcf' && method === 'GET') {
        const s = await getSettings(env.DB);
        const appUrl = env.APP_URL || 'https://blackslate-transportation.builtbyjstin.workers.dev';
        const vcf = [
          'BEGIN:VCARD',
          'VERSION:3.0',
          'N:Blackshere;Kyle;;;',
          `FN:Kyle Blackshere — ${s.business_name}`,
          `ORG:${s.business_name}`,
          'TITLE:Private Executive Chauffeur',
          `TEL;TYPE=CELL,VOICE:${s.public_phone}`,
          `EMAIL;TYPE=INTERNET:${s.public_email}`,
          'ADR;TYPE=WORK:;;Nashville;TN;;USA',
          `URL:${appUrl}`,
          `NOTE:Private Executive Chauffeur Service · 2025 Black Chevrolet Suburban · ${s.operating_hours}`,
          'END:VCARD',
        ].join('\r\n');
        return new Response(vcf, {
          status: 200,
          headers: {
            'Content-Type': 'text/vcard; charset=utf-8',
            'Content-Disposition': 'attachment; filename="BlackSlate-Transportation.vcf"',
            'Cache-Control': 'no-store',
          },
        });
      }

      if (pathname === '/api/config' && method === 'GET') {
        const cache = getEdgeCache();
        const cacheKey = new Request(`${url.origin}/api/config`, { method: 'GET' });
        if (cache) {
          const cached = await cache.match(cacheKey);
          if (cached) {
            const hit = new Response(cached.body, cached);
            hit.headers.set('X-Cache', 'HIT');
            return hit;
          }
        }
        const [settings, pricing, zones, fleet, drivers, blackouts, confirmedBookings] = await Promise.all([
          getSettings(env.DB),
          getPricing(env.DB),
          getFlatZones(env.DB, true),
          getFleet(env.DB, true),
          getDrivers(env.DB, true),
          getUpcomingBlackouts(env.DB),
          getUpcomingConfirmedBookings(env.DB),
        ]);
        const activeFleetCount = Math.max(1, fleet.length);
        const activeDriversCount = Math.max(1, drivers.length);
        const effectiveCapacity = Math.max(1, Math.min(activeFleetCount, activeDriversCount));
        const busySlots = computePublicBusySlots(
          confirmedBookings,
          blackouts,
          effectiveCapacity,
          pricing.operational_buffer_minutes
        );
        const res = json(
          {
            settings: sanitizePublicSettings(settings),
            pricing,
            flat_zones: zones,
            fleet: fleet.map((v) => ({
              ...v,
              amenities: safeParseJsonArray(v.amenities_json),
            })),
            active_fleet_count: effectiveCapacity,
            blackouts: blackouts.map((b) => ({
              id: b.id,
              start_datetime: b.start_datetime,
              end_datetime: b.end_datetime,
              reason: b.reason,
            })),
            busy_slots: busySlots,
            features: {
              google_maps_enabled: Boolean(env.GOOGLE_MAPS_API_KEY),
              sms_enabled: settings.sms_enabled === 1,
              email_enabled: settings.email_enabled === 1,
            },
          },
          200,
          { 'Cache-Control': PUBLIC_EDGE_CACHE_CONTROL, 'X-Cache': 'MISS' }
        );
        if (cache) {
          ctx.waitUntil(cache.put(cacheKey, res.clone()));
        }
        return res;
      }

      // --- PUBLIC SERVE UPLOADED FLEET MEDIA (Immutable Edge-Cached Image) ---
      const mediaMatch = pathname.match(/^\/api\/media\/([a-zA-Z0-9_-]{8,64}\.(?:jpg|png|webp))$/);
      if (mediaMatch && method === 'GET') {
        const mediaId = mediaMatch[1];
        const cache = getEdgeCache();
        const cacheKey = new Request(`${url.origin}/api/media/${mediaId}`, { method: 'GET' });
        if (cache) {
          const cached = await cache.match(cacheKey);
          if (cached) {
            const hit = new Response(cached.body, cached);
            hit.headers.set('X-Cache', 'HIT');
            return hit;
          }
        }
        const row = await env.DB.prepare('SELECT mime_type, data_b64 FROM media_assets WHERE id = ?')
          .bind(mediaId)
          .first<{ mime_type: string; data_b64: string }>();
        if (!row) {
          return json({ ok: false, error: 'Image not found.' }, 404);
        }
        const bytes = base64ToUint8(row.data_b64);
        const res = new Response(bytes.buffer as ArrayBuffer, {
          status: 200,
          headers: {
            'Content-Type': row.mime_type,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
            'X-Cache': 'MISS',
          },
        });
        if (cache) {
          ctx.waitUntil(cache.put(cacheKey, res.clone()));
        }
        return res;
      }

      if (pathname === '/api/availability' && method === 'GET') {
        const cache = getEdgeCache();
        const cacheKey = new Request(`${url.origin}/api/availability`, { method: 'GET' });
        if (cache) {
          const cached = await cache.match(cacheKey);
          if (cached) {
            const hit = new Response(cached.body, cached);
            hit.headers.set('X-Cache', 'HIT');
            return hit;
          }
        }
        const [pricing, fleet, drivers, blackouts, confirmedBookings] = await Promise.all([
          getPricing(env.DB),
          getFleet(env.DB, true),
          getDrivers(env.DB, true),
          getUpcomingBlackouts(env.DB),
          getUpcomingConfirmedBookings(env.DB),
        ]);
        const effectiveCapacity = Math.max(1, Math.min(Math.max(1, fleet.length), Math.max(1, drivers.length)));
        const busySlots = computePublicBusySlots(
          confirmedBookings,
          blackouts,
          effectiveCapacity,
          pricing.operational_buffer_minutes
        );
        const res = json(
          {
            ok: true,
            active_fleet_count: effectiveCapacity,
            busy_slots: busySlots,
          },
          200,
          { 'Cache-Control': PUBLIC_EDGE_CACHE_CONTROL, 'X-Cache': 'MISS' }
        );
        if (cache) {
          ctx.waitUntil(cache.put(cacheKey, res.clone()));
        }
        return res;
      }

      if (pathname === '/api/distance' && method === 'POST') {
        if (!env.GOOGLE_MAPS_API_KEY) {
          return json({ ok: false, error: 'Automatic distance lookup is not enabled; enter estimated miles manually.' }, 400);
        }
        const clientIp = getClientIp(request);
        const rate = await checkPublicRateLimit(env.DB, 'distance', clientIp);
        if (!rate.allowed) {
          return json(
            { ok: false, error: 'Too many distance lookup requests. Please wait a few minutes or enter miles manually.' },
            429,
            { 'Retry-After': String(rate.retryAfterSeconds || 900) }
          );
        }
        const body = await parseJsonBody<{ origin?: string; destination?: string }>(request);
        if (!body?.origin?.trim() || !body?.destination?.trim()) {
          return json({ ok: false, error: 'Origin and destination are required.' }, 400);
        }
        await recordPublicRateLimitFailure(env.DB, 'distance', clientIp);
        const gmUrl = new URL('https://maps.googleapis.com/maps/api/distancematrix/json');
        gmUrl.searchParams.set('origins', body.origin.trim());
        gmUrl.searchParams.set('destinations', body.destination.trim());
        gmUrl.searchParams.set('units', 'imperial');
        gmUrl.searchParams.set('key', env.GOOGLE_MAPS_API_KEY);

        const gmRes = await fetch(gmUrl.toString());
        const gmData = (await gmRes.json()) as {
          rows?: Array<{
            elements?: Array<{
              status?: string;
              distance?: { value: number; text: string };
              duration?: { value: number; text: string };
            }>;
          }>;
        };
        const el = gmData.rows?.[0]?.elements?.[0];
        if (!el || el.status !== 'OK' || !el.distance) {
          return json({ ok: false, error: 'Could not calculate route distance. Please check addresses or enter miles manually.' }, 400);
        }
        const miles = Math.round((el.distance.value / 1609.344) * 10) / 10;
        return json({
          ok: true,
          miles,
          distance_text: el.distance.text,
          duration_text: el.duration?.text || null,
        });
      }

      if (pathname === '/api/estimate' && method === 'POST') {
        const body = await parseJsonBody<EstimateRequest & { round_trip?: boolean }>(request);
        if (!body) return json({ ok: false, error: 'Invalid JSON request body.' }, 400);

        const [pricing, zones, voucher] = await Promise.all([
          getPricing(env.DB),
          getFlatZones(env.DB, true),
          getVoucherByCode(env.DB, body.voucher_code),
        ]);

        const est = calculateEstimate(body, pricing, zones, voucher, body.voucher_code);
        if (!est.ok) return json({ ok: false, error: est.error }, 400);

        if (body.round_trip && body.pricing_mode !== 'hourly') {
          const singleSub = est.breakdown.subtotal;
          const combinedSub = Math.round(singleSub * 2 * 100) / 100;
          let discount = 0;
          let appliedVoucher = est.breakdown.voucher_applied;
          let voucherError = est.breakdown.voucher_error;

          // Re-evaluate voucher against combined round-trip subtotal when single leg was below min_fare
          if (!appliedVoucher && voucher && body.voucher_code?.trim()) {
            const nowMs = Date.now();
            const notExpired = !voucher.expires_at || new Date(voucher.expires_at).getTime() >= nowMs;
            const underLimit = voucher.max_uses === null || voucher.uses_count < voucher.max_uses;
            if (voucher.active === 1 && notExpired && underLimit && combinedSub >= voucher.min_fare) {
              appliedVoucher = {
                code: voucher.code,
                description: voucher.description,
                discount_type: voucher.discount_type,
                discount_value: voucher.discount_value,
              };
              voucherError = null;
            }
          }

          if (appliedVoucher) {
            discount =
              appliedVoucher.discount_type === 'percent'
                ? Math.round(combinedSub * (appliedVoucher.discount_value / 100) * 100) / 100
                : Math.round(Math.min(combinedSub, appliedVoucher.discount_value) * 100) / 100;
          }
          const combinedTotal = Math.round(Math.max(0, combinedSub - discount) * 100) / 100;
          const items = [
            { label: 'Outbound Leg', amount: singleSub },
            { label: 'Return Leg (Round-Trip)', amount: singleSub },
          ];
          if (appliedVoucher && discount > 0) {
            items.push({
              label: `Promo Code ${appliedVoucher.code}`,
              amount: -discount,
            });
          }
          return json({
            ok: true,
            estimate: {
              ...est.breakdown,
              subtotal: combinedSub,
              discount_amount: discount,
              estimated_total: combinedTotal,
              voucher_applied: appliedVoucher,
              voucher_error: voucherError,
              line_items: items,
            },
          });
        }

        return json({ ok: true, estimate: est.breakdown });
      }

      if (pathname === '/api/bookings' && method === 'POST') {
        const clientIp = getClientIp(request);
        const bkRate = await checkPublicRateLimit(env.DB, 'booking_create', clientIp);
        if (!bkRate.allowed) {
          return json(
            { ok: false, error: 'Too many booking requests from this network. Please wait a few minutes or call (615) 440-6254.' },
            429,
            { 'Retry-After': String(bkRate.retryAfterSeconds || 900) }
          );
        }
        const body = await parseJsonBody<{
          service_type?: ServiceType;
          pricing_mode?: PricingMode;
          flat_zone_id?: number | null;
          pickup_address?: string;
          dropoff_address?: string | null;
          pickup_lat?: number | null;
          pickup_lng?: number | null;
          dropoff_lat?: number | null;
          dropoff_lng?: number | null;
          distance_miles?: number | null;
          duration_hours?: number | null;
          pickup_datetime?: string;
          airport_code?: string | null;
          flight_number?: string | null;
          airport_pickup_style?: AirportPickupStyle | null;
          vehicle_id?: number | null;
          passengers?: number;
          luggage?: number;
          customer_name?: string;
          customer_email?: string;
          customer_phone?: string;
          special_requests?: string | null;
          voucher_code?: string | null;
          round_trip?: boolean;
          return_datetime?: string | null;
        }>(request);

        if (!body) return json({ ok: false, error: 'Invalid booking payload.' }, 400);

        const validServices: ServiceType[] = [
          'airport_transfer',
          'point_to_point',
          'hourly_charter',
          'corporate',
          'event',
        ];
        const validModes: PricingMode[] = ['flat_zone', 'distance', 'hourly'];

        if (!body.service_type || !validServices.includes(body.service_type)) {
          return json({ ok: false, error: 'Please select a valid service type.' }, 400);
        }
        if (!body.pricing_mode || !validModes.includes(body.pricing_mode)) {
          return json({ ok: false, error: 'Please select a valid pricing mode.' }, 400);
        }
        if (!body.pickup_address?.trim()) {
          return json({ ok: false, error: 'Pickup address is required.' }, 400);
        }
        if ((body.pricing_mode === 'distance' || body.pricing_mode === 'flat_zone') && !body.dropoff_address?.trim()) {
          return json({ ok: false, error: 'Drop-off address is required for this trip type.' }, 400);
        }
        const bnaEndpointCheck = validateFlatZoneBnaEndpoint({
          pricingMode: body.pricing_mode,
          pickupAddress: body.pickup_address.trim(),
          dropoffAddress: body.dropoff_address?.trim() || null,
          pickupLat: body.pickup_lat ?? null,
          pickupLng: body.pickup_lng ?? null,
          dropoffLat: body.dropoff_lat ?? null,
          dropoffLng: body.dropoff_lng ?? null,
        });
        if (!bnaEndpointCheck.valid) {
          return json({ ok: false, error: bnaEndpointCheck.error }, 400);
        }
        if (!body.customer_name?.trim() || !body.customer_email?.trim() || !body.customer_phone?.trim()) {
          return json({ ok: false, error: 'Full name, email, and mobile phone are required.' }, 400);
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.customer_email.trim())) {
          return json({ ok: false, error: 'Please enter a valid email address for your .ics calendar invite.' }, 400);
        }
        if (body.customer_phone.replace(/\D/g, '').length < 10) {
          return json({ ok: false, error: 'Please enter a valid 10-digit mobile number for SMS dispatch alerts.' }, 400);
        }
        if (
          body.customer_name.trim().length > 120 ||
          body.customer_email.trim().length > 160 ||
          body.customer_phone.trim().length > 32 ||
          body.pickup_address.trim().length > 300 ||
          (body.dropoff_address && body.dropoff_address.trim().length > 300) ||
          (body.special_requests && body.special_requests.trim().length > 1000)
        ) {
          return json({ ok: false, error: 'One or more booking fields exceed the maximum allowed length.' }, 400);
        }
        if (!body.pickup_datetime) {
          return json({ ok: false, error: 'Pickup date and time are required.' }, 400);
        }

        const [settings, pricing, zones, fleet, voucher] = await Promise.all([
          getSettings(env.DB),
          getPricing(env.DB),
          getFlatZones(env.DB, true),
          getFleet(env.DB, true),
          getVoucherByCode(env.DB, body.voucher_code),
        ]);

        // Enforce 2-hour minimum advance notice guardrail
        const noticeCheck = validateAdvanceNotice(
          body.pickup_datetime,
          pricing.min_advance_notice_hours
        );
        if (!noticeCheck.valid || !noticeCheck.parsedDate) {
          return json({ ok: false, error: noticeCheck.error }, 400);
        }

        // Enforce Smart Travel-Time & Resource Scheduling Guard (driver + vehicle + road travel + buffer)
        const [blackouts, confirmedBookingsFull, drivers] = await Promise.all([
          getUpcomingBlackouts(env.DB),
          getUpcomingConfirmedBookingsFull(env.DB),
          getDrivers(env.DB, true),
        ]);
        const routeEstimator = createRoadRouteEstimator({ googleMapsApiKey: env.GOOGLE_MAPS_API_KEY });
        const schedConfig = {
          operational_buffer_minutes: pricing.operational_buffer_minutes,
          traffic_safety_multiplier: pricing.traffic_safety_multiplier,
        };

        const requestedVehicleId =
          fleet.find((v) => v.id === Number(body.vehicle_id))?.id ?? fleet[0]?.id ?? null;
        const requestedDriverId = drivers[0]?.id ?? null;

        let outboundEval = await evaluateBookingSchedule({
          candidate: {
            pickup_datetime: noticeCheck.parsedDate.toISOString(),
            pricing_mode: body.pricing_mode,
            duration_hours: body.duration_hours,
            distance_miles: body.distance_miles,
            pickup_address: body.pickup_address.trim(),
            dropoff_address: body.dropoff_address?.trim() || null,
            pickup_lat: body.pickup_lat ?? null,
            pickup_lng: body.pickup_lng ?? null,
            dropoff_lat: body.dropoff_lat ?? null,
            dropoff_lng: body.dropoff_lng ?? null,
            driver_id: requestedDriverId,
            vehicle_id: requestedVehicleId,
            passengers: Number(body.passengers) || 1,
            luggage: Number(body.luggage) || 0,
          },
          existingConfirmedBookings: confirmedBookingsFull,
          blackouts,
          drivers,
          vehicles: fleet,
          config: schedConfig,
          routeEstimator,
        });

        // If original driver/vehicle has a conflict but an alternative pair is available, auto-assign the valid pair
        if (outboundEval.outcome === 'ALTERNATIVE_AVAILABLE' && outboundEval.alternatives.length > 0) {
          const alt = outboundEval.alternatives[0];
          outboundEval = await evaluateBookingSchedule({
            candidate: {
              pickup_datetime: noticeCheck.parsedDate.toISOString(),
              pricing_mode: body.pricing_mode,
              duration_hours: body.duration_hours,
              distance_miles: body.distance_miles,
              pickup_address: body.pickup_address.trim(),
              dropoff_address: body.dropoff_address?.trim() || null,
              pickup_lat: body.pickup_lat ?? null,
              pickup_lng: body.pickup_lng ?? null,
              dropoff_lat: body.dropoff_lat ?? null,
              dropoff_lng: body.dropoff_lng ?? null,
              driver_id: alt.driver_id,
              vehicle_id: alt.vehicle_id,
              passengers: Number(body.passengers) || 1,
              luggage: Number(body.luggage) || 0,
            },
            existingConfirmedBookings: confirmedBookingsFull,
            blackouts,
            drivers,
            vehicles: fleet,
            config: schedConfig,
            routeEstimator,
          });
        }

        if (outboundEval.outcome === 'TIME_OVERLAP' || outboundEval.outcome === 'TRAVEL_CONFLICT') {
          return json(
            {
              ok: false,
              error: `${outboundEval.summary} Please select another time or call ${settings.public_phone}.`,
              scheduling: outboundEval,
            },
            409
          );
        }

        // Pre-validate Round-Trip return leg availability (including non-overlap with outbound leg!)
        let returnEval: SchedulingEvaluation | null = null;
        if (body.round_trip && body.return_datetime && body.pricing_mode !== 'hourly') {
          const retDate = new Date(body.return_datetime);
          if (Number.isNaN(retDate.getTime()) || retDate.getTime() <= noticeCheck.parsedDate.getTime()) {
            return json({ ok: false, error: 'Return pickup date & time must be after your outbound pickup.' }, 400);
          }
          const returnTimingCheck = validateReturnLegTiming(
            outboundEval.estimated_end_datetime,
            retDate,
            pricing.operational_buffer_minutes
          );
          if (!returnTimingCheck.valid) {
            return json({ ok: false, error: returnTimingCheck.error }, 409);
          }
          returnEval = await evaluateBookingSchedule({
            candidate: {
              pickup_datetime: retDate.toISOString(),
              pricing_mode: body.pricing_mode,
              duration_hours: body.duration_hours,
              distance_miles: body.distance_miles,
              pickup_address: body.dropoff_address?.trim() || body.pickup_address.trim(),
              dropoff_address: body.pickup_address.trim(),
              pickup_lat: body.dropoff_lat ?? null,
              pickup_lng: body.dropoff_lng ?? null,
              dropoff_lat: body.pickup_lat ?? null,
              dropoff_lng: body.pickup_lng ?? null,
              driver_id: outboundEval.driver_id,
              vehicle_id: outboundEval.vehicle_id,
              passengers: Number(body.passengers) || 1,
              luggage: Number(body.luggage) || 0,
            },
            existingConfirmedBookings: confirmedBookingsFull,
            blackouts,
            drivers,
            vehicles: fleet,
            config: schedConfig,
            routeEstimator,
          });
          if (returnEval.outcome === 'TIME_OVERLAP' || returnEval.outcome === 'TRAVEL_CONFLICT') {
            return json(
              {
                ok: false,
                error: `Return leg conflict: ${returnEval.summary}`,
                scheduling: returnEval,
              },
              409
            );
          }
        }

        const isRoundTripBooking = Boolean(body.round_trip && body.return_datetime && body.pricing_mode !== 'hourly');
        const est = calculateEstimate(
          {
            service_type: body.service_type,
            pricing_mode: body.pricing_mode,
            flat_zone_id: body.flat_zone_id,
            distance_miles: body.distance_miles,
            duration_hours: body.duration_hours,
            voucher_code: body.voucher_code,
          },
          pricing,
          zones,
          voucher,
          body.voucher_code
        );
        if (!est.ok) {
          return json({ ok: false, error: est.error }, 400);
        }

        // Re-evaluate voucher min_fare against combined round-trip subtotal (matching POST /api/estimate)
        let appliedVoucher = est.breakdown.voucher_applied;
        let outboundDiscount = est.breakdown.discount_amount;
        let outboundTotal = est.breakdown.estimated_total;
        let voucherError = est.breakdown.voucher_error;

        if (isRoundTripBooking && !appliedVoucher && voucher && body.voucher_code?.trim()) {
          const combinedSub = Math.round(est.breakdown.subtotal * 2 * 100) / 100;
          const nowMs = Date.now();
          const notExpired = !voucher.expires_at || new Date(voucher.expires_at).getTime() >= nowMs;
          const underLimit = voucher.max_uses === null || voucher.uses_count < voucher.max_uses;
          if (voucher.active === 1 && notExpired && underLimit && combinedSub >= voucher.min_fare) {
            appliedVoucher = {
              code: voucher.code,
              description: voucher.description,
              discount_type: voucher.discount_type,
              discount_value: voucher.discount_value,
            };
            voucherError = null;
            outboundDiscount =
              appliedVoucher.discount_type === 'percent'
                ? Math.round(est.breakdown.subtotal * (appliedVoucher.discount_value / 100) * 100) / 100
                : Math.round(Math.min(est.breakdown.subtotal, appliedVoucher.discount_value) * 100) / 100;
            outboundTotal = Math.round(Math.max(0, est.breakdown.subtotal - outboundDiscount) * 100) / 100;
          }
        }

        if (body.voucher_code?.trim() && voucherError) {
          return json({ ok: false, error: voucherError }, 400);
        }

        const assignedVehicle =
          fleet.find((v) => v.id === outboundEval.vehicle_id) ||
          fleet.find((v) => v.id === Number(body.vehicle_id)) ||
          fleet[0] ||
          null;
        const assignedDriver =
          drivers.find((d) => d.id === outboundEval.driver_id) || drivers[0] || null;
        const maxPax = assignedVehicle ? Math.max(1, Number(assignedVehicle.max_passengers) || 7) : 7;
        const maxLug = assignedVehicle ? Math.max(0, Number(assignedVehicle.max_luggage) || 6) : 6;
        const rawPax = Number(body.passengers ?? 1);
        const rawLug = Number(body.luggage ?? 0);
        if (!Number.isFinite(rawPax) || rawPax < 1 || rawPax > maxPax) {
          return json(
            {
              ok: false,
              error: `${assignedVehicle ? assignedVehicle.name : 'Our vehicle'} accommodates up to ${maxPax} passengers. For larger groups, please call ${settings.public_phone}.`,
            },
            400
          );
        }
        if (!Number.isFinite(rawLug) || rawLug < 0 || rawLug > maxLug) {
          return json(
            {
              ok: false,
              error: `${assignedVehicle ? assignedVehicle.name : 'Our vehicle'} accommodates up to ${maxLug} luggage bags. For oversized cargo, please call ${settings.public_phone}.`,
            },
            400
          );
        }
        const passengers = Math.round(rawPax);
        const luggage = Math.round(rawLug);

        const referenceCode = generateBookingReference();
        const pickupIso = noticeCheck.parsedDate.toISOString();

        // Prevent accidental duplicate submissions (double-tap / network retry) for same rider & pickup slot
        try {
          const dupRow = await env.DB.prepare(
            `SELECT reference_code FROM bookings
             WHERE LOWER(customer_email) = ?
               AND pickup_datetime = ?
               AND status != 'cancelled'
               AND created_at >= datetime('now', '-5 minutes')
             LIMIT 1`
          )
            .bind(body.customer_email.trim().toLowerCase(), pickupIso)
            .first<{ reference_code: string }>();
          if (dupRow?.reference_code) {
            return json(
              {
                ok: false,
                error: `A reservation for this exact pickup time was already received (Ref ${dupRow.reference_code}). Check /track or call ${settings.public_phone} to make changes.`,
                existing_reference: dupRow.reference_code,
              },
              409
            );
          }
        } catch {
          // Non-fatal in minimal mock DBs
        }

        const toCoord = (v: unknown): number | null => {
          const n = Number(v);
          return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && Math.abs(n) <= 180 ? n : null;
        };

        const pickupLat = toCoord(body.pickup_lat);
        const pickupLng = toCoord(body.pickup_lng);
        const dropoffLat = toCoord(body.dropoff_lat);
        const dropoffLng = toCoord(body.dropoff_lng);

        // Enforce Nashville + 6-hour radius geofence (prevents cross-country / out-of-area bookings even when unpinned)
        const geoCheck = validateServiceArea({
          pricingMode: body.pricing_mode,
          pickupLat,
          pickupLng,
          dropoffLat,
          dropoffLng,
          distanceMiles: outboundEval.route_distance_miles ?? body.distance_miles,
          publicPhone: settings.public_phone,
        });
        if (!geoCheck.valid) {
          return json({ ok: false, error: geoCheck.error }, 400);
        }

        // Atomic conditional voucher redemption (prevents concurrent over-redemption beyond max_uses)
        if (appliedVoucher) {
          const vClaim = await env.DB.prepare(
            `UPDATE vouchers
             SET uses_count = uses_count + 1
             WHERE UPPER(code) = ?
               AND active = 1
               AND (expires_at IS NULL OR expires_at = '' OR datetime(expires_at) > datetime('now'))
               AND (max_uses IS NULL OR uses_count < max_uses)`
          )
            .bind(appliedVoucher.code.toUpperCase())
            .run();
          if (Number(vClaim.meta.changes || 0) === 0) {
            return json(
              { ok: false, error: `Promo code "${appliedVoucher.code}" has reached its redemption limit or is no longer active.` },
              409
            );
          }
        }

        const insertResult = await env.DB.prepare(
          `INSERT INTO bookings (
            reference_code, status, service_type, pricing_mode,
            flat_zone_id, flat_zone_name, pickup_address, dropoff_address,
            pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
            distance_miles, duration_hours, pickup_datetime, estimated_end_datetime,
            airport_code, flight_number, airport_pickup_style,
            vehicle_id, vehicle_name, driver_id, driver_name, passengers, luggage,
            customer_name, customer_email, customer_phone, special_requests,
            voucher_code, subtotal, discount_amount, estimated_total, payment_method,
            scheduling_status, scheduling_evaluation_json, scheduling_evaluated_at,
            route_distance_miles, route_duration_minutes, route_provider, route_calculated_at
          ) VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pay_later_in_person', ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            referenceCode,
            body.service_type,
            body.pricing_mode,
            body.pricing_mode === 'flat_zone' ? Number(body.flat_zone_id) : null,
            est.breakdown.flat_zone_name,
            body.pickup_address.trim(),
            body.dropoff_address?.trim() || null,
            pickupLat,
            pickupLng,
            dropoffLat,
            dropoffLng,
            body.pricing_mode === 'distance' ? Number(body.distance_miles) : null,
            body.pricing_mode === 'hourly' ? Number(body.duration_hours) : null,
            pickupIso,
            outboundEval.estimated_end_datetime,
            body.airport_code?.trim() || (body.service_type === 'airport_transfer' ? 'BNA' : null),
            body.flight_number?.trim() || null,
            body.airport_pickup_style || null,
            assignedVehicle ? assignedVehicle.id : null,
            assignedVehicle ? assignedVehicle.name : '2025 Black Chevrolet Suburban',
            assignedDriver ? assignedDriver.id : null,
            assignedDriver ? assignedDriver.name : null,
            passengers,
            luggage,
            body.customer_name.trim(),
            body.customer_email.trim(),
            body.customer_phone.trim(),
            body.special_requests?.trim() || null,
            appliedVoucher ? appliedVoucher.code : null,
            est.breakdown.subtotal,
            outboundDiscount,
            outboundTotal,
            outboundEval.outcome,
            JSON.stringify(outboundEval),
            outboundEval.evaluated_at,
            outboundEval.route_distance_miles,
            outboundEval.route_duration_minutes,
            outboundEval.route_provider,
            outboundEval.route_calculated_at
          )
          .run();

        const bookingId = Number(insertResult.meta.last_row_id);
        await recordPublicRateLimitFailure(env.DB, 'booking_create', clientIp);
        const createdBooking = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
          .bind(bookingId)
          .first<BookingRecord>();

        let dispatch = { emailStatus: 'pending', smsStatus: 'pending' };
        if (createdBooking) {
          dispatch = await dispatchBookingNotifications(env, createdBooking, settings);
        }

        // Optional Round-Trip Return Leg (auto-swaps pickup <-> dropoff & GPS pins)
        let returnLeg: {
          reference_code: string;
          pickup_datetime: string;
          estimated_total: number;
          ics_url: string;
          receipt_url: string;
        } | null = null;

        if (body.round_trip && body.return_datetime && body.pricing_mode !== 'hourly') {
          const retDate = new Date(body.return_datetime);
          if (!Number.isNaN(retDate.getTime()) && retDate.getTime() > noticeCheck.parsedDate.getTime()) {
            const retRef = generateBookingReference();
            const retIso = retDate.toISOString();
            const retPickup = body.dropoff_address?.trim() || body.pickup_address.trim();
            const retDropoff = body.pickup_address.trim();
            const retDiscount =
              appliedVoucher?.discount_type === 'percent'
                ? Math.round(est.breakdown.subtotal * (appliedVoucher.discount_value / 100) * 100) / 100
                : appliedVoucher?.discount_type === 'fixed'
                  ? Math.round(Math.min(est.breakdown.subtotal, Math.max(0, appliedVoucher.discount_value - outboundDiscount)) * 100) / 100
                  : 0;
            const retTotal = Math.round(Math.max(0, est.breakdown.subtotal - retDiscount) * 100) / 100;

            const retNotes = [
              `[ROUND-TRIP RETURN LEG OF ${referenceCode}]`,
              retDiscount > 0 && appliedVoucher ? `[PROMO ${appliedVoucher.code} APPLIED ON OUTBOUND]` : null,
              body.special_requests?.trim() || null,
            ]
              .filter(Boolean)
              .join(' ');

            // Keep voucher_code = null on return leg so the single uses_count claim is owned exclusively by the outbound leg
            // (prevents double-restoration on cancellation AND double-reclaim on return-leg reopening)
            const retInsert = await env.DB.prepare(
              `INSERT INTO bookings (
                reference_code, status, service_type, pricing_mode,
                flat_zone_id, flat_zone_name, pickup_address, dropoff_address,
                pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
                distance_miles, duration_hours, pickup_datetime, estimated_end_datetime,
                airport_code, flight_number, airport_pickup_style,
                vehicle_id, vehicle_name, driver_id, driver_name, passengers, luggage,
                customer_name, customer_email, customer_phone, special_requests,
                voucher_code, subtotal, discount_amount, estimated_total, payment_method,
                scheduling_status, scheduling_evaluation_json, scheduling_evaluated_at,
                route_distance_miles, route_duration_minutes, route_provider, route_calculated_at
              ) VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pay_later_in_person', ?, ?, ?, ?, ?, ?, ?)`
            )
              .bind(
                retRef,
                body.service_type,
                body.pricing_mode,
                body.pricing_mode === 'flat_zone' ? Number(body.flat_zone_id) : null,
                est.breakdown.flat_zone_name,
                retPickup,
                retDropoff,
                toCoord(body.dropoff_lat),
                toCoord(body.dropoff_lng),
                toCoord(body.pickup_lat),
                toCoord(body.pickup_lng),
                body.pricing_mode === 'distance' ? Number(body.distance_miles) : null,
                null,
                retIso,
                returnEval?.estimated_end_datetime ?? null,
                body.airport_code?.trim() || (body.service_type === 'airport_transfer' ? 'BNA' : null),
                null,
                body.airport_pickup_style || null,
                assignedVehicle ? assignedVehicle.id : null,
                assignedVehicle ? assignedVehicle.name : '2025 Black Chevrolet Suburban',
                assignedDriver ? assignedDriver.id : null,
                assignedDriver ? assignedDriver.name : null,
                passengers,
                luggage,
                body.customer_name.trim(),
                body.customer_email.trim(),
                body.customer_phone.trim(),
                retNotes,
                null,
                est.breakdown.subtotal,
                retDiscount,
                retTotal,
                returnEval?.outcome ?? 'UNVERIFIED',
                returnEval ? JSON.stringify(returnEval) : null,
                returnEval?.evaluated_at ?? null,
                returnEval?.route_distance_miles ?? null,
                returnEval?.route_duration_minutes ?? null,
                returnEval?.route_provider ?? null,
                returnEval?.route_calculated_at ?? null
              )
              .run();

            const retCreated = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
              .bind(Number(retInsert.meta.last_row_id))
              .first<BookingRecord>();
            if (retCreated) {
              // Cost Optimization: skip a 2nd driver SMS on round-trip return leg (email + .ics still sent)
              await dispatchBookingNotifications(env, retCreated, settings, { skipDriverSms: true });
            }
            returnLeg = {
              reference_code: retRef,
              pickup_datetime: retIso,
              estimated_total: retTotal,
              ics_url: `/api/bookings/${encodeURIComponent(retRef)}/ics?verify=${encodeURIComponent(body.customer_email.trim())}`,
              receipt_url: `/api/bookings/${encodeURIComponent(retRef)}/receipt?verify=${encodeURIComponent(body.customer_email.trim())}`,
            };
          }
        }

        const combinedSubtotal = returnLeg ? Math.round(est.breakdown.subtotal * 2 * 100) / 100 : est.breakdown.subtotal;
        const combinedDiscount = returnLeg
          ? Math.round((combinedSubtotal - (outboundTotal + returnLeg.estimated_total)) * 100) / 100
          : outboundDiscount;
        const combinedTotal = returnLeg
          ? Math.round((outboundTotal + returnLeg.estimated_total) * 100) / 100
          : outboundTotal;

        return json(
          {
            ok: true,
            booking: {
              reference_code: referenceCode,
              status: 'pending',
              pickup_datetime: pickupIso,
              vehicle_name: assignedVehicle ? assignedVehicle.name : '2025 Black Chevrolet Suburban',
              driver_name: assignedDriver ? assignedDriver.name : null,
              scheduling_status: outboundEval.outcome,
              subtotal: combinedSubtotal,
              discount_amount: combinedDiscount,
              estimated_total: combinedTotal,
              voucher_code: appliedVoucher?.code || null,
              payment_method: 'Pay Later / In-Person',
              ics_url: `/api/bookings/${encodeURIComponent(referenceCode)}/ics?verify=${encodeURIComponent(body.customer_email.trim())}`,
              receipt_url: `/api/bookings/${encodeURIComponent(referenceCode)}/receipt?verify=${encodeURIComponent(body.customer_email.trim())}`,
              return_leg: returnLeg,
              dispatch,
            },
          },
          201
        );
      }

      // Rider self-service reservation status lookup (/track) — rate-limited against brute force
      if (pathname === '/api/bookings/lookup' && method === 'POST') {
        const clientIp = getClientIp(request);
        const rate = await checkPublicRateLimit(env.DB, 'lookup', clientIp);
        if (!rate.allowed) {
          return json(
            { ok: false, error: 'Too many lookup attempts. Please wait a few minutes and try again.' },
            429,
            { 'Retry-After': String(rate.retryAfterSeconds || 900) }
          );
        }
        const body = await parseJsonBody<{ reference_code?: string; contact?: string }>(request);
        const ref = (body?.reference_code || '').trim().toUpperCase();
        const contact = (body?.contact || '').trim();
        if (!ref || !contact || ref.length > 32 || contact.length > 160) {
          return json({ ok: false, error: 'Please enter both your booking reference and email or last 4 digits of your phone.' }, 400);
        }
        const booking = await env.DB.prepare('SELECT * FROM bookings WHERE UPPER(reference_code) = ?')
          .bind(ref)
          .first<BookingRecord>();
        if (!booking || !matchesContact(booking, contact)) {
          await recordPublicRateLimitFailure(env.DB, 'lookup', clientIp);
          return json({ ok: false, error: 'No matching reservation found. Double-check your reference code and email/phone.' }, 404);
        }
        await clearPublicRateLimit(env.DB, 'lookup', clientIp);
        const settings = await getSettings(env.DB);
        const settledMatch = String(booking.admin_notes || '').match(/\[Settled via ([^\]]+)\]/i);
        const settledMethod = settledMatch ? settledMatch[1].trim() : null;
        return json({
          ok: true,
          public_phone: settings.public_phone,
          cancellation_policy: settings.cancellation_policy,
          booking: {
            reference_code: booking.reference_code,
            status: booking.status,
            service_type: booking.service_type,
            pickup_datetime: booking.pickup_datetime,
            estimated_end_datetime: booking.estimated_end_datetime,
            pickup_address: booking.pickup_address,
            dropoff_address: booking.dropoff_address,
            flat_zone_name: booking.flat_zone_name,
            vehicle_name: booking.vehicle_name,
            passengers: booking.passengers,
            luggage: booking.luggage,
            flight_number: booking.flight_number,
            airport_pickup_style: booking.airport_pickup_style,
            subtotal: booking.subtotal,
            discount_amount: booking.discount_amount,
            adjustment_amount: Number(booking.adjustment_amount || 0),
            settled_method: settledMethod,
            estimated_total: booking.estimated_total,
            voucher_code: booking.voucher_code,
            customer_name: booking.customer_name,
            ics_url: `/api/bookings/${encodeURIComponent(booking.reference_code)}/ics?verify=${encodeURIComponent(contact)}`,
            receipt_url: `/api/bookings/${encodeURIComponent(booking.reference_code)}/receipt?verify=${encodeURIComponent(contact)}`,
          },
        });
      }

      // Corporate-ready Printable / PDF Receipt (Admin OR verified rider; uniform 401 prevents ref enumeration)
      const receiptMatch = pathname.match(/^\/api\/bookings\/([A-Za-z0-9-]+)\/receipt$/);
      if (receiptMatch && method === 'GET') {
        const ref = receiptMatch[1].toUpperCase();
        const verify = (url.searchParams.get('verify') || '').trim();
        const isAdmin = await isAuthenticatedAdmin(request, env);
        const clientIp = getClientIp(request);

        if (!isAdmin) {
          const rate = await checkPublicRateLimit(env.DB, 'verify', clientIp);
          if (!rate.allowed) {
            return json(
              { ok: false, error: 'Too many verification attempts. Please try again later.' },
              429,
              { 'Retry-After': String(rate.retryAfterSeconds || 900) }
            );
          }
        }

        const [booking, settings] = await Promise.all([
          env.DB.prepare('SELECT * FROM bookings WHERE UPPER(reference_code) = ?')
            .bind(ref)
            .first<BookingRecord>(),
          getSettings(env.DB),
        ]);

        if (!isAdmin && (!booking || !matchesContact(booking, verify))) {
          await recordPublicRateLimitFailure(env.DB, 'verify', clientIp);
          return json({ ok: false, error: 'Verification required to view receipt.' }, 401);
        }
        if (!booking) {
          return json({ ok: false, error: 'Booking not found.' }, 404);
        }
        if (!isAdmin) {
          await clearPublicRateLimit(env.DB, 'verify', clientIp);
        }
        return new Response(renderCorporateReceiptHtml(booking, settings, isAdmin ? null : verify), {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      const icsMatch = pathname.match(/^\/api\/bookings\/([A-Za-z0-9-]+)\/ics$/);
      if (icsMatch && method === 'GET') {
        const ref = icsMatch[1].toUpperCase();
        const verify = (url.searchParams.get('verify') || '').trim();
        const isAdmin = await isAuthenticatedAdmin(request, env);
        const clientIp = getClientIp(request);

        if (!isAdmin) {
          const rate = await checkPublicRateLimit(env.DB, 'verify', clientIp);
          if (!rate.allowed) {
            return json(
              { ok: false, error: 'Too many verification attempts. Please try again later.' },
              429,
              { 'Retry-After': String(rate.retryAfterSeconds || 900) }
            );
          }
        }

        const [booking, settings] = await Promise.all([
          env.DB.prepare('SELECT * FROM bookings WHERE UPPER(reference_code) = ?')
            .bind(ref)
            .first<BookingRecord>(),
          getSettings(env.DB),
        ]);

        if (!isAdmin && (!booking || !matchesContact(booking, verify))) {
          await recordPublicRateLimitFailure(env.DB, 'verify', clientIp);
          return json({ ok: false, error: 'Verification required to download calendar invite.' }, 401);
        }
        if (!booking) {
          return json({ ok: false, error: 'Booking not found.' }, 404);
        }
        if (!isAdmin) {
          await clearPublicRateLimit(env.DB, 'verify', clientIp);
        }
        const ics = generateBookingIcs(booking, settings);
        return new Response(ics, {
          status: 200,
          headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': `attachment; filename="${booking.reference_code}.ics"`,
            'Cache-Control': 'no-store',
          },
        });
      }

      // =====================================================================
      // ADMIN AUTH API (with Persistent D1 Rate Limiting, CSRF & Revocation)
      // =====================================================================
      if (pathname === '/api/admin/login' && method === 'POST') {
        if (!verifySameOrigin(request, env)) {
          return json({ ok: false, error: 'Cross-site request blocked.' }, 403);
        }
        const clientIp = getClientIp(request);
        const rate = await checkLoginRateLimit(env.DB, clientIp);
        if (!rate.allowed) {
          return json(
            {
              ok: false,
              error: `Too many failed login attempts. Try again in ${Math.ceil((rate.retryAfterSeconds || 60) / 60)} minute(s).`,
            },
            429,
            { 'Retry-After': String(rate.retryAfterSeconds || 900) }
          );
        }

        const body = await parseJsonBody<{ password?: string }>(request);
        if (!body?.password) {
          return json({ ok: false, error: 'Password is required.' }, 400);
        }
        const valid = await verifyAdminPassword(body.password, env);
        if (!valid) {
          const rec = await recordFailedLogin(env.DB, clientIp);
          if (rec.locked) {
            return json(
              { ok: false, error: 'Too many failed login attempts. Account login temporarily locked for 15 minutes.' },
              429,
              { 'Retry-After': String(rec.retryAfterSeconds || 900) }
            );
          }
          return json({ ok: false, error: 'Invalid admin password.' }, 401);
        }

        await clearLoginRateLimit(env.DB, clientIp);
        const cookie = await createSessionCookie(env, isHttps);
        return json({ ok: true }, 200, { 'Set-Cookie': cookie });
      }

      if (pathname === '/api/admin/logout' && method === 'POST') {
        if (!verifySameOrigin(request, env)) {
          return json({ ok: false, error: 'Cross-site request blocked.' }, 403);
        }
        await revokeSessionToken(request, env);
        return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(isHttps) });
      }

      if (pathname === '/api/admin/me' && method === 'GET') {
        const authenticated = await isAuthenticatedAdmin(request, env);
        return json({ authenticated });
      }

      // =====================================================================
      // PROTECTED ADMIN API
      // =====================================================================
      if (pathname.startsWith('/api/admin/')) {
        if (!verifySameOrigin(request, env)) {
          return json({ ok: false, error: 'Cross-site request blocked.' }, 403);
        }
        const authenticated = await isAuthenticatedAdmin(request, env);
        if (!authenticated) {
          return json({ ok: false, error: 'Unauthorized. Please sign in.' }, 401);
        }

        if (pathname === '/api/admin/overview' && method === 'GET') {
          const [summary, byService, byDay, recentLogs, voucherStats, nextUpcoming, smsSent24h, emailSent24h] = await Promise.all([
            env.DB.prepare(
              `SELECT
                COUNT(*) AS total_bookings,
                SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_bookings,
                SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_bookings,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_bookings,
                SUM(CASE WHEN status != 'cancelled' THEN estimated_total ELSE 0 END) AS projected_revenue,
                SUM(CASE WHEN status = 'completed' THEN estimated_total ELSE 0 END) AS completed_revenue
              FROM bookings`
            ).first(),
            env.DB.prepare(
              `SELECT service_type, COUNT(*) AS count, SUM(estimated_total) AS revenue
               FROM bookings WHERE status != 'cancelled'
               GROUP BY service_type`
            ).all(),
            env.DB.prepare(
              `SELECT substr(pickup_datetime, 1, 10) AS day, COUNT(*) AS count, SUM(estimated_total) AS revenue
               FROM bookings WHERE status != 'cancelled'
               GROUP BY substr(pickup_datetime, 1, 10)
               ORDER BY day DESC LIMIT 14`
            ).all(),
            env.DB.prepare(
              `SELECT * FROM dispatch_logs ORDER BY id DESC LIMIT 500`
            ).all(),
            env.DB.prepare(
              `SELECT COUNT(*) AS active_vouchers, COALESCE(SUM(uses_count), 0) AS total_redemptions
               FROM vouchers WHERE active = 1`
            ).first(),
            env.DB.prepare(
              `SELECT * FROM bookings
               WHERE status IN ('pending', 'confirmed') AND pickup_datetime >= ?
               ORDER BY pickup_datetime ASC LIMIT 1`
            )
              .bind(new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString())
              .first<BookingRecord>(),
            getDailyDispatchSentCount(env.DB, 'sms'),
            getDailyDispatchSentCount(env.DB, 'email'),
          ]);
          const caps = getCostGuardrailCaps(env);

          return json({
            ok: true,
            summary: summary || {},
            voucher_stats: voucherStats || { active_vouchers: 0, total_redemptions: 0 },
            next_upcoming: nextUpcoming || null,
            charts: {
              by_service: byService.results || [],
              by_day: (byDay.results || []).reverse(),
            },
            integrations: {
              resend_configured: Boolean(env.RESEND_API_KEY),
              twilio_configured: Boolean(
                env.TWILIO_ACCOUNT_SID &&
                  env.TWILIO_AUTH_TOKEN &&
                  (env.TWILIO_FROM_NUMBER || env.TWILIO_MESSAGING_SERVICE_SID)
              ),
              google_maps_configured: Boolean(env.GOOGLE_MAPS_API_KEY),
            },
            cost_guardrails: {
              sms_sent_24h: smsSent24h,
              sms_daily_cap: caps.smsDailyCap,
              email_sent_24h: emailSent24h,
              email_daily_cap: caps.emailDailyCap,
            },
            recent_logs: recentLogs.results || [],
          });
        }

        // --- BOOKINGS CSV EXPORT (Supports optional ?status=&from=&to= filters) ---
        if (pathname === '/api/admin/bookings/export.csv' && method === 'GET') {
          const stFilter = (url.searchParams.get('status') || '').trim();
          const fromFilter = (url.searchParams.get('from') || '').trim();
          const toFilter = (url.searchParams.get('to') || '').trim();
          const conds: string[] = [];
          const bindArgs: unknown[] = [];
          if (stFilter && stFilter !== 'all') {
            conds.push('status = ?');
            bindArgs.push(stFilter);
          }
          if (fromFilter) {
            conds.push('pickup_datetime >= ?');
            bindArgs.push(fromFilter);
          }
          if (toFilter) {
            conds.push('pickup_datetime <= ?');
            bindArgs.push(toFilter);
          }
          const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
          const stmt = env.DB.prepare(`SELECT * FROM bookings ${whereClause} ORDER BY pickup_datetime DESC LIMIT 10000`);
          const res = bindArgs.length ? await stmt.bind(...bindArgs).all<BookingRecord>() : await stmt.all<BookingRecord>();
          const rows = res.results || [];
          const csvBody = formatBookingsCsv(rows);
          const today = new Date().toISOString().slice(0, 10);
          return new Response(csvBody, {
            status: 200,
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': `attachment; filename="blackslate-bookings-${today}.csv"`,
              'Cache-Control': 'no-store',
            },
          });
        }

        // --- BLACKOUT DATES / UNAVAILABLE SLOTS ---
        if (pathname === '/api/admin/blackouts' && method === 'GET') {
          const res = await env.DB.prepare('SELECT * FROM blackout_slots ORDER BY start_datetime ASC LIMIT 500').all<BlackoutSlot>();
          return json({ ok: true, blackouts: res.results || [] });
        }

        if (pathname === '/api/admin/blackouts' && method === 'POST') {
          const body = await parseJsonBody<{ start_datetime?: string; end_datetime?: string; reason?: string }>(request);
          if (!body?.start_datetime || !body?.end_datetime) {
            return json({ ok: false, error: 'Start and end date/time are required.' }, 400);
          }
          const sDate = new Date(body.start_datetime);
          const eDate = new Date(body.end_datetime);
          if (Number.isNaN(sDate.getTime()) || Number.isNaN(eDate.getTime()) || eDate <= sDate) {
            return json({ ok: false, error: 'End time must be after start time.' }, 400);
          }
          const res = await env.DB.prepare(
            `INSERT INTO blackout_slots (start_datetime, end_datetime, reason) VALUES (?, ?, ?)`
          )
            .bind(sDate.toISOString(), eDate.toISOString(), (body.reason || 'Chauffeur Unavailable').trim())
            .run();
          return json({ ok: true, id: res.meta.last_row_id }, 201);
        }

        const blackoutMatch = pathname.match(/^\/api\/admin\/blackouts\/(\d+)$/);
        if (blackoutMatch && method === 'DELETE') {
          await env.DB.prepare('DELETE FROM blackout_slots WHERE id = ?').bind(Number(blackoutMatch[1])).run();
          return json({ ok: true });
        }

        // --- MANUAL PHONE / TEXT BOOKING ENTRY (Admin Only — bypasses 2hr public guardrail, enforces smart travel scheduling) ---
        if (pathname === '/api/admin/bookings' && method === 'POST') {
          const body = await parseJsonBody<{
            service_type?: ServiceType;
            pickup_address?: string;
            dropoff_address?: string | null;
            pickup_lat?: number | null;
            pickup_lng?: number | null;
            dropoff_lat?: number | null;
            dropoff_lng?: number | null;
            pickup_datetime?: string;
            duration_hours?: number | null;
            distance_miles?: number | null;
            flight_number?: string | null;
            driver_id?: number | null;
            vehicle_id?: number | null;
            status?: BookingStatus;
            passengers?: number;
            luggage?: number;
            customer_name?: string;
            customer_email?: string;
            customer_phone?: string;
            estimated_total?: number;
            admin_notes?: string | null;
            send_confirmation?: boolean;
          }>(request);

          if (!body?.customer_name?.trim() || !body?.pickup_address?.trim() || !body?.pickup_datetime) {
            return json({ ok: false, error: 'Client name, pickup address, and pickup date/time are required.' }, 400);
          }
          const parsedDt = new Date(body.pickup_datetime);
          if (Number.isNaN(parsedDt.getTime())) {
            return json({ ok: false, error: 'Invalid pickup date/time.' }, 400);
          }

          const sanitizeCoord = (v: unknown, min: number, max: number): number | null => {
            if (v === null || v === undefined || v === '') return null;
            const n = Number(v);
            return Number.isFinite(n) && n >= min && n <= max ? n : null;
          };
          const pickupLat = sanitizeCoord(body.pickup_lat, -90, 90);
          const pickupLng = sanitizeCoord(body.pickup_lng, -180, 180);
          const dropoffLat = sanitizeCoord(body.dropoff_lat, -90, 90);
          const dropoffLng = sanitizeCoord(body.dropoff_lng, -180, 180);

          const [settings, pricing, fleet, drivers, blackouts, confirmedBookings] = await Promise.all([
            getSettings(env.DB),
            getPricing(env.DB),
            getFleet(env.DB, true),
            getDrivers(env.DB, true),
            getUpcomingBlackouts(env.DB),
            getUpcomingConfirmedBookingsFull(env.DB),
          ]);

          const svc: ServiceType = body.service_type || 'airport_transfer';
          const mode: PricingMode =
            svc === 'hourly_charter' ? 'hourly' : svc === 'airport_transfer' ? 'flat_zone' : 'distance';
          const requestedStatus: BookingStatus = body.status === 'pending' ? 'pending' : 'confirmed';
          const selectedVehicle = fleet.find((v) => v.id === Number(body.vehicle_id)) || fleet[0] || null;
          const selectedDriver = drivers.find((d) => d.id === Number(body.driver_id)) || drivers[0] || null;

          const routeEstimator = createRoadRouteEstimator({ googleMapsApiKey: env.GOOGLE_MAPS_API_KEY });
          const evaluation = await evaluateBookingSchedule({
            candidate: {
              pickup_datetime: parsedDt.toISOString(),
              pricing_mode: mode,
              duration_hours: body.duration_hours ?? null,
              distance_miles: body.distance_miles ?? null,
              pickup_address: body.pickup_address.trim(),
              dropoff_address: body.dropoff_address?.trim() || null,
              pickup_lat: pickupLat,
              pickup_lng: pickupLng,
              dropoff_lat: dropoffLat,
              dropoff_lng: dropoffLng,
              driver_id: selectedDriver?.id ?? null,
              vehicle_id: selectedVehicle?.id ?? null,
              passengers: Math.max(1, Number(body.passengers || 1)),
              luggage: Math.max(0, Number(body.luggage || 0)),
            },
            existingConfirmedBookings: confirmedBookings,
            blackouts,
            drivers,
            vehicles: fleet,
            config: {
              operational_buffer_minutes: pricing.operational_buffer_minutes,
              traffic_safety_multiplier: pricing.traffic_safety_multiplier,
            },
            routeEstimator,
          });

          if (requestedStatus === 'confirmed' && !evaluation.can_confirm) {
            return json(
              {
                ok: false,
                error: evaluation.summary,
                scheduling: evaluation,
              },
              409
            );
          }

          const ref = generateBookingReference();
          const rawTotal = body.estimated_total !== undefined ? Number(body.estimated_total) : 60;
          if (!Number.isFinite(rawTotal) || rawTotal < 0 || rawTotal > 50000) {
            return json({ ok: false, error: 'Agreed fare must be a valid amount between $0 and $50,000.' }, 400);
          }
          const total = Math.round(rawTotal * 100) / 100;

          const ins = await env.DB.prepare(
            `INSERT INTO bookings (
              reference_code, status, service_type, pricing_mode,
              pickup_address, dropoff_address, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
              distance_miles, duration_hours,
              pickup_datetime, estimated_end_datetime,
              flight_number, vehicle_id, vehicle_name, driver_id, driver_name,
              passengers, luggage, customer_name, customer_email, customer_phone,
              subtotal, discount_amount, estimated_total, payment_method, admin_notes,
              scheduling_status, scheduling_evaluation_json, scheduling_evaluated_at,
              route_distance_miles, route_duration_minutes, route_provider, route_calculated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pay_later_in_person', ?, ?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              ref,
              requestedStatus,
              svc,
              mode,
              body.pickup_address.trim(),
              body.dropoff_address?.trim() || null,
              pickupLat,
              pickupLng,
              dropoffLat,
              dropoffLng,
              body.distance_miles ?? null,
              body.duration_hours ?? null,
              parsedDt.toISOString(),
              evaluation.estimated_end_datetime,
              body.flight_number?.trim() || null,
              selectedVehicle ? selectedVehicle.id : null,
              selectedVehicle ? selectedVehicle.name : '2025 Black Chevrolet Suburban',
              selectedDriver ? selectedDriver.id : null,
              selectedDriver ? selectedDriver.name : null,
              Math.max(1, Number(body.passengers || 1)),
              Math.max(0, Number(body.luggage || 0)),
              body.customer_name.trim(),
              body.customer_email?.trim() || '',
              body.customer_phone?.trim() || 'Phone Booking',
              total,
              total,
              body.admin_notes?.trim() || 'Logged manually by chauffeur',
              evaluation.outcome,
              JSON.stringify(evaluation),
              evaluation.evaluated_at,
              evaluation.route_distance_miles,
              evaluation.route_duration_minutes,
              evaluation.route_provider,
              evaluation.route_calculated_at
            )
            .run();

          const createdId = Number(ins.meta.last_row_id);
          const created = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
            .bind(createdId)
            .first<BookingRecord>();

          // Concurrency-safe post-insert verification if confirmed
          if (created && requestedStatus === 'confirmed') {
            const latestConfirmed = await getUpcomingConfirmedBookingsFull(env.DB);
            const postCheck = await evaluateBookingSchedule({
              candidate: created,
              existingConfirmedBookings: latestConfirmed,
              blackouts,
              drivers,
              vehicles: fleet,
              config: {
                operational_buffer_minutes: pricing.operational_buffer_minutes,
                traffic_safety_multiplier: pricing.traffic_safety_multiplier,
              },
              routeEstimator,
            });
            if (!postCheck.can_confirm) {
              await env.DB.prepare(
                `UPDATE bookings SET status = 'pending', scheduling_status = ?, scheduling_evaluation_json = ?, updated_at = datetime('now') WHERE id = ?`
              )
                .bind(postCheck.outcome, JSON.stringify(postCheck), created.id)
                .run();
              return json(
                {
                  ok: false,
                  error: `Concurrent dispatch conflict detected; booking saved as pending manual review. ${postCheck.summary}`,
                  scheduling: postCheck,
                },
                409
              );
            }
            ctx.waitUntil(recalculateAffectedBookings(env, created));
          }

          if (created && body.send_confirmation) {
            ctx.waitUntil(dispatchBookingNotifications(env, created, settings));
          }

          return json({ ok: true, booking: created, scheduling: evaluation }, 201);
        }

        // --- BOOKINGS ---
        if (pathname === '/api/admin/bookings' && method === 'GET') {
          const statusFilter = url.searchParams.get('status') || '';
          const q = (url.searchParams.get('q') || '').trim();
          const conditions: string[] = [];
          const params: unknown[] = [];

          if (statusFilter && statusFilter !== 'all') {
            conditions.push('status = ?');
            params.push(statusFilter);
          }
          if (q) {
            conditions.push('(reference_code LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ? OR pickup_address LIKE ?)');
            const like = `%${q}%`;
            params.push(like, like, like, like);
          }

          const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
          const stmt = env.DB.prepare(`SELECT * FROM bookings ${where} ORDER BY created_at DESC LIMIT 1000`);
          const res = await stmt.bind(...params).all<BookingRecord>();
          return json({ ok: true, bookings: res.results || [] });
        }

        const bookingValidateMatch = pathname.match(/^\/api\/admin\/bookings\/(\d+)\/validate$/);
        if (bookingValidateMatch && method === 'POST') {
          const id = Number(bookingValidateMatch[1]);
          const body = await parseJsonBody<{
            driver_id?: number | null;
            vehicle_id?: number | null;
            pickup_datetime?: string;
            pickup_address?: string;
            dropoff_address?: string | null;
            duration_hours?: number | null;
            distance_miles?: number | null;
          }>(request);

          const existing = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
            .bind(id)
            .first<BookingRecord>();
          if (!existing) return json({ ok: false, error: 'Booking not found.' }, 404);

          const [pricing, drivers, fleet, blackouts, confirmedBookings] = await Promise.all([
            getPricing(env.DB),
            getDrivers(env.DB, false),
            getFleet(env.DB, false),
            getUpcomingBlackouts(env.DB),
            getUpcomingConfirmedBookingsFull(env.DB),
          ]);

          const valPickupAddr = body?.pickup_address !== undefined ? body.pickup_address.trim() : existing.pickup_address;
          const valDropoffAddr = body?.dropoff_address !== undefined ? (body.dropoff_address?.trim() || null) : existing.dropoff_address;
          const valPickupChanged = valPickupAddr !== existing.pickup_address;
          const valDropoffChanged = valDropoffAddr !== existing.dropoff_address;

          const routeEstimator = createRoadRouteEstimator({ googleMapsApiKey: env.GOOGLE_MAPS_API_KEY });
          const evaluation = await evaluateBookingSchedule({
            candidate: {
              ...existing,
              driver_id: body?.driver_id !== undefined ? body.driver_id : existing.driver_id,
              vehicle_id: body?.vehicle_id !== undefined ? body.vehicle_id : existing.vehicle_id,
              pickup_datetime: body?.pickup_datetime || existing.pickup_datetime,
              pickup_address: valPickupAddr,
              dropoff_address: valDropoffAddr,
              pickup_lat: valPickupChanged ? null : existing.pickup_lat,
              pickup_lng: valPickupChanged ? null : existing.pickup_lng,
              dropoff_lat: valDropoffChanged ? null : existing.dropoff_lat,
              dropoff_lng: valDropoffChanged ? null : existing.dropoff_lng,
              duration_hours: body?.duration_hours !== undefined ? body.duration_hours : existing.duration_hours,
              distance_miles: body?.distance_miles !== undefined ? body.distance_miles : existing.distance_miles,
              estimated_end_datetime:
                body?.pickup_datetime || body?.duration_hours !== undefined || valPickupChanged || valDropoffChanged
                  ? null
                  : existing.estimated_end_datetime,
            },
            existingConfirmedBookings: confirmedBookings,
            blackouts,
            drivers,
            vehicles: fleet,
            config: {
              operational_buffer_minutes: pricing.operational_buffer_minutes,
              traffic_safety_multiplier: pricing.traffic_safety_multiplier,
            },
            routeEstimator,
          });

          return json({ ok: true, scheduling: evaluation });
        }

        // --- LIVE IN-TRIP EXTENSION, OVERTIME & DROP-OFF REROUTE (Service-Aware + Driver GPS) ---
        const bookingAdjustMatch = pathname.match(/^\/api\/admin\/bookings\/(\d+)\/adjust$/);
        if (bookingAdjustMatch && method === 'POST') {
          const id = Number(bookingAdjustMatch[1]);
          const body = await parseJsonBody<{
            dry_run?: boolean;
            extra_minutes?: number;
            reroute_mode?: 'replace' | 'extra_stop';
            new_dropoff_address?: string | null;
            new_dropoff_lat?: number | null;
            new_dropoff_lng?: number | null;
            driver_lat?: number | null;
            driver_lng?: number | null;
            extra_miles?: number | null;
            fee_override?: number | null;
            note?: string | null;
          }>(request);
          if (!body) return json({ ok: false, error: 'Invalid JSON.' }, 400);

          const existing = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
            .bind(id)
            .first<BookingRecord>();
          if (!existing) return json({ ok: false, error: 'Booking not found.' }, 404);
          if (existing.status === 'cancelled') {
            return json({ ok: false, error: 'Cancelled bookings cannot be adjusted. Reopen the booking first.' }, 409);
          }

          const extraMinutes = body.extra_minutes !== undefined && body.extra_minutes !== null ? Number(body.extra_minutes) : 0;
          if (!Number.isFinite(extraMinutes) || extraMinutes < 0 || extraMinutes > 720) {
            return json({ ok: false, error: 'Extra time must be between 0 and 720 minutes (12 hours).' }, 400);
          }
          const cleanExtraMin = Math.round(extraMinutes);

          const rawExtraMiles =
            body.extra_miles !== undefined && body.extra_miles !== null && String(body.extra_miles) !== ''
              ? Number(body.extra_miles)
              : null;
          if (rawExtraMiles !== null && (!Number.isFinite(rawExtraMiles) || rawExtraMiles < 0 || rawExtraMiles > 480)) {
            return json({ ok: false, error: 'Extra distance must be between 0 and 480 miles.' }, 400);
          }

          const rawOverride =
            body.fee_override !== undefined && body.fee_override !== null && String(body.fee_override) !== ''
              ? Number(body.fee_override)
              : null;
          if (rawOverride !== null && (!Number.isFinite(rawOverride) || rawOverride < -10000 || rawOverride > 10000)) {
            return json({ ok: false, error: 'Fee override must be between -$10,000 and $10,000.' }, 400);
          }

          const newDropoffTrimmed =
            typeof body.new_dropoff_address === 'string' && body.new_dropoff_address.trim().length > 0
              ? body.new_dropoff_address.trim().slice(0, 300)
              : null;
          const dropoffChanged = Boolean(
            newDropoffTrimmed && newDropoffTrimmed.toLowerCase() !== (existing.dropoff_address || '').trim().toLowerCase()
          );
          const rerouteMode: 'replace' | 'extra_stop' = body.reroute_mode === 'extra_stop' ? 'extra_stop' : 'replace';
          const isHourly = existing.pricing_mode === 'hourly';

          if (cleanExtraMin === 0 && !dropoffChanged && !(rawExtraMiles && rawExtraMiles > 0) && rawOverride === null) {
            return json({ ok: false, error: 'Add extra time, enter a new drop-off/extra miles, or enter an adjustment amount.' }, 400);
          }

          const [pricing, drivers, fleet, blackouts, confirmedBookings] = await Promise.all([
            getPricing(env.DB),
            getDrivers(env.DB, false),
            getFleet(env.DB, false),
            getUpcomingBlackouts(env.DB),
            getUpcomingConfirmedBookingsFull(env.DB),
          ]);

          const routeEstimator = createRoadRouteEstimator({ googleMapsApiKey: env.GOOGLE_MAPS_API_KEY });

          let addedMiles = rawExtraMiles !== null ? Math.round(rawExtraMiles * 10) / 10 : 0;
          let addedRouteMins = addedMiles > 0 ? Math.round(addedMiles * 2) : 0;
          let routeWarning: string | null = null;

          const sanitizeCoord = (v: unknown, min: number, max: number): number | null => {
            if (v === null || v === undefined || v === '') return null;
            const n = Number(v);
            return Number.isFinite(n) && n >= min && n <= max ? n : null;
          };
          const nextDropoffAddr = dropoffChanged ? newDropoffTrimmed : existing.dropoff_address;
          const nextDropoffLat = dropoffChanged ? sanitizeCoord(body.new_dropoff_lat, -90, 90) : existing.dropoff_lat;
          const nextDropoffLng = dropoffChanged ? sanitizeCoord(body.new_dropoff_lng, -180, 180) : existing.dropoff_lng;
          const driverLat = sanitizeCoord(body.driver_lat, -90, 90);
          const driverLng = sanitizeCoord(body.driver_lng, -180, 180);
          const hasDriverGps = driverLat !== null && driverLng !== null;

          if (dropoffChanged && rawExtraMiles === null) {
            const pickupLoc = { address: existing.pickup_address, lat: existing.pickup_lat, lng: existing.pickup_lng };
            const oldDropLoc =
              existing.dropoff_address || existing.dropoff_lat != null
                ? { address: existing.dropoff_address, lat: existing.dropoff_lat, lng: existing.dropoff_lng }
                : pickupLoc;
            const newDropLoc = { address: nextDropoffAddr, lat: nextDropoffLat, lng: nextDropoffLng };
            try {
              if (rerouteMode === 'extra_stop') {
                // Extra stop: completes Stop 1 (old dropoff) AND drives to Stop 2 (new dropoff)
                const rt = await routeEstimator(oldDropLoc, newDropLoc);
                if (rt.ok && typeof rt.distance_miles === 'number' && typeof rt.duration_minutes === 'number') {
                  addedMiles = Math.round(rt.distance_miles * 10) / 10;
                  addedRouteMins = Math.max(0, Math.round(rt.duration_minutes));
                } else {
                  addedRouteMins = 15;
                  routeWarning = 'Live road mileage unavailable — enter extra miles or a custom fee if needed.';
                }
              } else {
                // Replace drop-off: calculate fair delta vs original booked trip (supports mid-ride Driver GPS!)
                let origMiles = Number(existing.distance_miles || existing.route_distance_miles || 0);
                let origMins = Number(existing.route_duration_minutes || 0);
                if (origMiles <= 0 && existing.dropoff_address) {
                  const origRt = await routeEstimator(pickupLoc, oldDropLoc);
                  if (origRt.ok && typeof origRt.distance_miles === 'number') {
                    origMiles = origRt.distance_miles;
                    origMins = Number(origRt.duration_minutes || 0);
                  }
                }

                if (hasDriverGps) {
                  const driverLoc = { address: null, lat: driverLat, lng: driverLng };
                  const [leg1, leg2] = await Promise.all([
                    routeEstimator(pickupLoc, driverLoc),
                    routeEstimator(driverLoc, newDropLoc),
                  ]);
                  if (
                    leg1.ok &&
                    leg2.ok &&
                    typeof leg1.distance_miles === 'number' &&
                    typeof leg2.distance_miles === 'number'
                  ) {
                    const totalDrivenMiles = leg1.distance_miles + leg2.distance_miles;
                    const totalDrivenMins = Number(leg1.duration_minutes || 0) + Number(leg2.duration_minutes || 0);
                    addedMiles = Math.max(0, Math.round((totalDrivenMiles - origMiles) * 10) / 10);
                    addedRouteMins = Math.max(0, Math.round(totalDrivenMins - origMins));
                  } else {
                    addedRouteMins = 15;
                    routeWarning = 'Live road mileage unavailable — enter extra miles or a custom fee if needed.';
                  }
                } else {
                  const directRt = await routeEstimator(pickupLoc, newDropLoc);
                  if (directRt.ok && typeof directRt.distance_miles === 'number') {
                    addedMiles = Math.max(0, Math.round((directRt.distance_miles - origMiles) * 10) / 10);
                    addedRouteMins = Math.max(0, Math.round(Number(directRt.duration_minutes || 0) - origMins));
                  } else {
                    addedRouteMins = 15;
                    routeWarning = 'Live road mileage unavailable — enter extra miles or a custom fee if needed.';
                  }
                }
              }
            } catch {
              addedRouteMins = 15;
              routeWarning = 'Live road mileage unavailable — enter extra miles or a custom fee if needed.';
            }
          }

          // Per-mile reroute fee ($3/mi default via pricing.p2p_per_mile) applies to all service types (Hourly, P2P, and BNA) when extra distance is added
          const timeFee = cleanExtraMin > 0 ? Math.round((cleanExtraMin / 60) * pricing.hourly_rate * 100) / 100 : 0;
          const mileageFee = addedMiles > 0 ? Math.round(addedMiles * pricing.p2p_per_mile * 100) / 100 : 0;
          const suggestedAmount = Math.round((timeFee + mileageFee) * 100) / 100;
          const appliedAmount = rawOverride !== null ? Math.round(rawOverride * 100) / 100 : suggestedAmount;

          const pickupMs = new Date(existing.pickup_datetime).getTime();
          const currentEndMs = existing.estimated_end_datetime
            ? new Date(existing.estimated_end_datetime).getTime()
            : pickupMs + estimateTripDurationMinutes(existing) * 60 * 1000;
          // On hourly charters, route changes within booked hours do NOT extend end time unless overtime minutes were added
          const totalAddedMins = cleanExtraMin + (isHourly ? 0 : addedRouteMins);
          const newEndIso = new Date(currentEndMs + totalAddedMins * 60 * 1000).toISOString();

          const newDurationHours =
            existing.duration_hours !== null && existing.duration_hours !== undefined
              ? Math.round((Number(existing.duration_hours) + cleanExtraMin / 60) * 100) / 100
              : isHourly && cleanExtraMin > 0
                ? Math.round((cleanExtraMin / 60) * 100) / 100
                : existing.duration_hours;
          const newDistanceMiles =
            addedMiles > 0
              ? Math.round((Number(existing.distance_miles || existing.route_distance_miles || 0) + addedMiles) * 10) / 10
              : existing.distance_miles;
          const newAdjustmentTotal = Math.round((Number(existing.adjustment_amount || 0) + appliedAmount) * 100) / 100;
          const newEstimatedTotal = Math.round(Math.max(0, Number(existing.estimated_total || 0) + appliedAmount) * 100) / 100;

          // Evaluate impact on downstream confirmed bookings (next pickup overlap or travel-time conflict!)
          const evaluation = await evaluateBookingSchedule({
            candidate: {
              ...existing,
              dropoff_address: nextDropoffAddr,
              dropoff_lat: nextDropoffLat,
              dropoff_lng: nextDropoffLng,
              distance_miles: newDistanceMiles,
              duration_hours: newDurationHours,
              estimated_end_datetime: newEndIso,
            },
            existingConfirmedBookings: confirmedBookings,
            blackouts,
            drivers,
            vehicles: fleet,
            config: {
              operational_buffer_minutes: pricing.operational_buffer_minutes,
              traffic_safety_multiplier: pricing.traffic_safety_multiplier,
            },
            routeEstimator,
          });

          const kind: TripAdjustmentEntry['kind'] =
            cleanExtraMin > 0 && (dropoffChanged || addedMiles > 0)
              ? 'combined'
              : cleanExtraMin > 0
                ? 'overtime'
                : dropoffChanged || addedMiles > 0
                  ? 'reroute'
                  : 'custom';

          const defaultNoteParts: string[] = [];
          if (cleanExtraMin > 0) defaultNoteParts.push(`+${cleanExtraMin} min ${isHourly ? 'charter overtime' : 'extra wait time'}`);
          if (dropoffChanged && nextDropoffAddr) {
            defaultNoteParts.push(
              rerouteMode === 'extra_stop'
                ? `Added stop → ${nextDropoffAddr}`
                : `Drop-off changed to ${nextDropoffAddr}`
            );
          }
          if (addedMiles > 0) defaultNoteParts.push(`+${addedMiles} mi`);
          if (!defaultNoteParts.length) defaultNoteParts.push('In-trip fare adjustment');
          const cleanNote = (body.note?.trim() || defaultNoteParts.join(' · ')).slice(0, 240);

          const entry: TripAdjustmentEntry = {
            timestamp: new Date().toISOString(),
            kind,
            extra_minutes: cleanExtraMin,
            extra_miles: addedMiles,
            previous_dropoff: dropoffChanged ? existing.dropoff_address : null,
            new_dropoff: dropoffChanged ? nextDropoffAddr : null,
            amount: appliedAmount,
            note: cleanNote,
          };

          const preview = {
            is_hourly: isHourly,
            reroute_mode: rerouteMode,
            used_driver_gps: hasDriverGps,
            extra_minutes: cleanExtraMin,
            added_route_minutes: isHourly ? 0 : addedRouteMins,
            extra_miles: addedMiles,
            time_fee: timeFee,
            mileage_fee: mileageFee,
            suggested_amount: suggestedAmount,
            applied_amount: appliedAmount,
            previous_total: existing.estimated_total,
            new_total: newEstimatedTotal,
            new_adjustment_total: newAdjustmentTotal,
            previous_end_datetime: existing.estimated_end_datetime || new Date(currentEndMs).toISOString(),
            new_end_datetime: newEndIso,
            new_dropoff_address: nextDropoffAddr,
            hourly_rate: pricing.hourly_rate,
            per_mile_rate: pricing.p2p_per_mile,
            route_warning: routeWarning,
            has_conflict: !evaluation.can_confirm,
            conflict_summary: evaluation.summary,
          };

          if (body.dry_run) {
            return json({ ok: true, preview, scheduling: evaluation });
          }

          let existingList: TripAdjustmentEntry[] = [];
          if (existing.adjustments_json) {
            try {
              const parsed = JSON.parse(existing.adjustments_json);
              if (Array.isArray(parsed)) existingList = parsed;
            } catch {}
          }
          existingList.push(entry);

          await env.DB.prepare(
            `UPDATE bookings
             SET dropoff_address = ?, dropoff_lat = ?, dropoff_lng = ?,
                 distance_miles = ?, duration_hours = ?,
                 estimated_end_datetime = ?,
                 adjustment_amount = ?, adjustments_json = ?,
                 estimated_total = ?,
                 scheduling_status = ?, scheduling_evaluation_json = ?, scheduling_evaluated_at = ?,
                 updated_at = datetime('now')
             WHERE id = ?`
          )
            .bind(
              nextDropoffAddr,
              nextDropoffLat,
              nextDropoffLng,
              newDistanceMiles,
              newDurationHours,
              newEndIso,
              newAdjustmentTotal,
              JSON.stringify(existingList),
              newEstimatedTotal,
              evaluation.outcome,
              JSON.stringify(evaluation),
              evaluation.evaluated_at,
              id
            )
            .run();

          const updated = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
            .bind(id)
            .first<BookingRecord>();

          if (updated) {
            ctx.waitUntil(recalculateAffectedBookings(env, updated, existing));
          }

          return json({
            ok: true,
            booking: updated,
            adjustment: entry,
            preview,
            scheduling: evaluation,
          });
        }

        const bookingIdMatch = pathname.match(/^\/api\/admin\/bookings\/(\d+)$/);
        if (bookingIdMatch && method === 'PATCH') {
          const id = Number(bookingIdMatch[1]);
          const body = await parseJsonBody<{
            status?: BookingStatus;
            admin_notes?: string;
            notify_client_sms?: boolean;
            driver_id?: number | null;
            vehicle_id?: number | null;
            pickup_datetime?: string;
            pickup_address?: string;
            dropoff_address?: string | null;
            duration_hours?: number | null;
            distance_miles?: number | null;
          }>(request);
          if (!body) return json({ ok: false, error: 'Invalid JSON.' }, 400);

          const existing = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
            .bind(id)
            .first<BookingRecord>();
          if (!existing) return json({ ok: false, error: 'Booking not found.' }, 404);

          const [pricing, drivers, fleet, blackouts, confirmedBookings] = await Promise.all([
            getPricing(env.DB),
            getDrivers(env.DB, false),
            getFleet(env.DB, false),
            getUpcomingBlackouts(env.DB),
            getUpcomingConfirmedBookingsFull(env.DB),
          ]);

          const allowedStatuses: BookingStatus[] = ['pending', 'confirmed', 'completed', 'cancelled'];
          const nextStatus = body.status || existing.status;
          if (!allowedStatuses.includes(nextStatus)) {
            return json({ ok: false, error: 'Invalid booking status.' }, 400);
          }
          const ALLOWED_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
            pending: ['pending', 'confirmed', 'cancelled'],
            confirmed: ['confirmed', 'pending', 'completed', 'cancelled'],
            completed: ['completed', 'confirmed', 'pending'],
            cancelled: ['cancelled', 'pending', 'confirmed'],
          };
          if (!ALLOWED_TRANSITIONS[existing.status].includes(nextStatus)) {
            return json(
              {
                ok: false,
                error: `Invalid status transition: cannot move directly from "${existing.status}" to "${nextStatus}".`,
              },
              409
            );
          }

          let nextPickupDt = existing.pickup_datetime;
          if (body.pickup_datetime !== undefined) {
            const parsedPickup = new Date(body.pickup_datetime);
            if (Number.isNaN(parsedPickup.getTime())) {
              return json({ ok: false, error: 'Invalid pickup_datetime value.' }, 400);
            }
            nextPickupDt = parsedPickup.toISOString();
          }

          const nextNotes = body.admin_notes !== undefined ? body.admin_notes : existing.admin_notes;
          const nextDriverId = body.driver_id !== undefined ? (body.driver_id ? Number(body.driver_id) : null) : existing.driver_id;
          const nextVehicleId = body.vehicle_id !== undefined ? (body.vehicle_id ? Number(body.vehicle_id) : null) : existing.vehicle_id;
          const nextPickupAddr = body.pickup_address !== undefined ? body.pickup_address.trim() : existing.pickup_address;
          const nextDropoffAddr = body.dropoff_address !== undefined ? (body.dropoff_address?.trim() || null) : existing.dropoff_address;
          const nextDuration = body.duration_hours !== undefined ? body.duration_hours : existing.duration_hours;
          const nextDistance = body.distance_miles !== undefined ? body.distance_miles : existing.distance_miles;

          const pickupAddrChanged = nextPickupAddr !== existing.pickup_address;
          const dropoffAddrChanged = nextDropoffAddr !== existing.dropoff_address;
          const nextPickupLat = pickupAddrChanged ? null : existing.pickup_lat;
          const nextPickupLng = pickupAddrChanged ? null : existing.pickup_lng;
          const nextDropoffLat = dropoffAddrChanged ? null : existing.dropoff_lat;
          const nextDropoffLng = dropoffAddrChanged ? null : existing.dropoff_lng;

          const driverObj = nextDriverId ? drivers.find((d) => d.id === nextDriverId) || null : null;
          const vehicleObj = nextVehicleId ? fleet.find((v) => v.id === nextVehicleId) || null : null;
          const isReopening =
            (existing.status === 'completed' || existing.status === 'cancelled') &&
            (nextStatus === 'pending' || nextStatus === 'confirmed');
          const pricingInputsChanged =
            nextDuration !== existing.duration_hours || nextDistance !== existing.distance_miles;
          const scheduleChanged =
            nextPickupDt !== existing.pickup_datetime ||
            pickupAddrChanged ||
            dropoffAddrChanged ||
            nextDriverId !== existing.driver_id ||
            nextVehicleId !== existing.vehicle_id ||
            pricingInputsChanged;

          // Revalidate pricing on reopen or when duration/distance changes (skip for custom-quoted manual bookings lacking structured pricing inputs)
          let nextSubtotal = existing.subtotal;
          let nextDiscountAmount = existing.discount_amount;
          let nextEstimatedTotal = existing.estimated_total;
          const hasCalculableInputs =
            (existing.pricing_mode === 'flat_zone' && existing.flat_zone_id != null) ||
            (existing.pricing_mode === 'distance' && nextDistance != null && Number(nextDistance) > 0) ||
            (existing.pricing_mode === 'hourly' && nextDuration != null && Number(nextDuration) > 0);
          if ((isReopening || pricingInputsChanged) && hasCalculableInputs) {
            const [flatZones, voucher] = await Promise.all([
              getFlatZones(env.DB, false),
              existing.voucher_code ? getVoucherByCode(env.DB, existing.voucher_code) : Promise.resolve(null),
            ]);
            const est = calculateEstimate(
              {
                service_type: existing.service_type,
                pricing_mode: existing.pricing_mode,
                flat_zone_id: existing.flat_zone_id,
                distance_miles: nextDistance,
                duration_hours: nextDuration,
                voucher_code: existing.voucher_code,
              },
              pricing,
              flatZones,
              voucher,
              existing.voucher_code
            );
            if (!est.ok) {
              return json({ ok: false, error: est.error }, 400);
            }
            nextSubtotal = est.breakdown.subtotal;
            nextDiscountAmount = est.breakdown.discount_amount;
            nextEstimatedTotal = est.breakdown.estimated_total;
          }

          const routeEstimator = createRoadRouteEstimator({ googleMapsApiKey: env.GOOGLE_MAPS_API_KEY });
          let evaluation: SchedulingEvaluation | null = null;

          if (isReopening || nextStatus === 'confirmed' || (nextStatus === 'pending' && scheduleChanged)) {
            evaluation = await evaluateBookingSchedule({
              candidate: {
                ...existing,
                driver_id: nextDriverId,
                vehicle_id: nextVehicleId,
                pickup_datetime: nextPickupDt,
                pickup_address: nextPickupAddr,
                dropoff_address: nextDropoffAddr,
                pickup_lat: nextPickupLat,
                pickup_lng: nextPickupLng,
                dropoff_lat: nextDropoffLat,
                dropoff_lng: nextDropoffLng,
                duration_hours: nextDuration,
                distance_miles: nextDistance,
                estimated_end_datetime: scheduleChanged || isReopening ? null : existing.estimated_end_datetime,
              },
              existingConfirmedBookings: confirmedBookings,
              blackouts,
              drivers,
              vehicles: fleet,
              config: {
                operational_buffer_minutes: pricing.operational_buffer_minutes,
                traffic_safety_multiplier: pricing.traffic_safety_multiplier,
              },
              routeEstimator,
            });

            // Never confirm an infeasible or unverified assignment
            if (nextStatus === 'confirmed' && !evaluation.can_confirm) {
              await persistSchedulingEvaluation(env.DB, id, evaluation);
              return json(
                {
                  ok: false,
                  error: evaluation.summary,
                  scheduling: evaluation,
                },
                409
              );
            }
          }

          // If reopening a cancelled booking whose voucher was previously restored, atomically re-claim the voucher
          let voucherReclaimed = false;
          if (isReopening && existing.voucher_code && Number(existing.voucher_restored || 0) === 1) {
            const reclaim = await env.DB.prepare(
              `UPDATE vouchers
               SET uses_count = uses_count + 1
               WHERE UPPER(code) = ?
                 AND active = 1
                 AND (expires_at IS NULL OR expires_at = '' OR datetime(expires_at) > datetime('now'))
                 AND (max_uses IS NULL OR uses_count < max_uses)`
            )
              .bind(existing.voucher_code.toUpperCase())
              .run();
            if (Number(reclaim.meta.changes || 0) === 0) {
              return json(
                {
                  ok: false,
                  error: `Cannot reopen booking: promo code ${existing.voucher_code} is no longer active, expired, or has reached its usage limit.`,
                },
                409
              );
            }
            voucherReclaimed = true;
          }

          await env.DB.prepare(
            `UPDATE bookings
             SET status = ?, admin_notes = ?,
                 driver_id = ?, driver_name = ?,
                 vehicle_id = ?, vehicle_name = ?,
                 pickup_datetime = ?, pickup_address = ?, dropoff_address = ?,
                 pickup_lat = ?, pickup_lng = ?, dropoff_lat = ?, dropoff_lng = ?,
                 duration_hours = ?, distance_miles = ?,
                 subtotal = ?, discount_amount = ?, estimated_total = ?,
                 voucher_restored = CASE WHEN ? = 1 THEN 0 ELSE voucher_restored END,
                 estimated_end_datetime = COALESCE(?, estimated_end_datetime),
                 scheduling_status = COALESCE(?, scheduling_status),
                 scheduling_evaluation_json = COALESCE(?, scheduling_evaluation_json),
                 scheduling_evaluated_at = COALESCE(?, scheduling_evaluated_at),
                 route_distance_miles = COALESCE(?, route_distance_miles),
                 route_duration_minutes = COALESCE(?, route_duration_minutes),
                 route_provider = COALESCE(?, route_provider),
                 route_calculated_at = COALESCE(?, route_calculated_at),
                 updated_at = datetime('now')
             WHERE id = ?`
          )
            .bind(
              nextStatus,
              nextNotes,
              driverObj ? driverObj.id : nextDriverId,
              driverObj ? driverObj.name : existing.driver_name,
              vehicleObj ? vehicleObj.id : nextVehicleId,
              vehicleObj ? vehicleObj.name : existing.vehicle_name,
              nextPickupDt,
              nextPickupAddr,
              nextDropoffAddr,
              nextPickupLat,
              nextPickupLng,
              nextDropoffLat,
              nextDropoffLng,
              nextDuration,
              nextDistance,
              nextSubtotal,
              nextDiscountAmount,
              nextEstimatedTotal,
              voucherReclaimed ? 1 : 0,
              evaluation?.estimated_end_datetime ?? null,
              evaluation?.outcome ?? (nextStatus === 'cancelled' ? 'CANCELLED' : null),
              evaluation ? JSON.stringify(evaluation) : null,
              evaluation?.evaluated_at ?? null,
              evaluation?.route_distance_miles ?? null,
              evaluation?.route_duration_minutes ?? null,
              evaluation?.route_provider ?? null,
              evaluation?.route_calculated_at ?? null,
              id
            )
            .run();

          // Restore voucher usage exactly once when a booking is cancelled
          if (nextStatus === 'cancelled' && existing.voucher_code) {
            const restoreClaim = await env.DB.prepare(
              `UPDATE bookings SET voucher_restored = 1 WHERE id = ? AND voucher_restored = 0`
            )
              .bind(id)
              .run();
            if (Number(restoreClaim.meta.changes || 0) > 0) {
              await env.DB.prepare(
                `UPDATE vouchers SET uses_count = MAX(0, uses_count - 1) WHERE UPPER(code) = ?`
              )
                .bind(existing.voucher_code.toUpperCase())
                .run();
            }
          }

          const updated = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
            .bind(id)
            .first<BookingRecord>();

          // Concurrency-safe post-update revalidation when confirming
          if (updated && nextStatus === 'confirmed') {
            const latestConfirmed = await getUpcomingConfirmedBookingsFull(env.DB);
            const postCheck = await evaluateBookingSchedule({
              candidate: updated,
              existingConfirmedBookings: latestConfirmed,
              blackouts,
              drivers,
              vehicles: fleet,
              config: {
                operational_buffer_minutes: pricing.operational_buffer_minutes,
                traffic_safety_multiplier: pricing.traffic_safety_multiplier,
              },
              routeEstimator,
            });
            if (!postCheck.can_confirm) {
              await env.DB.prepare(
                `UPDATE bookings
                 SET status = ?, scheduling_status = ?, scheduling_evaluation_json = ?,
                     voucher_restored = CASE WHEN ? = 1 THEN 1 ELSE voucher_restored END,
                     updated_at = datetime('now')
                 WHERE id = ?`
              )
                .bind(existing.status, postCheck.outcome, JSON.stringify(postCheck), voucherReclaimed ? 1 : 0, id)
                .run();
              if (voucherReclaimed && existing.voucher_code) {
                await env.DB.prepare(
                  `UPDATE vouchers SET uses_count = MAX(0, uses_count - 1) WHERE UPPER(code) = ?`
                )
                  .bind(existing.voucher_code.toUpperCase())
                  .run();
              }
              return json(
                {
                  ok: false,
                  error: `Concurrent assignment conflict detected; reverted status. ${postCheck.summary}`,
                  scheduling: postCheck,
                },
                409
              );
            }
          }

          if (updated && (scheduleChanged || nextStatus !== existing.status)) {
            ctx.waitUntil(recalculateAffectedBookings(env, updated, existing));
          }

          if (updated && nextStatus !== existing.status) {
            if (nextStatus === 'completed') {
              // Completed trips send a FREE settled Corporate Receipt email ($0 Twilio SMS cost)
              const settings = await getSettings(env.DB);
              ctx.waitUntil(notifyBookingStatusChange(env, updated, settings, { sendSms: false }));
            } else if (body.notify_client_sms) {
              const settings = await getSettings(env.DB);
              ctx.waitUntil(notifyBookingStatusChange(env, updated, settings, { sendSms: true }));
            }
          }

          return json({ ok: true, booking: updated, scheduling: evaluation });
        }

        // --- DRIVERS CRUD (Independent Chauffeur Resource Management) ---
        if (pathname === '/api/admin/drivers' && method === 'GET') {
          return json({ ok: true, drivers: await getDrivers(env.DB, false) });
        }

        if (pathname === '/api/admin/drivers' && method === 'POST') {
          const body = await parseJsonBody<Partial<DriverRecord>>(request);
          if (!body?.name?.trim()) return json({ ok: false, error: 'Driver name is required.' }, 400);
          const ins = await env.DB.prepare(
            `INSERT INTO drivers (name, phone, email, license_class, active, notes) VALUES (?, ?, ?, ?, ?, ?)`
          )
            .bind(
              body.name.trim(),
              (body.phone || '').trim(),
              (body.email || '').trim(),
              (body.license_class || 'Chauffeur').trim(),
              body.active === 0 ? 0 : 1,
              (body.notes || '').trim()
            )
            .run();
          const driver = await env.DB.prepare('SELECT * FROM drivers WHERE id = ?')
            .bind(Number(ins.meta.last_row_id))
            .first<DriverRecord>();
          return json({ ok: true, driver }, 201);
        }

        const driverIdMatch = pathname.match(/^\/api\/admin\/drivers\/(\d+)$/);
        if (driverIdMatch && method === 'PUT') {
          const id = Number(driverIdMatch[1]);
          const body = await parseJsonBody<Partial<DriverRecord>>(request);
          if (!body?.name?.trim()) return json({ ok: false, error: 'Driver name is required.' }, 400);
          const nextActive = body.active === 0 ? 0 : 1;
          if (nextActive === 0) {
            const otherActive = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM drivers WHERE active = 1 AND id != ?')
              .bind(id)
              .first<{ cnt: number }>();
            if (Number(otherActive?.cnt || 0) === 0) {
              return json(
                { ok: false, error: 'Cannot disable the only active driver. Add or enable another driver first.' },
                409
              );
            }
          }
          await env.DB.prepare(
            `UPDATE drivers SET name = ?, phone = ?, email = ?, license_class = ?, active = ?, notes = ? WHERE id = ?`
          )
            .bind(
              body.name.trim(),
              (body.phone || '').trim(),
              (body.email || '').trim(),
              (body.license_class || 'Chauffeur').trim(),
              nextActive,
              (body.notes || '').trim(),
              id
            )
            .run();
          const driver = await env.DB.prepare('SELECT * FROM drivers WHERE id = ?').bind(id).first<DriverRecord>();
          return json({ ok: true, driver });
        }

        if (driverIdMatch && method === 'DELETE') {
          const id = Number(driverIdMatch[1]);
          const targetDriver = await env.DB.prepare('SELECT id, active FROM drivers WHERE id = ?')
            .bind(id)
            .first<{ id: number; active: number }>();
          if (!targetDriver) return json({ ok: false, error: 'Driver not found.' }, 404);
          const activeDriversCount = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM drivers WHERE active = 1').first<{ cnt: number }>();
          if (targetDriver.active === 1 && Number(activeDriversCount?.cnt || 0) <= 1) {
            return json(
              {
                ok: false,
                error: 'Cannot delete the only active chauffeur. Add another active chauffeur first.',
              },
              409
            );
          }
          const upcomingCutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
          const upcoming = await env.DB.prepare(
            `SELECT COUNT(*) AS cnt FROM bookings
             WHERE driver_id = ? AND status IN ('pending', 'confirmed') AND pickup_datetime >= ?`
          )
            .bind(id, upcomingCutoff)
            .first<{ cnt: number }>();
          if (Number(upcoming?.cnt || 0) > 0) {
            return json(
              {
                ok: false,
                error: 'This driver is assigned to upcoming active reservations. Reassign or cancel them first, or disable the driver instead.',
              },
              409
            );
          }
          await env.DB.prepare('DELETE FROM drivers WHERE id = ?').bind(id).run();
          return json({ ok: true });
        }

        // --- ADMIN DIRECT PHOTO UPLOAD (Fleet Vehicles — $0 D1 Media Store) ---
        if (pathname === '/api/admin/media' && method === 'POST') {
          const contentLen = Number(request.headers.get('Content-Length') || 0);
          if (contentLen > MAX_MEDIA_UPLOAD_BYTES + 8192) {
            return json({ ok: false, error: 'Image is too large (max 900 KB after compression).' }, 413);
          }

          let rawBytes: Uint8Array | null = null;
          const ct = (request.headers.get('Content-Type') || '').toLowerCase();
          if (ct.includes('multipart/form-data')) {
            try {
              const form = await request.formData();
              const file = form.get('file');
              if (file && typeof file !== 'string') {
                rawBytes = new Uint8Array(await file.arrayBuffer());
              }
            } catch {
              return json({ ok: false, error: 'Invalid image upload form.' }, 400);
            }
          } else {
            rawBytes = new Uint8Array(await request.arrayBuffer());
          }

          if (!rawBytes || rawBytes.length === 0) {
            return json({ ok: false, error: 'Please choose an image file to upload.' }, 400);
          }
          if (rawBytes.length > MAX_MEDIA_UPLOAD_BYTES) {
            return json({ ok: false, error: 'Image is too large (max 900 KB after compression).' }, 413);
          }

          const detected = detectImageMimeFromBytes(rawBytes);
          if (!detected) {
            return json({ ok: false, error: 'Unsupported file format. Please upload a JPG, PNG, or WebP photo.' }, 400);
          }

          const rand = crypto.getRandomValues(new Uint8Array(8));
          const hex = Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('');
          const mediaId = `veh-${hex}.${detected.ext}`;
          const b64 = uint8ToBase64(rawBytes);

          await env.DB.prepare(
            `INSERT INTO media_assets (id, mime_type, data_b64, byte_size) VALUES (?, ?, ?, ?)`
          )
            .bind(mediaId, detected.mime, b64, rawBytes.length)
            .run();

          return json(
            {
              ok: true,
              id: mediaId,
              url: `/api/media/${mediaId}`,
              mime_type: detected.mime,
              byte_size: rawBytes.length,
            },
            201
          );
        }

        // --- FLEET ---
        if (pathname === '/api/admin/fleet' && method === 'GET') {
          const fleet = await getFleet(env.DB, false);
          return json({
            ok: true,
            fleet: fleet.map((v) => ({ ...v, amenities: safeParseJsonArray(v.amenities_json) })),
          });
        }

        if (pathname === '/api/admin/fleet' && method === 'POST') {
          const body = await parseJsonBody<{
            name?: string;
            year?: number;
            make_model?: string;
            color?: string;
            max_passengers?: number;
            max_luggage?: number;
            image_url?: string;
            description?: string;
            amenities?: string[];
            active?: boolean;
          }>(request);
          if (!body?.name?.trim()) return json({ ok: false, error: 'Vehicle name is required.' }, 400);
          const fYear = Number(body.year ?? 2025);
          const fPax = Number(body.max_passengers ?? 7);
          const fLug = Number(body.max_luggage ?? 6);
          if (!Number.isFinite(fYear) || fYear < 1990 || fYear > 2035) {
            return json({ ok: false, error: 'Vehicle year must be between 1990 and 2035.' }, 400);
          }
          if (!Number.isFinite(fPax) || fPax < 1 || fPax > 20) {
            return json({ ok: false, error: 'Max passengers must be between 1 and 20.' }, 400);
          }
          if (!Number.isFinite(fLug) || fLug < 0 || fLug > 30) {
            return json({ ok: false, error: 'Max luggage must be between 0 and 30.' }, 400);
          }

          const safeImageUrl = sanitizeFleetImageUrl(body.image_url);
          if (!safeImageUrl) {
            return json({ ok: false, error: 'Photo URL must be an uploaded photo, /assets/ path, or https:// URL.' }, 400);
          }

          const res = await env.DB.prepare(
            `INSERT INTO fleet (name, year, make_model, color, max_passengers, max_luggage, image_url, description, amenities_json, active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              body.name.trim(),
              Math.round(fYear),
              body.make_model?.trim() || body.name.trim(),
              body.color?.trim() || 'Obsidian Black',
              Math.round(fPax),
              Math.round(fLug),
              safeImageUrl,
              body.description?.trim() || '',
              JSON.stringify(Array.isArray(body.amenities) ? body.amenities : []),
              body.active === false ? 0 : 1
            )
            .run();
          return json({ ok: true, id: res.meta.last_row_id }, 201);
        }

        const fleetMatch = pathname.match(/^\/api\/admin\/fleet\/(\d+)$/);
        if (fleetMatch && method === 'PUT') {
          const id = Number(fleetMatch[1]);
          const body = await parseJsonBody<{
            name?: string;
            year?: number;
            make_model?: string;
            color?: string;
            max_passengers?: number;
            max_luggage?: number;
            image_url?: string;
            description?: string;
            amenities?: string[];
            active?: boolean | number;
          }>(request);
          if (!body?.name?.trim()) return json({ ok: false, error: 'Vehicle name is required.' }, 400);
          const fYear = Number(body.year ?? 2025);
          const fPax = Number(body.max_passengers ?? 7);
          const fLug = Number(body.max_luggage ?? 6);
          if (!Number.isFinite(fYear) || fYear < 1990 || fYear > 2035) {
            return json({ ok: false, error: 'Vehicle year must be between 1990 and 2035.' }, 400);
          }
          if (!Number.isFinite(fPax) || fPax < 1 || fPax > 20) {
            return json({ ok: false, error: 'Max passengers must be between 1 and 20.' }, 400);
          }
          if (!Number.isFinite(fLug) || fLug < 0 || fLug > 30) {
            return json({ ok: false, error: 'Max luggage must be between 0 and 30.' }, 400);
          }
          const nextActive = body.active === false || body.active === 0 ? 0 : 1;
          if (nextActive === 0) {
            const otherActive = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM fleet WHERE active = 1 AND id != ?')
              .bind(id)
              .first<{ cnt: number }>();
            if (Number(otherActive?.cnt || 0) === 0) {
              return json(
                { ok: false, error: 'Cannot hide the only active fleet vehicle. Add or enable another vehicle first.' },
                409
              );
            }
          }

          const safeImageUrl = sanitizeFleetImageUrl(body.image_url);
          if (!safeImageUrl) {
            return json({ ok: false, error: 'Photo URL must be an uploaded photo, /assets/ path, or https:// URL.' }, 400);
          }

          await env.DB.prepare(
            `UPDATE fleet
             SET name = ?, year = ?, make_model = ?, color = ?, max_passengers = ?, max_luggage = ?,
                 image_url = ?, description = ?, amenities_json = ?, active = ?
             WHERE id = ?`
          )
            .bind(
              body.name.trim(),
              Math.round(fYear),
              body.make_model?.trim() || body.name.trim(),
              body.color?.trim() || 'Obsidian Black',
              Math.round(fPax),
              Math.round(fLug),
              safeImageUrl,
              body.description?.trim() || '',
              JSON.stringify(Array.isArray(body.amenities) ? body.amenities : []),
              nextActive,
              id
            )
            .run();
          return json({ ok: true });
        }

        if (fleetMatch && method === 'DELETE') {
          const id = Number(fleetMatch[1]);
          const existingVehicle = await env.DB.prepare('SELECT id, active FROM fleet WHERE id = ?')
            .bind(id)
            .first<{ id: number; active: number }>();
          if (!existingVehicle) {
            return json({ ok: false, error: 'Vehicle not found.' }, 404);
          }
          const otherActive = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM fleet WHERE active = 1 AND id != ?')
            .bind(id)
            .first<{ cnt: number }>();
          if (existingVehicle.active === 1 && Number(otherActive?.cnt || 0) === 0) {
            return json(
              {
                ok: false,
                error: 'Cannot delete the only active fleet vehicle. Add another active vehicle first.',
              },
              409
            );
          }
          const upcomingCutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
          const upcoming = await env.DB.prepare(
            `SELECT COUNT(*) AS cnt FROM bookings
             WHERE vehicle_id = ? AND status IN ('pending', 'confirmed') AND pickup_datetime >= ?`
          )
            .bind(id, upcomingCutoff)
            .first<{ cnt: number }>();
          if (Number(upcoming?.cnt || 0) > 0) {
            return json(
              {
                ok: false,
                error: 'This vehicle has upcoming active reservations. Reassign or cancel them first, or hide it instead.',
              },
              409
            );
          }
          await env.DB.prepare('DELETE FROM fleet WHERE id = ?').bind(id).run();
          return json({ ok: true });
        }

        // --- PRICING ---
        if (pathname === '/api/admin/pricing' && method === 'GET') {
          return json({ ok: true, pricing: await getPricing(env.DB) });
        }

        if (pathname === '/api/admin/pricing' && method === 'PUT') {
          const body = await parseJsonBody<Partial<PricingConfig>>(request);
          if (!body) return json({ ok: false, error: 'Invalid JSON.' }, 400);

          const validation = validatePricingUpdate(body);
          if (!validation.ok) {
            return json({ ok: false, error: validation.error }, 400);
          }

          await env.DB.prepare(
            `UPDATE pricing_config
             SET p2p_base_fare = ?, p2p_per_mile = ?, p2p_min_fare = ?,
                 hourly_rate = ?, hourly_min_hours = ?, min_advance_notice_hours = ?,
                 operational_buffer_minutes = ?, traffic_safety_multiplier = ?,
                 updated_at = datetime('now')
             WHERE id = 1`
          )
            .bind(
              validation.values.p2p_base_fare,
              validation.values.p2p_per_mile,
              validation.values.p2p_min_fare,
              validation.values.hourly_rate,
              validation.values.hourly_min_hours,
              validation.values.min_advance_notice_hours,
              validation.values.operational_buffer_minutes,
              validation.values.traffic_safety_multiplier
            )
            .run();
          return json({ ok: true, pricing: await getPricing(env.DB) });
        }

        // --- FLAT ZONES ---
        if (pathname === '/api/admin/zones' && method === 'GET') {
          return json({ ok: true, zones: await getFlatZones(env.DB, false) });
        }

        if (pathname === '/api/admin/zones' && method === 'POST') {
          const body = await parseJsonBody<Partial<FlatZone>>(request);
          const flatRate = Number(body?.flat_rate);
          if (!body?.name?.trim() || !Number.isFinite(flatRate) || flatRate < 0 || flatRate > 10000) {
            return json({ ok: false, error: 'Zone name and valid flat rate ($0–$10,000) are required.' }, 400);
          }
          const res = await env.DB.prepare(
            `INSERT INTO flat_zones (name, origin_label, destination_label, flat_rate, direction, active, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              body.name.trim(),
              body.origin_label?.trim() || body.name.trim(),
              body.destination_label?.trim() || 'Nashville International Airport (BNA)',
              Number(body.flat_rate),
              body.direction?.trim() || 'Both Ways',
              body.active === 0 ? 0 : 1,
              Number(body.sort_order ?? 10)
            )
            .run();
          return json({ ok: true, id: res.meta.last_row_id }, 201);
        }

        const zoneMatch = pathname.match(/^\/api\/admin\/zones\/(\d+)$/);
        if (zoneMatch && method === 'PUT') {
          const id = Number(zoneMatch[1]);
          const body = await parseJsonBody<Partial<FlatZone>>(request);
          const flatRate = Number(body?.flat_rate);
          if (!body?.name?.trim() || !Number.isFinite(flatRate) || flatRate < 0 || flatRate > 10000) {
            return json({ ok: false, error: 'Zone name and valid flat rate ($0–$10,000) are required.' }, 400);
          }
          await env.DB.prepare(
            `UPDATE flat_zones
             SET name = ?, origin_label = ?, destination_label = ?, flat_rate = ?, direction = ?, active = ?, sort_order = ?
             WHERE id = ?`
          )
            .bind(
              body.name.trim(),
              body.origin_label?.trim() || body.name.trim(),
              body.destination_label?.trim() || 'Nashville International Airport (BNA)',
              Number(body.flat_rate),
              body.direction?.trim() || 'Both Ways',
              body.active === 0 ? 0 : 1,
              Number(body.sort_order ?? 10),
              id
            )
            .run();
          return json({ ok: true });
        }

        if (zoneMatch && method === 'DELETE') {
          await env.DB.prepare('DELETE FROM flat_zones WHERE id = ?').bind(Number(zoneMatch[1])).run();
          return json({ ok: true });
        }

        // --- VOUCHERS ---
        if (pathname === '/api/admin/vouchers' && method === 'GET') {
          const res = await env.DB.prepare('SELECT * FROM vouchers ORDER BY id DESC').all<Voucher>();
          return json({ ok: true, vouchers: res.results || [] });
        }

        if (pathname === '/api/admin/vouchers' && method === 'POST') {
          const body = await parseJsonBody<{
            code?: string;
            description?: string;
            discount_type?: 'percent' | 'fixed';
            discount_value?: number;
            min_fare?: number;
            max_uses?: number | null;
            expires_at?: string | null;
            active?: boolean;
          }>(request);

          const code = (body?.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
          if (!code) return json({ ok: false, error: 'Valid alphanumeric promo code is required.' }, 400);
          if (body?.discount_type !== 'percent' && body?.discount_type !== 'fixed') {
            return json({ ok: false, error: 'Discount type must be percent or fixed.' }, 400);
          }
          const value = Number(body.discount_value);
          if (!Number.isFinite(value) || value <= 0 || (body.discount_type === 'percent' && value > 100) || (body.discount_type === 'fixed' && value > 10000)) {
            return json(
              {
                ok: false,
                error: body.discount_type === 'percent' ? 'Percent discount must be between 1 and 100.' : 'Discount value must be between $1 and $10,000.',
              },
              400
            );
          }
          const minFareVal = Number(body.min_fare ?? 0);
          if (!Number.isFinite(minFareVal) || minFareVal < 0) {
            return json({ ok: false, error: 'Minimum fare must be zero or greater.' }, 400);
          }
          const maxUsesVal =
            body.max_uses === null || body.max_uses === undefined || (body.max_uses as unknown as string) === ''
              ? null
              : Math.round(Number(body.max_uses));
          if (maxUsesVal !== null && (!Number.isFinite(maxUsesVal) || maxUsesVal < 1)) {
            return json({ ok: false, error: 'Max uses must be 1 or greater (or blank for unlimited).' }, 400);
          }

          try {
            const res = await env.DB.prepare(
              `INSERT INTO vouchers (code, description, discount_type, discount_value, min_fare, max_uses, expires_at, active)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
              .bind(
                code,
                body.description?.trim() || '',
                body.discount_type,
                value,
                minFareVal,
                maxUsesVal,
                body.expires_at?.trim() || null,
                body.active === false ? 0 : 1
              )
              .run();
            return json({ ok: true, id: res.meta.last_row_id, code }, 201);
          } catch {
            return json({ ok: false, error: 'Could not create voucher. Promo code may already exist.' }, 409);
          }
        }

        const voucherMatch = pathname.match(/^\/api\/admin\/vouchers\/(\d+)$/);
        if (voucherMatch && method === 'PUT') {
          const id = Number(voucherMatch[1]);
          const body = await parseJsonBody<{
            code?: string;
            description?: string;
            discount_type?: 'percent' | 'fixed';
            discount_value?: number;
            min_fare?: number;
            max_uses?: number | null;
            expires_at?: string | null;
            active?: boolean;
          }>(request);
          if (!body) return json({ ok: false, error: 'Invalid JSON.' }, 400);

          const existing = await env.DB.prepare('SELECT * FROM vouchers WHERE id = ?').bind(id).first<Voucher>();
          if (!existing) return json({ ok: false, error: 'Voucher not found.' }, 404);

          const nextCode =
            body.code !== undefined
              ? body.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
              : existing.code;
          if (!nextCode) {
            return json({ ok: false, error: 'Valid alphanumeric promo code is required.' }, 400);
          }

          const nextType = body.discount_type !== undefined ? body.discount_type : existing.discount_type;
          if (nextType !== 'percent' && nextType !== 'fixed') {
            return json({ ok: false, error: 'Discount type must be percent or fixed.' }, 400);
          }

          const nextValue =
            body.discount_value !== undefined ? Number(body.discount_value) : existing.discount_value;
          if (
            !Number.isFinite(nextValue) ||
            nextValue <= 0 ||
            (nextType === 'percent' && nextValue > 100) ||
            (nextType === 'fixed' && nextValue > 10000)
          ) {
            return json(
              {
                ok: false,
                error:
                  nextType === 'percent'
                    ? 'Percent discount must be between 1 and 100.'
                    : 'Discount value must be between $1 and $10,000.',
              },
              400
            );
          }

          const nextMinFare = body.min_fare !== undefined ? Number(body.min_fare) : existing.min_fare;
          if (!Number.isFinite(nextMinFare) || nextMinFare < 0) {
            return json({ ok: false, error: 'Minimum fare must be zero or greater.' }, 400);
          }

          let nextMaxUses = existing.max_uses;
          if (body.max_uses !== undefined) {
            if (body.max_uses === null || (body.max_uses as unknown as string) === '') {
              nextMaxUses = null;
            } else {
              const parsedMax = Math.round(Number(body.max_uses));
              if (!Number.isFinite(parsedMax) || parsedMax < 1) {
                return json({ ok: false, error: 'Max uses must be 1 or greater (or blank for unlimited).' }, 400);
              }
              nextMaxUses = parsedMax;
            }
          }

          const nextExpiresAt =
            body.expires_at !== undefined ? body.expires_at?.trim() || null : existing.expires_at;

          try {
            await env.DB.prepare(
              `UPDATE vouchers
               SET code = ?, description = ?, discount_type = ?, discount_value = ?,
                   min_fare = ?, max_uses = ?, expires_at = ?, active = ?
               WHERE id = ?`
            )
              .bind(
                nextCode,
                body.description !== undefined ? body.description.trim() : existing.description,
                nextType,
                nextValue,
                nextMinFare,
                nextMaxUses,
                nextExpiresAt,
                body.active !== undefined ? (body.active ? 1 : 0) : existing.active,
                id
              )
              .run();
            return json({ ok: true, code: nextCode });
          } catch {
            return json({ ok: false, error: 'Could not update promo code. That code may already exist.' }, 409);
          }
        }

        if (voucherMatch && method === 'DELETE') {
          await env.DB.prepare('DELETE FROM vouchers WHERE id = ?').bind(Number(voucherMatch[1])).run();
          return json({ ok: true });
        }

        // --- SETTINGS ---
        if (pathname === '/api/admin/settings' && method === 'GET') {
          return json({ ok: true, settings: await getSettings(env.DB) });
        }

        if (pathname === '/api/admin/settings' && method === 'PUT') {
          const body = await parseJsonBody<Partial<SiteSettings>>(request);
          if (!body) return json({ ok: false, error: 'Invalid JSON.' }, 400);
          const cur = await getSettings(env.DB);

          await env.DB.prepare(
            `UPDATE site_settings
             SET business_name = ?, tagline = ?, public_phone = ?, public_email = ?,
                 dispatch_email = ?, dispatch_phone = ?, operating_hours = ?, service_area = ?,
                 airport_pickup_styles = ?, cancellation_policy = ?, wait_time_policy = ?,
                 payment_policy = ?, executive_bio = ?, sms_enabled = ?, email_enabled = ?,
                 updated_at = datetime('now')
             WHERE id = 1`
          )
            .bind(
              body.business_name?.trim() || cur.business_name,
              body.tagline?.trim() || cur.tagline,
              body.public_phone?.trim() || cur.public_phone,
              body.public_email?.trim() || cur.public_email,
              body.dispatch_email?.trim() || cur.dispatch_email,
              body.dispatch_phone?.trim() || cur.dispatch_phone,
              body.operating_hours?.trim() || cur.operating_hours,
              body.service_area?.trim() || cur.service_area,
              body.airport_pickup_styles?.trim() || cur.airport_pickup_styles,
              body.cancellation_policy?.trim() || cur.cancellation_policy,
              body.wait_time_policy?.trim() || cur.wait_time_policy,
              body.payment_policy?.trim() || cur.payment_policy,
              body.executive_bio?.trim() || cur.executive_bio,
              body.sms_enabled !== undefined ? (Number(body.sms_enabled) ? 1 : 0) : cur.sms_enabled,
              body.email_enabled !== undefined ? (Number(body.email_enabled) ? 1 : 0) : cur.email_enabled
            )
            .run();
          return json({ ok: true, settings: await getSettings(env.DB) });
        }

        if (pathname === '/api/admin/dispatch-logs' && method === 'GET') {
          const res = await env.DB.prepare('SELECT * FROM dispatch_logs ORDER BY id DESC LIMIT 500').all();
          return json({ ok: true, logs: res.results || [] });
        }

        return json({ ok: false, error: 'Admin endpoint not found.' }, 404);
      }

      // =====================================================================
      // STATIC ASSETS ROUTING
      // =====================================================================
      if (pathname === '/admin' || pathname === '/admin/') {
        const adminUrl = new URL('/admin.html', request.url);
        return env.ASSETS.fetch(new Request(adminUrl, request));
      }

      if (pathname === '/track' || pathname === '/track/') {
        const trackUrl = new URL('/track.html', request.url);
        return env.ASSETS.fetch(new Request(trackUrl, request));
      }

      if (pathname === '/privacy' || pathname === '/privacy/') {
        const privUrl = new URL('/privacy.html', request.url);
        return env.ASSETS.fetch(new Request(privUrl, request));
      }

      if (pathname === '/terms' || pathname === '/terms/') {
        const termsUrl = new URL('/terms.html', request.url);
        return env.ASSETS.fetch(new Request(termsUrl, request));
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'worker_error',
          path: pathname,
          method,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      return json(
        {
          ok: false,
          error: 'Internal server error. Please try again or call (615) 440-6254.',
        },
        500
      );
    }
}

function safeParseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
