-- BlackSlate Transportation — Initial D1 Schema & Seed Data
-- Phase 1 Website, Booking Engine, Dispatch & Admin Portal

CREATE TABLE IF NOT EXISTS site_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  business_name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  public_phone TEXT NOT NULL,
  public_email TEXT NOT NULL,
  dispatch_email TEXT NOT NULL,
  dispatch_phone TEXT NOT NULL,
  operating_hours TEXT NOT NULL,
  service_area TEXT NOT NULL,
  airport_pickup_styles TEXT NOT NULL,
  cancellation_policy TEXT NOT NULL,
  wait_time_policy TEXT NOT NULL,
  payment_policy TEXT NOT NULL,
  executive_bio TEXT NOT NULL,
  sms_enabled INTEGER NOT NULL DEFAULT 1,
  email_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pricing_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  p2p_base_fare REAL NOT NULL DEFAULT 25.00,
  p2p_per_mile REAL NOT NULL DEFAULT 3.00,
  p2p_min_fare REAL NOT NULL DEFAULT 50.00,
  hourly_rate REAL NOT NULL DEFAULT 65.00,
  hourly_min_hours INTEGER NOT NULL DEFAULT 2,
  min_advance_notice_hours INTEGER NOT NULL DEFAULT 2,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS flat_zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  origin_label TEXT NOT NULL,
  destination_label TEXT NOT NULL DEFAULT 'Nashville International Airport (BNA)',
  flat_rate REAL NOT NULL,
  direction TEXT NOT NULL DEFAULT 'Both Ways',
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fleet (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  year INTEGER NOT NULL,
  make_model TEXT NOT NULL,
  color TEXT NOT NULL,
  max_passengers INTEGER NOT NULL DEFAULT 7,
  max_luggage INTEGER NOT NULL DEFAULT 8,
  image_url TEXT NOT NULL,
  description TEXT NOT NULL,
  amenities_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value REAL NOT NULL,
  min_fare REAL NOT NULL DEFAULT 0,
  max_uses INTEGER,
  uses_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled')),
  service_type TEXT NOT NULL CHECK (service_type IN ('airport_transfer', 'point_to_point', 'hourly_charter', 'corporate', 'event')),
  pricing_mode TEXT NOT NULL CHECK (pricing_mode IN ('flat_zone', 'distance', 'hourly')),
  flat_zone_id INTEGER REFERENCES flat_zones(id) ON DELETE SET NULL,
  flat_zone_name TEXT,
  pickup_address TEXT NOT NULL,
  dropoff_address TEXT,
  distance_miles REAL,
  duration_hours REAL,
  pickup_datetime TEXT NOT NULL,
  airport_code TEXT,
  flight_number TEXT,
  airport_pickup_style TEXT CHECK (airport_pickup_style IN ('curbside', 'meet_and_greet', NULL)),
  vehicle_id INTEGER REFERENCES fleet(id) ON DELETE SET NULL,
  vehicle_name TEXT NOT NULL,
  passengers INTEGER NOT NULL DEFAULT 1,
  luggage INTEGER NOT NULL DEFAULT 0,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  special_requests TEXT,
  voucher_code TEXT,
  subtotal REAL NOT NULL,
  discount_amount REAL NOT NULL DEFAULT 0,
  estimated_total REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'pay_later_in_person',
  sms_dispatch_status TEXT NOT NULL DEFAULT 'pending',
  email_dispatch_status TEXT NOT NULL DEFAULT 'pending',
  admin_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS dispatch_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
  booking_ref TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  recipient TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_pickup_datetime ON bookings(pickup_datetime);
CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON bookings(created_at);
CREATE INDEX IF NOT EXISTS idx_vouchers_code ON vouchers(code);
CREATE INDEX IF NOT EXISTS idx_dispatch_logs_booking_id ON dispatch_logs(booking_id);

-- Seed: Site Settings (with Kyle's confirmed onboarding details & dispatch sync email)
INSERT OR IGNORE INTO site_settings (
  id, business_name, tagline, public_phone, public_email, dispatch_email, dispatch_phone,
  operating_hours, service_area, airport_pickup_styles, cancellation_policy, wait_time_policy,
  payment_policy, executive_bio, sms_enabled, email_enabled
) VALUES (
  1,
  'BlackSlate Transportation',
  'Private Executive Chauffeur Service · Nashville & Beyond',
  '(615) 440-6254',
  'BlackSlate615@icloud.com',
  '06auxin-filters@icloud.com',
  '+16154406254',
  '24/7 by Reservation',
  'Based in Nashville, serving anywhere within a 6-hour radius',
  'Curbside Pickup or Meet & Greet (Client Choice)',
  'Free cancellation up to 24 hours prior to scheduled pickup.',
  '15 minutes complimentary wait time for standard pickups; 45 minutes complimentary wait time for airport pickups.',
  'Request & Pay Later / In-Person — no deposit or card on file required.',
  'Founded in Nashville by Kyle Blackshere, BlackSlate Transportation delivers discreet, punctual, and impeccably appointed private black car service across Middle Tennessee and anywhere within a six-hour radius. Whether arriving at Nashville International Airport (BNA), heading to an executive boardroom, or enjoying a private evening out, every reservation is personally chauffeured in our 2025 Black Chevrolet Suburban—combining executive comfort, transparent pricing, and 24/7 reliability.',
  1,
  1
);

-- Seed: Pricing Configuration
INSERT OR IGNORE INTO pricing_config (
  id, p2p_base_fare, p2p_per_mile, p2p_min_fare, hourly_rate, hourly_min_hours, min_advance_notice_hours
) VALUES (
  1, 25.00, 3.00, 50.00, 65.00, 2, 2
);

-- Seed: Flat Airport (BNA) Zones
INSERT INTO flat_zones (name, origin_label, destination_label, flat_rate, direction, active, sort_order)
SELECT 'Gaylord Opryland ↔ BNA', 'Gaylord Opryland Resort', 'Nashville International Airport (BNA)', 40.00, 'Both Ways', 1, 1
WHERE NOT EXISTS (SELECT 1 FROM flat_zones WHERE name = 'Gaylord Opryland ↔ BNA');

INSERT INTO flat_zones (name, origin_label, destination_label, flat_rate, direction, active, sort_order)
SELECT 'Davidson County ↔ BNA', 'Davidson County / Downtown Nashville', 'Nashville International Airport (BNA)', 60.00, 'Both Ways', 1, 2
WHERE NOT EXISTS (SELECT 1 FROM flat_zones WHERE name = 'Davidson County ↔ BNA');

INSERT INTO flat_zones (name, origin_label, destination_label, flat_rate, direction, active, sort_order)
SELECT 'Sumner County ↔ BNA', 'Sumner County (Hendersonville / Gallatin)', 'Nashville International Airport (BNA)', 85.00, 'Both Ways', 1, 3
WHERE NOT EXISTS (SELECT 1 FROM flat_zones WHERE name = 'Sumner County ↔ BNA');

INSERT INTO flat_zones (name, origin_label, destination_label, flat_rate, direction, active, sort_order)
SELECT 'Williamson County ↔ BNA', 'Williamson County (Franklin / Brentwood)', 'Nashville International Airport (BNA)', 85.00, 'Both Ways', 1, 4
WHERE NOT EXISTS (SELECT 1 FROM flat_zones WHERE name = 'Williamson County ↔ BNA');

-- Seed: Fleet (2025 Black Chevrolet Suburban)
INSERT INTO fleet (name, year, make_model, color, max_passengers, max_luggage, image_url, description, amenities_json, active)
SELECT
  '2025 Black Chevrolet Suburban',
  2025,
  'Chevrolet Suburban',
  'Obsidian Black',
  7,
  8,
  '/assets/suburban-hero.jpg?v=20261221bench',
  'Full-size executive luxury SUV engineered for effortless comfort across Nashville and regional 6-hour journeys. Spacious three-row leather seating, generous luggage capacity, and whisper-quiet ride quality.',
  '["Up to 7 Passengers","Executive Leather Seating","Tinted Privacy Glass","Complimentary Bottled Water","High-Speed Charging Ports","Climate-Controlled Cabin","Curbside or Meet & Greet BNA Service"]',
  1
WHERE NOT EXISTS (SELECT 1 FROM fleet WHERE name = '2025 Black Chevrolet Suburban');

-- Seed: Sample Launch Voucher (can be toggled or deleted in Admin)
INSERT OR IGNORE INTO vouchers (code, description, discount_type, discount_value, min_fare, max_uses, active)
VALUES ('BLACKSLATE10', 'Welcome executive client courtesy (10% off)', 'percent', 10, 50, 100, 1);
