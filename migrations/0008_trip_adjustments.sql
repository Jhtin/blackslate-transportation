-- Additive schema for live in-trip extensions, overtime, and drop-off reroutes
ALTER TABLE bookings ADD COLUMN adjustment_amount REAL NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN adjustments_json TEXT;
