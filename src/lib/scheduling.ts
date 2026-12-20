import type {
  AlternativeAssignment,
  BlackoutSlot,
  BookingRecord,
  DriverRecord,
  FleetVehicle,
  PricingMode,
  RouteEstimateResult,
  SchedulingConflictDetail,
  SchedulingEvaluation,
  SchedulingOutcome,
} from '../types';
import { estimateTripDurationMinutes, formatTimeRangeShort } from './availability';
import type { LocationPoint, RouteEstimator } from './routing';

export const DEFAULT_OPERATIONAL_BUFFER_MINUTES = 15;
export const DEFAULT_TRAFFIC_SAFETY_MULTIPLIER = 1.15;

export interface SchedulingConfig {
  operational_buffer_minutes: number;
  traffic_safety_multiplier: number;
}

export interface SchedulingBookingInput {
  id?: number | null;
  reference_code?: string | null;
  pickup_datetime: string;
  estimated_end_datetime?: string | null;
  pricing_mode: PricingMode;
  duration_hours?: number | null;
  distance_miles?: number | null;
  pickup_address: string;
  dropoff_address?: string | null;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  driver_id?: number | null;
  driver_name?: string | null;
  vehicle_id?: number | null;
  vehicle_name?: string | null;
  passengers?: number | null;
  luggage?: number | null;
}

export interface EvaluateScheduleParams {
  candidate: SchedulingBookingInput;
  existingConfirmedBookings: BookingRecord[];
  blackouts: BlackoutSlot[];
  drivers: DriverRecord[];
  vehicles: FleetVehicle[];
  config?: Partial<SchedulingConfig>;
  routeEstimator: RouteEstimator;
}

export function resolveSchedulingConfig(config?: Partial<SchedulingConfig>): SchedulingConfig {
  const buf = Number(config?.operational_buffer_minutes);
  const mult = Number(config?.traffic_safety_multiplier);
  return {
    operational_buffer_minutes: Number.isFinite(buf) && buf >= 0 ? Math.round(buf) : DEFAULT_OPERATIONAL_BUFFER_MINUTES,
    traffic_safety_multiplier: Number.isFinite(mult) && mult >= 1 ? mult : DEFAULT_TRAFFIC_SAFETY_MULTIPLIER,
  };
}

export function getPickupLocation(b: Pick<SchedulingBookingInput, 'pickup_address' | 'pickup_lat' | 'pickup_lng'>): LocationPoint {
  return {
    address: b.pickup_address?.trim() || null,
    lat: b.pickup_lat ?? null,
    lng: b.pickup_lng ?? null,
  };
}

export function getDropoffLocation(
  b: Pick<SchedulingBookingInput, 'dropoff_address' | 'dropoff_lat' | 'dropoff_lng'>
): LocationPoint {
  return {
    address: b.dropoff_address?.trim() || null,
    lat: b.dropoff_lat ?? null,
    lng: b.dropoff_lng ?? null,
  };
}

function hasLocationData(loc: LocationPoint): boolean {
  const hasCoords =
    typeof loc.lat === 'number' &&
    typeof loc.lng === 'number' &&
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng);
  return hasCoords || Boolean(loc.address && loc.address.trim().length > 0);
}

/**
 * Resolves the authoritative [startMs, endMs] window for a booking.
 * Uses explicit estimated_end_datetime when present, otherwise derives from
 * booked hourly duration, BNA flat-zone window, or actual road duration / fallback.
 */
