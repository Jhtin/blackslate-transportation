import {
  clearSessionCookie,
  createSessionCookie,
  isAuthenticatedAdmin,
  verifyAdminPassword,
} from './lib/auth';
import { dispatchBookingNotifications, notifyBookingStatusChange } from './lib/dispatch';
import { generateBookingIcs } from './lib/ics';
import {
  calculateEstimate,
  generateBookingReference,
  validateAdvanceNotice,
} from './lib/pricing';
import type {
  AirportPickupStyle,
  AppEnv,
  BookingRecord,
  BookingStatus,
  EstimateRequest,
  FlatZone,
  FleetVehicle,
  PricingConfig,
  PricingMode,
  ServiceType,
  SiteSettings,
  Voucher,
} from './types';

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

async function parseJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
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

async function getVoucherByCode(db: D1Database, code?: string | null): Promise<Voucher | null> {
  const cleaned = (code || '').trim().toUpperCase();
  if (!cleaned) return null;
  return await db.prepare('SELECT * FROM vouchers WHERE UPPER(code) = ?').bind(cleaned).first<Voucher>();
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
    const { pathname } = url;
    const method = request.method.toUpperCase();
    const isHttps = url.protocol === 'https:';

    try {
      // =====================================================================
      // PUBLIC API
      // =====================================================================
      if (pathname === '/api/health' && method === 'GET') {
        return json({ ok: true, service: 'blackslate-transportation', timestamp: new Date().toISOString() });
      }

      if (pathname === '/api/config' && method === 'GET') {
        const [settings, pricing, zones, fleet] = await Promise.all([
          getSettings(env.DB),
          getPricing(env.DB),
          getFlatZones(env.DB, true),
          getFleet(env.DB, true),
        ]);
        return json({
          settings: sanitizePublicSettings(settings),
          pricing,
          flat_zones: zones,
          fleet: fleet.map((v) => ({
            ...v,
            amenities: safeParseJsonArray(v.amenities_json),
          })),
          features: {
            google_maps_enabled: Boolean(env.GOOGLE_MAPS_API_KEY),
            sms_enabled: settings.sms_enabled === 1,
            email_enabled: settings.email_enabled === 1,
          },
        });
      }

      if (pathname === '/api/distance' && method === 'POST') {
        if (!env.GOOGLE_MAPS_API_KEY) {
          return json({ ok: false, error: 'Automatic distance lookup is not enabled; enter estimated miles manually.' }, 400);
        }
        const body = await parseJsonBody<{ origin?: string; destination?: string }>(request);
        if (!body?.origin?.trim() || !body?.destination?.trim()) {
          return json({ ok: false, error: 'Origin and destination are required.' }, 400);
        }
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
        const body = await parseJsonBody<EstimateRequest>(request);
        if (!body) return json({ ok: false, error: 'Invalid JSON request body.' }, 400);

        const [pricing, zones, voucher] = await Promise.all([
          getPricing(env.DB),
          getFlatZones(env.DB, true),
          getVoucherByCode(env.DB, body.voucher_code),
        ]);

        const est = calculateEstimate(body, pricing, zones, voucher, body.voucher_code);
        if (!est.ok) return json({ ok: false, error: est.error }, 400);
        return json({ ok: true, estimate: est.breakdown });
      }

      if (pathname === '/api/bookings' && method === 'POST') {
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
        if (body.pricing_mode === 'distance' && !body.dropoff_address?.trim()) {
          return json({ ok: false, error: 'Drop-off address is required for point-to-point trips.' }, 400);
        }
        if (!body.customer_name?.trim() || !body.customer_email?.trim() || !body.customer_phone?.trim()) {
          return json({ ok: false, error: 'Full name, email, and mobile phone are required.' }, 400);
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
        if (body.voucher_code?.trim() && est.breakdown.voucher_error) {
          return json({ ok: false, error: est.breakdown.voucher_error }, 400);
        }

        const vehicle =
          fleet.find((v) => v.id === Number(body.vehicle_id)) || fleet[0] || null;
        const maxPax = vehicle ? vehicle.max_passengers : 7;
        const passengers = Math.max(1, Math.min(maxPax, Number(body.passengers) || 1));
        const luggage = Math.max(0, Math.min(20, Number(body.luggage) || 0));

        const referenceCode = generateBookingReference();
        const pickupIso = noticeCheck.parsedDate.toISOString();

        const toCoord = (v: unknown): number | null => {
          const n = Number(v);
          return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && Math.abs(n) <= 180 ? n : null;
        };

        const insertResult = await env.DB.prepare(
          `INSERT INTO bookings (
            reference_code, status, service_type, pricing_mode,
            flat_zone_id, flat_zone_name, pickup_address, dropoff_address,
            pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
            distance_miles, duration_hours, pickup_datetime,
            airport_code, flight_number, airport_pickup_style,
            vehicle_id, vehicle_name, passengers, luggage,
            customer_name, customer_email, customer_phone, special_requests,
            voucher_code, subtotal, discount_amount, estimated_total, payment_method
          ) VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pay_later_in_person')`
        )
          .bind(
            referenceCode,
            body.service_type,
            body.pricing_mode,
            body.pricing_mode === 'flat_zone' ? Number(body.flat_zone_id) : null,
            est.breakdown.flat_zone_name,
            body.pickup_address.trim(),
            body.dropoff_address?.trim() || null,
            toCoord(body.pickup_lat),
            toCoord(body.pickup_lng),
            toCoord(body.dropoff_lat),
            toCoord(body.dropoff_lng),
            body.pricing_mode === 'distance' ? Number(body.distance_miles) : null,
            body.pricing_mode === 'hourly' ? Number(body.duration_hours) : null,
            pickupIso,
            body.airport_code?.trim() || (body.service_type === 'airport_transfer' ? 'BNA' : null),
            body.flight_number?.trim() || null,
            body.airport_pickup_style || null,
            vehicle ? vehicle.id : null,
            vehicle ? vehicle.name : '2025 Black Chevrolet Suburban',
            passengers,
            luggage,
            body.customer_name.trim(),
            body.customer_email.trim(),
            body.customer_phone.trim(),
            body.special_requests?.trim() || null,
            est.breakdown.voucher_applied ? est.breakdown.voucher_applied.code : null,
            est.breakdown.subtotal,
            est.breakdown.discount_amount,
            est.breakdown.estimated_total
          )
          .run();

        if (est.breakdown.voucher_applied) {
          await env.DB.prepare('UPDATE vouchers SET uses_count = uses_count + 1 WHERE UPPER(code) = ?')
            .bind(est.breakdown.voucher_applied.code.toUpperCase())
            .run();
        }

        const bookingId = Number(insertResult.meta.last_row_id);
        const createdBooking = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
          .bind(bookingId)
          .first<BookingRecord>();

        let dispatch = { emailStatus: 'pending', smsStatus: 'pending' };
        if (createdBooking) {
          dispatch = await dispatchBookingNotifications(env, createdBooking, settings);
        }

        return json(
          {
            ok: true,
            booking: {
              reference_code: referenceCode,
              status: 'pending',
              pickup_datetime: pickupIso,
              vehicle_name: vehicle ? vehicle.name : '2025 Black Chevrolet Suburban',
              subtotal: est.breakdown.subtotal,
              discount_amount: est.breakdown.discount_amount,
              estimated_total: est.breakdown.estimated_total,
              voucher_code: est.breakdown.voucher_applied?.code || null,
              payment_method: 'Pay Later / In-Person',
              ics_url: `/api/bookings/${encodeURIComponent(referenceCode)}/ics`,
              dispatch,
            },
          },
          201
        );
      }

      const icsMatch = pathname.match(/^\/api\/bookings\/([A-Za-z0-9-]+)\/ics$/);
      if (icsMatch && method === 'GET') {
        const ref = icsMatch[1].toUpperCase();
        const [booking, settings] = await Promise.all([
          env.DB.prepare('SELECT * FROM bookings WHERE UPPER(reference_code) = ?')
            .bind(ref)
            .first<BookingRecord>(),
          getSettings(env.DB),
        ]);
        if (!booking) {
          return json({ ok: false, error: 'Booking not found.' }, 404);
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
      // ADMIN AUTH API
      // =====================================================================
      if (pathname === '/api/admin/login' && method === 'POST') {
        const body = await parseJsonBody<{ password?: string }>(request);
        if (!body?.password) {
          return json({ ok: false, error: 'Password is required.' }, 400);
        }
        const valid = await verifyAdminPassword(body.password, env);
        if (!valid) {
          return json({ ok: false, error: 'Invalid admin password.' }, 401);
        }
        const cookie = await createSessionCookie(env, isHttps);
        return json({ ok: true }, 200, { 'Set-Cookie': cookie });
      }

      if (pathname === '/api/admin/logout' && method === 'POST') {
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
        const authenticated = await isAuthenticatedAdmin(request, env);
        if (!authenticated) {
          return json({ ok: false, error: 'Unauthorized. Please sign in.' }, 401);
        }

        if (pathname === '/api/admin/overview' && method === 'GET') {
          const [summary, byService, byDay, recentLogs, voucherStats] = await Promise.all([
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
              `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS count, SUM(estimated_total) AS revenue
               FROM bookings WHERE status != 'cancelled'
               GROUP BY substr(created_at, 1, 10)
               ORDER BY day DESC LIMIT 14`
            ).all(),
            env.DB.prepare(
              `SELECT * FROM dispatch_logs ORDER BY id DESC LIMIT 20`
            ).all(),
            env.DB.prepare(
              `SELECT COUNT(*) AS active_vouchers, COALESCE(SUM(uses_count), 0) AS total_redemptions
               FROM vouchers WHERE active = 1`
            ).first(),
          ]);

          return json({
            ok: true,
            summary: summary || {},
            voucher_stats: voucherStats || { active_vouchers: 0, total_redemptions: 0 },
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
            recent_logs: recentLogs.results || [],
          });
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
          const stmt = env.DB.prepare(`SELECT * FROM bookings ${where} ORDER BY created_at DESC LIMIT 200`);
          const res = await stmt.bind(...params).all<BookingRecord>();
          return json({ ok: true, bookings: res.results || [] });
        }

        const bookingIdMatch = pathname.match(/^\/api\/admin\/bookings\/(\d+)$/);
        if (bookingIdMatch && method === 'PATCH') {
          const id = Number(bookingIdMatch[1]);
          const body = await parseJsonBody<{
            status?: BookingStatus;
            admin_notes?: string;
            notify_client_sms?: boolean;
          }>(request);
          if (!body) return json({ ok: false, error: 'Invalid JSON.' }, 400);

          const existing = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
            .bind(id)
            .first<BookingRecord>();
          if (!existing) return json({ ok: false, error: 'Booking not found.' }, 404);

          const nextStatus = body.status || existing.status;
          const nextNotes = body.admin_notes !== undefined ? body.admin_notes : existing.admin_notes;

          await env.DB.prepare(
            `UPDATE bookings SET status = ?, admin_notes = ?, updated_at = datetime('now') WHERE id = ?`
          )
            .bind(nextStatus, nextNotes, id)
            .run();

          const updated = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
            .bind(id)
            .first<BookingRecord>();

          if (body.notify_client_sms && updated && nextStatus !== existing.status) {
            const settings = await getSettings(env.DB);
            ctx.waitUntil(notifyBookingStatusChange(env, updated, settings));
          }

          return json({ ok: true, booking: updated });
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

          const res = await env.DB.prepare(
            `INSERT INTO fleet (name, year, make_model, color, max_passengers, max_luggage, image_url, description, amenities_json, active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              body.name.trim(),
              Number(body.year) || 2025,
              body.make_model?.trim() || body.name.trim(),
              body.color?.trim() || 'Obsidian Black',
              Number(body.max_passengers) || 7,
              Number(body.max_luggage) || 6,
              body.image_url?.trim() || '/assets/suburban-hero.jpg',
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
            active?: boolean;
          }>(request);
          if (!body?.name?.trim()) return json({ ok: false, error: 'Vehicle name is required.' }, 400);

          await env.DB.prepare(
            `UPDATE fleet
             SET name = ?, year = ?, make_model = ?, color = ?, max_passengers = ?, max_luggage = ?,
                 image_url = ?, description = ?, amenities_json = ?, active = ?
             WHERE id = ?`
          )
            .bind(
              body.name.trim(),
              Number(body.year) || 2025,
              body.make_model?.trim() || body.name.trim(),
              body.color?.trim() || 'Obsidian Black',
              Number(body.max_passengers) || 7,
              Number(body.max_luggage) || 6,
              body.image_url?.trim() || '/assets/suburban-hero.jpg',
              body.description?.trim() || '',
              JSON.stringify(Array.isArray(body.amenities) ? body.amenities : []),
              body.active === false ? 0 : 1,
              id
            )
            .run();
          return json({ ok: true });
        }

        if (fleetMatch && method === 'DELETE') {
          await env.DB.prepare('DELETE FROM fleet WHERE id = ?').bind(Number(fleetMatch[1])).run();
          return json({ ok: true });
        }

        // --- PRICING ---
        if (pathname === '/api/admin/pricing' && method === 'GET') {
          return json({ ok: true, pricing: await getPricing(env.DB) });
        }

        if (pathname === '/api/admin/pricing' && method === 'PUT') {
          const body = await parseJsonBody<Partial<PricingConfig>>(request);
          if (!body) return json({ ok: false, error: 'Invalid JSON.' }, 400);

          await env.DB.prepare(
            `UPDATE pricing_config
             SET p2p_base_fare = ?, p2p_per_mile = ?, p2p_min_fare = ?,
                 hourly_rate = ?, hourly_min_hours = ?, min_advance_notice_hours = ?,
                 updated_at = datetime('now')
             WHERE id = 1`
          )
            .bind(
              Number(body.p2p_base_fare ?? 25),
              Number(body.p2p_per_mile ?? 3),
              Number(body.p2p_min_fare ?? 50),
              Number(body.hourly_rate ?? 65),
              Math.max(1, Number(body.hourly_min_hours ?? 2)),
              Math.max(0, Number(body.min_advance_notice_hours ?? 2))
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
          if (!body?.name?.trim() || !Number.isFinite(Number(body.flat_rate))) {
            return json({ ok: false, error: 'Zone name and flat rate are required.' }, 400);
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
          if (!body?.name?.trim() || !Number.isFinite(Number(body.flat_rate))) {
            return json({ ok: false, error: 'Zone name and flat rate are required.' }, 400);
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
          if (!Number.isFinite(value) || value <= 0) {
            return json({ ok: false, error: 'Discount value must be greater than zero.' }, 400);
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
                Math.max(0, Number(body.min_fare ?? 0)),
                body.max_uses ? Number(body.max_uses) : null,
                body.expires_at?.trim() || null,
                body.active === false ? 0 : 1
              )
              .run();
            return json({ ok: true, id: res.meta.last_row_id, code }, 201);
          } catch (err) {
            return json({ ok: false, error: `Could not create voucher (code may already exist): ${String(err)}` }, 409);
          }
        }

        const voucherMatch = pathname.match(/^\/api\/admin\/vouchers\/(\d+)$/);
        if (voucherMatch && method === 'PUT') {
          const id = Number(voucherMatch[1]);
          const body = await parseJsonBody<{ active?: boolean; description?: string; max_uses?: number | null }>(request);
          if (!body) return json({ ok: false, error: 'Invalid JSON.' }, 400);

          const existing = await env.DB.prepare('SELECT * FROM vouchers WHERE id = ?').bind(id).first<Voucher>();
          if (!existing) return json({ ok: false, error: 'Voucher not found.' }, 404);

          await env.DB.prepare(
            `UPDATE vouchers SET active = ?, description = ?, max_uses = ? WHERE id = ?`
          )
            .bind(
              body.active !== undefined ? (body.active ? 1 : 0) : existing.active,
              body.description !== undefined ? body.description : existing.description,
              body.max_uses !== undefined ? body.max_uses : existing.max_uses,
              id
            )
            .run();
          return json({ ok: true });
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
          const res = await env.DB.prepare('SELECT * FROM dispatch_logs ORDER BY id DESC LIMIT 100').all();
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
  },
} satisfies ExportedHandler<AppEnv>;

function safeParseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
