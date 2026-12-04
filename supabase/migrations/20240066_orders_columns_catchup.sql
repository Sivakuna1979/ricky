-- Catch-up for the live database, which is missing migrations 20240046–48
-- and 20240050–63 (found 2026-12-04). This is ONLY the `orders` columns from
-- those migrations, so that the till can save a sale and an online order is
-- stored in its proper fields instead of the notes fallback.
--
-- Safe to run more than once. Adds empty columns and two indexes; no existing
-- row is changed. (20240054's one-off service_date backfill is deliberately
-- left out here — it would stamp every old order as "updated now". It still
-- runs when 20240054 itself is applied.)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;                                   -- 20240046
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_deducted_at TIMESTAMPTZ;                               -- 20240050
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_restored_at TIMESTAMPTZ;                               -- 20240050
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_stop_id UUID REFERENCES van_schedule(id) ON DELETE SET NULL; -- 20240054
ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_date DATE;                                           -- 20240054
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_code TEXT;                                          -- 20240056
ALTER TABLE orders ADD COLUMN IF NOT EXISTS referral_code_used TEXT;                                     -- 20240056
CREATE INDEX IF NOT EXISTS idx_orders_pickup_stop ON orders(pickup_stop_id);
CREATE INDEX IF NOT EXISTS idx_orders_service_date ON orders(van_id, service_date);
