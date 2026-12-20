import type { BlackoutSlot, BookingRecord, PricingMode } from '../types';

export const TURNAROUND_BUFFER_MINUTES = 30;
const BUFFER_MS = TURNAROUND_BUFFER_MINUTES * 60 * 1000;

export interface BusySlot {
  start_datetime: string;
  end_datetime: string;
  kind: 'blackout' | 'reserved';
}

export interface AvailabilityCheckResult {
  available: boolean;
  reason?: 'blackout' | 'booked';
  conflict_start?: string;
  conflict_end?: string;
  error?: string;
}

export function estimateTripDurationMinutes(params: {
  pricing_mode: PricingMode;
  duration_hours?: number | null;
  distance_miles?: number | null;
}): number {
  if (params.pricing_mode === 'hourly') {
    const hrs = Math.max(2, Math.min(24, Number(params.duration_hours) || 2));
    return Math.round(hrs * 60);
  }
  if (params.pricing_mode === 'flat_zone') {
    // Covers BNA transfer + up to 45-min airport wait
    return 90;
  }
  // Point-to-Point distance: ~35 mph blended city/highway estimate, min 60m, max 420m
  const miles = Math.max(1, Number(params.distance_miles) || 15);
  return Math.max(60, Math.min(420, Math.round((miles / 35) * 60)));
}

export function formatTimeRangeShort(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '';
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  };
  const endTimeOpts: Intl.DateTimeFormatOptions = {
    timeZone: 'America/Chicago',
    hour: 'numeric',
    minute: '2-digit',
  };
  return `${s.toLocaleString('en-US', opts)} – ${e.toLocaleString('en-US', endTimeOpts)} CT`;
}

/**
 * Computes privacy-safe anonymous busy windows where the entire active fleet
 * is occupied (via confirmed bookings + turnaround buffer) or blocked by a manual blackout.
 */
export function computePublicBusySlots(
  confirmedBookings: Array<
    Pick<BookingRecord, 'pickup_datetime' | 'pricing_mode' | 'duration_hours' | 'distance_miles'> & {
      estimated_end_datetime?: string | null;
    }
  >,
  blackouts: BlackoutSlot[],
  effectiveResourceCapacity: number,
  operationalBufferMinutes = 15
): BusySlot[] {
  const capacity = Math.max(1, effectiveResourceCapacity);
  const bufferMs = Math.max(0, Number(operationalBufferMinutes) || 0) * 60 * 1000;
  const slots: BusySlot[] = [];

  // 1. Manual blackout windows always block full fleet
  for (const b of blackouts) {
    const sMs = new Date(b.start_datetime).getTime();
    const eMs = new Date(b.end_datetime).getTime();
    if (Number.isFinite(sMs) && Number.isFinite(eMs) && eMs > sMs) {
      slots.push({
        start_datetime: new Date(sMs).toISOString(),
        end_datetime: new Date(eMs).toISOString(),
        kind: 'blackout',
      });
    }
  }

  // 2. Sweep-line over confirmed bookings to find windows where occupancy >= capacity
  const events: Array<{ time: number; delta: number }> = [];
  for (const bk of confirmedBookings) {
    const startMs = new Date(bk.pickup_datetime).getTime();
    if (!Number.isFinite(startMs)) continue;
    let endMs: number;
    const explicitEnd = bk.estimated_end_datetime ? new Date(bk.estimated_end_datetime).getTime() : NaN;
    if (Number.isFinite(explicitEnd) && explicitEnd > startMs) {
      endMs = explicitEnd;
    } else {
      const durMin = estimateTripDurationMinutes(bk);
      endMs = startMs + durMin * 60 * 1000;
    }
    events.push({ time: startMs - bufferMs, delta: 1 });
    events.push({ time: endMs + bufferMs, delta: -1 });
  }

  // Process exits (-1) before entries (+1) at identical timestamps
  events.sort((a, b) => (a.time !== b.time ? a.time - b.time : a.delta - b.delta));

  let active = 0;
  let fullStart: number | null = null;
  for (const ev of events) {
    const prev = active;
    active += ev.delta;
    if (prev < capacity && active >= capacity) {
      fullStart = ev.time;
    } else if (prev >= capacity && active < capacity && fullStart !== null) {
      if (ev.time > fullStart) {
        slots.push({
          start_datetime: new Date(fullStart).toISOString(),
          end_datetime: new Date(ev.time).toISOString(),
          kind: 'reserved',
        });
      }
      fullStart = null;
    }
  }

  slots.sort((a, b) => new Date(a.start_datetime).getTime() - new Date(b.start_datetime).getTime());
  return slots;
}

