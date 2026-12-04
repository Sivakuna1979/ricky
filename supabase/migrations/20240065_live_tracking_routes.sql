-- Live GPS tracking & route map upgrade.
-- Safe to run more than once. Adds columns only; nothing is deleted or changed.

-- 1. Map position of each schedule stop. Only ever written when the owner
--    confirms a pin on a map — never guessed.
ALTER TABLE van_schedule ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE van_schedule ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE van_schedule ADD COLUMN IF NOT EXISTS coords_confirmed_at TIMESTAMPTZ;

-- 2. Today's-route extras: a one-off stop's own position, a delay the driver
--    sets, and "temporarily unavailable".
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
