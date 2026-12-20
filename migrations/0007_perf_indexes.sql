-- Performance & High-Concurrency D1 Indexes
-- Eliminates full table scans under heavy booking & availability traffic

CREATE INDEX IF NOT EXISTS idx_bookings_status_pickup
  ON bookings (status, pickup_datetime);

CREATE INDEX IF NOT EXISTS idx_bookings_ref_upper
  ON bookings (UPPER(reference_code));

CREATE INDEX IF NOT EXISTS idx_bookings_vehicle_status
  ON bookings (vehicle_id, status, pickup_datetime);

CREATE INDEX IF NOT EXISTS idx_bookings_driver_status
  ON bookings (driver_id, status, pickup_datetime);

CREATE INDEX IF NOT EXISTS idx_blackouts_end
  ON blackout_slots (end_datetime);

CREATE INDEX IF NOT EXISTS idx_vouchers_code_upper
  ON vouchers (UPPER(code));
