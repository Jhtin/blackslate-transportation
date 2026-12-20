import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateBookingSchedule } from '../src/lib/scheduling';
import type { RouteEstimator } from '../src/lib/routing';
import type { BookingRecord, DriverRecord, FleetVehicle, RouteEstimateResult } from '../src/types';

const DRIVER_1: DriverRecord = {
  id: 1,
  name: 'Kyle Blackshere',
  phone: '(615) 440-6254',
  email: 'BlackSlate615@icloud.com',
  license_class: 'Founder & Primary Chauffeur',
  active: 1,
  notes: '',
  created_at: '2026-12-01T00:00:00Z',
};

const DRIVER_2: DriverRecord = {
  id: 2,
  name: 'Marcus Vance',
  phone: '(615) 555-0192',
  email: 'marcus@blackslate.com',
  license_class: 'Executive Chauffeur',
  active: 1,
  notes: '',
  created_at: '2026-12-01T00:00:00Z',
};

const VEHICLE_1: FleetVehicle = {
  id: 1,
  name: '2025 Black Chevrolet Suburban',
  year: 2025,
  make_model: 'Chevrolet Suburban',
  color: 'Obsidian Black',
  max_passengers: 7,
  max_luggage: 6,
  image_url: '/assets/suburban-hero.jpg',
  description: '',
  amenities_json: '[]',
  active: 1,
  created_at: '2026-12-01T00:00:00Z',
};

const VEHICLE_2: FleetVehicle = {
  id: 2,
  name: '2026 Cadillac Escalade ESV',
  year: 2026,
  make_model: 'Cadillac Escalade ESV',
  color: 'Obsidian Black',
  max_passengers: 7,
  max_luggage: 6,
  image_url: '/assets/suburban-hero.jpg',
  description: '',
  amenities_json: '[]',
  active: 1,
  created_at: '2026-12-01T00:00:00Z',
};

function makeBooking(overrides: Partial<BookingRecord>): BookingRecord {
  return {
    id: 100,
    reference_code: 'BS-TEST-01',
    status: 'confirmed',
    service_type: 'hourly_charter',
    pricing_mode: 'hourly',
    flat_zone_id: null,
    flat_zone_name: null,
    pickup_address: 'Downtown Nashville, TN',
    dropoff_address: 'Location A — Chattanooga, TN',
    pickup_lat: null,
    pickup_lng: null,
    dropoff_lat: null,
    dropoff_lng: null,
    distance_miles: null,
    duration_hours: 5,
    pickup_datetime: '2026-12-22T19:00:00.000Z', // 1:00 PM CT
    estimated_end_datetime: '2026-12-23T00:00:00.000Z', // 6:00 PM CT
    airport_code: null,
    flight_number: null,
    airport_pickup_style: null,
    vehicle_id: 1,
    vehicle_name: VEHICLE_1.name,
    driver_id: 1,
    driver_name: DRIVER_1.name,
    scheduling_status: 'AVAILABLE',
    scheduling_evaluation_json: null,
    scheduling_evaluated_at: null,
    route_distance_miles: null,
    route_duration_minutes: null,
    route_provider: null,
    route_calculated_at: null,
    passengers: 2,
    luggage: 2,
    customer_name: 'Alice Executive',
    customer_email: 'alice@example.com',
    customer_phone: '6155550101',
    special_requests: null,
    voucher_code: null,
    subtotal: 325,
    discount_amount: 0,
    estimated_total: 325,
    payment_method: 'pay_later_in_person',
    sms_dispatch_status: 'sent',
    email_dispatch_status: 'sent',
    admin_notes: null,
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    ...overrides,
  };
}

function fixedRoute(minutes: number, miles = 130): RouteEstimator {
  return async (): Promise<RouteEstimateResult> => ({
    ok: true,
    distance_miles: miles,
    duration_minutes: minutes,
    traffic_duration_minutes: null,
    provider: 'osrm',
    calculated_at: '2026-12-20T10:00:00.000Z',
  });
}

