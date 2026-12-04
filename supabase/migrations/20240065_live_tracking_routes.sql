-- Live GPS tracking & route map upgrade.
-- Safe to run more than once. Adds tables and columns only; nothing is deleted or changed.

-- 1. Map position of each schedule stop. Only ever written when the owner
--    confirms a pin on a map — never guessed.
ALTER TABLE van_schedule ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE van_schedule ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE van_schedule ADD COLUMN IF NOT EXISTS coords_confirmed_at TIMESTAMPTZ;

-- 2. Today's route. The two tables come from 20240054 (Phase G), which was
--    never run on the live database — so they are created here if missing
--    (identical definition; a no-op where 20240054 has been applied).
CREATE TABLE IF NOT EXISTS route_sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id       UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
  service_date DATE NOT NULL,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  started_at   TIMESTAMPTZ,
  started_by   UUID REFERENCES users(id),
  ended_at     TIMESTAMPTZ,
  ended_by     UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ DEFAULT now(),
  UNIQUE (van_id, service_date)
);
CREATE INDEX IF NOT EXISTS idx_route_sessions_business_date ON route_sessions(business_id, service_date);

CREATE TABLE IF NOT EXISTS route_session_stops (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_session_id    UUID NOT NULL REFERENCES route_sessions(id) ON DELETE CASCADE,
  van_schedule_id     UUID REFERENCES van_schedule(id) ON DELETE SET NULL,
  sequence            INTEGER NOT NULL DEFAULT 0,
  location_name       TEXT NOT NULL,
  scheduled_arrival    TEXT,
  scheduled_departure  TEXT,
  actual_arrival_at    TIMESTAMPTZ,
  actual_departure_at  TIMESTAMPTZ,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'arrived', 'departed', 'skipped')),
  notes               TEXT,
  created_at          TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_route_session_stops_session ON route_session_stops(route_session_id, sequence);
CREATE INDEX IF NOT EXISTS idx_route_session_stops_van_schedule ON route_session_stops(van_schedule_id);

ALTER TABLE route_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE route_session_stops ENABLE ROW LEVEL SECURITY;

-- Owner-only policies, added only if 20240054 has not already put its own
-- (wider, staff-inclusive) ones there. The website reads and writes these
-- tables on the server, so nothing depends on them being wider.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'route_sessions' AND policyname = 'route_sessions_business') THEN
    CREATE POLICY "route_sessions_business" ON route_sessions
      FOR ALL USING (business_id IN (SELECT my_business_ids()) OR is_super_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'route_session_stops' AND policyname = 'route_session_stops_business') THEN
    CREATE POLICY "route_session_stops_business" ON route_session_stops
      FOR ALL USING (
        route_session_id IN (SELECT id FROM route_sessions WHERE business_id IN (SELECT my_business_ids()))
        OR is_super_admin()
      );
  END IF;
END $$;

--    Extras: a one-off stop's own position, a delay the driver sets, and
--    "temporarily unavailable".
ALTER TABLE route_session_stops ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE route_session_stops ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE route_session_stops ADD COLUMN IF NOT EXISTS delay_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE route_sessions ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;

-- 3. Who may see the van's position, and when:
--    'scheduled' (default) — only around its scheduled hours
--    'always'              — whenever it is tracking
--    'hidden'              — never
ALTER TABLE vans ADD COLUMN IF NOT EXISTS tracking_visibility TEXT NOT NULL DEFAULT 'scheduled';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vans_tracking_visibility_check') THEN
    ALTER TABLE vans ADD CONSTRAINT vans_tracking_visibility_check CHECK (tracking_visibility IN ('scheduled', 'always', 'hidden'));
  END IF;
END $$;

-- 4. Stop publishing every GPS point the van has ever sent.
--    The old policy let anyone read the whole location history straight from
--    the database — including overnight positions at the owner's home. The
--    website now reads positions on the server and only passes on what the
--    public may see (fresh, and inside working hours), so the public no
--    longer needs direct access. Owners and staff keep theirs.
DROP POLICY IF EXISTS "live_locations_public_read" ON live_locations;
