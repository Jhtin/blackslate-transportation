import type { BookingRecord, SiteSettings } from '../types';
import { estimateTripDurationMinutes } from './availability';

function escapeIcsText(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatUtcIcsDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

export function generateBookingIcs(booking: BookingRecord, settings: SiteSettings): string {
  const start = new Date(booking.pickup_datetime);
  let end: Date;
  if (booking.estimated_end_datetime) {
    const explicitEnd = new Date(booking.estimated_end_datetime);
    if (!Number.isNaN(explicitEnd.getTime()) && explicitEnd.getTime() > start.getTime()) {
      end = explicitEnd;
    } else {
      end = new Date(start.getTime() + estimateTripDurationMinutes(booking) * 60 * 1000);
    }
  } else {
    end = new Date(start.getTime() + estimateTripDurationMinutes(booking) * 60 * 1000);
  }
  const now = new Date();
  const icsStatus =
    booking.status === 'cancelled'
      ? 'CANCELLED'
      : booking.status === 'pending'
        ? 'TENTATIVE'
        : 'CONFIRMED';

  const serviceLabel = booking.service_type.replace(/_/g, ' ').toUpperCase();
  const summary = `${settings.business_name} · ${booking.reference_code} · ${booking.customer_name}`;

  const descLines = [
    `Booking Reference: ${booking.reference_code}`,
    `Status: ${booking.status.toUpperCase()}`,
    `Service: ${serviceLabel}`,
    `Vehicle: ${booking.vehicle_name}`,
    `Passengers: ${booking.passengers} | Luggage: ${booking.luggage}`,
    `Pickup: ${booking.pickup_address}`,
    booking.pickup_lat != null && booking.pickup_lng != null
      ? `Pickup GPS Map: https://maps.google.com/?q=${booking.pickup_lat.toFixed(6)},${booking.pickup_lng.toFixed(6)}`
      : null,
    booking.dropoff_address ? `Drop-off: ${booking.dropoff_address}` : null,
    booking.dropoff_lat != null && booking.dropoff_lng != null
      ? `Drop-off GPS Map: https://maps.google.com/?q=${booking.dropoff_lat.toFixed(6)},${booking.dropoff_lng.toFixed(6)}`
      : null,
    booking.flat_zone_name ? `Flat Zone: ${booking.flat_zone_name}` : null,
    booking.flight_number ? `Flight #: ${booking.flight_number}` : null,
    booking.airport_pickup_style
      ? `Airport Pickup Style: ${
          booking.airport_pickup_style === 'meet_and_greet' ? 'Meet & Greet' : 'Curbside'
        }`
      : null,
    `Estimated Total: $${booking.estimated_total.toFixed(2)} (Pay Later / In-Person)`,
    booking.voucher_code ? `Promo Code: ${booking.voucher_code}` : null,
    `Client: ${booking.customer_name} | ${booking.customer_phone} | ${booking.customer_email}`,
    booking.special_requests ? `Notes: ${booking.special_requests}` : null,
    `Dispatch Contact: ${settings.public_phone} · ${settings.public_email}`,
  ].filter(Boolean) as string[];

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BlackSlate Transportation//Dispatch Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${booking.reference_code.toLowerCase()}@blackslatetransportation.com`,
    `DTSTAMP:${formatUtcIcsDate(now)}`,
    `DTSTART:${formatUtcIcsDate(start)}`,
    `DTEND:${formatUtcIcsDate(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(booking.pickup_address)}`,
    `DESCRIPTION:${escapeIcsText(descLines.join('\n'))}`,
    `STATUS:${icsStatus}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT30M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Upcoming BlackSlate Pickup: ${booking.customer_name} (${booking.reference_code})`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return lines.join('\r\n');
}

export function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