export function resolveBookingWindow(
  booking: Pick<
    SchedulingBookingInput,
    'pickup_datetime' | 'estimated_end_datetime' | 'pricing_mode' | 'duration_hours' | 'distance_miles'
  >,
  routeDurationMinutes?: number | null
): { startMs: number; endMs: number; durationMinutes: number } | null {
  const startMs = new Date(booking.pickup_datetime).getTime();
  if (!Number.isFinite(startMs)) return null;

  if (booking.estimated_end_datetime) {
    const explicitEnd = new Date(booking.estimated_end_datetime).getTime();
    if (Number.isFinite(explicitEnd) && explicitEnd > startMs) {
      return {
        startMs,
        endMs: explicitEnd,
        durationMinutes: Math.round((explicitEnd - startMs) / 60000),
      };
    }
  }

  let durationMinutes: number;
  if (booking.pricing_mode === 'hourly') {
    const hrs = Math.max(1, Math.min(24, Number(booking.duration_hours) || 2));
    durationMinutes = Math.round(hrs * 60);
  } else if (typeof routeDurationMinutes === 'number' && Number.isFinite(routeDurationMinutes) && routeDurationMinutes > 0) {
    // For BNA flat-zone trips, include 45-min airport wait allowance on top of road duration
    durationMinutes =
      booking.pricing_mode === 'flat_zone'
        ? Math.max(90, Math.ceil(routeDurationMinutes + 45))
        : Math.max(30, Math.ceil(routeDurationMinutes));
  } else {
    durationMinutes = estimateTripDurationMinutes({
      pricing_mode: booking.pricing_mode,
      duration_hours: booking.duration_hours,
      distance_miles: booking.distance_miles,
    });
  }

  return {
    startMs,
    endMs: startMs + durationMinutes * 60000,
    durationMinutes,
  };
}

/**
 * Applies the traffic safety multiplier conservatively.
 * Future traffic predictions are never treated as guaranteed.
 */
export function computeAdjustedTravelMinutes(route: RouteEstimateResult, safetyMultiplier: number): number {
  const base = Number(route.duration_minutes) || 0;
  const traffic = typeof route.traffic_duration_minutes === 'number' ? route.traffic_duration_minutes : 0;
  const effectiveRaw = Math.max(base, traffic);
  if (effectiveRaw <= 0) return 0;
  return Math.ceil(effectiveRaw * Math.max(1, safetyMultiplier));
}

function formatLocationLabel(loc: LocationPoint): string {
  if (loc.address?.trim()) return loc.address.trim();
  if (typeof loc.lat === 'number' && typeof loc.lng === 'number') {
    return `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`;
  }
  return 'Unknown location';
}

function formatTimeCT(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    d.toLocaleString('en-US', {
      timeZone: 'America/Chicago',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }) + ' CT'
  );
}

/**
 * Evaluates a single resource (either a driver OR a vehicle) across its complete
 * chronological schedule of confirmed bookings + manual blackouts.
 */
