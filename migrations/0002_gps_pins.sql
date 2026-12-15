-- Add optional GPS pin coordinates for exact pickup & drop-off navigation
ALTER TABLE bookings ADD COLUMN pickup_lat REAL;
ALTER TABLE bookings ADD COLUMN pickup_lng REAL;
ALTER TABLE bookings ADD COLUMN dropoff_lat REAL;
ALTER TABLE bookings ADD COLUMN dropoff_lng REAL;