function failingRoute(error = 'OSRM timeout'): RouteEstimator {
  return async (): Promise<RouteEstimateResult> => ({
    ok: false,
    provider: 'none',
    calculated_at: '2026-12-20T10:00:00.000Z',
    error,
  });
}

// Acceptance Test 1: Prev ends 6 PM, next pickup 6 PM, travel = 2h, buffer = 15m -> Reject (8:15 PM vs 6:00 PM)
test('AT1: Previous ends 6 PM, next pickup 6 PM, 2h travel + 15m buffer -> TRAVEL_CONFLICT', async () => {
  const prev = makeBooking({
    id: 1,
    reference_code: 'BS-A',
    pickup_datetime: '2026-12-22T19:00:00.000Z', // 1:00 PM CT
    estimated_end_datetime: '2026-12-23T00:00:00.000Z', // 6:00 PM CT
    dropoff_address: 'Location A',
  });

  const res = await evaluateBookingSchedule({
    candidate: {
      pickup_datetime: '2026-12-23T00:00:00.000Z', // 6:00 PM CT
      pricing_mode: 'hourly',
      duration_hours: 2,
      pickup_address: 'Location B',
      dropoff_address: 'Location C',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [prev],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.0 },
    routeEstimator: fixedRoute(120, 134),
  });

  assert.equal(res.outcome, 'TRAVEL_CONFLICT');
  assert.equal(res.can_confirm, false);
  assert.equal(res.conflicts.length, 2); // Both driver and vehicle independently flagged
  assert.equal(res.conflicts[0].earliest_realistic_availability, '2026-12-23T02:15:00.000Z'); // 8:15 PM CT
  assert.equal(res.conflicts[0].route_duration_minutes, 120);
  assert.equal(res.conflicts[0].operational_buffer_minutes, 15);
});

// Acceptance Test 2: Prev ends 6 PM, next pickup 9 PM, travel + buffer = 2h 15m -> Allow
test('AT2: Previous ends 6 PM, next pickup 9 PM, 2h 15m total -> AVAILABLE', async () => {
  const prev = makeBooking({
    id: 1,
    reference_code: 'BS-A',
    pickup_datetime: '2026-12-22T19:00:00.000Z',
    estimated_end_datetime: '2026-12-23T00:00:00.000Z', // 6:00 PM CT
    dropoff_address: 'Location A',
  });

  const res = await evaluateBookingSchedule({
    candidate: {
      pickup_datetime: '2026-12-23T03:00:00.000Z', // 9:00 PM CT
      pricing_mode: 'hourly',
      duration_hours: 2,
      pickup_address: 'Location B',
      dropoff_address: 'Location C',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [prev],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.0 },
    routeEstimator: fixedRoute(120, 134),
  });

  assert.equal(res.outcome, 'AVAILABLE');
  assert.equal(res.can_confirm, true);
  assert.equal(res.conflicts.length, 0);
});

// Acceptance Test 3: Prev ends 6 PM, next pickup 8 PM, travel + buffer = 2h 15m -> Flag conflict
test('AT3: Previous ends 6 PM, next pickup 8 PM, 2h 15m needed (8:15 PM avail) -> TRAVEL_CONFLICT', async () => {
  const prev = makeBooking({
    id: 1,
    reference_code: 'BS-A',
    pickup_datetime: '2026-12-22T19:00:00.000Z',
    estimated_end_datetime: '2026-12-23T00:00:00.000Z', // 6:00 PM CT
    dropoff_address: 'Location A',
  });

  const res = await evaluateBookingSchedule({
    candidate: {
      pickup_datetime: '2026-12-23T02:00:00.000Z', // 8:00 PM CT
      pricing_mode: 'hourly',
      duration_hours: 2,
      pickup_address: 'Location B',
      dropoff_address: 'Location C',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [prev],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.0 },
    routeEstimator: fixedRoute(120, 134),
  });

  assert.equal(res.outcome, 'TRAVEL_CONFLICT');
  assert.equal(res.can_confirm, false);
  assert.equal(res.conflicts[0].earliest_realistic_availability, '2026-12-23T02:15:00.000Z');
});