export async function validateSingleResourceSchedule(params: {
  resourceType: 'driver' | 'vehicle';
  resourceId: number;
  resourceName: string;
  candidate: SchedulingBookingInput;
  candidateStartMs: number;
  candidateEndMs: number;
  resourceBookings: BookingRecord[];
  blackouts: BlackoutSlot[];
  config: SchedulingConfig;
  routeEstimator: RouteEstimator;
  vehicleCapacity?: { max_passengers: number; max_luggage: number };
}): Promise<SchedulingConflictDetail[]> {
  const {
    resourceType,
    resourceId,
    resourceName,
    candidate,
    candidateStartMs,
    candidateEndMs,
    resourceBookings,
    blackouts,
    config,
    routeEstimator,
    vehicleCapacity,
  } = params;

  const conflicts: SchedulingConflictDetail[] = [];
  const candStartIso = new Date(candidateStartMs).toISOString();
  const candEndIso = new Date(candidateEndMs).toISOString();

  // 1. Vehicle capacity check
  if (resourceType === 'vehicle' && vehicleCapacity) {
    const pax = Number(candidate.passengers || 1);
    const bags = Number(candidate.luggage || 0);
    if (pax > vehicleCapacity.max_passengers || bags > vehicleCapacity.max_luggage) {
      conflicts.push({
        resource_type: 'vehicle',
        resource_id: resourceId,
        resource_name: resourceName,
        conflict_kind: 'CAPACITY',
        direction: 'overlap',
        previous_booking_id: null,
        previous_booking_ref: null,
        previous_start_datetime: candStartIso,
        previous_end_datetime: candEndIso,
        previous_dropoff_location: null,
        next_booking_id: candidate.id ?? null,
        next_booking_ref: candidate.reference_code ?? null,
        next_pickup_datetime: candStartIso,
        next_pickup_location: candidate.pickup_address,
        route_distance_miles: null,
        route_duration_minutes: null,
        adjusted_travel_minutes: null,
        operational_buffer_minutes: config.operational_buffer_minutes,
        earliest_realistic_availability: null,
        reason: `${resourceName} supports up to ${vehicleCapacity.max_passengers} passengers and ${vehicleCapacity.max_luggage} bags (requested ${pax} pax, ${bags} bags).`,
      });
    }
  }

  // 2. Manual blackout windows
  for (const b of blackouts) {
    const bStart = new Date(b.start_datetime).getTime();
    const bEnd = new Date(b.end_datetime).getTime();
    if (Number.isFinite(bStart) && Number.isFinite(bEnd) && candidateStartMs < bEnd && candidateEndMs > bStart) {
      conflicts.push({
        resource_type: 'blackout',
        resource_id: b.id,
        resource_name: b.reason || 'Chauffeur Blackout',
        conflict_kind: 'BLACKOUT',
        direction: 'overlap',
        previous_booking_id: null,
        previous_booking_ref: null,
        previous_start_datetime: new Date(bStart).toISOString(),
        previous_end_datetime: new Date(bEnd).toISOString(),
        previous_dropoff_location: null,
        next_booking_id: candidate.id ?? null,
        next_booking_ref: candidate.reference_code ?? null,
        next_pickup_datetime: candStartIso,
        next_pickup_location: candidate.pickup_address,
        route_distance_miles: null,
        route_duration_minutes: null,
        adjusted_travel_minutes: null,
        operational_buffer_minutes: config.operational_buffer_minutes,
        earliest_realistic_availability: new Date(bEnd).toISOString(),
        reason: `Blocked by manual blackout (${b.reason || 'Unavailable'}) during ${formatTimeRangeShort(
          new Date(bStart).toISOString(),
          new Date(bEnd).toISOString()
        )}.`,
      });
    }
  }

  // Filter out the candidate itself when updating/revalidating an existing booking
  const relevant = resourceBookings
    .filter((bk) => (candidate.id ? bk.id !== candidate.id : true))
    .map((bk) => {
      const win = resolveBookingWindow(bk, bk.route_duration_minutes);
      return win ? { booking: bk, ...win } : null;
    })
    .filter((x): x is { booking: BookingRecord; startMs: number; endMs: number; durationMinutes: number } => x !== null)
    .sort((a, b) => a.startMs - b.startMs);

  let preceding: { booking: BookingRecord; startMs: number; endMs: number; durationMinutes: number } | null = null;
  let following: { booking: BookingRecord; startMs: number; endMs: number; durationMinutes: number } | null = null;

  // 3. Direct time overlap check across the ENTIRE schedule
  for (const item of relevant) {
    if (item.startMs < candidateEndMs && item.endMs > candidateStartMs) {
      const prevStartIso = new Date(item.startMs).toISOString();
      const prevEndIso = new Date(item.endMs).toISOString();
      conflicts.push({
        resource_type: resourceType,
        resource_id: resourceId,
        resource_name: resourceName,
        conflict_kind: 'TIME_OVERLAP',
        direction: 'overlap',
        previous_booking_id: item.booking.id,
        previous_booking_ref: item.booking.reference_code,
        previous_start_datetime: prevStartIso,
        previous_end_datetime: prevEndIso,
        previous_dropoff_location: item.booking.dropoff_address,
        next_booking_id: candidate.id ?? null,
        next_booking_ref: candidate.reference_code ?? null,
        next_pickup_datetime: candStartIso,
        next_pickup_location: candidate.pickup_address,
        route_distance_miles: null,
        route_duration_minutes: null,
        adjusted_travel_minutes: null,
        operational_buffer_minutes: config.operational_buffer_minutes,
        earliest_realistic_availability: new Date(item.endMs + config.operational_buffer_minutes * 60000).toISOString(),
        reason: `${resourceType === 'driver' ? 'Driver' : 'Vehicle'} ${resourceName} has an overlapping booking (${
          item.booking.reference_code
        }: ${formatTimeRangeShort(prevStartIso, prevEndIso)}).`,
      });
    } else if (item.endMs <= candidateStartMs) {
      if (!preceding || item.endMs > preceding.endMs) {
        preceding = item;
      }
    } else if (item.startMs >= candidateEndMs) {
      if (!following || item.startMs < following.startMs) {
        following = item;
      }
    }
  }

  // 4. Travel-time validation from PRECEDING booking drop-off -> CANDIDATE pickup
  if (preceding) {
    const prevDrop = getDropoffLocation(preceding.booking);
    const candPick = getPickupLocation(candidate);
    const prevStartIso = new Date(preceding.startMs).toISOString();
    const prevEndIso = new Date(preceding.endMs).toISOString();

    if (!hasLocationData(prevDrop) || !hasLocationData(candPick)) {
      conflicts.push({
        resource_type: resourceType,
        resource_id: resourceId,
        resource_name: resourceName,
        conflict_kind: 'ESTIMATION_UNAVAILABLE',
        direction: 'preceding',
        previous_booking_id: preceding.booking.id,
        previous_booking_ref: preceding.booking.reference_code,
        previous_start_datetime: prevStartIso,
        previous_end_datetime: prevEndIso,
        previous_dropoff_location: preceding.booking.dropoff_address || null,
        next_booking_id: candidate.id ?? null,
        next_booking_ref: candidate.reference_code ?? null,
        next_pickup_datetime: candStartIso,
        next_pickup_location: candidate.pickup_address || null,
        route_distance_miles: null,
        route_duration_minutes: null,
        adjusted_travel_minutes: null,
        operational_buffer_minutes: config.operational_buffer_minutes,
        earliest_realistic_availability: null,
        reason: `Cannot verify travel time for ${resourceName} from ${preceding.booking.reference_code}: missing drop-off or pickup location. Manual review required.`,
      });
    } else {
      const route = await routeEstimator(prevDrop, candPick, prevEndIso);
      if (!route.ok || typeof route.duration_minutes !== 'number') {
        conflicts.push({
          resource_type: resourceType,
          resource_id: resourceId,
          resource_name: resourceName,
          conflict_kind: 'ESTIMATION_UNAVAILABLE',
          direction: 'preceding',
          previous_booking_id: preceding.booking.id,
          previous_booking_ref: preceding.booking.reference_code,
          previous_start_datetime: prevStartIso,
          previous_end_datetime: prevEndIso,
          previous_dropoff_location: formatLocationLabel(prevDrop),
          next_booking_id: candidate.id ?? null,
          next_booking_ref: candidate.reference_code ?? null,
          next_pickup_datetime: candStartIso,
          next_pickup_location: formatLocationLabel(candPick),
          route_distance_miles: null,
          route_duration_minutes: null,
          adjusted_travel_minutes: null,
          operational_buffer_minutes: config.operational_buffer_minutes,
          earliest_realistic_availability: null,
          reason: `Road routing unavailable between ${formatLocationLabel(prevDrop)} and ${formatLocationLabel(candPick)} (${
            route.error || 'routing API error'
          }). Manual verification required.`,
        });
      } else {
        const adjustedTravelMin = computeAdjustedTravelMinutes(route, config.traffic_safety_multiplier);
        const totalNeededMin = adjustedTravelMin + config.operational_buffer_minutes;
        const earliestAvailMs = preceding.endMs + totalNeededMin * 60000;
        const earliestAvailIso = new Date(earliestAvailMs).toISOString();

        if (earliestAvailMs > candidateStartMs) {
          const shortfallMin = Math.ceil((earliestAvailMs - candidateStartMs) / 60000);
          conflicts.push({
            resource_type: resourceType,
            resource_id: resourceId,
            resource_name: resourceName,
            conflict_kind: 'TRAVEL_CONFLICT',
            direction: 'preceding',
            previous_booking_id: preceding.booking.id,
            previous_booking_ref: preceding.booking.reference_code,
            previous_start_datetime: prevStartIso,
            previous_end_datetime: prevEndIso,
            previous_dropoff_location: formatLocationLabel(prevDrop),
            next_booking_id: candidate.id ?? null,
            next_booking_ref: candidate.reference_code ?? null,
            next_pickup_datetime: candStartIso,
            next_pickup_location: formatLocationLabel(candPick),
            route_distance_miles: route.distance_miles ?? null,
            route_duration_minutes: route.duration_minutes,
            adjusted_travel_minutes: adjustedTravelMin,
            operational_buffer_minutes: config.operational_buffer_minutes,
            earliest_realistic_availability: earliestAvailIso,
            reason: `${resourceType === 'driver' ? 'Driver' : 'Vehicle'} ${resourceName} finishes ${
              preceding.booking.reference_code
            } at ${formatTimeCT(prevEndIso)} and needs ${adjustedTravelMin}m travel + ${
              config.operational_buffer_minutes
            }m buffer (${shortfallMin}m short; earliest realistic availability: ${formatTimeCT(earliestAvailIso)}).`,
          });
        }
      }
    }
  }

  // 5. Travel-time validation from CANDIDATE drop-off -> FOLLOWING booking pickup
  if (following) {
    const candDrop = getDropoffLocation(candidate);
    const nextPick = getPickupLocation(following.booking);
    const nextStartIso = new Date(following.startMs).toISOString();

    if (!hasLocationData(candDrop) || !hasLocationData(nextPick)) {
      conflicts.push({
        resource_type: resourceType,
        resource_id: resourceId,
        resource_name: resourceName,
        conflict_kind: 'ESTIMATION_UNAVAILABLE',
        direction: 'following',
        previous_booking_id: candidate.id ?? null,
        previous_booking_ref: candidate.reference_code ?? null,
        previous_start_datetime: candStartIso,
        previous_end_datetime: candEndIso,
        previous_dropoff_location: candidate.dropoff_address || null,
        next_booking_id: following.booking.id,
        next_booking_ref: following.booking.reference_code,
        next_pickup_datetime: nextStartIso,
        next_pickup_location: following.booking.pickup_address || null,
        route_distance_miles: null,
        route_duration_minutes: null,
        adjusted_travel_minutes: null,
        operational_buffer_minutes: config.operational_buffer_minutes,
        earliest_realistic_availability: null,
        reason: `Cannot verify travel time for ${resourceName} to subsequent booking ${following.booking.reference_code}: missing drop-off or pickup location. Manual review required.`,
      });
    } else {
      const route = await routeEstimator(candDrop, nextPick, candEndIso);
      if (!route.ok || typeof route.duration_minutes !== 'number') {
        conflicts.push({
          resource_type: resourceType,
          resource_id: resourceId,
          resource_name: resourceName,
          conflict_kind: 'ESTIMATION_UNAVAILABLE',
          direction: 'following',
          previous_booking_id: candidate.id ?? null,
          previous_booking_ref: candidate.reference_code ?? null,
          previous_start_datetime: candStartIso,
          previous_end_datetime: candEndIso,
          previous_dropoff_location: formatLocationLabel(candDrop),
          next_booking_id: following.booking.id,
          next_booking_ref: following.booking.reference_code,
          next_pickup_datetime: nextStartIso,
          next_pickup_location: formatLocationLabel(nextPick),
          route_distance_miles: null,
          route_duration_minutes: null,
          adjusted_travel_minutes: null,
          operational_buffer_minutes: config.operational_buffer_minutes,
          earliest_realistic_availability: null,
          reason: `Road routing unavailable to subsequent booking ${following.booking.reference_code} (${
            route.error || 'routing API error'
          }). Manual verification required.`,
        });
      } else {
        const adjustedTravelMin = computeAdjustedTravelMinutes(route, config.traffic_safety_multiplier);
        const totalNeededMin = adjustedTravelMin + config.operational_buffer_minutes;
        const earliestAvailMs = candidateEndMs + totalNeededMin * 60000;
        const earliestAvailIso = new Date(earliestAvailMs).toISOString();

        if (earliestAvailMs > following.startMs) {
          const shortfallMin = Math.ceil((earliestAvailMs - following.startMs) / 60000);
          conflicts.push({
            resource_type: resourceType,
            resource_id: resourceId,
            resource_name: resourceName,
            conflict_kind: 'TRAVEL_CONFLICT',
            direction: 'following',
            previous_booking_id: candidate.id ?? null,
            previous_booking_ref: candidate.reference_code ?? null,
            previous_start_datetime: candStartIso,
            previous_end_datetime: candEndIso,
            previous_dropoff_location: formatLocationLabel(candDrop),
            next_booking_id: following.booking.id,
            next_booking_ref: following.booking.reference_code,
            next_pickup_datetime: nextStartIso,
            next_pickup_location: formatLocationLabel(nextPick),
            route_distance_miles: route.distance_miles ?? null,
            route_duration_minutes: route.duration_minutes,
            adjusted_travel_minutes: adjustedTravelMin,
            operational_buffer_minutes: config.operational_buffer_minutes,
            earliest_realistic_availability: earliestAvailIso,
            reason: `${resourceType === 'driver' ? 'Driver' : 'Vehicle'} ${resourceName} cannot reach next booking ${
              following.booking.reference_code
            } (${formatTimeCT(nextStartIso)}) in time: needs ${adjustedTravelMin}m travel + ${
              config.operational_buffer_minutes
            }m buffer (${shortfallMin}m short; earliest realistic arrival: ${formatTimeCT(earliestAvailIso)}).`,
          });
        }
      }
    }
  }

  return conflicts;
}

