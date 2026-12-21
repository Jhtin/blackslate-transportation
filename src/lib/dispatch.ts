import type { AppEnv, BookingRecord, SiteSettings } from '../types';
import { generateBookingIcs, utf8ToBase64 } from './ics';

export const DEFAULT_SMS_DAILY_CAP = 40;
export const DEFAULT_EMAIL_DAILY_CAP = 90; // Keeps safely inside Resend's 100/day Free Tier

export interface DispatchResult {
  emailStatus: string;
  smsStatus: string;
}

/**
 * Strictly allows US/Canada NANP (+1) numbers for Twilio SMS to prevent
 * international SMS-pumping / toll-fraud charges.
 */
export function normalizeUsPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[2-9]/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1') && /^1[2-9]/.test(digits)) return `+${digits}`;
  return null;
}

/**
 * Normalizes SMS text to pure ASCII / GSM-7 and enforces <= 155 characters
 * so every Twilio message is guaranteed to bill as a single 1-segment SMS
 * (preventing hidden Unicode characters from triggering 70-char UCS-2 billing).
 */
export function toGsm7SingleSegment(input: string, maxLen = 155): string {
  const ascii = String(input || '')
    .replace(/[·•]/g, '-')
    .replace(/[—–]/g, '-')
    .replace(/→/g, '->')
    .replace(/↔/g, '<->')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (ascii.length <= maxLen) return ascii;
  return ascii.slice(0, Math.max(1, maxLen - 3)).trimEnd() + '...';
}

