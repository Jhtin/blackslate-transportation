import type { AppEnv, BookingRecord, SiteSettings } from '../types';
import { generateBookingIcs, utf8ToBase64 } from './ics';

export interface DispatchResult {
  emailStatus: string;
  smsStatus: string;
}

function normalizeUsPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (raw.trim().startsWith('+') && digits.length >= 10) return `+${digits}`;
  return null;
}

function formatReadableDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Chicago',
    timeZoneName: 'short',
  });
}

async function recordDispatchLog(
  db: D1Database,
  bookingId: number,
  bookingRef: string,
  channel: 'email' | 'sms',
  recipient: string,
  provider: string,
  status: string,
  detail: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO dispatch_logs (booking_id, booking_ref, channel, recipient, provider, status, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(bookingId, bookingRef, channel, recipient, provider, status, detail.slice(0, 500))
    .run();
}

export function escapeHtml(input: string | null | undefined): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildBookingEmailHtml(
  booking: BookingRecord,
  settings: SiteSettings,
  isDriverCopy: boolean
): string {
  const pickupFormatted = escapeHtml(formatReadableDate(booking.pickup_datetime));
  const serviceLabel = escapeHtml(
    booking.service_type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
  const pickupStyleLabel =
    booking.airport_pickup_style === 'meet_and_greet'
      ? 'Meet &amp; Greet (Inside Terminal)'
      : booking.airport_pickup_style === 'curbside'
      ? 'Curbside Pickup'
      : null;

  return `
  <div style="background:#0B0D10;color:#F3F4F6;font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;padding:24px;">
    <div style="max-width:600px;margin:0 auto;background:#14181F;border:1px solid rgba(200,169,106,0.35);border-radius:16px;overflow:hidden;">
      <div style="padding:20px 24px;border-bottom:1px solid rgba(255,255,255,0.08);">
        <p style="margin:0;color:#C8A96A;font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:700;">${escapeHtml(settings.business_name)}</p>
        <h1 style="margin:6px 0 0;color:#FFFFFF;font-size:20px;">${
          isDriverCopy ? 'New Dispatch Reservation Request' : 'Reservation Request Received'
        }</h1>
        <p style="margin:4px 0 0;color:#9CA3AF;font-size:13px;">Reference: <strong style="color:#DEC48C;">${escapeHtml(booking.reference_code)}</strong></p>
      </div>
      <div style="padding:22px 24px;font-size:14px;line-height:1.6;">
        <table style="width:100%;border-collapse:collapse;">
          <tr><td style="padding:6px 0;color:#9CA3AF;width:40%;">Pickup Time</td><td style="padding:6px 0;color:#FFFFFF;font-weight:600;">${pickupFormatted}</td></tr>
          <tr><td style="padding:6px 0;color:#9CA3AF;">Service</td><td style="padding:6px 0;color:#FFFFFF;">${serviceLabel}</td></tr>
          <tr><td style="padding:6px 0;color:#9CA3AF;">Vehicle</td><td style="padding:6px 0;color:#FFFFFF;">${escapeHtml(booking.vehicle_name)}</td></tr>
          <tr><td style="padding:6px 0;color:#9CA3AF;">Pickup</td><td style="padding:6px 0;color:#FFFFFF;">${escapeHtml(booking.pickup_address)}${
            booking.pickup_lat != null && booking.pickup_lng != null
              ? ` <a href="https://maps.google.com/?q=${Number(booking.pickup_lat).toFixed(6)},${Number(booking.pickup_lng).toFixed(6)}" style="color:#DEC48C;text-decoration:underline;font-size:12px;">[Open GPS Pin]</a>`
              : ''
          }</td></tr>
          ${
            booking.dropoff_address
              ? `<tr><td style="padding:6px 0;color:#9CA3AF;">Drop-off</td><td style="padding:6px 0;color:#FFFFFF;">${escapeHtml(booking.dropoff_address)}${
                  booking.dropoff_lat != null && booking.dropoff_lng != null
                    ? ` <a href="https://maps.google.com/?q=${Number(booking.dropoff_lat).toFixed(6)},${Number(booking.dropoff_lng).toFixed(6)}" style="color:#DEC48C;text-decoration:underline;font-size:12px;">[Open GPS Pin]</a>`
                    : ''
                }</td></tr>`
              : ''
          }
          ${
            booking.flat_zone_name
              ? `<tr><td style="padding:6px 0;color:#9CA3AF;">Flat Zone</td><td style="padding:6px 0;color:#FFFFFF;">${escapeHtml(booking.flat_zone_name)}</td></tr>`
              : ''
          }
          ${
            booking.flight_number
              ? `<tr><td style="padding:6px 0;color:#9CA3AF;">Flight #</td><td style="padding:6px 0;color:#FFFFFF;">${escapeHtml(booking.flight_number)}</td></tr>`
              : ''
          }
          ${
            pickupStyleLabel
              ? `<tr><td style="padding:6px 0;color:#9CA3AF;">Airport Pickup</td><td style="padding:6px 0;color:#FFFFFF;">${pickupStyleLabel}</td></tr>`
              : ''
          }
          <tr><td style="padding:6px 0;color:#9CA3AF;">Passengers / Luggage</td><td style="padding:6px 0;color:#FFFFFF;">${Number(booking.passengers)} pax · ${Number(booking.luggage)} bags</td></tr>
          <tr><td style="padding:6px 0;color:#9CA3AF;">Client</td><td style="padding:6px 0;color:#FFFFFF;">${escapeHtml(booking.customer_name)} (${escapeHtml(booking.customer_phone)})</td></tr>
          <tr><td style="padding:6px 0;color:#9CA3AF;">Estimated Total</td><td style="padding:6px 0;color:#DEC48C;font-size:16px;font-weight:700;">$${Number(booking.estimated_total).toFixed(2)}</td></tr>
          <tr><td style="padding:6px 0;color:#9CA3AF;">Payment</td><td style="padding:6px 0;color:#FFFFFF;">Pay Later / In-Person (No deposit required)</td></tr>
          ${
            booking.special_requests
              ? `<tr><td style="padding:6px 0;color:#9CA3AF;">Notes</td><td style="padding:6px 0;color:#FFFFFF;">${escapeHtml(booking.special_requests)}</td></tr>`
              : ''
          }
        </table>
        <div style="margin-top:18px;padding:12px 14px;background:#0B0D10;border:1px solid rgba(255,255,255,0.08);border-radius:10px;font-size:12px;color:#9CA3AF;">
          A calendar invitation (<code>${escapeHtml(booking.reference_code)}.ics</code>) is attached so you can add this reservation directly to your calendar.<br/>
          ${escapeHtml(settings.cancellation_policy)} ${escapeHtml(settings.wait_time_policy)}
        </div>
      </div>
      <div style="padding:14px 24px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;color:#9CA3AF;">
        ${escapeHtml(settings.business_name)} · ${escapeHtml(settings.public_phone)} · ${escapeHtml(settings.public_email)}
      </div>
    </div>
  </div>`;
}

async function sendResendEmail(
  env: AppEnv,
  to: string,
  subject: string,
  html: string,
  icsContent: string,
  icsFilename: string
): Promise<{ status: string; detail: string }> {
  if (!env.RESEND_API_KEY) {
    return {
      status: 'dry_run',
      detail: 'RESEND_API_KEY not configured yet; email & .ics payload generated in dry-run mode.',
    };
  }

  const from = env.RESEND_FROM_EMAIL || 'BlackSlate Dispatch <dispatch@blackslatetransportation.com>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      html,
      attachments: [
        {
          filename: icsFilename,
          content: utf8ToBase64(icsContent),
          content_type: 'text/calendar; charset=utf-8; method=PUBLISH',
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    return { status: 'failed', detail: `Resend HTTP ${res.status}: ${errText}` };
  }

  const data = (await res.json()) as { id?: string };
  return { status: 'sent', detail: `Resend ID: ${data.id || 'ok'}` };
}

async function sendTwilioSms(
  env: AppEnv,
  toPhone: string,
  body: string
): Promise<{ status: string; detail: string }> {
  const normalized = normalizeUsPhone(toPhone);
  if (!normalized) {
    return { status: 'skipped', detail: `Invalid phone format: ${toPhone}` };
  }

  if (
    !env.TWILIO_ACCOUNT_SID ||
    !env.TWILIO_AUTH_TOKEN ||
    (!env.TWILIO_FROM_NUMBER && !env.TWILIO_MESSAGING_SERVICE_SID)
  ) {
    return {
      status: 'dry_run',
      detail: `Twilio credentials not configured yet; SMS ready for ${normalized}: "${body.slice(0, 120)}"`,
    };
  }

  const form = new URLSearchParams();
  form.set('To', normalized);
  form.set('Body', body);
  if (env.TWILIO_MESSAGING_SERVICE_SID) {
    form.set('MessagingServiceSid', env.TWILIO_MESSAGING_SERVICE_SID);
  } else if (env.TWILIO_FROM_NUMBER) {
    form.set('From', env.TWILIO_FROM_NUMBER);
  }

  const authHeader = `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`;
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
    env.TWILIO_ACCOUNT_SID
  )}/Messages.json`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    return { status: 'failed', detail: `Twilio HTTP ${res.status}: ${errText}` };
  }

  const data = (await res.json()) as { sid?: string; status?: string };
  return { status: 'sent', detail: `Twilio SID: ${data.sid || 'ok'} (${data.status || 'queued'})` };
}