/**
 * Authoritative booking scheduling evaluator:
 * 1. Computes realistic trip duration & end time (with road routing when available).
 * 2. Evaluates assigned driver AND vehicle independently against all confirmed bookings + blackouts.
 * 3. When conflicts occur, searches all alternative qualified drivers & suitable vehicles.
 * 4. Returns structured outcome, conflicts, alternatives, and actionable resolutions.
 */
export async function evaluateBookingSchedule(params: EvaluateScheduleParams): Promise<SchedulingEvaluation> {
  const evaluatedAt = new Date().toISOString();
  const config = resolveSchedulingConfig(params.config);
  const activeDrivers = params.drivers.filter((d) => Number(d.active) === 1);
  const activeVehicles = params.vehicles.filter((v) => Number(v.active) === 1);

  const requestedDriver =
    (params.candidate.driver_id
      ? activeDrivers.find((d) => d.id === Number(params.candidate.driver_id))
      : null) || activeDrivers[0] || null;
  const requestedVehicle =
    (params.candidate.vehicle_id
      ? activeVehicles.find((v) => v.id === Number(params.candidate.vehicle_id))
      : null) || activeVehicles[0] || null;

  // Estimate candidate trip's own road route if pickup & dropoff are present
  let tripRoute: RouteEstimateResult | null = null;
  const candPick = getPickupLocation(params.candidate);
  const candDrop = getDropoffLocation(params.candidate);
  if (hasLocationData(candPick) && hasLocationData(candDrop)) {
    tripRoute = await params.routeEstimator(candPick, candDrop, params.candidate.pickup_datetime);
  }

  const window = resolveBookingWindow(
    params.candidate,
    tripRoute?.ok ? tripRoute.duration_minutes : null
  );
  if (!window) {
    return {
      outcome: 'MANUAL_REVIEW',
      can_confirm: false,
      driver_id: requestedDriver?.id ?? null,
      driver_name: requestedDriver?.name ?? null,
      vehicle_id: requestedVehicle?.id ?? null,
      vehicle_name: requestedVehicle?.name ?? null,
      scheduled_start_datetime: params.candidate.pickup_datetime,
      estimated_end_datetime: params.candidate.pickup_datetime,
      trip_duration_minutes: 0,
      operational_buffer_minutes: config.operational_buffer_minutes,
      traffic_safety_multiplier: config.traffic_safety_multiplier,
      route_distance_miles: null,
      route_duration_minutes: null,
      route_provider: null,
      route_calculated_at: null,
      conflicts: [],
      alternatives: [],
      recommended_actions: ['reschedule', 'manual_review'],
      summary: 'Invalid pickup date/time; manual review required.',
      evaluated_at: evaluatedAt,
    };
  }

  const startIso = new Date(window.startMs).toISOString();
  const endIso = new Date(window.endMs).toISOString();
  const confirmedOnly = params.existingConfirmedBookings.filter((b) => b.status === 'confirmed');

  // Missing active driver or vehicle -> Manual Review
  if (!requestedDriver || !requestedVehicle) {
    return {
      outcome: 'MANUAL_REVIEW',
      can_confirm: false,
      driver_id: requestedDriver?.id ?? null,
      driver_name: requestedDriver?.name ?? null,
      vehicle_id: requestedVehicle?.id ?? null,
      vehicle_name: requestedVehicle?.name ?? null,
      scheduled_start_datetime: startIso,
      estimated_end_datetime: endIso,
      trip_duration_minutes: window.durationMinutes,
      operational_buffer_minutes: config.operational_buffer_minutes,
      traffic_safety_multiplier: config.traffic_safety_multiplier,
      route_distance_miles: tripRoute?.ok ? tripRoute.distance_miles ?? null : null,
      route_duration_minutes: tripRoute?.ok ? tripRoute.duration_minutes ?? null : null,
      route_provider: tripRoute?.ok ? tripRoute.provider : null,
      route_calculated_at: tripRoute?.calculated_at ?? null,
      conflicts: [],
      alternatives: [],
      recommended_actions: ['assign_driver', 'assign_vehicle', 'manual_review'],
      summary: 'No active driver or vehicle is available to assign; manual review required.',
      evaluated_at: evaluatedAt,
    };
  }

  // Evaluate requested driver & vehicle independently
  const driverBookings = confirmedOnly.filter((b) =>
    b.driver_id ? b.driver_id === requestedDriver.id : requestedDriver.id === activeDrivers[0]?.id
  );
  const vehicleBookings = confirmedOnly.filter((b) =>
    b.vehicle_id ? b.vehicle_id === requestedVehicle.id : requestedVehicle.id === activeVehicles[0]?.id
  );

  const [driverConflicts, vehicleConflicts] = await Promise.all([
    validateSingleResourceSchedule({
      resourceType: 'driver',
      resourceId: requestedDriver.id,
      resourceName: requestedDriver.name,
      candidate: params.candidate,
      candidateStartMs: window.startMs,
      candidateEndMs: window.endMs,
      resourceBookings: driverBookings,
      blackouts: params.blackouts,
      config,
      routeEstimator: params.routeEstimator,
    }),
    validateSingleResourceSchedule({
      resourceType: 'vehicle',
      resourceId: requestedVehicle.id,
      resourceName: requestedVehicle.name,
      candidate: params.candidate,
      candidateStartMs: window.startMs,
      candidateEndMs: window.endMs,
      resourceBookings: vehicleBookings,
      blackouts: params.blackouts,
      config,
      routeEstimator: params.routeEstimator,
      vehicleCapacity: {
        max_passengers: requestedVehicle.max_passengers,
        max_luggage: requestedVehicle.max_luggage,
      },
    }),
  ]);

  // Deduplicate identical blackout conflicts reported by both resources
  const seenBlackouts = new Set<string>();
  const conflicts: SchedulingConflictDetail[] = [];
  for (const c of [...driverConflicts, ...vehicleConflicts]) {
    if (c.conflict_kind === 'BLACKOUT') {
      const k = `${c.resource_id}:${c.previous_start_datetime}`;
      if (seenBlackouts.has(k)) continue;
      seenBlackouts.add(k);
    }
    conflicts.push(c);
  }

  if (conflicts.length === 0) {
    return {
      outcome: 'AVAILABLE',
      can_confirm: true,
      driver_id: requestedDriver.id,
      driver_name: requestedDriver.name,
      vehicle_id: requestedVehicle.id,
      vehicle_name: requestedVehicle.name,
      scheduled_start_datetime: startIso,
      estimated_end_datetime: endIso,
      trip_duration_minutes: window.durationMinutes,
      operational_buffer_minutes: config.operational_buffer_minutes,
      traffic_safety_multiplier: config.traffic_safety_multiplier,
      route_distance_miles: tripRoute?.ok ? tripRoute.distance_miles ?? null : null,
      route_duration_minutes: tripRoute?.ok ? tripRoute.duration_minutes ?? null : null,
      route_provider: tripRoute?.ok ? tripRoute.provider : null,
      route_calculated_at: tripRoute?.calculated_at ?? null,
      conflicts: [],
      alternatives: [],
      recommended_actions: [],
      summary: `Available: ${requestedDriver.name} and ${requestedVehicle.name} can reach pickup on time with ${config.operational_buffer_minutes}m buffer.`,
      evaluated_at: evaluatedAt,
    };
  }

  // Search for alternative qualified drivers & suitable vehicles (unless blocked by a global blackout)
  const hasGlobalBlackout = conflicts.some((c) => c.conflict_kind === 'BLACKOUT');
  const alternatives: AlternativeAssignment[] = [];

  if (!hasGlobalBlackout) {
    const validDrivers: DriverRecord[] = [];
    for (const d of activeDrivers) {
      if (d.id === requestedDriver.id && driverConflicts.length === 0) {
        validDrivers.push(d);
        continue;
      }
      if (d.id === requestedDriver.id) continue;
      const dBks = confirmedOnly.filter((b) =>
        b.driver_id ? b.driver_id === d.id : d.id === activeDrivers[0]?.id
      );
      const dConf = await validateSingleResourceSchedule({
        resourceType: 'driver',
        resourceId: d.id,
        resourceName: d.name,
        candidate: params.candidate,
        candidateStartMs: window.startMs,
        candidateEndMs: window.endMs,
        resourceBookings: dBks,
        blackouts: params.blackouts,
        config,
        routeEstimator: params.routeEstimator,
      });
      if (dConf.length === 0) validDrivers.push(d);
    }

    const validVehicles: FleetVehicle[] = [];
    for (const v of activeVehicles) {
      if (v.id === requestedVehicle.id && vehicleConflicts.length === 0) {
        validVehicles.push(v);
        continue;
      }
      if (v.id === requestedVehicle.id) continue;
      const vBks = confirmedOnly.filter((b) =>
        b.vehicle_id ? b.vehicle_id === v.id : v.id === activeVehicles[0]?.id
      );
      const vConf = await validateSingleResourceSchedule({
        resourceType: 'vehicle',
        resourceId: v.id,
        resourceName: v.name,
        candidate: params.candidate,
        candidateStartMs: window.startMs,
        candidateEndMs: window.endMs,
        resourceBookings: vBks,
        blackouts: params.blackouts,
        config,
        routeEstimator: params.routeEstimator,
        vehicleCapacity: { max_passengers: v.max_passengers, max_luggage: v.max_luggage },
      });
      if (vConf.length === 0) validVehicles.push(v);
    }

    for (const d of validDrivers) {
      for (const v of validVehicles) {
        if (d.id === requestedDriver.id && v.id === requestedVehicle.id) continue;
        alternatives.push({
          driver_id: d.id,
          driver_name: d.name,
          vehicle_id: v.id,
          vehicle_name: v.name,
          reason: `${d.name} + ${v.name} are both clear of overlaps and travel-time conflicts.`,
        });
      }
    }
  }

  let outcome: SchedulingOutcome;
  if (alternatives.length > 0) {
    outcome = 'ALTERNATIVE_AVAILABLE';
  } else if (conflicts.some((c) => c.conflict_kind === 'TIME_OVERLAP')) {
    outcome = 'TIME_OVERLAP';
  } else if (conflicts.some((c) => c.conflict_kind === 'TRAVEL_CONFLICT')) {
    outcome = 'TRAVEL_CONFLICT';
  } else if (conflicts.some((c) => c.conflict_kind === 'ESTIMATION_UNAVAILABLE')) {
    outcome = 'ESTIMATION_UNAVAILABLE';
  } else {
    outcome = 'MANUAL_REVIEW';
  }

  const actions = new Set<
    'reschedule' | 'assign_driver' | 'assign_vehicle' | 'alternative_dispatch' | 'manual_review'
  >();
  actions.add('reschedule');
  if (driverConflicts.length > 0) actions.add('assign_driver');
  if (vehicleConflicts.length > 0) actions.add('assign_vehicle');
  if (alternatives.length > 0) actions.add('alternative_dispatch');
  actions.add('manual_review');

  const primaryReason = conflicts[0]?.reason || 'Scheduling conflict detected.';
  const summary =
    outcome === 'ALTERNATIVE_AVAILABLE'
      ? `${primaryReason} Alternative available: ${alternatives[0].driver_name} with ${alternatives[0].vehicle_name}.`
      : primaryReason;

  return {
    outcome,
    can_confirm: false,
    driver_id: requestedDriver.id,
    driver_name: requestedDriver.name,
    vehicle_id: requestedVehicle.id,
    vehicle_name: requestedVehicle.name,
    scheduled_start_datetime: startIso,
    estimated_end_datetime: endIso,
    trip_duration_minutes: window.durationMinutes,
    operational_buffer_minutes: config.operational_buffer_minutes,
    traffic_safety_multiplier: config.traffic_safety_multiplier,
    route_distance_miles: tripRoute?.ok ? tripRoute.distance_miles ?? null : null,
    route_duration_minutes: tripRoute?.ok ? tripRoute.duration_minutes ?? null : null,
    route_provider: tripRoute?.ok ? tripRoute.provider : null,
    route_calculated_at: tripRoute?.calculated_at ?? null,
    conflicts,
    alternatives,
    recommended_actions: Array.from(actions),
    summary,
    evaluated_at: evaluatedAt,
  };
}