export async function getDailyDispatchSentCount(
  db: D1Database,
  channel: 'email' | 'sms'
): Promise<number> {
  try {
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM dispatch_logs
         WHERE channel = ? AND status = 'sent' AND created_at >= datetime('now', '-1 day')`
      )
      .bind(channel)
      .first<{ cnt: number }>();
    return Number(row?.cnt || 0);
  } catch {
    return 0;
  }
}

export function getCostGuardrailCaps(env: AppEnv): { smsDailyCap: number; emailDailyCap: number } {
  const rawEnv = env as unknown as Record<string, string | undefined>;
  const sms = Number(rawEnv.SMS_DAILY_CAP);
  const email = Number(rawEnv.EMAIL_DAILY_CAP);
  return {
    smsDailyCap: Number.isFinite(sms) && sms >= 1 ? Math.round(sms) : DEFAULT_SMS_DAILY_CAP,
    emailDailyCap: Number.isFinite(email) && email >= 1 ? Math.round(email) : DEFAULT_EMAIL_DAILY_CAP,
  };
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
  isDriverCopy: boolean,
  appUrl = 'https://blackslate-transportation.builtbyjstin.workers.dev'
): string {
  const baseUrl = appUrl.replace(/\/$/, '');
  const ctaUrl = isDriverCopy
    ? `${baseUrl}/admin`
    : `${baseUrl}/track?ref=${encodeURIComponent(booking.reference_code)}`;
  const ctaLabel = isDriverCopy
    ? 'Open Chauffeur Dispatch Portal'
    : 'Track Live Status &amp; Print Receipt';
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
        <div style="margin-top:20px;">
          <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:11px 22px;border-radius:999px;background:#C8A96A;color:#090B10;font-weight:700;font-size:12px;letter-spacing:1px;text-transform:uppercase;text-decoration:none;">${ctaLabel}</a>
        </div>
        <div style="margin-top:16px;padding:12px 14px;background:#0B0D10;border:1px solid rgba(255,255,255,0.08);border-radius:10px;font-size:12px;color:#9CA3AF;">
          A calendar invitation (<code>${escapeHtml(booking.reference_code)}.ics</code>) is attached so you can add this reservation directly to your calendar.<br/>
          ${escapeHtml(settings.cancellation_policy)} ${escapeHtml(settings.wait_time_policy)}<br/>
          <a href="${escapeHtml(baseUrl)}/terms" style="color:#DEC48C;text-decoration:underline;">View full Terms of Service, Overtime/Route Change &amp; Cancellation Policy</a>
        </div>
      </div>
      <div style="padding:14px 24px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;color:#9CA3AF;">
        ${escapeHtml(settings.business_name)} · ${escapeHtml(settings.public_phone)} · ${escapeHtml(settings.public_email)}
      </div>
    </div>
  </div>`;
}

export function buildCompletionEmailHtml(
  booking: BookingRecord,
  settings: SiteSettings,
  appUrl: string
): string {
  const pickupFormatted = escapeHtml(formatReadableDate(booking.pickup_datetime));
  const settledMatch = String(booking.admin_notes || '').match(/\[Settled via ([^\]]+)\]/i);
  const settledVia = settledMatch ? `In-Person — ${escapeHtml(settledMatch[1].trim())}` : 'In-Person';
  const adjAmt = Number(booking.adjustment_amount || 0);
  const receiptUrl = `${appUrl.replace(/\/$/, '')}/api/bookings/${encodeURIComponent(
    booking.reference_code
  )}/receipt?verify=${encodeURIComponent(booking.customer_email)}`;
  return `
  <div style="background:#0B0D10;color:#F3F4F6;font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;padding:24px;">
    <div style="max-width:600px;margin:0 auto;background:#14181F;border:1px solid rgba(200,169,106,0.35);border-radius:16px;overflow:hidden;">
      <div style="padding:20px 24px;border-bottom:1px solid rgba(255,255,255,0.08);">
        <p style="margin:0;color:#C8A96A;font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:700;">${escapeHtml(settings.business_name)}</p>
        <h1 style="margin:6px 0 0;color:#FFFFFF;font-size:20px;">Thank You for Riding with BlackSlate</h1>
        <p style="margin:4px 0 0;color:#9CA3AF;font-size:13px;">Reference: <strong style="color:#DEC48C;">${escapeHtml(booking.reference_code)}</strong> · Completed</p>
      </div>
      <div style="padding:22px 24px;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 14px;color:#E5E7EB;">Hello ${escapeHtml(booking.customer_name)}, your private chauffeur trip on <strong>${pickupFormatted}</strong> is now complete.</p>
        <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
          <tr><td style="padding:5px 0;color:#9CA3AF;width:36%;">Route</td><td style="padding:5px 0;color:#FFFFFF;">${escapeHtml(booking.pickup_address)}${booking.dropoff_address ? ` &rarr; ${escapeHtml(booking.dropoff_address)}` : ''}</td></tr>
          <tr><td style="padding:5px 0;color:#9CA3AF;">Vehicle</td><td style="padding:5px 0;color:#FFFFFF;">${escapeHtml(booking.vehicle_name)}</td></tr>
          ${adjAmt !== 0 ? `<tr><td style="padding:5px 0;color:#9CA3AF;">In-Trip Updates</td><td style="padding:5px 0;color:#DEC48C;">${adjAmt < 0 ? '-' : '+'}$${Math.abs(adjAmt).toFixed(2)} (itemized on receipt)</td></tr>` : ''}
          <tr><td style="padding:5px 0;color:#9CA3AF;">Total Settled</td><td style="padding:5px 0;color:#DEC48C;font-size:16px;font-weight:700;">$${Number(booking.estimated_total).toFixed(2)} (${settledVia})</td></tr>
        </table>
        <a href="${escapeHtml(receiptUrl)}" style="display:inline-block;padding:11px 20px;border-radius:999px;background:#C8A96A;color:#090B10;font-weight:700;font-size:12px;letter-spacing:1px;text-transform:uppercase;text-decoration:none;">View &amp; Print Corporate Receipt</a>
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
  icsContent?: string | null,
  icsFilename?: string | null,
  isPriorityDriver = false
): Promise<{ status: string; detail: string }> {
  if (!env.RESEND_API_KEY) {
    return {
      status: 'dry_run',
      detail: 'RESEND_API_KEY not configured yet; email payload generated in dry-run mode.',
    };
  }

  const { emailDailyCap } = getCostGuardrailCaps(env);
  const sentToday = await getDailyDispatchSentCount(env.DB, 'email');
  const effectiveCap = isPriorityDriver ? emailDailyCap + 5 : emailDailyCap;
  if (sentToday >= effectiveCap) {
    return {
      status: 'capped',
      detail: `Daily email guardrail (${effectiveCap}/24h) reached to stay within Resend Free Tier.`,
    };
  }

  const from = env.RESEND_FROM_EMAIL || 'BlackSlate Dispatch <dispatch@blackslatetransportation.com>';
  const payload: Record<string, unknown> = {
    from,
    to: [to],
    subject,
    html,
  };
  if (icsContent && icsFilename) {
    payload.attachments = [
      {
        filename: icsFilename,
        content: utf8ToBase64(icsContent),
        content_type: 'text/calendar; charset=utf-8; method=PUBLISH',
      },
    ];
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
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
  rawBody: string
): Promise<{ status: string; detail: string }> {
  const normalized = normalizeUsPhone(toPhone);
  if (!normalized) {
    return { status: 'skipped', detail: `Non-US or invalid phone blocked to prevent toll fraud: ${toPhone}` };
  }

  const body = toGsm7SingleSegment(rawBody, 155);

  if (
    !env.TWILIO_ACCOUNT_SID ||
    !env.TWILIO_AUTH_TOKEN ||
    (!env.TWILIO_FROM_NUMBER && !env.TWILIO_MESSAGING_SERVICE_SID)
  ) {
    return {
      status: 'dry_run',
      detail: `Twilio dry-run (${body.length} chars, 1 seg) for ${normalized}: "${body}"`,
    };
  }

  const { smsDailyCap } = getCostGuardrailCaps(env);
  const sentToday = await getDailyDispatchSentCount(env.DB, 'sms');
  if (sentToday >= smsDailyCap) {
    return {
      status: 'capped',
      detail: `Daily SMS cost cap (${smsDailyCap}/24h) reached; skipped Twilio send to protect budget.`,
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
  return { status: 'sent', detail: `Twilio SID: ${data.sid || 'ok'} (${data.status || 'queued'}, 1 seg)` };
}

export async function dispatchBookingNotifications(
  env: AppEnv,
  booking: BookingRecord,
  settings: SiteSettings,
  opts: { skipDriverSms?: boolean } = {}
): Promise<DispatchResult> {
  const icsContent = generateBookingIcs(booking, settings);
  const icsFilename = `${booking.reference_code}.ics`;
  const pickupReadable = formatReadableDate(booking.pickup_datetime);

  let emailStatus = 'disabled';
  let smsStatus = 'disabled';

  if (settings.email_enabled === 1) {
    // 1. Dispatch / Calendar Sync Email to Kyle (prioritized)
    const appUrl = env.APP_URL || 'https://blackslate-transportation.builtbyjstin.workers.dev';
    const dispatchEmail = settings.dispatch_email || settings.public_email;
    const driverRes = await sendResendEmail(
      env,
      dispatchEmail,
      `[New Dispatch] ${booking.reference_code} · ${booking.customer_name} · ${pickupReadable}`,
      buildBookingEmailHtml(booking, settings, true, appUrl),
      icsContent,
      icsFilename,
      true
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

    // 2. Confirmation Email + .ics to Client (Free Resend tier; skip if manual phone booking has no client email)
    if (booking.customer_email && booking.customer_email.includes('@')) {
      const clientRes = await sendResendEmail(
        env,
        booking.customer_email,
        `BlackSlate Transportation — Reservation Request ${booking.reference_code}`,
        buildBookingEmailHtml(booking, settings, false, appUrl),
        icsContent,
        icsFilename,
        false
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
    }

    emailStatus = driverRes.status;
  }

  // Cost Optimization: Send strictly 1 concise GSM-7 SMS to Driver on new request.
  // Rider receives instant confirmation screen + Free Email/.ics now, and gets SMS only on Confirm/Cancel.
  if (settings.sms_enabled === 1 && !opts.skipDriverSms) {
    const shortWhen = new Date(booking.pickup_datetime).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'America/Chicago',
    });
    const driverSmsBody = `BLACKSLATE ${booking.reference_code}: ${booking.customer_name} ${booking.customer_phone} | ${shortWhen} CT | $${booking.estimated_total.toFixed(0)} | Open /admin`;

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

    smsStatus = driverSms.status;
  } else if (settings.sms_enabled === 1 && opts.skipDriverSms) {
    smsStatus = 'batched';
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
  settings: SiteSettings,
  opts: { sendSms?: boolean } = { sendSms: true }
): Promise<void> {
  const shortWhen = new Date(booking.pickup_datetime).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Chicago',
  });

  // Completed trips: send FREE final settled receipt email ($0 Twilio SMS cost!)
  if (booking.status === 'completed') {
    if (settings.email_enabled !== 1 || !booking.customer_email) return;
    const appUrl = env.APP_URL || 'https://blackslate-transportation.builtbyjstin.workers.dev';
    const emailRes = await sendResendEmail(
      env,
      booking.customer_email,
      `BlackSlate Receipt — Trip ${booking.reference_code} Completed`,
      buildCompletionEmailHtml(booking, settings, appUrl),
      null,
      null,
      false
    );
    await recordDispatchLog(
      env.DB,
      booking.id,
      booking.reference_code,
      'email',
      booking.customer_email,
      'resend',
      emailRes.status,
      `Completion receipt: ${emailRes.detail}`
    );
    return;
  }

  // Confirmed / Cancelled: 1 concise GSM-7 1-segment SMS when enabled & requested
  if (opts.sendSms === false || settings.sms_enabled !== 1) return;
  let body = '';
  if (booking.status === 'confirmed') {
    body = `BlackSlate CONFIRMED ${booking.reference_code} for ${shortWhen} CT (${booking.vehicle_name}). Call ${settings.public_phone} for changes.`;
  } else if (booking.status === 'cancelled') {
    body = `BlackSlate: Reservation ${booking.reference_code} (${shortWhen} CT) is cancelled. Call ${settings.public_phone} anytime to rebook.`;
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
