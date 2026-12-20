import type { BookingRecord, PricingConfig } from '../types';

export function csvCell(val: unknown): string {
  let s = String(val ?? '');
  // Neutralize CSV / spreadsheet formula injection (DDE / Excel / Sheets)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const BOOKINGS_CSV_HEADERS = [
  'Reference',
  'Status',
  'Scheduling_Status',
  'Pickup_DateTime',
  'Estimated_End_DateTime',
  'Service',
  'Pricing_Mode',
  'Driver',
  'Vehicle',
  'Pickup_Address',
  'Dropoff_Address',
  'Flat_Zone',
  'Miles',
  'Hours',
  'Passengers',
  'Luggage',
  'Flight',
  'Client_Name',
  'Client_Email',
  'Client_Phone',
  'Voucher',
  'Subtotal',
  'Discount',
  'Adjustments',
  'Estimated_Total',
  'Admin_Notes',
  'Created_At',
] as const;

export function formatBookingsCsv(rows: BookingRecord[]): string {
  const lines = [BOOKINGS_CSV_HEADERS.join(',')];
  for (const b of rows) {
    lines.push(
      [
        b.reference_code,
        b.status,
        b.scheduling_status || 'UNVERIFIED',
        b.pickup_datetime,
        b.estimated_end_datetime || '',
        b.service_type,
        b.pricing_mode,
        b.driver_name || '',
        b.vehicle_name || '',
        b.pickup_address,
        b.dropoff_address || '',
        b.flat_zone_name || '',
        b.distance_miles ?? b.route_distance_miles ?? '',
        b.duration_hours ?? '',
        b.passengers,
        b.luggage,
        b.flight_number || '',
        b.customer_name,
        b.customer_email,
        b.customer_phone,
        b.voucher_code || '',
        Number(b.subtotal || 0).toFixed(2),
        Number(b.discount_amount || 0).toFixed(2),
        Number(b.adjustment_amount || 0).toFixed(2),
        Number(b.estimated_total || 0).toFixed(2),
        b.admin_notes || '',
        b.created_at,
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

export function validateReturnLegTiming(
  outboundEndIso: string,
  returnPickupDate: Date,
  operationalBufferMinutes: number
): { valid: boolean; error?: string } {
  const outEndMs = new Date(outboundEndIso).getTime();
  const retMs = returnPickupDate.getTime();
  if (!Number.isFinite(outEndMs) || !Number.isFinite(retMs)) {
    return { valid: false, error: 'Invalid outbound or return trip schedule.' };
  }
  const minReturnMs = outEndMs + Math.max(0, operationalBufferMinutes) * 60000;
  if (retMs < minReturnMs) {
    return {
      valid: false,
      error: `Return pickup overlaps your outbound trip or turnaround buffer (${operationalBufferMinutes} min). Earliest return pickup is ${new Date(
        minReturnMs
      ).toLocaleString('en-US', {
        timeZone: 'America/Chicago',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })} CT.`,
    };
  }
  return { valid: true };
}

export function validatePricingUpdate(body: Partial<PricingConfig>): {
  ok: true;
  values: {
    p2p_base_fare: number;
    p2p_per_mile: number;
    p2p_min_fare: number;
    hourly_rate: number;
    hourly_min_hours: number;
    min_advance_notice_hours: number;
    operational_buffer_minutes: number;
    traffic_safety_multiplier: number;
  };
} | { ok: false; error: string } {
  const p2p_base_fare = Number(body.p2p_base_fare);
  const p2p_per_mile = Number(body.p2p_per_mile);
  const p2p_min_fare = Number(body.p2p_min_fare);
  const hourly_rate = Number(body.hourly_rate);
  const hourly_min_hours = Number(body.hourly_min_hours);
  const min_advance_notice_hours = Number(body.min_advance_notice_hours);
  const operational_buffer_minutes = Number(body.operational_buffer_minutes ?? 15);
  const traffic_safety_multiplier = Number(body.traffic_safety_multiplier ?? 1.15);

  const nonNegFields: Array<[string, number]> = [
    ['Base fare', p2p_base_fare],
    ['Per-mile rate', p2p_per_mile],
    ['Minimum fare', p2p_min_fare],
    ['Hourly rate', hourly_rate],
    ['Advance notice hours', min_advance_notice_hours],
    ['Operational buffer minutes', operational_buffer_minutes],
  ];
  for (const [label, val] of nonNegFields) {
    if (!Number.isFinite(val) || val < 0) {
      return { ok: false, error: `${label} must be a valid non-negative number.` };
    }
  }
  if (!Number.isFinite(hourly_min_hours) || hourly_min_hours < 1 || hourly_min_hours > 24) {
    return { ok: false, error: 'Hourly minimum must be between 1 and 24 hours.' };
  }
  if (operational_buffer_minutes > 180) {
    return { ok: false, error: 'Operational buffer cannot exceed 180 minutes.' };
  }
  if (!Number.isFinite(traffic_safety_multiplier) || traffic_safety_multiplier < 1 || traffic_safety_multiplier > 2.5) {
    return { ok: false, error: 'Traffic safety margin must be between 1.0 and 2.5.' };
  }

  return {
    ok: true,
    values: {
      p2p_base_fare: Math.round(p2p_base_fare * 100) / 100,
      p2p_per_mile: Math.round(p2p_per_mile * 100) / 100,
      p2p_min_fare: Math.round(p2p_min_fare * 100) / 100,
      hourly_rate: Math.round(hourly_rate * 100) / 100,
      hourly_min_hours: Math.round(hourly_min_hours),
      min_advance_notice_hours: Math.round(min_advance_notice_hours),
      operational_buffer_minutes: Math.round(operational_buffer_minutes),
      traffic_safety_multiplier: Math.round(traffic_safety_multiplier * 100) / 100,
    },
  };
}
