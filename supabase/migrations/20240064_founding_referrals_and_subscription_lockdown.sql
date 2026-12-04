-- Step 2 (first 10 paying customers): Founding Member offer + business
-- referrals, and closing a hole in who may edit a subscription.
--
-- Safe to run more than once. Nothing is deleted and no existing value changes.

-- ---------------------------------------------------------------------------
-- 1. A business owner may READ their subscription, never WRITE it.
--
-- The original policy was FOR ALL, so a signed-in owner could update their
-- own row straight from the browser — set status to 'active', turn on
-- `grandfathered`, or push `trial_ends_at` into the future — and use
-- FoodTaxi free indefinitely. Every legitimate write already goes through
-- the server with the service role (sign-up, Stripe checkout, the Stripe
-- webhook), which is not subject to these policies, so nothing in the app
-- depends on owners being able to write.
-- ---------------------------------------------------------------------------
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "subscriptions_owner" ON subscriptions;
DROP POLICY IF EXISTS "subscriptions_owner_read" ON subscriptions;
CREATE POLICY "subscriptions_owner_read" ON subscriptions
  FOR SELECT USING (business_id IN (SELECT my_business_ids()));

-- ---------------------------------------------------------------------------
-- 2. Founding Member + referral fields.
--
-- They live on `subscriptions` (owner read-only after step 1) rather than on
-- `businesses` (which owners can edit), so nobody can mark themselves a
-- founding member, change who referred them, or reset a reward.
-- ---------------------------------------------------------------------------
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS founding_member BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS referral_code TEXT;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS referred_by_business_id UUID REFERENCES businesses(id) ON DELETE SET NULL;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS referral_reward_granted_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_referral_code_idx
  ON subscriptions (referral_code) WHERE referral_code IS NOT NULL;