// Acceptance Test 4: Original driver unavailable, another qualified driver + suitable vehicle available -> ALTERNATIVE_AVAILABLE
test('AT4: Original driver/vehicle unavailable, alternative driver + vehicle free -> ALTERNATIVE_AVAILABLE', async () => {
  const prev = makeBooking({
    id: 1,
    reference_code: 'BS-A',
    driver_id: 1,
    vehicle_id: 1,
    pickup_datetime: '2026-12-22T19:00:00.000Z',
    estimated_end_datetime: '2026-12-23T00:00:00.000Z',
    dropoff_address: 'Location A',
  });

  const res = await evaluateBookingSchedule({
    candidate: {
      pickup_datetime: '2026-12-23T00:00:00.000Z',
      pricing_mode: 'hourly',
      duration_hours: 2,
      pickup_address: 'Location B',
      dropoff_address: 'Location C',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [prev],
    blackouts: [],
    drivers: [DRIVER_1, DRIVER_2],
    vehicles: [VEHICLE_1, VEHICLE_2],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.0 },
    routeEstimator: fixedRoute(120, 134),
  });

  assert.equal(res.outcome, 'ALTERNATIVE_AVAILABLE');
  assert.equal(res.can_confirm, false);
  assert.equal(res.alternatives.length, 1);
  assert.equal(res.alternatives[0].driver_id, 2);
  assert.equal(res.alternatives[0].vehicle_id, 2);
});

// Acceptance Test 5: Two bookings overlap -> Reject regardless of distance (0 miles)
test('AT5: Overlapping bookings rejected regardless of zero distance -> TIME_OVERLAP', async () => {
  const existing = makeBooking({
    id: 1,
    reference_code: 'BS-OVERLAP',
    pickup_datetime: '2026-12-22T19:00:00.000Z',
    estimated_end_datetime: '2026-12-22T22:00:00.000Z',
    pickup_address: 'BNA Airport',
    dropoff_address: 'BNA Airport',
  });

  const res = await evaluateBookingSchedule({
    candidate: {
      pickup_datetime: '2026-12-22T21:00:00.000Z',
      pricing_mode: 'flat_zone',
      pickup_address: 'BNA Airport',
      dropoff_address: 'Downtown Nashville',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [existing],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.0 },
    routeEstimator: fixedRoute(0, 0),
  });

  assert.equal(res.outcome, 'TIME_OVERLAP');
  assert.equal(res.can_confirm, false);
  assert.ok(res.conflicts.every((c) => c.conflict_kind === 'TIME_OVERLAP'));
});

// Acceptance Test 6: Schedule/location changes recalculate both preceding AND following legs
test('AT6: Rescheduling/location change checks following booking and releases on cancellation', async () => {
  const laterBooking = makeBooking({
    id: 2,
    reference_code: 'BS-NEXT',
    pickup_datetime: '2026-12-23T02:00:00.000Z', // 8:00 PM CT
    estimated_end_datetime: '2026-12-23T04:00:00.000Z',
    pickup_address: 'Knoxville, TN',
    dropoff_address: 'Knoxville Airport',
  });

  // Candidate ends at 7:00 PM CT in Nashville; travel to Knoxville takes 150m -> cannot reach 8:00 PM CT booking
  const conflictRes = await evaluateBookingSchedule({
    candidate: {
      id: 1,
      reference_code: 'BS-EARLY',
      pickup_datetime: '2026-12-22T23:00:00.000Z', // 5:00 PM CT
      pricing_mode: 'hourly',
      duration_hours: 2, // Ends 7:00 PM CT
      pickup_address: 'Downtown Nashville',
      dropoff_address: 'BNA Airport',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [laterBooking],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.0 },
    routeEstimator: fixedRoute(150, 180),
  });

  assert.equal(conflictRes.outcome, 'TRAVEL_CONFLICT');
  assert.equal(conflictRes.conflicts[0].direction, 'following');

  // If laterBooking is cancelled, resource is released -> AVAILABLE
  const releasedRes = await evaluateBookingSchedule({
    candidate: {
      id: 1,
      reference_code: 'BS-EARLY',
      pickup_datetime: '2026-12-22T23:00:00.000Z',
      pricing_mode: 'hourly',
      duration_hours: 2,
      pickup_address: 'Downtown Nashville',
      dropoff_address: 'BNA Airport',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [{ ...laterBooking, status: 'cancelled' }],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.0 },
    routeEstimator: fixedRoute(150, 180),
  });

  assert.equal(releasedRes.outcome, 'AVAILABLE');
  assert.equal(releasedRes.can_confirm, true);
});

