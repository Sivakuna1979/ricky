-- FoodTaxi: phone notifications + stop alerts. Safe to run more than once.
-- Supabase → SQL Editor → paste all of this → Run.

-- 1) Phone notification sign-ups (from migration 20240057, which was never run here)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    UUID REFERENCES customers(id) ON DELETE CASCADE, -- NULL = guest subscription (J35 allows subscribing without an account)
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id         UUID REFERENCES vans(id) ON DELETE CASCADE,
  -- Set when this browser subscribed for updates on ONE specific order
  -- (the common guest case: "notify me when my order's ready"). Order-ready
  -- pushes only ever target subscriptions with a matching order_id — never
  -- every subscriber to the van — so a guest who merely subscribed once
  -- never gets pushed about someone else's order.
  order_id       UUID REFERENCES orders(id) ON DELETE CASCADE,
  endpoint       TEXT NOT NULL UNIQUE,
  p256dh         TEXT NOT NULL,
  auth_key       TEXT NOT NULL,
  user_agent     TEXT,
  -- J36 — separately controllable notification types. Transactional
  -- (order updates) defaults on; everything else, including marketing,
  -- defaults OFF and requires explicit opt-in (mirrors Phase I's
  -- marketing_*_opt_in default-false convention).
  notify_order_updates          BOOLEAN NOT NULL DEFAULT true,
  notify_favourite_van_arrival  BOOLEAN NOT NULL DEFAULT false,
  notify_favourite_stop_reminder BOOLEAN NOT NULL DEFAULT false,
  notify_loyalty_reward         BOOLEAN NOT NULL DEFAULT false,
  notify_marketing_offers       BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  last_seen_at   TIMESTAMPTZ DEFAULT NOW(),
  disabled_at    TIMESTAMPTZ -- set when a push send returns 404/410 (Gone) — J35 "expired subscription cleanup"
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_business ON push_subscriptions(business_id) WHERE disabled_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_van ON push_subscriptions(van_id) WHERE disabled_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_customer ON push_subscriptions(customer_id) WHERE disabled_at IS NULL;
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS push_deliveries (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  trigger_key    TEXT NOT NULL,
  sent_at        TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (subscription_id, trigger_key)
);
ALTER TABLE push_deliveries ENABLE ROW LEVEL SECURITY;

-- 2) Stop alerts (migration 20240068)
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

CREATE TABLE IF NOT EXISTS stop_alert_sends (
  alert_id     UUID NOT NULL REFERENCES stop_alerts(id) ON DELETE CASCADE,
  trigger_key  TEXT NOT NULL,
  sent_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (alert_id, trigger_key)
);
ALTER TABLE stop_alert_sends ENABLE ROW LEVEL SECURITY;
