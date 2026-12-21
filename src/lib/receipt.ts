import type { BookingRecord, SiteSettings, TripAdjustmentEntry } from '../types';

function esc(str: string | null | undefined): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderCorporateReceiptHtml(
  booking: BookingRecord,
  settings: SiteSettings,
  verifyToken?: string | null
): string {
  const pickupDate = new Date(booking.pickup_datetime).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Chicago',
    timeZoneName: 'short',
  });
  const issuedDate = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const serviceLabel = booking.service_type
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

  const settledMatch = String(booking.admin_notes || '').match(/\[Settled via ([^\]]+)\]/i);
  const settledLabel = settledMatch ? `Settled In-Person · ${esc(settledMatch[1].trim())}` : 'Settled In-Person';
  const totalLabel =
    booking.status === 'completed'
      ? settledLabel
      : booking.status === 'cancelled'
      ? 'Cancelled · $0 Charged Online'
      : 'Estimated · Pay In-Person';

  let adjustments: TripAdjustmentEntry[] = [];
  if (booking.adjustments_json) {
    try {
      const parsed = JSON.parse(booking.adjustments_json);
      if (Array.isArray(parsed)) adjustments = parsed;
    } catch {}
  }
  const adjustmentRowsHtml =
    adjustments.length > 0
      ? adjustments
          .map((adj) => {
            const amt = Number(adj.amount || 0);
            const sign = amt < 0 ? '-' : '+';
            const color = amt < 0 ? 'color:#059669;' : 'color:#92400E;';
            return `<tr><td>In-Trip Adjustment (${esc(adj.note)})</td><td class="right" style="${color}">${sign}$${Math.abs(amt).toFixed(2)}</td></tr>`;
          })
          .join('')
      : Number(booking.adjustment_amount || 0) !== 0
        ? `<tr><td>In-Trip Time / Route Adjustment</td><td class="right" style="color:#92400E;">${Number(booking.adjustment_amount) < 0 ? '-' : '+'}$${Math.abs(Number(booking.adjustment_amount)).toFixed(2)}</td></tr>`
        : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Receipt ${esc(booking.reference_code)} — ${esc(settings.business_name)}</title>
  <link rel="icon" type="image/png" href="/assets/logo-gold-nsew.png" />
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 16px;
      background: #F3EFE6;
      color: #111827;
      font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .sheet {
      max-width: 720px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 1px solid #E5DFD2;
      border-radius: 20px;
      overflow: hidden;
      box-shadow: 0 20px 50px rgba(9, 11, 16, 0.08);
    }
    .top {
      background: #090B10;
      color: #FFFFFF;
      padding: 28px 32px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      border-bottom: 3px solid #C8A96A;
    }
    .brand { display: flex; align-items: center; gap: 14px; }
    .brand img { width: 48px; height: 48px; object-fit: contain; }
    .brand h1 { margin: 0; font-family: "Cormorant Garamond", Georgia, serif; font-size: 24px; letter-spacing: 0.04em; }
    .brand p { margin: 2px 0 0; font-size: 11px; color: #E3CC9A; letter-spacing: 0.16em; text-transform: uppercase; }
    .ref { text-align: right; }
    .ref .label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.18em; color: #94A3B8; }
    .ref .code { font-family: ui-monospace, monospace; font-size: 18px; font-weight: 700; color: #E3CC9A; margin-top: 2px; }
    .body { padding: 28px 32px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-bottom: 24px; font-size: 13px; }
    .box { background: #FAF9F6; border: 1px solid #ECE7DC; border-radius: 12px; padding: 14px 16px; }
    .box h3 { margin: 0 0 8px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.16em; color: #9B7B3C; }
    .box p { margin: 4px 0; color: #1F2937; line-height: 1.45; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
    th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.16em; color: #6B7280; padding: 10px 0; border-bottom: 1px solid #E5E7EB; }
    td { padding: 12px 0; border-bottom: 1px solid #F3F4F6; }
    .right { text-align: right; font-variant-numeric: tabular-nums; }
    .total-row td { font-size: 16px; font-weight: 700; color: #090B10; border-bottom: none; padding-top: 16px; }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      background: #FEF3C7;
      color: #92400E;
    }
    .badge.confirmed, .badge.completed { background: #D1FAE5; color: #065F46; }
    .foot {
      padding: 18px 32px;
      background: #FAF9F6;
      border-top: 1px solid #ECE7DC;
      font-size: 11px;
      color: #6B7280;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    .actions { max-width: 720px; margin: 16px auto 0; display: flex; gap: 10px; justify-content: flex-end; }
    .btn {
      padding: 11px 18px;
      border-radius: 10px;
      border: 1px solid #090B10;
      background: #090B10;
      color: #E3CC9A;
      font-weight: 600;
      font-size: 12px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      cursor: pointer;
      text-decoration: none;
    }
    .btn.secondary { background: #FFFFFF; color: #111827; border-color: #D1D5DB; }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .sheet { box-shadow: none; border: none; border-radius: 0; }
      .no-print { display: none !important; }
    }
    @media (max-width: 600px) {
      .grid { grid-template-columns: 1fr; }
      .top { flex-direction: column; align-items: flex-start; }
      .ref { text-align: left; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div class="brand">
        <img src="/assets/logo-gold-nsew.png" alt="BlackSlate Logo" />
        <div>
          <h1>${esc(settings.business_name)}</h1>
          <p>Corporate &amp; Executive Trip Receipt</p>
        </div>
      </div>
      <div class="ref">
        <div class="label">Booking Reference</div>
        <div class="code">${esc(booking.reference_code)}</div>
      </div>
    </div>

    <div class="body">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:20px;">
        <span class="badge ${esc(booking.status)}">Status: ${esc(booking.status)}</span>
        <span style="font-size:12px;color:#6B7280;">Issued: ${esc(issuedDate)}</span>
      </div>

      <div class="grid">
        <div class="box">
          <h3>Passenger</h3>
          <p><strong>${esc(booking.customer_name)}</strong></p>
          <p>${esc(booking.customer_phone)}</p>
          <p>${esc(booking.customer_email)}</p>
        </div>
        <div class="box">
          <h3>Service Details</h3>
          <p><strong>${esc(pickupDate)}</strong></p>
          <p>${esc(serviceLabel)} · ${esc(booking.vehicle_name)}</p>
          <p>${booking.passengers} Passengers · ${booking.luggage} Luggage${booking.flight_number ? ` · Flight ${esc(booking.flight_number)}` : ''}</p>
        </div>
      </div>

      <div class="box" style="margin-bottom:22px;">
        <h3>Itinerary</h3>
        <p><strong>Pickup:</strong> ${esc(booking.pickup_address)}</p>
        ${booking.dropoff_address ? `<p><strong>Drop-off:</strong> ${esc(booking.dropoff_address)}</p>` : ''}
        ${booking.flat_zone_name ? `<p><strong>Flat Zone:</strong> ${esc(booking.flat_zone_name)}</p>` : ''}
        ${booking.distance_miles ? `<p><strong>Estimated Distance:</strong> ${booking.distance_miles} miles</p>` : ''}
        ${booking.duration_hours ? `<p><strong>Charter Duration:</strong> ${booking.duration_hours} hours</p>` : ''}
      </div>

      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th class="right">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Private Chauffeur Service (${esc(serviceLabel)})</td>
            <td class="right">$${booking.subtotal.toFixed(2)}</td>
          </tr>
          ${
            booking.discount_amount > 0
              ? `<tr><td>Promo Courtesy (${esc(booking.voucher_code)})</td><td class="right" style="color:#059669;">-$${booking.discount_amount.toFixed(2)}</td></tr>`
              : ''
          }
          ${adjustmentRowsHtml}
          <tr class="total-row">
            <td>Total (${totalLabel})</td>
            <td class="right">$${booking.estimated_total.toFixed(2)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="foot">
      <span>${esc(settings.business_name)} · Nashville, Tennessee · ${esc(settings.cancellation_policy)}</span>
      <span>${esc(settings.public_phone)} · ${esc(settings.public_email)} · <a href="/terms" style="color:#9B7B3C;text-decoration:none;">Terms</a></span>
    </div>
  </div>

  <div class="actions no-print">
    <a href="/api/bookings/${encodeURIComponent(booking.reference_code)}/ics${verifyToken ? `?verify=${encodeURIComponent(verifyToken)}` : ''}" class="btn secondary">Download .ics</a>
    <button type="button" onclick="window.print()" class="btn">Print / Save PDF</button>
  </div>
</body>
</html>`;
}