export async function dispatchBookingNotifications(
  env: AppEnv,
  booking: BookingRecord,
  settings: SiteSettings
): Promise<DispatchResult> {
  const icsContent = generateBookingIcs(booking, settings);
  const icsFilename = `${booking.reference_code}.ics`;
  const pickupReadable = formatReadableDate(booking.pickup_datetime);

  let emailStatus = 'disabled';
  let smsStatus = 'disabled';

  if (settings.email_enabled === 1) {
    // 1. Dispatch / Calendar Sync Email to Kyle (06auxin-filters@icloud.com)
    const dispatchEmail = settings.dispatch_email || settings.public_email;
    const driverRes = await sendResendEmail(
      env,
      dispatchEmail,
      `[New Dispatch] ${booking.reference_code} · ${booking.customer_name} · ${pickupReadable}`,
      buildBookingEmailHtml(booking, settings, true),
      icsContent,
      icsFilename
    );
    await recordDispatchLog(
      env.DB,
      booking.id,
      booking.reference_code,
      'email',
      dispatchEmail,
      'resend',
      driverRes.status,
      driverRes.detail
    );

    // 2. Confirmation Email + .ics to Client
    const clientRes = await sendResendEmail(
      env,
      booking.customer_email,
      `BlackSlate Transportation — Reservation Request ${booking.reference_code}`,
      buildBookingEmailHtml(booking, settings, false),
      icsContent,
      icsFilename
    );
    await recordDispatchLog(
      env.DB,
      booking.id,
      booking.reference_code,
      'email',
      booking.customer_email,
      'resend',
      clientRes.status,
      clientRes.detail
    );

    emailStatus = driverRes.status;
  }

  if (settings.sms_enabled === 1) {
    const routeSummary = booking.flat_zone_name
      ? booking.flat_zone_name
      : booking.dropoff_address
      ? `${booking.pickup_address} -> ${booking.dropoff_address}`
      : booking.pickup_address;

    const driverSmsBody = [
      `BLACKSLATE DISPATCH ${booking.reference_code}`,
      `${booking.customer_name} (${booking.customer_phone})`,
      `When: ${pickupReadable}`,
      `Route: ${routeSummary}`,
      booking.pickup_lat != null && booking.pickup_lng != null
        ? `Pickup Pin: https://maps.google.com/?q=${booking.pickup_lat.toFixed(5)},${booking.pickup_lng.toFixed(5)}`
        : null,
      booking.flight_number ? `Flight: ${booking.flight_number}` : null,
      `Est: $${booking.estimated_total.toFixed(2)} (Pay In-Person)`,
    ]
      .filter(Boolean)
      .join(' | ');

    const driverSms = await sendTwilioSms(env, settings.dispatch_phone, driverSmsBody);
    await recordDispatchLog(
      env.DB,
      booking.id,
      booking.reference_code,
      'sms',
      settings.dispatch_phone,
      'twilio',
      driverSms.status,
      driverSms.detail
    );

    const clientSmsBody = `BlackSlate Transportation: We received your reservation request (${booking.reference_code}) for ${pickupReadable}. Est. $${booking.estimated_total.toFixed(2)} (Pay in-person). Questions? Call ${settings.public_phone}.`;
    const clientSms = await sendTwilioSms(env, booking.customer_phone, clientSmsBody);
    await recordDispatchLog(
      env.DB,
      booking.id,
      booking.reference_code,
      'sms',
      booking.customer_phone,
      'twilio',
      clientSms.status,
      clientSms.detail
    );

    smsStatus = driverSms.status;
  }

  await env.DB.prepare(
    `UPDATE bookings SET email_dispatch_status = ?, sms_dispatch_status = ?, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(emailStatus, smsStatus, booking.id)
    .run();

  console.log(
    JSON.stringify({
      event: 'booking_dispatched',
      reference: booking.reference_code,
      emailStatus,
      smsStatus,
    })
  );

  return { emailStatus, smsStatus };
}

export async function notifyBookingStatusChange(
  env: AppEnv,
  booking: BookingRecord,
  settings: SiteSettings
): Promise<void> {
  if (settings.sms_enabled !== 1) return;
  const pickupReadable = formatReadableDate(booking.pickup_datetime);
  let body = '';
  if (booking.status === 'confirmed') {
    body = `BlackSlate Transportation: Your reservation ${booking.reference_code} for ${pickupReadable} is CONFIRMED. Your chauffeur will meet you in our 2025 Black Chevrolet Suburban. Need anything? Call ${settings.public_phone}.`;
  } else if (booking.status === 'cancelled') {
    body = `BlackSlate Transportation: Your reservation ${booking.reference_code} for ${pickupReadable} has been cancelled. Call ${settings.public_phone} to rebook anytime.`;
  } else {
    return;
  }

  const res = await sendTwilioSms(env, booking.customer_phone, body);
  await recordDispatchLog(
    env.DB,
    booking.id,
    booking.reference_code,
    'sms',
    booking.customer_phone,
    'twilio',
    res.status,
    `Status update (${booking.status}): ${res.detail}`
  );
}
