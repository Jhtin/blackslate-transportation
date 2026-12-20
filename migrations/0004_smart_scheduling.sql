-- Smart Booking Scheduling, Independent Driver Management & Travel-Time Validation

CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  license_class TEXT NOT NULL DEFAULT 'Chauffeur',
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed primary chauffeur (Kyle Blackshere)
INSERT INTO drivers (name, phone, email, license_class, active, notes)
SELECT 'Kyle Blackshere', '(615) 440-6254', 'BlackSlate615@icloud.com', 'Founder & Primary Chauffeur', 1, 'Primary chauffeur'
WHERE NOT EXISTS (SELECT 1 FROM drivers);

-- Configurable operational turnaround buffer & traffic safety margin on pricing_config
ALTER TABLE pricing_config ADD COLUMN operational_buffer_minutes INTEGER NOT NULL DEFAULT 15;
ALTER TABLE pricing_config ADD COLUMN traffic_safety_multiplier REAL NOT NULL DEFAULT 1.15;

-- Independent driver assignment & persisted scheduling / routing evaluation fields on bookings
ALTER TABLE bookings ADD COLUMN driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL;
ALTER TABLE bookings ADD COLUMN driver_name TEXT;
ALTER TABLE bookings ADD COLUMN estimated_end_datetime TEXT;
ALTER TABLE bookings ADD COLUMN scheduling_status TEXT NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE bookings ADD COLUMN scheduling_evaluation_json TEXT;
ALTER TABLE bookings ADD COLUMN scheduling_evaluated_at TEXT;
ALTER TABLE bookings ADD COLUMN route_distance_miles REAL;
ALTER TABLE bookings ADD COLUMN route_duration_minutes REAL;
ALTER TABLE bookings ADD COLUMN route_provider TEXT;
ALTER TABLE bookings ADD COLUMN route_calculated_at TEXT;

-- Backfill existing bookings with primary driver so existing schedules remain consistent
UPDATE bookings
SET driver_id = (SELECT id FROM drivers ORDER BY id ASC LIMIT 1),
    driver_name = (SELECT name FROM drivers ORDER BY id ASC LIMIT 1)
WHERE driver_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_driver_id ON bookings(driver_id);
CREATE INDEX IF NOT EXISTS idx_bookings_vehicle_id ON bookings(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_bookings_scheduling_status ON bookings(scheduling_status);