// Acceptance Test 7: Routing API fails -> ESTIMATION_UNAVAILABLE (never assumes available)
test('AT7: Routing API failure requires manual verification -> ESTIMATION_UNAVAILABLE', async () => {
  const prev = makeBooking({
    id: 1,
    reference_code: 'BS-A',
    pickup_datetime: '2026-12-22T19:00:00.000Z',
    estimated_end_datetime: '2026-12-23T00:00:00.000Z',
    dropoff_address: 'Location A',
  });

  const res = await evaluateBookingSchedule({
    candidate: {
      pickup_datetime: '2026-12-23T05:00:00.000Z', // 5 hours later — still must NOT assume available!
      pricing_mode: 'hourly',
      duration_hours: 2,
      pickup_address: 'Location B',
      dropoff_address: 'Location C',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [prev],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.15 },
    routeEstimator: failingRoute('Routing provider 503'),
  });

  assert.equal(res.outcome, 'ESTIMATION_UNAVAILABLE');
  assert.equal(res.can_confirm, false);
  assert.ok(res.conflicts.some((c) => c.conflict_kind === 'ESTIMATION_UNAVAILABLE'));
});

// Edge Case 8: Cross-midnight schedule + traffic safety multiplier
test('Edge: Cross-midnight travel conflict & traffic safety multiplier', async () => {
  const lateNight = makeBooking({
    id: 10,
    reference_code: 'BS-MIDNIGHT',
    pickup_datetime: '2026-12-23T04:00:00.000Z', // 10:00 PM CT
    estimated_end_datetime: '2026-12-23T05:30:00.000Z', // 11:30 PM CT
    dropoff_address: 'Franklin, TN',
  });

  // Next pickup at 12:30 AM CT (60 min gap); raw travel = 45m * 1.15 = 52m + 15m buffer = 67m -> 7m short!
  const res = await evaluateBookingSchedule({
    candidate: {
      pickup_datetime: '2026-12-23T06:30:00.000Z', // 12:30 AM CT next day
      pricing_mode: 'flat_zone',
      pickup_address: 'BNA Airport',
      dropoff_address: 'Downtown Nashville',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [lateNight],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.15 },
    routeEstimator: fixedRoute(45, 28),
  });

  assert.equal(res.outcome, 'TRAVEL_CONFLICT');
  assert.equal(res.can_confirm, false);
  assert.equal(res.conflicts[0].adjusted_travel_minutes, 52);
});

// Edge Case 9: Missing drop-off location on previous booking -> ESTIMATION_UNAVAILABLE
test('Edge: Missing drop-off location on preceding booking flags ESTIMATION_UNAVAILABLE', async () => {
  const prevNoDrop = makeBooking({
    id: 11,
    reference_code: 'BS-NODROP',
    pickup_datetime: '2026-12-22T19:00:00.000Z',
    estimated_end_datetime: '2026-12-23T00:00:00.000Z',
    dropoff_address: null,
  });

  const res = await evaluateBookingSchedule({
    candidate: {
      pickup_datetime: '2026-12-23T01:00:00.000Z',
      pricing_mode: 'flat_zone',
      pickup_address: 'BNA Airport',
      dropoff_address: 'Downtown Nashville',
      driver_id: 1,
      vehicle_id: 1,
    },
    existingConfirmedBookings: [prevNoDrop],
    blackouts: [],
    drivers: [DRIVER_1],
    vehicles: [VEHICLE_1],
    config: { operational_buffer_minutes: 15, traffic_safety_multiplier: 1.15 },
    routeEstimator: fixedRoute(20, 10),
  });

  assert.equal(res.outcome, 'ESTIMATION_UNAVAILABLE');
  assert.equal(res.can_confirm, false);
});
