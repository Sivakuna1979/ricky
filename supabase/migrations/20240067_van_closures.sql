-- Manual closures and holidays, per van.
-- Safe to run more than once. Adds one new table; nothing existing changes.
--
-- A closure is a date range (one day = start_date = end_date) on which one
-- van is not operating. It never touches the weekly schedule (van_schedule):
-- the Saturday round is still there the following Saturday. Removing the row
-- reopens the dates.
CREATE TABLE IF NOT EXISTS van_closures (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id       UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
  start_date   DATE NOT NULL,
  end_date     DATE NOT NULL,
  reason       TEXT NOT NULL DEFAULT 'other',   -- holiday | vehicle_maintenance | private_event | staff_unavailable | emergency | other
  reason_text  TEXT,                            -- the owner's own wording, when given
  show_reason  BOOLEAN NOT NULL DEFAULT false,  -- show the reason to customers?
  announcement TEXT,                            -- message to customers; a standard one is used when empty
  created_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT van_closures_range_check CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_van_closures_van_dates ON van_closures(van_id, start_date, end_date);

-- Owners and their staff manage closures for their own vans only. There is no
-- public read policy: the website reads closures on the server and passes on
-- just the public wording (the reason only when show_reason is on).
ALTER TABLE van_closures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "van_closures_owner" ON van_closures;
CREATE POLICY "van_closures_owner" ON van_closures
  FOR ALL USING (van_id IN (SELECT my_van_ids()) OR is_super_admin())
  WITH CHECK (van_id IN (SELECT my_van_ids()) OR is_super_admin());