/**
 * Checks whether a requested pickup window conflicts with a manual blackout
 * or exhausts the active fleet capacity due to overlapping confirmed bookings.
 */
export function checkTimeSlotAvailability(params: {
  pickupDate: Date;
  pricingMode: PricingMode;
  durationHours?: number | null;
  distanceMiles?: number | null;
  confirmedBookings: Array<
    Pick<BookingRecord, 'pickup_datetime' | 'pricing_mode' | 'duration_hours' | 'distance_miles'>
  >;
  blackouts: BlackoutSlot[];
  activeFleetCount: number;
  publicPhone: string;
}): AvailabilityCheckResult {
  const reqStart = params.pickupDate.getTime();
  const reqDurMin = estimateTripDurationMinutes({
    pricing_mode: params.pricingMode,
    duration_hours: params.durationHours,
    distance_miles: params.distanceMiles,
  });
  const reqEnd = reqStart + reqDurMin * 60 * 1000;

  // 1. Check manual blackout windows
  for (const b of params.blackouts) {
    const bStart = new Date(b.start_datetime).getTime();
    const bEnd = new Date(b.end_datetime).getTime();
    if (Number.isFinite(bStart) && Number.isFinite(bEnd) && reqStart < bEnd && reqEnd > bStart) {
      return {
        available: false,
        reason: 'blackout',
        conflict_start: new Date(bStart).toISOString(),
        conflict_end: new Date(bEnd).toISOString(),
        error: `Selected pickup time is unavailable (${b.reason}). Please select another time or call ${params.publicPhone}.`,
      };
    }
  }

  // 2. Check confirmed bookings against active fleet capacity (sweep-line across requested window)
  const capacity = Math.max(1, params.activeFleetCount);
  const overlapping = params.confirmedBookings
    .map((bk) => {
      const s = new Date(bk.pickup_datetime).getTime();
      if (!Number.isFinite(s)) return null;
      const e = s + estimateTripDurationMinutes(bk) * 60 * 1000;
      return { start: s - BUFFER_MS, end: e + BUFFER_MS };
    })
    .filter((w): w is { start: number; end: number } => Boolean(w && reqStart < w.end && reqEnd > w.start));

  if (overlapping.length >= capacity) {
    // Verify actual simultaneous peak overlap inside [reqStart, reqEnd]
    const evs: Array<{ time: number; delta: number }> = [];
    for (const w of overlapping) {
      evs.push({ time: Math.max(reqStart, w.start), delta: 1 });
      evs.push({ time: Math.min(reqEnd, w.end), delta: -1 });
    }
    evs.sort((a, b) => (a.time !== b.time ? a.time - b.time : a.delta - b.delta));
    let active = 0;
    let peak = 0;
    for (const ev of evs) {
      active += ev.delta;
      if (active > peak) peak = active;
    }

    if (peak >= capacity) {
      const firstConflict = overlapping.sort((a, b) => a.start - b.start)[0];
      const conflictStartIso = new Date(firstConflict.start).toISOString();
      const conflictEndIso = new Date(firstConflict.end).toISOString();
      const rangeStr = formatTimeRangeShort(conflictStartIso, conflictEndIso);
      return {
        available: false,
        reason: 'booked',
        conflict_start: conflictStartIso,
        conflict_end: conflictEndIso,
        error: `Our chauffeur is already reserved during that window (${rangeStr}). Please choose another time or call ${params.publicPhone}.`,
      };
    }
  }

  return { available: true };
}
