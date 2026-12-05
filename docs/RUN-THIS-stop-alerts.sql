-- Stop alerts: a customer asks to be told when the van is on its way to,
-- and arrives at, ONE stop on the timetable (van_schedule row). Delivered as a
-- phone notification (web push) and/or a text message (SMS, when Twilio is set up).
--
-- Service-role only (RLS on, no policies): phone numbers and push endpoints
-- are personal data, read and written only by trusted API routes.
CREATE TABLE IF NOT EXISTS stop_alerts (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id           UUID NOT NULL REFERENCES van_schedule(id) ON DELETE CASCADE,
  van_id                UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
  push_subscription_id  UUID REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  phone                 TEXT,                -- E.164, e.g. +447700900123
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at          TIMESTAMPTZ,
  CONSTRAINT stop_alerts_channel CHECK (push_subscription_id IS NOT NULL OR phone IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_stop_alerts_schedule ON stop_alerts(schedule_id) WHERE cancelled_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_stop_alerts_push ON stop_alerts(schedule_id, push_subscription_id) WHERE push_subscription_id IS NOT NULL AND cancelled_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_stop_alerts_phone ON stop_alerts(schedule_id, phone) WHERE phone IS NOT NULL AND cancelled_at IS NULL;
ALTER TABLE stop_alerts ENABLE ROW LEVEL SECURITY;

-- One row per alert actually sent: stops a GPS wobble or a retry from
-- sending the same "arrived" alert twice. trigger_key = '<event>:<date>'.
CREATE TABLE IF NOT EXISTS stop_alert_sends (
  alert_id     UUID NOT NULL REFERENCES stop_alerts(id) ON DELETE CASCADE,
  trigger_key  TEXT NOT NULL,
  sent_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (alert_id, trigger_key)
);
ALTER TABLE stop_alert_sends ENABLE ROW LEVEL SECURITY;
