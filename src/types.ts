export type AppEnv = Env;

export interface SiteSettings {
  id: number;
  business_name: string;
  tagline: string;
  public_phone: string;
  public_email: string;
  dispatch_email: string;
  dispatch_phone: string;
  operating_hours: string;
  service_area: string;
  airport_pickup_styles: string;
  cancellation_policy: string;
  wait_time_policy: string;
  payment_policy: string;
  executive_bio: string;
  sms_enabled: number;
  email_enabled: number;
  updated_at: string;
}

export interface PricingConfig {
  id: number;
  p2p_base_fare: number;
  p2p_per_mile: number;
  p2p_min_fare: number;
  hourly_rate: number;
  hourly_min_hours: number;
  min_advance_notice_hours: number;
  operational_buffer_minutes: number;
  traffic_safety_multiplier: number;
  updated_at: string;
}

export interface DriverRecord {
  id: number;
  name: string;
  phone: string;
  email: string;
  license_class: string;
  active: number;
  notes: string;
  created_at: string;
}

export type SchedulingOutcome =
  | 'AVAILABLE'
  | 'TRAVEL_CONFLICT'
  | 'TIME_OVERLAP'
  | 'ESTIMATION_UNAVAILABLE'
  | 'ALTERNATIVE_AVAILABLE'
  | 'MANUAL_REVIEW';

export interface RouteEstimateResult {
  ok: boolean;
  distance_miles?: number;
  duration_minutes?: number;
  traffic_duration_minutes?: number | null;
  provider: 'google_maps' | 'osrm' | 'none';
  calculated_at: string;
  error?: string;
}

export interface SchedulingConflictDetail {
  resource_type: 'driver' | 'vehicle' | 'blackout';
  resource_id: number | null;
  resource_name: string;
  conflict_kind: 'TIME_OVERLAP' | 'TRAVEL_CONFLICT' | 'ESTIMATION_UNAVAILABLE' | 'BLACKOUT' | 'CAPACITY';
  direction: 'preceding' | 'following' | 'overlap';
  previous_booking_id: number | null;
  previous_booking_ref: string | null;
  previous_start_datetime: string;
  previous_end_datetime: string;
  previous_dropoff_location: string | null;
  next_booking_id: number | null;
  next_booking_ref: string | null;
  next_pickup_datetime: string;
  next_pickup_location: string | null;
  route_distance_miles: number | null;
  route_duration_minutes: number | null;
  adjusted_travel_minutes: number | null;
  operational_buffer_minutes: number;
  earliest_realistic_availability: string | null;
  reason: string;
}

export interface AlternativeAssignment {
  driver_id: number;
  driver_name: string;
  vehicle_id: number;
  vehicle_name: string;
  reason: string;
}

export interface SchedulingEvaluation {
  outcome: SchedulingOutcome;
  can_confirm: boolean;
  driver_id: number | null;
  driver_name: string | null;
  vehicle_id: number | null;
  vehicle_name: string | null;
  scheduled_start_datetime: string;
  estimated_end_datetime: string;
  trip_duration_minutes: number;
  operational_buffer_minutes: number;
  traffic_safety_multiplier: number;
  route_distance_miles: number | null;
  route_duration_minutes: number | null;
  route_provider: string | null;
  route_calculated_at: string | null;
  conflicts: SchedulingConflictDetail[];
  alternatives: AlternativeAssignment[];
  recommended_actions: Array<
    'reschedule' | 'assign_driver' | 'assign_vehicle' | 'alternative_dispatch' | 'manual_review'
  >;
  summary: string;
  evaluated_at: string;
}

export interface FlatZone {
  id: number;
  name: string;
  origin_label: string;
  destination_label: string;
  flat_rate: number;
  direction: string;
  active: number;
  sort_order: number;
  created_at: string;
}

export interface FleetVehicle {
  id: number;
  name: string;
  year: number;
  make_model: string;
  color: string;
  max_passengers: number;
  max_luggage: number;
  image_url: string;
  description: string;
  amenities_json: string;
  active: number;
  created_at: string;
}

export interface Voucher {
  id: number;
  code: string;
  description: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_fare: number;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  active: number;
  created_at: string;
}

export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';
export type ServiceType =
  | 'airport_transfer'
  | 'point_to_point'
  | 'hourly_charter'
  | 'corporate'
  | 'event';
export type PricingMode = 'flat_zone' | 'distance' | 'hourly';
export type AirportPickupStyle = 'curbside' | 'meet_and_greet';

export interface TripAdjustmentEntry {
  timestamp: string;
  kind: 'overtime' | 'reroute' | 'combined' | 'custom';
  extra_minutes: number;
  extra_miles: number;
  previous_dropoff: string | null;
  new_dropoff: string | null;
  amount: number;
  note: string;
}

export interface BookingRecord {
  id: number;
  reference_code: string;
  status: BookingStatus;
  service_type: ServiceType;
  pricing_mode: PricingMode;
  flat_zone_id: number | null;
  flat_zone_name: string | null;
  pickup_address: string;
  dropoff_address: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  distance_miles: number | null;
  duration_hours: number | null;
  pickup_datetime: string;
  airport_code: string | null;
  flight_number: string | null;
  airport_pickup_style: AirportPickupStyle | null;
  vehicle_id: number | null;
  vehicle_name: string;
  driver_id: number | null;
  driver_name: string | null;
  estimated_end_datetime: string | null;
  scheduling_status: string;
  scheduling_evaluation_json: string | null;
  scheduling_evaluated_at: string | null;
  route_distance_miles: number | null;
  route_duration_minutes: number | null;
  route_provider: string | null;
  route_calculated_at: string | null;
  passengers: number;
  luggage: number;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  special_requests: string | null;
  voucher_code: string | null;
  voucher_restored?: number;
  subtotal: number;
  discount_amount: number;
  adjustment_amount?: number;
  adjustments_json?: string | null;
  estimated_total: number;
  payment_method: string;
  sms_dispatch_status: string;
  email_dispatch_status: string;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface BlackoutSlot {
  id: number;
  start_datetime: string;
  end_datetime: string;
  reason: string;
  created_at: string;
}

export interface EstimateRequest {
  service_type: ServiceType;
  pricing_mode: PricingMode;
  flat_zone_id?: number | null;
  distance_miles?: number | null;
  duration_hours?: number | null;
  voucher_code?: string | null;
}

export interface EstimateBreakdown {
  pricing_mode: PricingMode;
  subtotal: number;
  discount_amount: number;
  adjustment_amount?: number;
  adjustments_json?: string | null;
  estimated_total: number;
  voucher_applied: {
    code: string;
    description: string;
    discount_type: 'percent' | 'fixed';
    discount_value: number;
  } | null;
  voucher_error: string | null;
  flat_zone_name: string | null;
  line_items: Array<{ label: string; amount: number }>;
}
