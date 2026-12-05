-- FoodTaxi: switch on everything (2026-12-05).
-- Runs the 19 database updates that are in the code but not yet on the live site, in order:
--   20240046_order_checkin.sql
--   20240047_email_marketing.sql
--   20240048_schema_reconciliation.sql
--   20240050_phase_c_operations.sql
--   20240051_phase_d_automation.sql
--   20240052_phase_e_ai_assistant.sql
--   20240053_phase_f_business_memory.sql
--   20240054_phase_g_route_intelligence.sql
--   20240055_phase_h_finance.sql
--   20240056_phase_i_crm.sql
--   20240057_phase_j_customer_experience.sql
--   20240058_phase_k_command_centre.sql
--   20240059_phase_l_payments_integrations.sql
--   20240060_phase_l_stripe_terminal.sql
--   20240061_phase_m_groups.sql
--   20240062_phase_n_hardening.sql
--   20240063_phase_b_ai_cost_tracking.sql
--   20240064_founding_referrals_and_subscription_lockdown.sql
--   20240068_stop_alerts.sql
-- All or nothing: if any line fails, NOTHING is changed. Safe to run more than once.
-- Rehearsed on a copy of the live layout: all 19 ran cleanly, three times in a row.
-- Adds 103 new tables and a few new columns. Deletes nothing.

BEGIN;

-- ======================================================================
-- 20240046_order_checkin.sql
-- ======================================================================
-- ============================================================================
-- Lets a customer who ordered online check in when they're actually leaving
-- to come collect — since a fresh order only takes 5-7 minutes to cook, this
-- is the "start now" signal instead of the kitchen guessing from order time
-- alone (which is misleading for anything ordered ahead of time).
-- ============================================================================

ALTER TABLE orders ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;


-- ======================================================================
-- 20240047_email_marketing.sql
-- ======================================================================
-- ============================================================================
-- Lets a business owner send a one-off promo/offer email to past customers
-- (built from guest_email on their own orders — no separate mailing list to
-- manage). email_unsubscribes is a simple global opt-out list, checked
-- before every marketing send, since UK/EU marketing email rules require a
-- working one-click unsubscribe.
-- ============================================================================

CREATE TABLE IF NOT EXISTS email_unsubscribes (
  email             TEXT PRIMARY KEY,
  unsubscribed_at   TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE email_unsubscribes ENABLE ROW LEVEL SECURITY;

-- Anyone can unsubscribe themselves via the link in an email — no login.
DROP POLICY IF EXISTS "email_unsubscribes_insert_public" ON email_unsubscribes;
CREATE POLICY "email_unsubscribes_insert_public" ON email_unsubscribes
  FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "email_unsubscribes_super_admin" ON email_unsubscribes;
CREATE POLICY "email_unsubscribes_super_admin" ON email_unsubscribes
  FOR SELECT USING (is_super_admin());


-- ======================================================================
-- 20240048_schema_reconciliation.sql
-- ======================================================================
-- ============================================================================
-- PHASE A1 — SCHEMA RECONCILIATION
-- ============================================================================
-- The application code diverged from the committed migration history in two
-- places, almost certainly because the underlying tables were originally
-- created or altered directly in the Supabase SQL editor rather than through
-- a committed migration file. This migration closes that gap so that running
-- every migration in this folder against a brand-new database reproduces the
-- schema the live application actually expects.
--
-- Everything below is additive and idempotent (IF NOT EXISTS / DROP POLICY
-- IF EXISTS + CREATE POLICY). Nothing here drops a table, drops a column,
-- renames anything, or deletes data. Where a column already exists live,
-- these statements are no-ops.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. menu_items — the app uses a flat van_id + category(text) + available
--    shape, not the original menus -> menu_categories -> menu_items(category_id)
--    relational design from 20240001_initial_schema.sql. Both shapes are
--    reconciled here: the new columns the app actually uses are added, and
--    category_id (still present, unused by the app) is made optional instead
--    of required, since nothing populates it anymore.
-- ----------------------------------------------------------------------------
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS van_id UUID REFERENCES vans(id) ON DELETE CASCADE;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS available BOOLEAN DEFAULT true;

-- category_id was NOT NULL in the original schema; the active code path
-- (dashboard/menu, POS, WhatsApp ordering, menu import/scan) never sets it,
-- so it must already be nullable in production for inserts to be succeeding
-- today. This documents that reality rather than changing behaviour.
ALTER TABLE menu_items ALTER COLUMN category_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_menu_items_van_id ON menu_items(van_id);

-- RLS for the van_id-based shape. The pre-existing menu_items_owner_all /
-- menu_items_public_read policies (migration2_part_b.sql) are keyed off the
-- legacy category_id -> menu_categories -> menus -> van_id chain and no
-- longer match real rows (which have category_id = NULL), so in practice
-- they currently grant nothing on the live data. Adding van_id-based
-- policies alongside them (not replacing) restores real enforcement without
-- risk of narrowing existing access.
DROP POLICY IF EXISTS "menu_items_owner_all_by_van" ON menu_items;
CREATE POLICY "menu_items_owner_all_by_van" ON menu_items
  FOR ALL USING (van_id IN (SELECT my_van_ids()) OR is_super_admin())
  WITH CHECK (van_id IN (SELECT my_van_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "menu_items_public_read_by_van" ON menu_items;
CREATE POLICY "menu_items_public_read_by_van" ON menu_items
  FOR SELECT USING (available = true);


-- ----------------------------------------------------------------------------
-- 2. event_requests / event_applications / event_blocked_dates — referenced
--    and ALTERed by 20240028/20240029/20240032, but never CREATEd in any
--    committed migration. Columns below are reconstructed from every actual
--    usage across app/api/events/**. IF NOT EXISTS makes this a no-op against
--    the live table, which already exists (the Events feature works today).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_requests (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- customer-submitted contact details
  name                TEXT,
  phone               TEXT,
  email               TEXT,
  -- event details
  event_date          DATE,
  event_time          TEXT,
  event_location      TEXT,
  event_type          TEXT,
  food_type           TEXT,
  num_guests          INTEGER,
  budget              TEXT,
  notes               TEXT,
  preferred_van       TEXT,
  region              TEXT,
  postcode            TEXT,
  lat                 DOUBLE PRECISION,
  lng                 DOUBLE PRECISION,
  -- FoodTaxi/marketplace workflow
  source              TEXT DEFAULT 'customer',      -- customer | foodtaxi
  admin_status        TEXT DEFAULT 'new',           -- new | reviewing | published | vans_interested | confirmed | awaiting_deposit | completed | cancelled
  customer_status     TEXT DEFAULT 'request_sent',
  marketplace_visible BOOLEAN DEFAULT false,
  organiser_approved  BOOLEAN DEFAULT true,          -- customer-submitted requests are pre-approved; AI/staff-sourced start false
  urgent              BOOLEAN DEFAULT false,
  -- commercial terms
  foodtaxi_fee        NUMERIC(8,2) DEFAULT 29.99,
  commission_pct      NUMERIC(5,2),
  deposit_required     BOOLEAN DEFAULT false,
  deposit_amount      NUMERIC(10,2),
  deposit_paid        BOOLEAN DEFAULT false,
  payment_required    BOOLEAN DEFAULT true,
  total_amount        NUMERIC(10,2),
  created_at          TIMESTAMPTZ DEFAULT now(),
  updated_at          TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_requests_region ON event_requests(region);
CREATE INDEX IF NOT EXISTS idx_event_requests_market ON event_requests(marketplace_visible, event_date);

CREATE TABLE IF NOT EXISTS event_applications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id          UUID NOT NULL REFERENCES event_requests(id) ON DELETE CASCADE,
  van_owner_name    TEXT,
  van_owner_email   TEXT NOT NULL,
  business_name     TEXT,
  status            TEXT DEFAULT 'interested',   -- interested | confirmed | declined
  notes             TEXT,
  fee               NUMERIC(8,2),
  stripe_session_id TEXT,
  paid_at           TIMESTAMPTZ,
  created_at        TIMESTAMPTZ DEFAULT now(),
  UNIQUE (event_id, van_owner_email)
);
CREATE INDEX IF NOT EXISTS idx_event_applications_event ON event_applications(event_id);

CREATE TABLE IF NOT EXISTS event_blocked_dates (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocked_date DATE NOT NULL UNIQUE,
  reason       TEXT,
  created_at   TIMESTAMPTZ DEFAULT now()
);

-- RLS — every event_requests/event_applications/event_blocked_dates read and
-- write in the app goes through server routes using the service-role key
-- (confirmed: no browser/anon-key usage of these tables anywhere in the
-- codebase), so enabling RLS here only closes a gap where these tables could
-- otherwise be reached directly with the public anon key; it does not change
-- how the app itself behaves.
ALTER TABLE event_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_blocked_dates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "event_requests_admin" ON event_requests;
CREATE POLICY "event_requests_admin" ON event_requests FOR ALL USING (is_super_admin());

DROP POLICY IF EXISTS "event_applications_admin" ON event_applications;
CREATE POLICY "event_applications_admin" ON event_applications FOR ALL USING (is_super_admin());

DROP POLICY IF EXISTS "event_blocked_dates_admin" ON event_blocked_dates;
CREATE POLICY "event_blocked_dates_admin" ON event_blocked_dates FOR ALL USING (is_super_admin());


-- ----------------------------------------------------------------------------
-- 3. Legacy structures — NOT dropped in Phase A. Documented here for anyone
--    reading migration history so it's clear these are dead, not just old:
--
--    - menus, menu_categories, menu_item_options, menu_item_option_choices
--      (20240001_initial_schema.sql): superseded by menu_items.van_id above.
--      Still present, unused by any active code path.
--    - components/menu/MenuBuilder.tsx, components/menu/MenuItemForm.tsx:
--      write to the legacy category_id/is_available shape. Not imported by
--      any page — dead frontend code, not deleted in Phase A.
--    - customers table + orders.customer_id: orders.customer_id was made
--      nullable in 20240033_pos_orders.sql once guest/POS orders (which have
--      no customer account at all) were introduced. The customers table
--      still exists for any future logged-in customer accounts feature.
-- ----------------------------------------------------------------------------


-- ======================================================================
-- 20240050_phase_c_operations.sql
-- ======================================================================
-- ============================================================================
-- PHASE C — Business operations: stock, suppliers, purchase orders, staff,
-- shifts/timesheets, vehicles, equipment.
-- ============================================================================
-- Additive and idempotent throughout. Nothing here drops a table, drops a
-- column, deletes a row, or renames anything. Reuses existing tables
-- wherever the schema already supports the need:
--   - `staff` (20240001_initial_schema.sql) — already business/van-scoped
--     with a role, is_active, invited_at/joined_at. Phase C activates it;
--     it does not replace it.
--   - `supplier_records` (20240001_initial_schema.sql) — already the
--     supplier directory shape C11 asks for. Extended, not duplicated.
--   - `audit_logs` (20240001_initial_schema.sql) — already the right shape
--     (Phase A recommendation). Phase C is the first code to write to it.
--   - `vans.registration_plate` — vehicle registration lives there already;
--     vehicle_details below is a 1:1 extension, not a duplicate identity.
-- ============================================================================


-- ============================================================================
-- 1. STAFF — activate the existing table for multi-van assignment
-- ============================================================================
-- staff currently has UNIQUE(business_id, user_id), which only allows ONE
-- row per person per business — i.e. only ever one van. C18 needs "assigned
-- to ALL VANS or SELECTED VANS" (plural), so one row per assigned van is
-- required, plus a single van_id = NULL row to mean "all vans". Nothing in
-- the app has ever written to `staff` (confirmed by the Phase A audit), so
-- relaxing this constraint is safe — there is no existing data it could
-- conflict with.
ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_business_id_user_id_key;

-- 'business_admin' — C17's BUSINESS_ADMIN role. Only ever written to
-- staff.role, never to users.role (OWNER is businesses.owner_id, not a
-- staff row; SUPER_ADMIN stays platform-level and separate, per C17).
-- Enum additions are safe/additive in Postgres.
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'business_admin';

-- my_van_ids() already UNIONs in active staff rows by van_id (see
-- 20240002_rls_policies.sql) — that's why every existing van-scoped table
-- (orders, menu_items, POS, tracking, etc.) will correctly start working
-- for staff the moment `staff` rows exist, with zero changes to those
-- tables. The one gap: a NULL van_id row was previously excluded by the
-- `van_id IS NOT NULL` filter, so it granted nothing — but NULL is meant to
-- mean "all vans" (C18's "Owner → All vans" / "Manager B → Van 15 + Van
-- 31" pattern). This redefinition is purely additive: every case the old
-- version granted, the new version still grants identically; it only adds
-- the NULL-van_id "all vans" case that was previously a no-op. Every other
-- policy built on my_van_ids() across the whole app becomes correct for
-- "all-vans" staff without being touched.
CREATE OR REPLACE FUNCTION my_van_ids()
RETURNS SETOF UUID AS $$
  SELECT id FROM vans WHERE business_id IN (SELECT my_business_ids())
  UNION
  SELECT v.id FROM vans v
  JOIN staff s ON s.business_id = v.business_id
  WHERE s.user_id = auth_user_id()
    AND s.is_active = true
    AND (s.van_id IS NULL OR s.van_id = v.id)
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Business-level (not van-scoped) visibility for active staff — used by
-- every new Phase C table below that is business-wide rather than
-- per-van (stock catalogue, suppliers, purchase orders, staff directory
-- itself, shifts, vehicles, equipment). This is deliberately coarse (any
-- active staff role sees these rows); which ACTIONS a given role may take
-- is enforced in the API layer by lib/permissions.ts, not by RLS — the
-- same "RLS = tenant boundary, API = permission boundary" split already
-- used for super-admin routes in Phase A. Documented as a known
-- simplification in docs/FOODTAXI-TECHNICAL-BASELINE.md.
CREATE OR REPLACE FUNCTION my_staff_business_ids()
RETURNS SETOF UUID AS $$
  SELECT DISTINCT business_id FROM staff WHERE user_id = auth_user_id() AND is_active = true
$$ LANGUAGE sql STABLE SECURITY DEFINER;


-- ============================================================================
-- 2. SUPPLIERS — extend the existing supplier_records table (confirmed
--    unused by any code today), not a new "suppliers" table.
-- ============================================================================
ALTER TABLE supplier_records ADD COLUMN IF NOT EXISTS website TEXT;
ALTER TABLE supplier_records ADD COLUMN IF NOT EXISTS account_reference TEXT;
-- Distinct from `approved` (a hygiene/compliance flag) — this is simply
-- whether the business still uses this supplier.
ALTER TABLE supplier_records ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE supplier_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

DROP POLICY IF EXISTS "supplier_records_staff" ON supplier_records;
CREATE POLICY "supplier_records_staff" ON supplier_records
  FOR ALL USING (business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());
-- (owner policy on supplier_records already exists from 20240001/20240002)


-- ============================================================================
-- 3. STOCK — catalogue, locations, per-location levels, movement ledger
-- ============================================================================
CREATE TABLE IF NOT EXISTS stock_locations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'other' CHECK (type IN ('warehouse', 'van', 'other')),
  van_id      UUID REFERENCES vans(id) ON DELETE CASCADE,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_locations_business ON stock_locations(business_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_locations_van ON stock_locations(van_id) WHERE van_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS stock_items (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  category         TEXT,
  sku              TEXT,
  barcode          TEXT,
  unit             TEXT NOT NULL DEFAULT 'each',
  pack_size        TEXT,
  minimum_quantity NUMERIC(12,2) NOT NULL DEFAULT 0,
  reorder_quantity NUMERIC(12,2),
  cost_price       NUMERIC(10,2),
  supplier_id      UUID REFERENCES supplier_records(id) ON DELETE SET NULL,
  expiry_tracking  BOOLEAN NOT NULL DEFAULT false,
  active           BOOLEAN NOT NULL DEFAULT true,
  created_at       TIMESTAMPTZ DEFAULT now(),
  updated_at       TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_items_business ON stock_items(business_id);
CREATE INDEX IF NOT EXISTS idx_stock_items_barcode ON stock_items(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stock_items_supplier ON stock_items(supplier_id);

-- Current quantity is per-location (a transfer is meaningless otherwise) —
-- stock_items itself holds no quantity. Always written via
-- apply_stock_movement(), never updated directly, so every change is
-- auditable through stock_movements.
CREATE TABLE IF NOT EXISTS stock_levels (
  stock_item_id UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  location_id   UUID NOT NULL REFERENCES stock_locations(id) ON DELETE CASCADE,
  quantity      NUMERIC(12,2) NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (stock_item_id, location_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  stock_item_id     UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  location_id       UUID NOT NULL REFERENCES stock_locations(id) ON DELETE CASCADE,
  movement_type     TEXT NOT NULL CHECK (movement_type IN ('PURCHASE','TRANSFER_IN','TRANSFER_OUT','SALE','WASTAGE','ADJUSTMENT','RETURN')),
  quantity          NUMERIC(12,2) NOT NULL, -- signed delta applied (negative = stock leaving)
  previous_quantity NUMERIC(12,2) NOT NULL,
  new_quantity      NUMERIC(12,2) NOT NULL,
  user_id           UUID REFERENCES users(id),
  reason            TEXT,
  reference_type    TEXT, -- 'order' | 'purchase_order' | 'stocktake' | 'wastage' | 'transfer' | NULL
  reference_id      UUID,
  created_at        TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_business_created ON stock_movements(business_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_movements_item ON stock_movements(stock_item_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_reference ON stock_movements(reference_type, reference_id);

-- The single place stock quantity ever changes (C1–C6, C8, C10, C13–C14).
-- Row-locks the stock_levels row so concurrent movements (e.g. two staff
-- recording wastage at once, or a retried webhook) can never lose an
-- update. p_delta is signed: negative removes stock, positive adds it.
CREATE OR REPLACE FUNCTION apply_stock_movement(
  p_business_id UUID, p_stock_item_id UUID, p_location_id UUID,
  p_movement_type TEXT, p_delta NUMERIC, p_user_id UUID,
  p_reason TEXT DEFAULT NULL, p_reference_type TEXT DEFAULT NULL, p_reference_id UUID DEFAULT NULL
) RETURNS NUMERIC AS $$
DECLARE
  v_previous NUMERIC;
  v_new NUMERIC;
BEGIN
  INSERT INTO stock_levels (stock_item_id, location_id, quantity)
  VALUES (p_stock_item_id, p_location_id, 0)
  ON CONFLICT (stock_item_id, location_id) DO NOTHING;

  SELECT quantity INTO v_previous FROM stock_levels
  WHERE stock_item_id = p_stock_item_id AND location_id = p_location_id
  FOR UPDATE;

  v_new := v_previous + p_delta;

  UPDATE stock_levels SET quantity = v_new, updated_at = now()
  WHERE stock_item_id = p_stock_item_id AND location_id = p_location_id;

  INSERT INTO stock_movements (
    business_id, stock_item_id, location_id, movement_type, quantity,
    previous_quantity, new_quantity, user_id, reason, reference_type, reference_id
  ) VALUES (
    p_business_id, p_stock_item_id, p_location_id, p_movement_type, p_delta,
    v_previous, v_new, p_user_id, p_reason, p_reference_type, p_reference_id
  );

  RETURN v_new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- This function moves stock without checking business ownership itself —
-- callers (the Node API routes) verify permission first, then call it with
-- the service-role client. It must never be callable directly by a
-- business's own session (anon/authenticated JWT), only by the server.
REVOKE ALL ON FUNCTION apply_stock_movement FROM PUBLIC;
REVOKE ALL ON FUNCTION apply_stock_movement FROM authenticated;
REVOKE ALL ON FUNCTION apply_stock_movement FROM anon;

ALTER TABLE stock_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stock_locations_business" ON stock_locations;
CREATE POLICY "stock_locations_business" ON stock_locations
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "stock_items_business" ON stock_items;
CREATE POLICY "stock_items_business" ON stock_items
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "stock_levels_business" ON stock_levels;
CREATE POLICY "stock_levels_business" ON stock_levels
  FOR SELECT USING (
    stock_item_id IN (SELECT id FROM stock_items WHERE business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()))
    OR is_super_admin()
  );
-- No owner/staff INSERT/UPDATE policy — stock_levels is only ever written
-- by apply_stock_movement() (SECURITY DEFINER, service-role only).

DROP POLICY IF EXISTS "stock_movements_business" ON stock_movements;
CREATE POLICY "stock_movements_business" ON stock_movements
  FOR SELECT USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());
-- No general INSERT policy — movements are only ever created inside
-- apply_stock_movement(), which is service-role only.


-- ============================================================================
-- 4. STOCKTAKE (C5)
-- ============================================================================
CREATE TABLE IF NOT EXISTS stocktakes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id  UUID NOT NULL REFERENCES stock_locations(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  started_by   UUID REFERENCES users(id),
  started_at   TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ,
  notes        TEXT
);
CREATE INDEX IF NOT EXISTS idx_stocktakes_business ON stocktakes(business_id);

CREATE TABLE IF NOT EXISTS stocktake_items (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stocktake_id       UUID NOT NULL REFERENCES stocktakes(id) ON DELETE CASCADE,
  stock_item_id      UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  expected_quantity  NUMERIC(12,2) NOT NULL,
  counted_quantity   NUMERIC(12,2),
  created_at         TIMESTAMPTZ DEFAULT now(),
  UNIQUE (stocktake_id, stock_item_id)
);

ALTER TABLE stocktakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE stocktake_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "stocktakes_business" ON stocktakes;
CREATE POLICY "stocktakes_business" ON stocktakes
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "stocktake_items_business" ON stocktake_items;
CREATE POLICY "stocktake_items_business" ON stocktake_items
  FOR ALL USING (
    stocktake_id IN (SELECT id FROM stocktakes WHERE business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()))
    OR is_super_admin()
  );


-- ============================================================================
-- 5. MENU ↔ STOCK RECIPE LINK (C7) + AUTOMATIC DEDUCTION SUPPORT (C8)
-- ============================================================================
CREATE TABLE IF NOT EXISTS menu_stock_components (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id      UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  stock_item_id     UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  quantity_per_item NUMERIC(12,3) NOT NULL,
  unit              TEXT,
  created_at        TIMESTAMPTZ DEFAULT now(),
  UNIQUE (menu_item_id, stock_item_id)
);
CREATE INDEX IF NOT EXISTS idx_menu_stock_components_menu_item ON menu_stock_components(menu_item_id);

ALTER TABLE menu_stock_components ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "menu_stock_components_business" ON menu_stock_components;
CREATE POLICY "menu_stock_components_business" ON menu_stock_components
  FOR ALL USING (
    menu_item_id IN (SELECT id FROM menu_items WHERE van_id IN (SELECT my_van_ids()))
    OR is_super_admin()
  );

-- Idempotency guards for automatic deduction (C8): set once when an order's
-- stock is deducted, cleared logic lives in application code (lib/stockDeduction.ts)
-- — this column is the compare-and-set guard against duplicate deduction from
-- retries/duplicate webhook delivery/offline POS re-sync/double status
-- transitions. stock_restored_at is the equivalent guard for cancellations.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_deducted_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_restored_at TIMESTAMPTZ;


-- ============================================================================
-- 6. WASTAGE (C10)
-- ============================================================================
CREATE TABLE IF NOT EXISTS wastage_records (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  stock_item_id UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  location_id  UUID NOT NULL REFERENCES stock_locations(id) ON DELETE CASCADE,
  quantity     NUMERIC(12,2) NOT NULL,
  cost         NUMERIC(10,2),
  reason       TEXT NOT NULL,
  notes        TEXT,
  recorded_by  UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wastage_business_created ON wastage_records(business_id, created_at);

ALTER TABLE wastage_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "wastage_records_business" ON wastage_records;
CREATE POLICY "wastage_records_business" ON wastage_records
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ============================================================================
-- 7. SUPPLIER PRODUCTS + PURCHASE ORDERS (C12–C14)
-- ============================================================================
CREATE TABLE IF NOT EXISTS supplier_products (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id           UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  supplier_id           UUID NOT NULL REFERENCES supplier_records(id) ON DELETE CASCADE,
  stock_item_id         UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  supplier_product_code TEXT,
  pack_size             TEXT,
  latest_cost           NUMERIC(10,2),
  preferred             BOOLEAN NOT NULL DEFAULT false,
  last_purchased_at     TIMESTAMPTZ,
  created_at            TIMESTAMPTZ DEFAULT now(),
  updated_at            TIMESTAMPTZ DEFAULT now(),
  UNIQUE (supplier_id, stock_item_id)
);
CREATE INDEX IF NOT EXISTS idx_supplier_products_business ON supplier_products(business_id);
CREATE INDEX IF NOT EXISTS idx_supplier_products_stock_item ON supplier_products(stock_item_id);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  supplier_id   UUID NOT NULL REFERENCES supplier_records(id),
  status        TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ORDERED','PARTIALLY_RECEIVED','RECEIVED','CANCELLED')),
  ordered_by    UUID REFERENCES users(id),
  expected_date DATE,
  notes         TEXT,
  created_at    TIMESTAMPTZ DEFAULT now(),
  updated_at    TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_business_status ON purchase_orders(business_id, status);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id  UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  stock_item_id      UUID NOT NULL REFERENCES stock_items(id),
  quantity_ordered   NUMERIC(12,2) NOT NULL,
  quantity_received  NUMERIC(12,2) NOT NULL DEFAULT 0,
  unit_cost          NUMERIC(10,2),
  created_at         TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_po_items_po ON purchase_order_items(purchase_order_id);

ALTER TABLE supplier_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "supplier_products_business" ON supplier_products;
CREATE POLICY "supplier_products_business" ON supplier_products
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "purchase_orders_business" ON purchase_orders;
CREATE POLICY "purchase_orders_business" ON purchase_orders
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "purchase_order_items_business" ON purchase_order_items;
CREATE POLICY "purchase_order_items_business" ON purchase_order_items
  FOR ALL USING (
    purchase_order_id IN (SELECT id FROM purchase_orders WHERE business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()))
    OR is_super_admin()
  );


-- ============================================================================
-- 8. SHIFTS + TIME ENTRIES (C19–C21)
-- ============================================================================
CREATE TABLE IF NOT EXISTS shifts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  staff_id    UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  van_id      UUID REFERENCES vans(id),
  shift_date  DATE NOT NULL,
  start_time  TIME NOT NULL,
  end_time    TIME NOT NULL,
  notes       TEXT,
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shifts_business_date ON shifts(business_id, shift_date);
CREATE INDEX IF NOT EXISTS idx_shifts_staff ON shifts(staff_id);

CREATE TABLE IF NOT EXISTS time_entries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  staff_id            UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  van_id              UUID REFERENCES vans(id),
  clock_in_at         TIMESTAMPTZ NOT NULL,
  clock_out_at        TIMESTAMPTZ,
  is_manual_adjustment BOOLEAN NOT NULL DEFAULT false,
  adjustment_reason   TEXT,
  adjusted_by         UUID REFERENCES users(id),
  created_at          TIMESTAMPTZ DEFAULT now(),
  updated_at          TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_time_entries_business ON time_entries(business_id, clock_in_at);
CREATE INDEX IF NOT EXISTS idx_time_entries_staff ON time_entries(staff_id, clock_in_at);

ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE time_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shifts_business" ON shifts;
CREATE POLICY "shifts_business" ON shifts
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "time_entries_business" ON time_entries;
CREATE POLICY "time_entries_business" ON time_entries
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ============================================================================
-- 9. VEHICLES (C22, C24, C26) — extends `vans`, does not duplicate it
-- ============================================================================
CREATE TABLE IF NOT EXISTS vehicle_details (
  van_id              UUID PRIMARY KEY REFERENCES vans(id) ON DELETE CASCADE,
  business_id         UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  make                TEXT,
  model               TEXT,
  year                INTEGER,
  fuel_type           TEXT,
  vin                 TEXT,
  mot_expiry          DATE,
  insurance_expiry    DATE,
  tax_expiry          DATE, -- UK road tax
  service_due_date    DATE,
  service_due_mileage INTEGER,
  mileage             INTEGER,
  notes               TEXT,
  created_at          TIMESTAMPTZ DEFAULT now(),
  updated_at          TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_details_business ON vehicle_details(business_id);

-- Metadata only for now (type + expiry date + optional external link),
-- matching hygiene_documents' existing file_url-as-text convention — there
-- is no established Supabase Storage bucket/upload architecture anywhere
-- in FoodTaxi yet to safely extend (confirmed: zero `.storage.from(` calls
-- in apps/web). Building a new private-bucket upload flow from scratch is
-- exactly the kind of unreviewed security surface Phase C should not
-- introduce casually — see docs/FOODTAXI-TECHNICAL-BASELINE.md "Known
-- issues" for the reminder-engine functionality this still fully supports
-- (expiry dates don't need a file), and what real upload needs later.
CREATE TABLE IF NOT EXISTS vehicle_documents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id         UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
  document_type  TEXT NOT NULL,
  file_url       TEXT,
  expiry_date    DATE,
  notes          TEXT,
  uploaded_by    UUID REFERENCES users(id),
  created_at     TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_documents_van ON vehicle_documents(van_id);

CREATE TABLE IF NOT EXISTS vehicle_maintenance (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id              UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
  maintenance_date    DATE NOT NULL,
  mileage             INTEGER,
  maintenance_type    TEXT NOT NULL DEFAULT 'OTHER',
  description         TEXT,
  supplier_id         UUID REFERENCES supplier_records(id) ON DELETE SET NULL,
  cost                NUMERIC(10,2),
  next_service_date   DATE,
  next_service_mileage INTEGER,
  document_id         UUID REFERENCES vehicle_documents(id) ON DELETE SET NULL,
  created_by          UUID REFERENCES users(id),
  created_at          TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_maintenance_van ON vehicle_maintenance(van_id, maintenance_date);

ALTER TABLE vehicle_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicle_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicle_maintenance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "vehicle_details_business" ON vehicle_details;
CREATE POLICY "vehicle_details_business" ON vehicle_details
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "vehicle_documents_business" ON vehicle_documents;
CREATE POLICY "vehicle_documents_business" ON vehicle_documents
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "vehicle_maintenance_business" ON vehicle_maintenance;
CREATE POLICY "vehicle_maintenance_business" ON vehicle_maintenance
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ============================================================================
-- 10. EQUIPMENT (C25)
-- ============================================================================
CREATE TABLE IF NOT EXISTS equipment (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id           UUID REFERENCES vans(id) ON DELETE SET NULL,
  location_id      UUID REFERENCES stock_locations(id) ON DELETE SET NULL,
  name             TEXT NOT NULL,
  type             TEXT,
  serial_number    TEXT,
  installed_date   DATE,
  service_date     DATE,
  next_service_date DATE,
  warranty_expiry  DATE,
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','needs_service','out_of_service','retired')),
  created_at       TIMESTAMPTZ DEFAULT now(),
  updated_at       TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_equipment_business ON equipment(business_id);

CREATE TABLE IF NOT EXISTS equipment_maintenance (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  equipment_id      UUID NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  maintenance_date  DATE NOT NULL,
  description       TEXT,
  cost              NUMERIC(10,2),
  supplier_id       UUID REFERENCES supplier_records(id) ON DELETE SET NULL,
  created_by        UUID REFERENCES users(id),
  created_at        TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_equipment_maintenance_equipment ON equipment_maintenance(equipment_id);

ALTER TABLE equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE equipment_maintenance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "equipment_business" ON equipment;
CREATE POLICY "equipment_business" ON equipment
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "equipment_maintenance_business" ON equipment_maintenance;
CREATE POLICY "equipment_maintenance_business" ON equipment_maintenance
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ============================================================================
-- 11. Indexes for existing tables Phase C queries heavily (C39)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_staff_business ON staff(business_id);
CREATE INDEX IF NOT EXISTS idx_staff_user ON staff(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);


-- ======================================================================
-- 20240051_phase_d_automation.sql
-- ======================================================================
-- ============================================================================
-- PHASE D — Automation engine, notification centre, scheduled reports
-- ============================================================================
-- Additive and idempotent throughout. Reuses the existing `notifications`
-- table as-is (user_id-scoped, RLS already correct since 20240001/20240002)
-- rather than creating a parallel in-app notification system — category/
-- priority/action_url/business_id all fit in its existing `data` jsonb
-- column, so no columns are added to it.
-- ============================================================================

-- Business timezone (D28) — every existing business defaults to the UK,
-- which is what they all are today; a future non-UK business can set its
-- own. Used to compute "business-local now" for daily/weekly scheduling
-- and for bucketing "today"/"this week" in the new reports.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Europe/London';

-- ----------------------------------------------------------------------------
-- automation_settings — one row per (business, automation_type). Doubles as
-- both "is this automation on" (D2/D26) and its configuration/channels
-- (D7/D27) rather than two overlapping tables. Enabled defaults to false at
-- the database level; the app seeds sensible per-type defaults on first
-- read (see lib/automations/settings.ts) rather than encoding business
-- logic in a column default.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS automation_settings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  automation_type TEXT NOT NULL,
  enabled        BOOLEAN NOT NULL DEFAULT false,
  channels       JSONB NOT NULL DEFAULT '{"in_app":true,"email":false,"sms":false,"whatsapp":false}'::jsonb,
  config         JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ DEFAULT now(),
  updated_at     TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, automation_type)
);
CREATE INDEX IF NOT EXISTS idx_automation_settings_business ON automation_settings(business_id);

-- ----------------------------------------------------------------------------
-- automation_runs — the execution log (D3) AND the idempotency mechanism
-- (D4). trigger_key is a deterministic, human-readable dedup key (e.g.
-- 'low_stock:{stock_item_id}:2026-09-20' or
-- 'vehicle_reminder:{van_id}:mot_expiry:14:2026-09-20'). The UNIQUE
-- constraint on (business_id, trigger_key) is what makes execution
-- exactly-once: an automation always attempts to INSERT its run row first
-- (ON CONFLICT DO NOTHING) and only proceeds with the action if that insert
-- actually happened — a retried cron tick, a duplicate webhook, or two
-- overlapping scheduler runs all hit the constraint and skip, not the
-- action logic itself (which is the safe way to do it — see
-- lib/automations/engine.ts).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS automation_runs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  automation_type TEXT NOT NULL,
  trigger_key     TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','RUNNING','COMPLETED','FAILED','SKIPPED')),
  action_taken    TEXT,
  result          JSONB,
  failure_reason  TEXT,
  executed_at     TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, trigger_key)
);
CREATE INDEX IF NOT EXISTS idx_automation_runs_business_type ON automation_runs(business_id, automation_type, executed_at);
CREATE INDEX IF NOT EXISTS idx_automation_runs_status ON automation_runs(status) WHERE status = 'FAILED';

ALTER TABLE automation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "automation_settings_business" ON automation_settings;
CREATE POLICY "automation_settings_business" ON automation_settings
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "automation_runs_business" ON automation_runs;
CREATE POLICY "automation_runs_business" ON automation_runs
  FOR SELECT USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());
-- No write policy — automation_runs is only ever written by the cron/
-- automation routes using the service-role client (same pattern as
-- stock_movements in Phase C).

-- Indexes Phase D's scheduled evaluators query by (D40) — avoid scanning
-- full history every run.
CREATE INDEX IF NOT EXISTS idx_shifts_business_van_date ON shifts(business_id, van_id, shift_date);
CREATE INDEX IF NOT EXISTS idx_time_entries_open ON time_entries(staff_id) WHERE clock_out_at IS NULL;


-- ======================================================================
-- 20240052_phase_e_ai_assistant.sql
-- ======================================================================
-- ============================================================================
-- PHASE E — FoodTaxi AI business assistant
-- ============================================================================
-- Three new tables, all personal-to-the-user (chat history + pending
-- confirmations), scoped by both business_id and user_id. No raw database
-- access is ever granted to the AI itself — see app/api/ai/chat/route.ts
-- and lib/ai/tools/*.ts, which are the only things that ever query
-- business data on the AI's behalf, using the service-role client after
-- the caller's own business/permission context has already been resolved
-- server-side (lib/staffContext.ts) exactly like every other Phase
-- B/C/D route.
-- ============================================================================

CREATE TABLE IF NOT EXISTS ai_conversations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT,
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_user ON ai_conversations(user_id, updated_at);

-- tool_calls records: [{ tool, args, result_summary }] — the tool NAME and
-- the VALIDATED arguments actually executed, plus a short human-readable
-- summary of what came back (e.g. "Revenue: £142.50, 12 orders"). This is
-- audit/transparency data (E30/E39), not the model's internal reasoning —
-- FoodTaxi never stores hidden chain-of-thought (E39), and never stores
-- full raw tool payloads here either (E26 — those were already minimal,
-- aggregated query results, not raw table dumps, before they even reached
-- Claude).
CREATE TABLE IF NOT EXISTS ai_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content         TEXT NOT NULL,
  tool_calls      JSONB,
  created_at      TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation ON ai_messages(conversation_id, created_at);

-- Server-controlled pending write actions (E22–E24). Claude can only ever
-- PROPOSE a row here (via a tool call) — it never has the ability to move
-- a row to CONFIRMED or EXECUTED itself. Only an authenticated user's own
-- explicit POST to /api/ai/actions/[id]/confirm can do that, and that
-- route re-validates user/business/permission/expiry before executing
-- exactly once (status transition PENDING -> CONFIRMED -> EXECUTED is
-- itself the replay guard: confirming twice, or confirming an expired or
-- already-executed action, is rejected by the WHERE clause, the same
-- compare-and-set pattern Phase D's claimRun() uses).
CREATE TABLE IF NOT EXISTS ai_pending_actions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES ai_conversations(id) ON DELETE SET NULL,
  action_type     TEXT NOT NULL,
  params          JSONB NOT NULL,
  status          TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'EXECUTED', 'EXPIRED', 'CANCELLED', 'FAILED')),
  expires_at      TIMESTAMPTZ NOT NULL,
  result          JSONB,
  created_at      TIMESTAMPTZ DEFAULT now(),
  confirmed_at    TIMESTAMPTZ,
  executed_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ai_pending_actions_user ON ai_pending_actions(user_id, status);

ALTER TABLE ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_pending_actions ENABLE ROW LEVEL SECURITY;

-- Personal to the user (same pattern as the pre-existing `notifications`
-- table) — a conversation belongs to the one person who had it, not to
-- "the business" broadly; a colleague does not see another colleague's
-- chat history.
DROP POLICY IF EXISTS "ai_conversations_own" ON ai_conversations;
CREATE POLICY "ai_conversations_own" ON ai_conversations
  FOR ALL USING (user_id = auth_user_id() OR is_super_admin());

DROP POLICY IF EXISTS "ai_messages_own" ON ai_messages;
CREATE POLICY "ai_messages_own" ON ai_messages
  FOR ALL USING (
    conversation_id IN (SELECT id FROM ai_conversations WHERE user_id = auth_user_id())
    OR is_super_admin()
  );

DROP POLICY IF EXISTS "ai_pending_actions_own" ON ai_pending_actions;
CREATE POLICY "ai_pending_actions_own" ON ai_pending_actions
  FOR ALL USING (user_id = auth_user_id() OR is_super_admin());


-- ======================================================================
-- 20240053_phase_f_business_memory.sql
-- ======================================================================
-- ============================================================================
-- PHASE F — Business Memory (structured notes + semantic search)
-- ============================================================================
-- This was flagged throughout Phases D/E as explicitly out of scope until
-- now ("Do NOT yet build: vector database, embeddings, semantic document
-- search... that is Phase F"). Scope, deliberately: free-text notes a
-- business writes about itself (route conditions, supplier issues,
-- operational observations), searchable by meaning, not full document/
-- receipt OCR or an accounting system (still out of scope — see baseline
-- doc). Every row is tenant-isolated the same way every other Phase C-F
-- table is: business_id + RLS via my_business_ids()/my_staff_business_ids().
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- Embedding dimension is fixed to whatever model generates it
-- (lib/memory/embeddings.ts uses Voyage AI's voyage-3-lite, 512
-- dimensions) — recorded per-row in embedding_model so a future model
-- change is detectable rather than silently mixing incompatible vectors.
CREATE TABLE IF NOT EXISTS business_memory (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_by      UUID REFERENCES users(id),
  category        TEXT NOT NULL DEFAULT 'general', -- 'general' | 'route_note' | 'supplier_note' | 'event_note' | ...  free-form, not a hard enum
  title           TEXT,
  content         TEXT NOT NULL,
  related_entity_type TEXT, -- e.g. 'van', 'van_schedule', 'stop_visit' — optional link, see Phase G route notes
  related_entity_id   UUID,
  embedding       VECTOR(512),
  embedding_model TEXT,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_business_memory_business ON business_memory(business_id, created_at);
CREATE INDEX IF NOT EXISTS idx_business_memory_entity ON business_memory(related_entity_type, related_entity_id);
-- No ANN (ivfflat/hnsw) index yet — each business's own memory is a small
-- set (queries are always scoped to one business_id first), so an exact
-- cosine scan within that filtered set is fast enough at this scale.
-- Documented as a candidate addition if a business's note volume grows
-- large (G58/G59 — do not prematurely optimise).

ALTER TABLE business_memory ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "business_memory_business" ON business_memory;
CREATE POLICY "business_memory_business" ON business_memory
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- Semantic search. Deliberately NOT SECURITY DEFINER — it runs with the
-- caller's own privileges, so business_memory's RLS policy above still
-- applies even if this were ever called directly rather than through
-- app/api/memory's own server-side business_id resolution. p_business_id
-- is a belt-and-suspenders explicit filter, not the only protection.
CREATE OR REPLACE FUNCTION match_business_memory(p_business_id UUID, p_query_embedding VECTOR(512), p_limit INT DEFAULT 5)
RETURNS TABLE(id UUID, title TEXT, content TEXT, category TEXT, created_at TIMESTAMPTZ, similarity FLOAT) AS $$
  SELECT id, title, content, category, created_at, 1 - (embedding <=> p_query_embedding) AS similarity
  FROM business_memory
  WHERE business_id = p_business_id AND embedding IS NOT NULL
  ORDER BY embedding <=> p_query_embedding
  LIMIT p_limit
$$ LANGUAGE sql STABLE;


-- ======================================================================
-- 20240054_phase_g_route_intelligence.sql
-- ======================================================================
-- ============================================================================
-- PHASE G — Route Intelligence, Stop Performance & Demand Planning
-- ============================================================================
-- G1 DATA AUDIT (performed before writing any of this — see
-- docs/FOODTAXI-TECHNICAL-BASELINE.md Phase G section for the full
-- write-up). Summary of what was found:
--
--   - orders.stop_id references the LEGACY route_stops table (superseded
--     by van_schedule since Phase A). Nothing in the app has ever written
--     to it. Not reused, not migrated — see below.
--   - orders.pickup_location is free TEXT. The public van ordering page
--     (app/van/[slug]/page.tsx) already resolves a real van_schedule row
--     when a customer picks a stop (a `pickupStop` object carrying its
--     real `id`) but was only ever sending pickupStop.location_name to
--     the order API — the real id was computed and then discarded.
--   - The WhatsApp ordering AI (app/api/webhooks/whatsapp/route.ts)
--     matches a customer's stated pickup against van_schedule.location_name
--     text and stores that text — also never resolving/storing the real
--     van_schedule.id.
--   - POS orders have no stop concept captured at all today.
--   - CONCLUSION: historical orders cannot be reliably attributed to a
--     specific stop. Per G57, this is not fixed retroactively — no
--     historical stop_id is guessed or fabricated. Stop-level analytics
--     is honestly scoped to "available from the date this migration's
--     application-code changes are deployed", not backfilled.
--   - Two Phase D automations and one Phase E AI tool were ALSO found, in
--     this same audit, to be querying van_schedule.day_of_week (0=Monday)
--     with a raw JavaScript getDay()/getUTCDay() value (0=Sunday) — a
--     genuine off-by-one bug, fixed in application code
--     (lib/schedule/dayOfWeek.ts) as part of this phase, not a schema
--     change.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- G2/G3/G4 — future order attribution. van_schedule.id is used AS-IS as
-- the canonical "stop template" identity — no competing stops table is
-- created. Both columns are nullable: an event order, a non-route
-- collection, or any special order legitimately has neither.
-- ----------------------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_stop_id UUID REFERENCES van_schedule(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_date DATE;
CREATE INDEX IF NOT EXISTS idx_orders_pickup_stop ON orders(pickup_stop_id);
CREATE INDEX IF NOT EXISTS idx_orders_service_date ON orders(van_id, service_date);

-- One-time, safe, non-destructive backfill for service_date ONLY (never
-- pickup_stop_id — that would mean guessing, forbidden by G57).
-- service_date = the calendar date of created_at is a reasonable, factual
-- default for every existing order (nothing is invented — it's the same
-- date the order genuinely happened on), and only fills rows that don't
-- have it set yet, so it's safe to run this migration more than once.
UPDATE orders SET service_date = created_at::date WHERE service_date IS NULL;


-- ----------------------------------------------------------------------------
-- G8/G9/G10 — route sessions: "the Friday route template" (van_schedule)
-- vs "what actually happened on this specific Friday" (route_sessions +
-- route_session_stops). One session per van per calendar day.
-- ----------------------------------------------------------------------------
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

-- One row per actual stop visit within a session. van_schedule_id is
-- nullable so an ad-hoc/unscheduled stop can still be recorded (G3's
-- "do not require a stop where it doesn't make sense" extended to
-- sessions too). scheduled_arrival/scheduled_departure/location_name are
-- copied from van_schedule AT SESSION START — deliberately denormalized
-- so a later edit to the schedule template never rewrites what a
-- historical session actually recorded (same principle as order_items
-- already denormalising menu item name/price in Phase A/B).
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

ALTER TABLE route_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE route_session_stops ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "route_sessions_business" ON route_sessions;
CREATE POLICY "route_sessions_business" ON route_sessions
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "route_session_stops_business" ON route_session_stops;
CREATE POLICY "route_session_stops_business" ON route_session_stops
  FOR ALL USING (
    route_session_id IN (SELECT id FROM route_sessions WHERE business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()))
    OR is_super_admin()
  );


-- ----------------------------------------------------------------------------
-- G21–G24, G44, G45 — demand planning. One row per (van, stop template,
-- stock item, target date). Deliberately a single table: "the loading
-- plan for Van 45 on Friday" is just every demand_estimates row for that
-- (van_id, target_date) — no separate "plan" table. Feedback columns
-- (G45) are appended, never overwrite the original suggestion (G44 — "do
-- not rewrite old predictions after seeing actual results").
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS demand_estimates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id            UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
  van_schedule_id   UUID REFERENCES van_schedule(id) ON DELETE SET NULL,
  target_date       DATE NOT NULL,
  stock_item_id     UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  method            TEXT NOT NULL DEFAULT 'comparable_days_average',
  sample_size       INTEGER NOT NULL DEFAULT 0,
  sample_values     JSONB, -- the actual historical quantities used — full transparency (G41)
  baseline_quantity NUMERIC(12,2),
  buffer_pct        NUMERIC(5,2) NOT NULL DEFAULT 0,
  suggested_quantity NUMERIC(12,2),
  -- Feedback (G45) — appended after the fact, never replacing the above.
  feedback_status   TEXT CHECK (feedback_status IN ('used', 'adjusted', 'ignored')),
  feedback_quantity NUMERIC(12,2),
  feedback_at       TIMESTAMPTZ,
  feedback_by       UUID REFERENCES users(id),
  created_at        TIMESTAMPTZ DEFAULT now(),
  UNIQUE (van_id, target_date, stock_item_id)
);
CREATE INDEX IF NOT EXISTS idx_demand_estimates_business_date ON demand_estimates(business_id, target_date);

ALTER TABLE demand_estimates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "demand_estimates_business" ON demand_estimates;
CREATE POLICY "demand_estimates_business" ON demand_estimates
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ----------------------------------------------------------------------------
-- Indexes justified by the actual Phase G analytics queries (G60) —
-- revenue/order aggregation by van+date+status is already covered by
-- Phase B/C indexes; this adds what's specifically new here.
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_route_session_stops_van_schedule ON route_session_stops(van_schedule_id);


-- ======================================================================
-- 20240055_phase_h_finance.sql
-- ======================================================================
-- ============================================================================
-- PHASE H — Finance, Expenses, Reconciliation & Accounting Hub
-- ============================================================================
-- H1 FINANCIAL DATA AUDIT (performed before writing any of this — see
-- docs/FOODTAXI-TECHNICAL-BASELINE.md Phase H section for the full
-- write-up). Summary of what already exists and is treated as
-- authoritative — NOT duplicated by anything below:
--
--   - orders.total / orders.subtotal / orders.vat_amount / orders.status /
--     orders.payment_method / orders.source / orders.service_date — the
--     one source of sales revenue (Phase B's rule: sum(total) excluding
--     status='cancelled'). Phase H's finance module reads this directly;
--     it never re-derives or re-stores a sales total anywhere.
--   - payments (Stripe online payments) and stripe_webhook_events —
--     already the record of online card capture. Not touched.
--   - subscriptions / subscription_plans — the £19.99/month FoodTaxi
--     platform subscription. Structurally already has no revenue
--     amount duplicated into it from food sales, and Phase H's finance
--     queries never read from it as a source of business revenue.
--   - event_applications.foodtaxi_fee (£29.99) — the FoodTaxi event
--     booking fee, paid to the platform, not the business's food
--     revenue. Phase H never includes it in a business's sales figures.
--   - purchase_orders / purchase_order_items — Phase C's stock ordering
--     and goods-received workflow (quantity_ordered/quantity_received/
--     unit_cost). Reused AS-IS for PO↔invoice matching (H14/H15) rather
--     than duplicated. It has no invoice number, VAT split, or payment
--     tracking of its own — that gap is exactly what supplier_invoices
--     below fills, linked to a PO, not replacing it.
--   - stock_items.cost_price — the business's latest known unit cost.
--     No per-movement historical cost exists anywhere (stock_movements
--     has no unit_cost column). COGS in Phase H therefore uses "latest
--     confirmed cost" (H24's explicitly-permitted simpler option, not
--     weighted average, since no cost history exists to average over) —
--     documented as a known limitation: editing a stock item's cost
--     price going forward changes the cost basis used for past-period
--     COGS the NEXT time a report is generated, since no historical
--     snapshot is taken per sale. A true point-in-time snapshot would
--     require adding a cost column to stock_movements — judged out of
--     scope for this phase (see docs "Not built").
--   - wastage_records.cost, vehicle_maintenance.cost,
--     equipment_maintenance.cost — already-authoritative cost records.
--     Phase H's Vehicle/Equipment Costs views read these tables
--     directly; they are NOT re-entered as `expenses` rows (that would
--     be exactly the "second financial truth" H1 warns against). An
--     `expenses` row with category 'vehicle'/'repairs'/'equipment' is
--     for costs NOT already captured by those tables (e.g. a parking
--     fine), not a duplicate of them.
--   - No file/document storage infrastructure exists anywhere in the
--     app (vehicle_documents/hygiene_documents are metadata-only,
--     optional external file_url text fields, same convention followed
--     here for finance_documents — see docs "Not built" for why no new
--     upload/storage system was introduced in this phase).
--   - CONCLUSION: no ledger abstraction table is created (H7 — "only if
--     necessary"). Each money-moving fact (a sale, a refund, an
--     expense, a supplier invoice, a cash count) keeps its own single
--     source-of-truth table; Phase H's reporting composes these at
--     query time in lib/finance/*, the same way Phase G's route
--     analytics compose orders + route_session_stops without a
--     separate materialised table.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- Currency (H80) — GBP primary, column added so the architecture is not
-- hard-coded to £ at the schema level even though every current UI
-- surface still displays £ directly.
-- ----------------------------------------------------------------------------
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'GBP';

-- ----------------------------------------------------------------------------
-- H58/H59 — ACCOUNTANT role. Additive enum value, same safe pattern
-- already used for 'business_admin' in Phase C. Finance-scoped
-- permissions only (lib/permissions.ts) — no automatic operational-admin
-- rights.
-- ----------------------------------------------------------------------------
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'accountant';


-- ----------------------------------------------------------------------------
-- H8–H11 — expenses. Only ever CONFIRMED or VOID — an in-review draft
-- from document extraction lives in finance_documents.extracted_data
-- until a person confirms it, at which point (and only then) an expenses
-- row is created (H11's "extract → review → confirm → expense").
-- Categories are plain labels only (H9) — they never imply a VAT
-- treatment; net/vat/gross are entered/reviewed explicitly per expense.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  expense_date   DATE NOT NULL,
  supplier_id    UUID REFERENCES supplier_records(id) ON DELETE SET NULL,
  van_id         UUID REFERENCES vans(id) ON DELETE SET NULL, -- optional allocation; NULL = business-wide (H72)
  description    TEXT NOT NULL,
  category       TEXT NOT NULL CHECK (category IN (
                   'food_stock','drinks','packaging','fuel','vehicle','repairs','equipment',
                   'insurance','rent_storage','phone_internet','marketing','staff','cleaning',
                   'professional_fees','other'
                 )),
  net_amount     NUMERIC(12,2) NOT NULL,
  vat_amount     NUMERIC(12,2) NOT NULL DEFAULT 0,
  gross_amount   NUMERIC(12,2) NOT NULL,
  currency       TEXT NOT NULL DEFAULT 'GBP',
  payment_method TEXT NOT NULL DEFAULT 'other' CHECK (payment_method IN ('cash','card','bank_transfer','other')),
  reference      TEXT,
  document_id    UUID, -- FK added below once finance_documents exists
  source         TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','document_extraction','other')),
  status         TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED','VOID')),
  voided_at      TIMESTAMPTZ,
  voided_by      UUID REFERENCES users(id),
  created_by     UUID REFERENCES users(id),
  created_at     TIMESTAMPTZ DEFAULT now(),
  updated_at     TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_expenses_business_date ON expenses(business_id, expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_van ON expenses(van_id);

-- ----------------------------------------------------------------------------
-- H11 — extraction staging. A receipt/invoice image is sent to Claude
-- vision (the same pattern as app/api/menu/scan) and the STRUCTURED
-- RESULT is stored here as `extracted_data`; the source image itself is
-- never persisted (see the "no file storage" note above). Unconfirmed
-- extraction is never authoritative (H66) — only once a person reviews
-- and confirms does a real `expenses`/`supplier_invoices` row exist.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS finance_documents (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id               UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  uploaded_by               UUID REFERENCES users(id),
  source_kind               TEXT NOT NULL DEFAULT 'receipt' CHECK (source_kind IN ('receipt','invoice','other')),
  file_url                  TEXT, -- optional external link only (same convention as vehicle_documents) — no file is stored by FoodTaxi itself
  extracted_data            JSONB,
  extraction_status         TEXT NOT NULL DEFAULT 'PENDING' CHECK (extraction_status IN ('PENDING','EXTRACTED','CONFIRMED','FAILED')),
  linked_expense_id         UUID REFERENCES expenses(id) ON DELETE SET NULL,
  linked_supplier_invoice_id UUID, -- FK added below once supplier_invoices exists
  created_at                TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_finance_documents_business ON finance_documents(business_id, created_at);

ALTER TABLE expenses DROP CONSTRAINT IF EXISTS fk_expenses_document;
ALTER TABLE expenses ADD CONSTRAINT fk_expenses_document FOREIGN KEY (document_id) REFERENCES finance_documents(id) ON DELETE SET NULL;


-- ----------------------------------------------------------------------------
-- H12–H15 — supplier invoices. Header-level only (net/VAT/gross totals,
-- not per-line items) — matched against a linked purchase_order's own
-- (already line-level) quantity_ordered/quantity_received/unit_cost for
-- H14's PO-vs-goods-received-vs-invoice review. amount_paid/outstanding
-- are computed at query time from supplier_invoice_payments, never
-- stored, so there is exactly one place a payment total can drift from.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS supplier_invoices (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  supplier_id       UUID NOT NULL REFERENCES supplier_records(id),
  purchase_order_id UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
  document_id       UUID REFERENCES finance_documents(id) ON DELETE SET NULL,
  invoice_number    TEXT,
  invoice_date      DATE NOT NULL,
  due_date          DATE,
  net_amount        NUMERIC(12,2) NOT NULL,
  vat_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,
  gross_amount      NUMERIC(12,2) NOT NULL,
  currency          TEXT NOT NULL DEFAULT 'GBP',
  status            TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','REVIEW','UNPAID','PARTIALLY_PAID','PAID','VOID')),
  notes             TEXT,
  created_by        UUID REFERENCES users(id),
  created_at        TIMESTAMPTZ DEFAULT now(),
  updated_at        TIMESTAMPTZ DEFAULT now()
);
-- Duplicate-safe numbering (H15) — same (supplier, invoice_number) can't
-- be entered twice for a business. NULL invoice_number (not every
-- receipt has one) is never treated as a duplicate by this constraint.
CREATE UNIQUE INDEX IF NOT EXISTS idx_supplier_invoices_unique_number
  ON supplier_invoices(business_id, supplier_id, invoice_number) WHERE invoice_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_supplier_invoices_business_status ON supplier_invoices(business_id, status);

ALTER TABLE finance_documents DROP CONSTRAINT IF EXISTS fk_finance_documents_invoice;
ALTER TABLE finance_documents ADD CONSTRAINT fk_finance_documents_invoice FOREIGN KEY (linked_supplier_invoice_id) REFERENCES supplier_invoices(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS supplier_invoice_payments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_invoice_id UUID NOT NULL REFERENCES supplier_invoices(id) ON DELETE CASCADE,
  amount              NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  paid_at             DATE NOT NULL,
  payment_method      TEXT NOT NULL DEFAULT 'bank_transfer' CHECK (payment_method IN ('cash','card','bank_transfer','other')),
  reference           TEXT,
  recorded_by         UUID REFERENCES users(id),
  created_at          TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_supplier_invoice_payments_invoice ON supplier_invoice_payments(supplier_invoice_id);


-- ----------------------------------------------------------------------------
-- H22/H23 — refunds. A separate factual record, never a mutation of
-- orders.status (the order_status enum/UI is untouched) — revenue
-- queries subtract matching refunds explicitly instead. status stays a
-- single 'RECORDED' value for now (H23 — no real provider refund is
-- ever issued without an approved integration, which does not exist).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS refunds (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id     UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason       TEXT NOT NULL,
  method       TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','card','other')),
  status       TEXT NOT NULL DEFAULT 'RECORDED' CHECK (status IN ('RECORDED')),
  refunded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by  UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_refunds_business_date ON refunds(business_id, refunded_at);
CREATE INDEX IF NOT EXISTS idx_refunds_order ON refunds(order_id);


-- ----------------------------------------------------------------------------
-- H16–H18 — cash reconciliation. Daily, per van (matching route_sessions'
-- own granularity — route_session_id is an optional link, not required).
-- cash_sales/cash_refunds/recorded_cash_expenses are SNAPSHOTS taken at
-- count time, not live-recomputed later, so a correction made afterwards
-- to an order/expense never silently rewrites a historical count's
-- numbers (H56 — corrections are their own auditable action instead).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cash_reconciliations (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id             UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id                  UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
  service_date            DATE NOT NULL,
  route_session_id        UUID REFERENCES route_sessions(id) ON DELETE SET NULL,
  opening_float           NUMERIC(12,2) NOT NULL DEFAULT 0,
  cash_sales_recorded     NUMERIC(12,2) NOT NULL,
  cash_refunds_recorded   NUMERIC(12,2) NOT NULL DEFAULT 0,
  recorded_cash_expenses  NUMERIC(12,2) NOT NULL DEFAULT 0,
  expected_cash           NUMERIC(12,2) NOT NULL,
  actual_cash             NUMERIC(12,2) NOT NULL,
  variance                NUMERIC(12,2) NOT NULL,
  denomination_breakdown  JSONB, -- optional { "50":0,"20":0,...,"0.01":0 } UK count, or omitted for a direct total
  variance_reason         TEXT,
  recorded_by             UUID REFERENCES users(id),
  created_at              TIMESTAMPTZ DEFAULT now(),
  UNIQUE (van_id, service_date)
);
CREATE INDEX IF NOT EXISTS idx_cash_reconciliations_business_date ON cash_reconciliations(business_id, service_date);


-- ----------------------------------------------------------------------------
-- H19–H21 — card reconciliation. Provider-neutral: `provider` is free
-- text (SumUp/Square/Zettle/Stripe/Other), external_terminal_total is a
-- manual entry — there is no live provider integration, so this is never
-- labelled a "settlement" or "bank receipt" anywhere in the app.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS card_reconciliations (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id                 UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id                      UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
  service_date                DATE NOT NULL,
  foodtaxi_card_recorded_total NUMERIC(12,2) NOT NULL,
  provider                    TEXT,
  external_terminal_total     NUMERIC(12,2),
  variance                    NUMERIC(12,2),
  notes                       TEXT,
  recorded_by                 UUID REFERENCES users(id),
  created_at                  TIMESTAMPTZ DEFAULT now(),
  UNIQUE (van_id, service_date)
);
CREATE INDEX IF NOT EXISTS idx_card_reconciliations_business_date ON card_reconciliations(business_id, service_date);


-- ----------------------------------------------------------------------------
-- H32–H37 — VAT. Registration is never assumed (is_registered defaults
-- false); default_rate is the one place a percentage is configured
-- (H32's "centralise... never scatter percentages") — nothing else in
-- Phase H hard-codes a VAT percentage.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vat_settings (
  business_id    UUID PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  is_registered  BOOLEAN NOT NULL DEFAULT false,
  vat_number     TEXT,
  effective_from DATE,
  default_rate   NUMERIC(5,2) NOT NULL DEFAULT 20.00,
  updated_by     UUID REFERENCES users(id),
  updated_at     TIMESTAMPTZ DEFAULT now()
);

-- H57 — optional period locking, reused for both a general finance
-- period and a VAT review period (same shape either way: a date range
-- that becomes immutable once locked). Unlocking is itself an
-- authorised, audited action (logAuditEvent, application layer) — never
-- a silent flip.
CREATE TABLE IF NOT EXISTS finance_periods (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end   DATE NOT NULL,
  locked       BOOLEAN NOT NULL DEFAULT false,
  locked_by    UUID REFERENCES users(id),
  locked_at    TIMESTAMPTZ,
  notes        TEXT,
  created_at   TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, period_start, period_end)
);


-- ----------------------------------------------------------------------------
-- H41–H45 — customer invoices (catering/events), kept entirely separate
-- from the FoodTaxi £29.99 platform event-booking fee. Business-scoped,
-- duplicate-safe numbering with an optional prefix.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_invoices (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  event_application_id UUID REFERENCES event_applications(id) ON DELETE SET NULL,
  invoice_prefix      TEXT,
  invoice_number      TEXT NOT NULL,
  customer_name       TEXT NOT NULL,
  customer_email      TEXT,
  invoice_date        DATE NOT NULL,
  due_date            DATE,
  net_amount          NUMERIC(12,2) NOT NULL DEFAULT 0,
  vat_amount          NUMERIC(12,2) NOT NULL DEFAULT 0,
  gross_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SENT','PAID','OVERDUE','VOID')),
  notes                TEXT,
  created_by           UUID REFERENCES users(id),
  created_at            TIMESTAMPTZ DEFAULT now(),
  updated_at            TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS customer_invoice_items (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_invoice_id UUID NOT NULL REFERENCES customer_invoices(id) ON DELETE CASCADE,
  description         TEXT NOT NULL,
  quantity            NUMERIC(12,2) NOT NULL DEFAULT 1,
  unit_price          NUMERIC(12,2) NOT NULL,
  vat_rate            NUMERIC(5,2),
  line_total          NUMERIC(12,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_invoice_items_invoice ON customer_invoice_items(customer_invoice_id);

CREATE TABLE IF NOT EXISTS customer_invoice_payments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_invoice_id UUID NOT NULL REFERENCES customer_invoices(id) ON DELETE CASCADE,
  amount              NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  paid_at             DATE NOT NULL,
  method              TEXT NOT NULL DEFAULT 'bank_transfer' CHECK (method IN ('cash','card','bank_transfer','other')),
  reference           TEXT,
  recorded_by         UUID REFERENCES users(id),
  created_at          TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_invoice_payments_invoice ON customer_invoice_payments(customer_invoice_id);


-- ----------------------------------------------------------------------------
-- H46–H53 — provider-neutral accounting mapping ARCHITECTURE only (no
-- real Xero/QuickBooks connection exists or is called anywhere). A
-- business can label an expense category with an external chart-of-
-- accounts code/name; the export route surfaces it as an extra column
-- when set, nothing more. Editing a mapping is explicitly not tax advice
-- (H53) — it's a label, exactly like expense categories themselves.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS finance_account_mappings (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category      TEXT NOT NULL,
  account_code  TEXT,
  account_name  TEXT,
  updated_by    UUID REFERENCES users(id),
  updated_at    TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, category)
);
ALTER TABLE finance_account_mappings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "finance_account_mappings_business" ON finance_account_mappings;
CREATE POLICY "finance_account_mappings_business" ON finance_account_mappings
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ----------------------------------------------------------------------------
-- H54 — finance review queue. A generic queue (item_type + a pointer to
-- the record) rather than one table per review reason.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS finance_review_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_type    TEXT NOT NULL CHECK (item_type IN (
                 'extraction_review','unknown_vat','duplicate_expense','invoice_po_mismatch',
                 'cash_variance','card_variance','missing_supplier','uncategorised_expense'
               )),
  related_table TEXT,
  related_id    UUID,
  status        TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED','DISMISSED')),
  detail        JSONB,
  created_at    TIMESTAMPTZ DEFAULT now(),
  resolved_by   UUID REFERENCES users(id),
  resolved_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_finance_review_items_business_status ON finance_review_items(business_id, status);


-- ----------------------------------------------------------------------------
-- RLS — every new table follows the exact tenant-isolation pattern used
-- since Phase C. Role/permission enforcement (who may create/void/pay)
-- happens in the API layer (lib/permissions.ts), not here — same split
-- documented for every prior phase.
-- ----------------------------------------------------------------------------
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE vat_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_review_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "expenses_business" ON expenses;
CREATE POLICY "expenses_business" ON expenses FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "finance_documents_business" ON finance_documents;
CREATE POLICY "finance_documents_business" ON finance_documents FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "supplier_invoices_business" ON supplier_invoices;
CREATE POLICY "supplier_invoices_business" ON supplier_invoices FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "supplier_invoice_payments_business" ON supplier_invoice_payments;
CREATE POLICY "supplier_invoice_payments_business" ON supplier_invoice_payments FOR ALL USING (
  supplier_invoice_id IN (SELECT id FROM supplier_invoices WHERE business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()))
  OR is_super_admin()
);

DROP POLICY IF EXISTS "refunds_business" ON refunds;
CREATE POLICY "refunds_business" ON refunds FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "cash_reconciliations_business" ON cash_reconciliations;
CREATE POLICY "cash_reconciliations_business" ON cash_reconciliations FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "card_reconciliations_business" ON card_reconciliations;
CREATE POLICY "card_reconciliations_business" ON card_reconciliations FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "vat_settings_business" ON vat_settings;
CREATE POLICY "vat_settings_business" ON vat_settings FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "finance_periods_business" ON finance_periods;
CREATE POLICY "finance_periods_business" ON finance_periods FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "customer_invoices_business" ON customer_invoices;
CREATE POLICY "customer_invoices_business" ON customer_invoices FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "customer_invoice_items_business" ON customer_invoice_items;
CREATE POLICY "customer_invoice_items_business" ON customer_invoice_items FOR ALL USING (
  customer_invoice_id IN (SELECT id FROM customer_invoices WHERE business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()))
  OR is_super_admin()
);

DROP POLICY IF EXISTS "customer_invoice_payments_business" ON customer_invoice_payments;
CREATE POLICY "customer_invoice_payments_business" ON customer_invoice_payments FOR ALL USING (
  customer_invoice_id IN (SELECT id FROM customer_invoices WHERE business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()))
  OR is_super_admin()
);

DROP POLICY IF EXISTS "finance_review_items_business" ON finance_review_items;
CREATE POLICY "finance_review_items_business" ON finance_review_items FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ======================================================================
-- 20240056_phase_i_crm.sql
-- ======================================================================
-- ============================================================================
-- PHASE I — Customer Growth, Loyalty, CRM & Retention
-- ============================================================================
-- I1 CUSTOMER DATA AUDIT (performed before writing any of this — full
-- write-up in docs/FOODTAXI-TECHNICAL-BASELINE.md). Summary of findings:
--
--   - Authenticated `customers` accounts are RARE in practice — POS,
--     guest/online, and WhatsApp ordering (the dominant volume) all
--     create orders with orders.customer_id NULL and identity carried in
--     guest_name/guest_phone/guest_email instead (orders.customer_id was
--     made nullable in Phase C specifically for this). A CRM built only
--     around `customers` would miss almost every real order.
--   - `email_unsubscribes` is a PLATFORM-WIDE (not per-business) email
--     suppression list — email is the primary key. This is preserved
--     completely unchanged and remains the absolute floor: no business,
--     campaign, or preference setting in Phase I can ever re-enable
--     email to an address on this list.
--   - `whatsapp_customer_prefs` is NOT a consent/preference table despite
--     its name — it only tracks WhatsApp ORDERING conversation state
--     (last van picked, pending option list). There is no existing
--     WhatsApp marketing consent mechanism at all, so Phase I's WhatsApp
--     marketing opt-in defaults to false for every customer (I31) —
--     never inferred from having placed a WhatsApp order.
--   - `whatsapp_messages` logs inbound customer messages (from_phone,
--     created_at) — reused as-is to compute the WhatsApp 24-hour
--     session-window eligibility for campaign sending (see
--     lib/notify/whatsapp.ts); no new table needed for this.
--   - `reviews` exists but is completely unused (no reader or writer
--     anywhere in the app) and requires customer_id NOT NULL — unusable
--     for the guest-dominant order flow. Fixed here (customer_id made
--     nullable, guest_* columns added mirroring orders' own convention)
--     rather than replaced.
--   - `customer_favourite_vans` is keyed on authenticated customer_id
--     only — reused as-is (I26) for the accounts that have one; not
--     extended to guest identity, since a "favourite" is inherently a
--     returning-visit preference an anonymous guest has no way to
--     persist without an account or a stable device identifier anyway.
--   - `orders.discount_amount` (Phase B, menu deals) already exists and
--     is reused as the ONE place a discount is ever applied to an order
--     total — loyalty rewards, vouchers and promo codes all resolve to
--     this single field rather than each inventing its own discount
--     mechanism (I9's "do not build an excessively complex loyalty
--     engine" applied to the whole phase, not just loyalty).
--   - POS's "hand over" action (marks an order collected) was found to
--     update `orders` directly from the browser, bypassing
--     PATCH /api/orders/[id]/status entirely — the one place Phase C's
--     stock deduction is triggered. This is a genuine pre-existing gap
--     (POS orders were never deducting stock on hand-over), found during
--     this audit and fixed in application code alongside wiring up
--     loyalty earning through the same route (see
--     components/... pos/page.tsx) — not a schema change.
--   - CONCLUSION: `crm_customers` is a business-scoped IDENTITY +
--     PREFERENCE table only (I2) — never a stats cache. Order
--     count/spend/AOV/first-last-order/favourite items are always
--     computed live from `orders` at query time (lib/crm/profile.ts),
--     the exact same "compose at query time from source-of-truth"
--     principle Phase G's route analytics and Phase H's finance module
--     already established, so there is no second, driftable copy of
--     order history.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- I2/I3 — the business-scoped customer profile. identity_key is computed
-- in application code (lib/crm/identity.ts) as 'phone:<normalised>' when
-- a phone is known, else 'email:<lowercased>' when only an email is
-- known, else NULL for an unidentifiable walk-in (no row is ever created
-- for those — nothing to track). UNIQUE per business — the tenant
-- isolation boundary for "the same phone number ordering from two
-- different FoodTaxi businesses never merges into one CRM profile"
-- (I2/I81).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_customers (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id           UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  identity_key          TEXT NOT NULL, -- 'phone:+447...' or 'email:x@y.com'
  customer_id           UUID REFERENCES customers(id) ON DELETE SET NULL, -- linked only on an exact phone/email match (I3) — never by name
  normalized_phone      TEXT,
  email                 TEXT,
  display_name          TEXT,
  marketing_email_opt_in    BOOLEAN NOT NULL DEFAULT false,
  marketing_whatsapp_opt_in BOOLEAN NOT NULL DEFAULT false,
  marketing_sms_opt_in      BOOLEAN NOT NULL DEFAULT false,
  loyalty_enrolled      BOOLEAN NOT NULL DEFAULT false,
  notes                 TEXT, -- internal, staff-only (I7) — never sent to AI as fact, see lib/ai/tools/crm.ts
  tags                  TEXT[] NOT NULL DEFAULT '{}', -- business-defined labels only (I8) — never auto-inferred sensitive attributes
  birthday_month_day    TEXT, -- optional 'MM-DD' ONLY if the customer voluntarily supplies it (I79) — never derived, never full DOB
  merged_into_id        UUID REFERENCES crm_customers(id) ON DELETE SET NULL, -- set when this profile was merged into another (I3) — the row is kept, not deleted, for audit
  created_at            TIMESTAMPTZ DEFAULT now(),
  updated_at            TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, identity_key)
);
CREATE INDEX IF NOT EXISTS idx_crm_customers_business ON crm_customers(business_id);
CREATE INDEX IF NOT EXISTS idx_crm_customers_customer ON crm_customers(customer_id);

-- I20/I25/I53 — which discount code (promo or voucher) and/or referral
-- code, if any, an order used. Nullable, purely for reporting/attribution
-- (I53 — "if a unique promo code was redeemed, attribution can be
-- strong") — never a second place a discount amount is computed;
-- orders.discount_amount (Phase B) remains the one authoritative figure.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_code TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS referral_code_used TEXT;

-- I94 — CRM identity lookups filter orders by (van_id, guest_phone) /
-- (van_id, guest_email) constantly; these columns already existed
-- (Phase A/C) but had no dedicated index.
CREATE INDEX IF NOT EXISTS idx_orders_van_guest_phone ON orders(van_id, guest_phone);
CREATE INDEX IF NOT EXISTS idx_orders_van_guest_email ON orders(van_id, guest_email);

ALTER TABLE crm_customers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "crm_customers_business" ON crm_customers;
CREATE POLICY "crm_customers_business" ON crm_customers
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ----------------------------------------------------------------------------
-- I9–I13 — loyalty. One ledger, both supported earning models (I9's
-- "points per spend" and "visit/order stamps") expressed identically as
-- a points_delta — a stamp is just an EARN of 1 point, reward_threshold
-- is the stamps_required count. No separate stamps engine.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS loyalty_settings (
  business_id           UUID PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  enabled               BOOLEAN NOT NULL DEFAULT false,
  programme_name        TEXT NOT NULL DEFAULT 'Loyalty Rewards',
  earning_method        TEXT NOT NULL DEFAULT 'points_per_spend' CHECK (earning_method IN ('points_per_spend', 'visit_stamps')),
  points_per_pound      NUMERIC(6,2) NOT NULL DEFAULT 1, -- points_per_spend mode
  min_qualifying_order  NUMERIC(10,2) NOT NULL DEFAULT 0,
  reward_threshold      NUMERIC(10,2) NOT NULL DEFAULT 100, -- points needed (or stamp count, in visit_stamps mode)
  reward_description    TEXT NOT NULL DEFAULT '£5 off your next order',
  reward_value          NUMERIC(10,2) NOT NULL DEFAULT 5,
  reward_value_type     TEXT NOT NULL DEFAULT 'fixed_amount' CHECK (reward_value_type IN ('fixed_amount', 'percentage')),
  expiry_days           INTEGER, -- NULL = points never expire
  eligible_channels     JSONB NOT NULL DEFAULT '["pos", "online", "guest", "whatsapp"]'::jsonb,
  eligible_van_ids      UUID[], -- NULL = all vans
  terms_text            TEXT,
  updated_by            UUID REFERENCES users(id),
  updated_at            TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE loyalty_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "loyalty_settings_business" ON loyalty_settings;
CREATE POLICY "loyalty_settings_business" ON loyalty_settings
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

CREATE TABLE IF NOT EXISTS loyalty_accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  crm_customer_id UUID NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
  balance         NUMERIC(12,2) NOT NULL DEFAULT 0, -- cached; the ONLY writer is apply_loyalty_transaction() below
  created_at      TIMESTAMPTZ DEFAULT now(),
  UNIQUE (crm_customer_id)
);
ALTER TABLE loyalty_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "loyalty_accounts_business" ON loyalty_accounts;
CREATE POLICY "loyalty_accounts_business" ON loyalty_accounts
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- I11/I12 — the auditable transaction ledger. idempotency_key is what
-- makes earning safe under retry (I12): a UNIQUE constraint, not an
-- application-level check-then-act, backs "this exact order can only
-- ever EARN once" — e.g. 'order_collected:<order_id>'.
CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  loyalty_account_id UUID NOT NULL REFERENCES loyalty_accounts(id) ON DELETE CASCADE,
  type              TEXT NOT NULL CHECK (type IN ('EARN', 'REDEEM', 'ADJUST', 'EXPIRE', 'REFUND_REVERSAL', 'PROMOTIONAL_BONUS')),
  points_delta      NUMERIC(12,2) NOT NULL,
  balance_after     NUMERIC(12,2) NOT NULL,
  idempotency_key   TEXT, -- e.g. 'order_collected:<order_id>', 'redemption:<voucher_id>' — UNIQUE per business where present
  order_id          UUID REFERENCES orders(id) ON DELETE SET NULL,
  reason            TEXT,
  created_by        UUID REFERENCES users(id), -- NULL for a system-triggered EARN/REFUND_REVERSAL
  created_at        TIMESTAMPTZ DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_ledger_idempotency ON loyalty_ledger(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_account ON loyalty_ledger(loyalty_account_id, created_at);
ALTER TABLE loyalty_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "loyalty_ledger_business" ON loyalty_ledger;
CREATE POLICY "loyalty_ledger_business" ON loyalty_ledger
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- I11/I12 — the ONLY way a loyalty balance ever changes, mirroring Phase
-- C's apply_stock_movement() exactly: row-locks the account, applies the
-- delta, writes the ledger row atomically. The idempotency_key's UNIQUE
-- constraint is what actually prevents a double-EARN under retry — this
-- function surfaces that as a clean "already applied" result rather than
-- letting the caller see a raw constraint-violation error.
CREATE OR REPLACE FUNCTION apply_loyalty_transaction(
  p_business_id UUID, p_loyalty_account_id UUID, p_type TEXT, p_points_delta NUMERIC,
  p_idempotency_key TEXT, p_order_id UUID, p_reason TEXT, p_created_by UUID
) RETURNS TABLE (applied BOOLEAN, new_balance NUMERIC) AS $$
DECLARE
  v_current NUMERIC;
  v_new NUMERIC;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM loyalty_ledger WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key) THEN
      SELECT balance INTO v_current FROM loyalty_accounts WHERE id = p_loyalty_account_id;
      RETURN QUERY SELECT false, v_current;
      RETURN;
    END IF;
  END IF;

  SELECT balance INTO v_current FROM loyalty_accounts WHERE id = p_loyalty_account_id AND business_id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'loyalty_account_not_found';
  END IF;

  v_new := v_current + p_points_delta;
  IF v_new < 0 THEN
    RAISE EXCEPTION 'insufficient_balance';
  END IF;

  UPDATE loyalty_accounts SET balance = v_new WHERE id = p_loyalty_account_id;
  INSERT INTO loyalty_ledger (business_id, loyalty_account_id, type, points_delta, balance_after, idempotency_key, order_id, reason, created_by)
  VALUES (p_business_id, p_loyalty_account_id, p_type, p_points_delta, v_new, p_idempotency_key, p_order_id, p_reason, p_created_by);

  RETURN QUERY SELECT true, v_new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
REVOKE ALL ON FUNCTION apply_loyalty_transaction FROM PUBLIC, authenticated, anon;


-- ----------------------------------------------------------------------------
-- I20–I22 — promo codes. Discount calculation always happens server-side
-- (lib/crm/discounts.ts); this table only stores the rule.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS promo_codes (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  code                TEXT NOT NULL, -- stored uppercased; compared case-insensitively
  description         TEXT,
  discount_type       TEXT NOT NULL CHECK (discount_type IN ('fixed_amount', 'percentage')),
  discount_value      NUMERIC(10,2) NOT NULL,
  starts_at           TIMESTAMPTZ,
  ends_at             TIMESTAMPTZ,
  min_spend           NUMERIC(10,2) NOT NULL DEFAULT 0,
  max_redemptions     INTEGER, -- NULL = unlimited
  per_customer_limit  INTEGER NOT NULL DEFAULT 1,
  eligible_van_ids    UUID[], -- NULL = all vans
  eligible_channels   JSONB,  -- NULL = all channels, else e.g. '["pos","online"]'
  new_customers_only  BOOLEAN NOT NULL DEFAULT false,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  created_by          UUID REFERENCES users(id),
  created_at          TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, code)
);
ALTER TABLE promo_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "promo_codes_business" ON promo_codes;
CREATE POLICY "promo_codes_business" ON promo_codes
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

CREATE TABLE IF NOT EXISTS promo_redemptions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  promo_code_id   UUID NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
  order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  crm_customer_id UUID REFERENCES crm_customers(id) ON DELETE SET NULL,
  discount_amount NUMERIC(10,2) NOT NULL,
  redeemed_at     TIMESTAMPTZ DEFAULT now(),
  UNIQUE (order_id) -- I22 — only one discount code per order, ever
);
CREATE INDEX IF NOT EXISTS idx_promo_redemptions_promo ON promo_redemptions(promo_code_id);
ALTER TABLE promo_redemptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "promo_redemptions_business" ON promo_redemptions;
CREATE POLICY "promo_redemptions_business" ON promo_redemptions
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- I21 — race-condition-safe redemption: row-locks the promo, re-checks
-- max_redemptions and per_customer_limit inside the lock, then inserts
-- the redemption atomically. This is what "cannot be manipulated by two
-- simultaneous requests into over-redeeming a limited code" actually
-- means — an application-level check-then-insert would have a race
-- window this closes.
CREATE OR REPLACE FUNCTION redeem_promo_code(
  p_business_id UUID, p_promo_code_id UUID, p_order_id UUID, p_crm_customer_id UUID, p_discount_amount NUMERIC
) RETURNS TABLE (redeemed BOOLEAN, reason TEXT) AS $$
DECLARE
  v_promo RECORD;
  v_total_redemptions INTEGER;
  v_customer_redemptions INTEGER;
BEGIN
  SELECT * INTO v_promo FROM promo_codes WHERE id = p_promo_code_id AND business_id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_found'; RETURN; END IF;
  IF NOT v_promo.is_active THEN RETURN QUERY SELECT false, 'inactive'; RETURN; END IF;

  SELECT count(*) INTO v_total_redemptions FROM promo_redemptions WHERE promo_code_id = p_promo_code_id;
  IF v_promo.max_redemptions IS NOT NULL AND v_total_redemptions >= v_promo.max_redemptions THEN
    RETURN QUERY SELECT false, 'redemption_limit_reached'; RETURN;
  END IF;

  IF p_crm_customer_id IS NOT NULL AND v_promo.per_customer_limit IS NOT NULL THEN
    SELECT count(*) INTO v_customer_redemptions FROM promo_redemptions WHERE promo_code_id = p_promo_code_id AND crm_customer_id = p_crm_customer_id;
    IF v_customer_redemptions >= v_promo.per_customer_limit THEN
      RETURN QUERY SELECT false, 'per_customer_limit_reached'; RETURN;
    END IF;
  END IF;

  INSERT INTO promo_redemptions (business_id, promo_code_id, order_id, crm_customer_id, discount_amount)
  VALUES (p_business_id, p_promo_code_id, p_order_id, p_crm_customer_id, p_discount_amount);
  RETURN QUERY SELECT true, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
REVOKE ALL ON FUNCTION redeem_promo_code FROM PUBLIC, authenticated, anon;


-- ----------------------------------------------------------------------------
-- I23 — vouchers. A promotional/discount instrument only — explicitly
-- not a stored-value financial product (no cash-out, no balance carried
-- beyond its one discount value). Loyalty redemption (I14) and referral
-- rewards (I24) both mint a voucher here rather than each inventing a
-- separate discount mechanism — vouchers, promo codes and loyalty all
-- resolve through the exact same lib/crm/discounts.ts code path at
-- order creation.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vouchers (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  code                TEXT NOT NULL, -- opaque, e.g. 'FTV-8K2N4Q'
  discount_type       TEXT NOT NULL CHECK (discount_type IN ('fixed_amount', 'percentage')),
  discount_value      NUMERIC(10,2) NOT NULL,
  status              TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REDEEMED', 'EXPIRED', 'VOID')),
  source              TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'loyalty_redemption', 'referral_reward')),
  intended_customer_id UUID REFERENCES crm_customers(id) ON DELETE SET NULL, -- NULL = anyone with the code
  issued_at           TIMESTAMPTZ DEFAULT now(),
  expires_at          TIMESTAMPTZ,
  redeemed_order_id   UUID REFERENCES orders(id) ON DELETE SET NULL,
  redeemed_at         TIMESTAMPTZ,
  created_by          UUID REFERENCES users(id),
  UNIQUE (business_id, code)
);
CREATE INDEX IF NOT EXISTS idx_vouchers_customer ON vouchers(intended_customer_id);
ALTER TABLE vouchers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vouchers_business" ON vouchers;
CREATE POLICY "vouchers_business" ON vouchers
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- I21 — the same atomic claim pattern: lock the voucher row, verify
-- ACTIVE + not expired + (no intended customer, or it matches), mark
-- REDEEMED in the same transaction. Prevents the exact same voucher
-- being applied to two orders under a race.
CREATE OR REPLACE FUNCTION redeem_voucher(
  p_business_id UUID, p_voucher_id UUID, p_order_id UUID, p_crm_customer_id UUID
) RETURNS TABLE (redeemed BOOLEAN, reason TEXT, discount_type TEXT, discount_value NUMERIC) AS $$
DECLARE
  v_voucher RECORD;
BEGIN
  SELECT * INTO v_voucher FROM vouchers WHERE id = p_voucher_id AND business_id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_found', NULL::TEXT, NULL::NUMERIC; RETURN; END IF;
  IF v_voucher.status <> 'ACTIVE' THEN RETURN QUERY SELECT false, 'not_active', NULL::TEXT, NULL::NUMERIC; RETURN; END IF;
  IF v_voucher.expires_at IS NOT NULL AND v_voucher.expires_at < now() THEN
    UPDATE vouchers SET status = 'EXPIRED' WHERE id = p_voucher_id;
    RETURN QUERY SELECT false, 'expired', NULL::TEXT, NULL::NUMERIC; RETURN;
  END IF;
  IF v_voucher.intended_customer_id IS NOT NULL AND v_voucher.intended_customer_id <> p_crm_customer_id THEN
    RETURN QUERY SELECT false, 'not_your_voucher', NULL::TEXT, NULL::NUMERIC; RETURN;
  END IF;

  UPDATE vouchers SET status = 'REDEEMED', redeemed_order_id = p_order_id, redeemed_at = now() WHERE id = p_voucher_id;
  RETURN QUERY SELECT true, NULL::TEXT, v_voucher.discount_type, v_voucher.discount_value;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
REVOKE ALL ON FUNCTION redeem_voucher FROM PUBLIC, authenticated, anon;


-- ----------------------------------------------------------------------------
-- I24/I25 — referrals. Idempotent and business-scoped: UNIQUE on
-- qualifying_order_id means a given order can only ever qualify one
-- referral, once.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS referral_settings (
  business_id           UUID PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  enabled               BOOLEAN NOT NULL DEFAULT false,
  referrer_reward_type  TEXT NOT NULL DEFAULT 'fixed_amount' CHECK (referrer_reward_type IN ('fixed_amount', 'percentage')),
  referrer_reward_value NUMERIC(10,2) NOT NULL DEFAULT 5,
  reward_new_customer   BOOLEAN NOT NULL DEFAULT true,
  referred_reward_type  TEXT NOT NULL DEFAULT 'fixed_amount' CHECK (referred_reward_type IN ('fixed_amount', 'percentage')),
  referred_reward_value NUMERIC(10,2) NOT NULL DEFAULT 5,
  updated_by            UUID REFERENCES users(id),
  updated_at            TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE referral_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "referral_settings_business" ON referral_settings;
CREATE POLICY "referral_settings_business" ON referral_settings
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

CREATE TABLE IF NOT EXISTS referral_codes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  crm_customer_id UUID NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
  code            TEXT NOT NULL,
  created_at      TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, code),
  UNIQUE (business_id, crm_customer_id)
);
ALTER TABLE referral_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "referral_codes_business" ON referral_codes;
CREATE POLICY "referral_codes_business" ON referral_codes
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

CREATE TABLE IF NOT EXISTS referral_conversions (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id              UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  referral_code_id         UUID NOT NULL REFERENCES referral_codes(id) ON DELETE CASCADE,
  referred_crm_customer_id UUID NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
  qualifying_order_id      UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  referrer_voucher_id      UUID REFERENCES vouchers(id) ON DELETE SET NULL,
  referred_voucher_id      UUID REFERENCES vouchers(id) ON DELETE SET NULL,
  status                   TEXT NOT NULL DEFAULT 'QUALIFIED' CHECK (status IN ('QUALIFIED', 'REWARDED', 'REVERSED')),
  created_at               TIMESTAMPTZ DEFAULT now(),
  UNIQUE (qualifying_order_id)
);
ALTER TABLE referral_conversions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "referral_conversions_business" ON referral_conversions;
CREATE POLICY "referral_conversions_business" ON referral_conversions
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ----------------------------------------------------------------------------
-- I34–I38 — campaigns. Extends (does not replace) the existing ad-hoc
-- /api/marketing/send — that route is untouched and keeps working
-- exactly as it did. This is the new structured engine for
-- segmented/scheduled/multi-channel sends, with real idempotent
-- per-recipient delivery records (I38) instead of a fire-and-forget
-- loop.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS campaigns (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  channel           TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp', 'sms')),
  segment_definition JSONB NOT NULL, -- the deterministic segment filter used to build the audience (I29)
  subject           TEXT, -- email only
  message           TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'PARTIALLY_FAILED', 'FAILED', 'CANCELLED')),
  scheduled_for     TIMESTAMPTZ,
  campaign_type     TEXT NOT NULL DEFAULT 'general' CHECK (campaign_type IN ('general', 'win_back', 'route_customer', 'closure_notice', 'offer')),
  estimated_recipients INTEGER,
  created_by        UUID REFERENCES users(id),
  created_at        TIMESTAMPTZ DEFAULT now(),
  sent_at           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_campaigns_business_status ON campaigns(business_id, status);
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "campaigns_business" ON campaigns;
CREATE POLICY "campaigns_business" ON campaigns
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- I38 — one row reserved per recipient BEFORE sending (status 'QUEUED'),
-- UNIQUE(campaign_id, crm_customer_id) — a retried send loop, a cron
-- retry, or a duplicate confirm click all hit this constraint and skip
-- rather than send twice. Mirrors Phase D's automation_runs /
-- claimRun() pattern applied to per-recipient delivery instead of
-- per-business-per-day.
CREATE TABLE IF NOT EXISTS campaign_recipients (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id     UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  crm_customer_id UUID NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
  contact         TEXT NOT NULL, -- the email/phone actually used, snapshotted at queue time
  status          TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'SENT', 'FAILED', 'SKIPPED_SUPPRESSED', 'SKIPPED_OUT_OF_WINDOW')),
  error           TEXT,
  sent_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT now(),
  UNIQUE (campaign_id, crm_customer_id)
);
CREATE INDEX IF NOT EXISTS idx_campaign_recipients_campaign ON campaign_recipients(campaign_id, status);
ALTER TABLE campaign_recipients ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "campaign_recipients_business" ON campaign_recipients;
CREATE POLICY "campaign_recipients_business" ON campaign_recipients
  FOR ALL USING (
    campaign_id IN (SELECT id FROM campaigns WHERE business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()))
    OR is_super_admin()
  );


-- ----------------------------------------------------------------------------
-- I45–I47 — feedback/reviews. `reviews` (Phase A, never previously wired
-- up) fixed to support guest identity and a private-vs-public
-- distinction rather than replaced.
-- ----------------------------------------------------------------------------
ALTER TABLE reviews ALTER COLUMN customer_id DROP NOT NULL;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS business_id UUID REFERENCES businesses(id) ON DELETE CASCADE;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS guest_name TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS guest_phone TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS guest_email TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS business_response TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS responded_by UUID REFERENCES users(id);
ALTER TABLE reviews ALTER COLUMN is_published SET DEFAULT false; -- I46 — never auto-published going forward
-- Backfills business_id from the van for any pre-existing rows (there are
-- none in practice — the table was never written to) so future RLS/queries
-- can use business_id directly rather than joining through vans.
UPDATE reviews SET business_id = vans.business_id FROM vans WHERE reviews.van_id = vans.id AND reviews.business_id IS NULL;

DROP POLICY IF EXISTS "reviews_business_manage" ON reviews;
CREATE POLICY "reviews_business_manage" ON reviews
  FOR ALL USING (van_id IN (SELECT my_van_ids()) OR is_super_admin());

-- I45 — has a feedback request already been sent for this order, so a
-- retried/duplicate automation run never asks twice.
CREATE TABLE IF NOT EXISTS feedback_requests (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id   UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sent_at    TIMESTAMPTZ DEFAULT now(),
  UNIQUE (order_id)
);
ALTER TABLE feedback_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "feedback_requests_business" ON feedback_requests;
CREATE POLICY "feedback_requests_business" ON feedback_requests
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ----------------------------------------------------------------------------
-- I66 — audit: no new table. Every meaningful CRM action
-- (adjust_loyalty, promo created/changed, voucher issued, referral
-- reward, customer merge, campaign created/scheduled/sent) is written to
-- the existing audit_logs table via logAuditEvent(), the exact same
-- mechanism Phase C/D/H already use.
-- ----------------------------------------------------------------------------


-- ----------------------------------------------------------------------------
-- Indexes justified by the actual Phase I queries (I94).
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_promo_codes_business_code ON promo_codes(business_id, code);
CREATE INDEX IF NOT EXISTS idx_vouchers_business_code ON vouchers(business_id, code);
CREATE INDEX IF NOT EXISTS idx_reviews_business_published ON reviews(business_id, is_published);


-- ======================================================================
-- 20240057_phase_j_customer_experience.sql
-- ======================================================================
-- ============================================================================
-- PHASE J — Customer Ordering Experience, PWA, Push Notifications & Digital
-- Menu Experience.
--
-- J1 AUDIT FINDINGS (summary — see docs/FOODTAXI-TECHNICAL-BASELINE.md §70
-- for the full write-up):
--   - No PWA artifacts (manifest/service worker/icons) existed at all.
--   - No push-notification infrastructure existed at all.
--   - `customers` (id, user_id -> users.id) already exists but is almost
--     entirely unused: nothing ever inserts a row into it, and
--     `customer_favourite_vans` (keyed on customers.id) has no reader or
--     writer anywhere in the app. Rather than inventing a competing
--     "customer account" identity table, Phase J REUSES `customers` as the
--     one authenticated-customer identity, lazily creating a row the first
--     time a signed-in 'customer'-role user needs one (see
--     lib/customer/identity.ts). This also means `customer_favourite_vans`
--     and the pre-existing `orders.customer_id` FK (already nullable, see
--     20240033_pos_orders.sql) can be used exactly as originally designed
--     — no new "customer account" table, no new order-linkage column.
--   - Guest orders (the dominant order path) have never set
--     `orders.customer_id` and have no cross-visit browser identity at all
--     (confirmed: no cookie/localStorage identity token exists). Phase J
--     does not change this for anonymous guests — favourites/order-history/
--     reorder all require a real (free, low-friction) sign-in, consistent
--     with "do not force account creation for ordinary guest ordering"
--     (J7) while making the signed-in path genuinely useful.
--   - `van_schedule.id` is already the canonical "stop template" identity
--     (per Phase G's own audit comment), so J15 (favourite stops) can
--     reference it directly.
--   - `route_sessions` / `route_session_stops` (Phase G) already separate
--     SCHEDULED (van_schedule) from ACTUAL (actual_arrival_at/
--     actual_departure_at) stop times — Phase J's live-status widget reads
--     these rather than inventing a second notion of "current stop".
--   - `vans.accepts_online_orders` (boolean, pre-existing) is reused as the
--     ORDERING OPEN/CLOSED signal (J29) rather than adding a new column.
--   - `vans.tracking_status` (live/paused/offline, pre-existing) plus the
--     existing 90-second GPS-staleness check already in
--     components/map/LiveVanTracker.tsx are reused for LIVE NOW (J29/J32)
--     rather than re-deriving freshness a second way.
--
-- This migration is purely additive: new tables only, one new nullable
-- index-only convenience index, no destructive changes, no data loss.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- J13/J14 — favourite items/stops, mirroring the shape and RLS pattern of
-- the pre-existing (but previously unused) customer_favourite_vans.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_favourite_items (
  customer_id   UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  menu_item_id  UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (customer_id, menu_item_id)
);
ALTER TABLE customer_favourite_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "favourite_items_own" ON customer_favourite_items;
CREATE POLICY "favourite_items_own" ON customer_favourite_items
  FOR ALL USING (customer_id IN (SELECT id FROM customers WHERE user_id = auth_user_id()))
  WITH CHECK (customer_id IN (SELECT id FROM customers WHERE user_id = auth_user_id()));

-- J15 — stops, keyed on the canonical van_schedule row, never on free-text
-- pickup_location (which is not a reliable identity, per the phase brief).
CREATE TABLE IF NOT EXISTS customer_favourite_stops (
  customer_id   UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  stop_id       UUID NOT NULL REFERENCES van_schedule(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (customer_id, stop_id)
);
ALTER TABLE customer_favourite_stops ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "favourite_stops_own" ON customer_favourite_stops;
CREATE POLICY "favourite_stops_own" ON customer_favourite_stops
  FOR ALL USING (customer_id IN (SELECT id FROM customers WHERE user_id = auth_user_id()))
  WITH CHECK (customer_id IN (SELECT id FROM customers WHERE user_id = auth_user_id()));

-- Helpful now that customer_favourite_vans finally has a real reader/writer.
CREATE INDEX IF NOT EXISTS idx_customer_favourite_vans_customer ON customer_favourite_vans(customer_id);

-- ----------------------------------------------------------------------------
-- J8 — guest -> account continuity. Records a claim so it is auditable and
-- never silently repeatable in a way that could mis-attribute orders; the
-- actual matching rule (exact, case-insensitive guest_email match against
-- the signed-in customer's verified auth email) lives in application code
-- (lib/customer/identity.ts), never inferred from name similarity.
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_guest_email_lower ON orders(lower(guest_email));

-- ----------------------------------------------------------------------------
-- J35-J38 — Web push. Subscriptions are written only by server-side API
-- routes using the service-role client (same pattern already used by
-- app/api/orders/guest for guest writes) — never directly by the browser's
-- anon-key client — so RLS below is deliberately deny-all for anon/
-- authenticated and only the service role (which bypasses RLS entirely)
-- can read/write. This is the simplest way to guarantee J37 ("push
-- subscriptions are sensitive identifiers... store securely") without
-- hand-writing a public policy that could be gotten subtly wrong.
-- ----------------------------------------------------------------------------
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
-- No policies created deliberately: default-deny for anon/authenticated.
-- Only the service-role key (used exclusively from trusted API routes)
-- can read or write this table.

-- J38 — idempotent delivery, mirroring automation_runs.trigger_key exactly.
CREATE TABLE IF NOT EXISTS push_deliveries (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  trigger_key    TEXT NOT NULL,
  sent_at        TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (subscription_id, trigger_key)
);
ALTER TABLE push_deliveries ENABLE ROW LEVEL SECURITY;
-- Same default-deny as push_subscriptions — service role only.

-- ----------------------------------------------------------------------------
-- J68/J69 — privacy-conscious funnel analytics. Deliberately minimal: no
-- persistent cross-session identity, no IP storage, no fingerprinting.
-- session_token is a random value the client generates and keeps only in
-- sessionStorage (cleared when the tab closes) purely to dedupe a single
-- funnel pass, never treated as a customer identity.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_events (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   UUID REFERENCES businesses(id) ON DELETE CASCADE,
  van_id        UUID REFERENCES vans(id) ON DELETE CASCADE,
  event_type    TEXT NOT NULL CHECK (event_type IN (
                  'menu_view', 'cart_start', 'checkout_start', 'order_completed',
                  'install_prompt_shown', 'install_prompt_accepted', 'install_prompt_dismissed',
                  'reorder_used', 'loyalty_wallet_view', 'qr_scan'
                )),
  session_token TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_customer_events_business_type_date ON customer_events(business_id, event_type, created_at);
ALTER TABLE customer_events ENABLE ROW LEVEL SECURITY;
-- Readable by the owning business/staff (funnel dashboard) and super admin;
-- writes go through a server API route using the service-role key (so an
-- anonymous visitor's browser session can never read another business's
-- funnel numbers).
DROP POLICY IF EXISTS "customer_events_business_read" ON customer_events;
CREATE POLICY "customer_events_business_read" ON customer_events
  FOR SELECT USING (
    business_id IN (SELECT my_business_ids())
    OR business_id IN (SELECT my_staff_business_ids())
    OR is_super_admin()
  );

-- ----------------------------------------------------------------------------
-- J28 — contextual QR foundation. Adds an optional context to the
-- pre-existing one-QR-per-van qr_codes table rather than a second QR
-- system: 'van' (the existing default, unchanged behaviour), 'stop' (a
-- specific van_schedule row — validated server-side on generation, and the
-- redirect route only ever uses it to pre-select that stop on the van
-- page, never to bypass the checkout's own stop validation), or 'board'
-- (redirects straight to the digital menu board).
-- ----------------------------------------------------------------------------
ALTER TABLE qr_codes ADD COLUMN IF NOT EXISTS context TEXT NOT NULL DEFAULT 'van' CHECK (context IN ('van', 'stop', 'board'));
ALTER TABLE qr_codes ADD COLUMN IF NOT EXISTS context_id UUID REFERENCES van_schedule(id) ON DELETE CASCADE;
DROP INDEX IF EXISTS qr_codes_van_id_key; -- the old implicit one-per-van uniqueness, if it exists as an index
ALTER TABLE qr_codes DROP CONSTRAINT IF EXISTS qr_codes_van_id_key; -- ditto, if it exists as a table constraint
CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_codes_van_context ON qr_codes(van_id, context, COALESCE(context_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ----------------------------------------------------------------------------
-- J24 — the digital menu board's live updates. `vans` is already in the
-- realtime publication (migration3_functions_triggers.sql); menu_items and
-- menu_deals are not, so the board's Supabase Realtime subscription would
-- otherwise receive nothing. Guarded so re-running this migration (or a
-- table already added by hand) never errors.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'menu_items'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE menu_items;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'menu_deals'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE menu_deals;
  END IF;
END $$;


-- ======================================================================
-- 20240058_phase_k_command_centre.sql
-- ======================================================================
-- ============================================================================
-- PHASE K — Business Growth Intelligence, Multi-Van Command Centre &
-- Decision Support.
--
-- K1 AUDIT FINDINGS (summary — see docs/FOODTAXI-TECHNICAL-BASELINE.md §71
-- for the full write-up):
--   - `components/operations/OperationsSummary.tsx` + `/api/operations/summary`
--     (Phase C) is already the main dashboard's "today at a glance" tile
--     set (stock/wastage/POs/staff/vehicles/hygiene). Phase K's Command
--     Centre composes this alongside finance/CRM/route/customer-funnel
--     signals into one attention-first view — it does not replace or
--     duplicate it, and the tile set itself is reused as-is.
--   - Every domain already has its own authoritative composer function
--     (lib/finance/reports.ts's getManagementReport, lib/crm/retention.ts's
--     getRetentionSummary, lib/routes/analytics.ts's getAnomalies/
--     getDayOfWeekPerformance, lib/routes/demand.ts's getLoadingPlan). Phase
--     K calls into these directly rather than re-deriving any of these
--     figures a second way — this migration adds NO cached copy of
--     transactional data (K88), only genuinely new state: owner-set goals/
--     budgets, saved command-centre views, and the attention-item
--     open/acknowledged/resolved/dismissed workflow state (which does not
--     exist anywhere else — `notifications.is_read` is a simple 2-state
--     read flag, not this lifecycle).
--   - `purchase_order_items.unit_cost` (Phase C, one row per PO line,
--     immutable, timestamped via its parent purchase_order) is the
--     confirmed, line-level supplier-cost history K27 needs — reused
--     directly. `finance_documents.extraction_status` (Phase H) is
--     explicitly NOT treated as authoritative here (K27's "no unconfirmed
--     OCR as authoritative") — only RECEIVED/PARTIALLY_RECEIVED purchase
--     orders are read.
--   - `businesses.timezone` (Phase D) and `lib/automations/timezone.ts`
--     already give every business its own correctly-handled local
--     day/week boundary — reused for the comparison engine (K66), not
--     re-derived.
--   - No opaque health/performance score exists anywhere in the codebase
--     today (grepped) — Phase K must not introduce one (K7/FINAL SAFETY
--     CHECK) and does not.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- K23 — owner-configured operational targets. One active target per
-- (business_id, goal_type) at a time — a new one supersedes rather than
-- accumulating a history of stale targets, but old rows are kept
-- (is_active = false) for a simple audit trail rather than deleted.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_goals (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  goal_type    TEXT NOT NULL CHECK (goal_type IN (
                 'revenue', 'wastage_ceiling_pct', 'hygiene_completion_pct',
                 'stockout_count_ceiling', 'repeat_customer_rate_pct'
               )),
  period       TEXT NOT NULL DEFAULT 'monthly' CHECK (period IN ('weekly', 'monthly')),
  target_value NUMERIC(12,2) NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT true,
  created_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ DEFAULT now(),
  updated_at   TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_business_goals_active ON business_goals(business_id, goal_type) WHERE is_active = true;
ALTER TABLE business_goals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "business_goals_business" ON business_goals;
CREATE POLICY "business_goals_business" ON business_goals
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin())
  WITH CHECK (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- K24 — simple monthly management budgets. K25's "distinguish budget,
-- recorded actual, committed PO and unpaid invoice, avoid double counting"
-- is deliberately NOT solved by storing more numbers here — budgeted_amount
-- is the only thing this table holds; actual/committed/unpaid are always
-- read live from their own authoritative tables at comparison time
-- (lib/commandCentre/budgets.ts).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_budgets (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category        TEXT NOT NULL CHECK (category IN ('revenue', 'stock_purchasing', 'vehicle_maintenance', 'marketing')),
  period_start    DATE NOT NULL, -- first of the month this budget applies to
  budgeted_amount NUMERIC(12,2) NOT NULL,
  created_by      UUID REFERENCES users(id),
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, category, period_start)
);
ALTER TABLE business_budgets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "business_budgets_business" ON business_budgets;
CREATE POLICY "business_budgets_business" ON business_budgets
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin())
  WITH CHECK (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- K55-K58 — the attention-item lifecycle (OPEN/ACKNOWLEDGED/RESOLVED/
-- DISMISSED). Deliberately holds NO cached content (no title/body/metric
-- value) — only identity + workflow state — so it can never become a
-- second, driftable copy of the underlying data (K88). `dedupe_key` is a
-- deterministic string the command centre computes fresh every time
-- (e.g. 'low_stock:<stock_item_id>', 'overdue_invoice:<invoice_id>') and
-- is what makes reconciliation idempotent: the same live-detected issue
-- always maps to the same row, and dismissing it (K57: "must not falsely
-- resolve the underlying issue") only hides it from the attention list —
-- it never touches the real stock/invoice/hygiene/vehicle record. Real
-- resolution (K58) is detected by the underlying condition simply no
-- longer being present in the freshly-computed exception list on the next
-- load — see lib/commandCentre/attention.ts's reconcileAttentionItems().
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attention_items (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id         UUID REFERENCES vans(id) ON DELETE CASCADE,
  dedupe_key     TEXT NOT NULL,
  category       TEXT NOT NULL, -- 'stock' | 'hygiene' | 'vehicle' | 'staff' | 'finance' | 'route' | 'customer' | 'event'
  priority       TEXT NOT NULL CHECK (priority IN ('INFO', 'ACTION', 'IMPORTANT', 'CRITICAL')),
  state          TEXT NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'DISMISSED')),
  first_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  state_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  state_changed_by UUID REFERENCES users(id),
  resolved_reason  TEXT, -- 'auto: condition no longer detected' | 'manual: <what actually changed>'
  UNIQUE (business_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_attention_items_business_state ON attention_items(business_id, state);
ALTER TABLE attention_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "attention_items_business" ON attention_items;
CREATE POLICY "attention_items_business" ON attention_items
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin())
  WITH CHECK (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- K53 — simple saved filters (e.g. "Van 45 Today", "Finance This Month").
-- Deliberately just a named filter-parameter bundle, not a BI-builder
-- definition (K53 explicitly: "do not build a full BI dashboard builder").
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS command_centre_saved_views (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_by  UUID NOT NULL REFERENCES users(id),
  name        TEXT NOT NULL,
  filters     JSONB NOT NULL DEFAULT '{}'::jsonb, -- e.g. {"van_id":"...","section":"stock","range":"this_week"}
  created_at  TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE command_centre_saved_views ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "command_centre_saved_views_business" ON command_centre_saved_views;
CREATE POLICY "command_centre_saved_views_business" ON command_centre_saved_views
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin())
  WITH CHECK (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ======================================================================
-- 20240059_phase_l_payments_integrations.sql
-- ======================================================================
-- ============================================================================
-- PHASE L — Payments, Accounting Integrations & External Connectivity.
--
-- L1 AUDIT FINDINGS (full write-up in docs/FOODTAXI-TECHNICAL-BASELINE.md):
--   - Real money movement today is exactly two live Stripe Checkout flows,
--     both FoodTaxi's own account (never a customer's food payment): the
--     £19.99/mo + 3-day-trial subscription (app/api/subscriptions/checkout)
--     and the £29.99 one-off event-booking fee (app/api/events/pay). Both
--     stay completely untouched by this migration — no column on
--     `subscriptions`, `subscription_plans`, `event_applications`, or
--     `event_requests` is altered.
--   - The original `payments` table (stripe_payment_intent_id / charge_id)
--     and the Connect-style `app/api/payments/create-intent` route are
--     confirmed dead/unreferenced code — no UI calls it, `stripe_account_id`
--     has never been set. Both are left exactly as-is (not deleted, not
--     activated) — this migration builds a NEW, provider-neutral schema
--     alongside them rather than repurposing that dead path.
--   - POS `card_at_van` and guest/online `card_online` are payment-method
--     LABELS ONLY today — no card is ever processed. `refunds.status` is
--     schema-constrained to the single value 'RECORDED' (100% manual).
--     `card_reconciliations.provider`/`external_terminal_total` are
--     free-text/manual entry. None of this changes here — the new
--     provider-neutral tables below are additive, read by the new
--     reconciliation/Integration Centre layer, never a replacement for the
--     existing manual entry paths (which keep working exactly as today).
--   - No OAuth or external-accounting integration exists anywhere in
--     apps/web — this is a genuinely blank slate for Xero/QuickBooks.
--
-- CRITICAL: nothing in this migration activates live customer card
-- processing. `payment_provider_connections` can be created here, but no
-- code path in this phase sets one to CONNECTED against a real provider —
-- that is explicitly gated behind the user's separate, explicit approval
-- of a specific provider (see the Phase L provider decision report).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- L4/L25 — payment-provider connections (SumUp/Stripe Terminal/Square/
-- Zettle/Dojo/Other). One row per business per provider. Holds ONLY
-- non-secret status/identity fields — real OAuth/API credentials live in
-- `payment_provider_secrets`, a separate table with no RLS policy granting
-- any authenticated/staff role SELECT access (service-role/admin-client
-- only). This split means a bug in a normal API route can never leak a
-- token: the token literally isn't in any table that route could query.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_provider_connections (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id           UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  provider              TEXT NOT NULL CHECK (provider IN ('STRIPE_TERMINAL','SUMUP','SQUARE','ZETTLE','DOJO','OTHER')),
  status                TEXT NOT NULL DEFAULT 'DISCONNECTED' CHECK (status IN ('DISCONNECTED','CONNECTED','ACTION_REQUIRED','ERROR')),
  external_account_id   TEXT,
  external_account_name TEXT,
  scopes                TEXT[],
  last_checked_at       TIMESTAMPTZ,
  last_error            TEXT,
  connected_by          UUID REFERENCES users(id),
  connected_at          TIMESTAMPTZ,
  disconnected_at       TIMESTAMPTZ,
  created_at            TIMESTAMPTZ DEFAULT now(),
  updated_at            TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, provider)
);
CREATE INDEX IF NOT EXISTS idx_payment_provider_connections_business ON payment_provider_connections(business_id);
ALTER TABLE payment_provider_connections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payment_provider_connections_business" ON payment_provider_connections;
CREATE POLICY "payment_provider_connections_business" ON payment_provider_connections
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- Secrets: RLS enabled, deliberately ZERO policies for any client role —
-- only a service-role (admin) client bypasses RLS and can read/write this
-- table. Never selected by any API route that returns JSON to the browser.
CREATE TABLE IF NOT EXISTS payment_provider_secrets (
  connection_id      UUID PRIMARY KEY REFERENCES payment_provider_connections(id) ON DELETE CASCADE,
  access_token       TEXT,
  refresh_token      TEXT,
  token_expires_at   TIMESTAMPTZ,
  updated_at         TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE payment_provider_secrets ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- L30 — accounting connections (Xero/QuickBooks). Same non-secret/secret
-- split as payments above.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounting_connections (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  provider          TEXT NOT NULL CHECK (provider IN ('XERO','QUICKBOOKS')),
  status            TEXT NOT NULL DEFAULT 'DISCONNECTED' CHECK (status IN ('DISCONNECTED','CONNECTED','ACTION_REQUIRED','ERROR')),
  external_org_id   TEXT,
  external_org_name TEXT,
  scopes            TEXT[],
  last_sync_at      TIMESTAMPTZ,
  last_checked_at   TIMESTAMPTZ,
  last_error        TEXT,
  connected_by      UUID REFERENCES users(id),
  connected_at      TIMESTAMPTZ,
  disconnected_at   TIMESTAMPTZ,
  created_at        TIMESTAMPTZ DEFAULT now(),
  updated_at        TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, provider)
);
CREATE INDEX IF NOT EXISTS idx_accounting_connections_business ON accounting_connections(business_id);
ALTER TABLE accounting_connections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_connections_business" ON accounting_connections;
CREATE POLICY "accounting_connections_business" ON accounting_connections
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

CREATE TABLE IF NOT EXISTS accounting_secrets (
  connection_id      UUID PRIMARY KEY REFERENCES accounting_connections(id) ON DELETE CASCADE,
  access_token       TEXT,
  refresh_token      TEXT,
  token_expires_at   TIMESTAMPTZ,
  updated_at         TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE accounting_secrets ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- L27 — short-lived OAuth state (CSRF) + PKCE code_verifier for BOTH
-- payment-provider and accounting OAuth flows. One row per authorize
-- attempt, consumed (used_at set) at callback time — a state cannot be
-- replayed. 10-minute expiry is enforced in application code, not here.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS oauth_states (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  provider_kind  TEXT NOT NULL CHECK (provider_kind IN ('PAYMENT','ACCOUNTING')),
  provider       TEXT NOT NULL,
  state          TEXT NOT NULL UNIQUE,
  code_verifier  TEXT,
  redirect_uri   TEXT NOT NULL,
  created_by     UUID REFERENCES users(id),
  created_at     TIMESTAMPTZ DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL,
  used_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_oauth_states_state ON oauth_states(state);
ALTER TABLE oauth_states ENABLE ROW LEVEL SECURITY;
-- No client-role policy — this table is only ever touched by the server's
-- own admin client during an OAuth redirect round-trip.

-- ----------------------------------------------------------------------------
-- L11 — provider-neutral payment terminal metadata. No device secrets
-- (pairing codes/API keys for a specific reader live with the provider,
-- never copied here) — just enough to show "which terminal is assigned to
-- which van" in the Integration Centre and POS.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_terminals (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id        UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id             UUID REFERENCES vans(id) ON DELETE SET NULL,
  connection_id      UUID REFERENCES payment_provider_connections(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL CHECK (provider IN ('STRIPE_TERMINAL','SUMUP','SQUARE','ZETTLE','DOJO','OTHER')),
  provider_device_id TEXT,
  label              TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'UNASSIGNED' CHECK (status IN ('ACTIVE','OFFLINE','UNASSIGNED','ERROR')),
  last_seen_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ DEFAULT now(),
  updated_at         TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payment_terminals_business ON payment_terminals(business_id);
ALTER TABLE payment_terminals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payment_terminals_business" ON payment_terminals;
CREATE POLICY "payment_terminals_business" ON payment_terminals
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- L7/L8 — provider-neutral payment transactions. Idempotent by construction:
-- UNIQUE(provider, provider_transaction_id) means a retried webhook or a
-- retried "create transaction" call can never create a second row — a
-- second insert attempt hits the unique violation and the caller updates
-- the existing row instead (see lib/payments/transactions.ts).
-- `order_id` is nullable because a transaction can exist before an order is
-- fully confirmed (e.g. AUTHORISED but not yet SUCCEEDED).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS provider_transactions (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id              UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  van_id                   UUID REFERENCES vans(id) ON DELETE SET NULL,
  order_id                 UUID REFERENCES orders(id) ON DELETE SET NULL,
  connection_id            UUID REFERENCES payment_provider_connections(id) ON DELETE SET NULL,
  terminal_id              UUID REFERENCES payment_terminals(id) ON DELETE SET NULL,
  provider                 TEXT NOT NULL CHECK (provider IN ('STRIPE_TERMINAL','SUMUP','SQUARE','ZETTLE','DOJO','OTHER')),
  provider_transaction_id  TEXT NOT NULL,
  status                   TEXT NOT NULL CHECK (status IN ('CREATED','PENDING','AUTHORISED','SUCCEEDED','FAILED','CANCELLED','PARTIALLY_REFUNDED','REFUNDED')),
  payment_method_type      TEXT NOT NULL CHECK (payment_method_type IN ('CASH','CARD_RECORDED','PROVIDER_VERIFIED_CARD','ONLINE_PROVIDER','OTHER')),
  amount                   NUMERIC(12,2) NOT NULL,
  currency                 TEXT NOT NULL DEFAULT 'GBP',
  status_detail            JSONB,
  created_at               TIMESTAMPTZ DEFAULT now(),
  updated_at               TIMESTAMPTZ DEFAULT now(),
  UNIQUE (provider, provider_transaction_id)
);
CREATE INDEX IF NOT EXISTS idx_provider_transactions_business ON provider_transactions(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_provider_transactions_order ON provider_transactions(order_id);
ALTER TABLE provider_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "provider_transactions_business" ON provider_transactions;
CREATE POLICY "provider_transactions_business" ON provider_transactions
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- L18 — provider-side refunds. Distinct from the existing `refunds` table
-- (which stays exactly as-is — the manual/cash bookkeeping record every
-- business already relies on). `refund_id` links the two when a provider
-- refund corresponds to a manual refund entry, so Finance Hub can show one
-- reconciled picture without merging the tables. Idempotent the same way as
-- transactions: UNIQUE(provider, provider_refund_id).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS provider_refunds (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id             UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  provider_transaction_id UUID NOT NULL REFERENCES provider_transactions(id) ON DELETE CASCADE,
  refund_id               UUID REFERENCES refunds(id) ON DELETE SET NULL,
  provider                TEXT NOT NULL CHECK (provider IN ('STRIPE_TERMINAL','SUMUP','SQUARE','ZETTLE','DOJO','OTHER')),
  provider_refund_id      TEXT,
  amount                  NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason                  TEXT NOT NULL,
  status                  TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SUCCEEDED','FAILED','CANCELLED')),
  requested_by            UUID REFERENCES users(id),
  confirmed_by            UUID REFERENCES users(id),
  idempotency_key         TEXT NOT NULL UNIQUE,
  created_at              TIMESTAMPTZ DEFAULT now(),
  updated_at              TIMESTAMPTZ DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_provider_refunds_provider_ref ON provider_refunds(provider, provider_refund_id) WHERE provider_refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_provider_refunds_business ON provider_refunds(business_id);
ALTER TABLE provider_refunds ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "provider_refunds_business" ON provider_refunds;
CREATE POLICY "provider_refunds_business" ON provider_refunds
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- L9 — shared webhook idempotency log for every external provider (payment
-- AND accounting). Mirrors the exact pattern already proven in production
-- by `stripe_webhook_events` (20240049) — insert event_id first, a unique
-- violation on redelivery means "already handled, no-op". Only minimal
-- metadata is stored (never the full raw payload) to avoid retaining
-- sensitive data unnecessarily (L44).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS provider_webhook_events (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_kind TEXT NOT NULL CHECK (provider_kind IN ('PAYMENT','ACCOUNTING')),
  provider      TEXT NOT NULL,
  event_id      TEXT NOT NULL,
  event_type    TEXT NOT NULL,
  business_id   UUID REFERENCES businesses(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED','PROCESSED','FAILED','IGNORED')),
  error_detail  TEXT,
  received_at   TIMESTAMPTZ DEFAULT now(),
  processed_at  TIMESTAMPTZ,
  UNIQUE (provider, event_id)
);
CREATE INDEX IF NOT EXISTS idx_provider_webhook_events_business ON provider_webhook_events(business_id, received_at DESC);
ALTER TABLE provider_webhook_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "provider_webhook_events_business" ON provider_webhook_events;
CREATE POLICY "provider_webhook_events_business" ON provider_webhook_events
  FOR SELECT USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- L35 — accounting account/tax mappings. Deliberately a NEW table, not an
-- extension of Phase H's `finance_account_mappings` — that table is a
-- generic, provider-agnostic CSV-export label (no tax code, no external
-- account id, not tied to any real connection) and stays exactly as-is for
-- that purpose. This table is specifically for a REAL, connection-bound
-- Xero/QuickBooks mapping used by the sync engine. `tax_code` is never
-- auto-guessed — NULL until a human sets it, and the sync engine refuses to
-- push a category with no mapping (L36/L37, see lib/accounting/mapping.ts).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounting_account_mappings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id           UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  provider              TEXT NOT NULL CHECK (provider IN ('XERO','QUICKBOOKS')),
  category              TEXT NOT NULL CHECK (category IN (
                           'sales','food_stock','packaging','fuel','vehicle',
                           'repairs','equipment','marketing','professional_fees','other'
                         )),
  external_account_id   TEXT,
  external_account_name TEXT,
  tax_code              TEXT,
  updated_by            UUID REFERENCES users(id),
  updated_at            TIMESTAMPTZ DEFAULT now(),
  UNIQUE (business_id, provider, category)
);
ALTER TABLE accounting_account_mappings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_account_mappings_business" ON accounting_account_mappings;
CREATE POLICY "accounting_account_mappings_business" ON accounting_account_mappings
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- L38 — background accounting sync queue. `idempotency_key` is what makes
-- re-queueing the same underlying fact (e.g. "van A's sales summary for
-- 2026-09-20") safe — UNIQUE constraint means a duplicate enqueue just
-- fails the insert rather than creating a second job (caller upserts on
-- conflict instead, see lib/accounting/syncEngine.ts). `attempts`/
-- `next_retry_at` back the exponential-backoff + dead-letter behaviour;
-- a job stuck at FAILED past a retry ceiling is surfaced to NEEDS_REVIEW
-- rather than retried forever.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounting_sync_jobs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  connection_id    UUID NOT NULL REFERENCES accounting_connections(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL CHECK (provider IN ('XERO','QUICKBOOKS')),
  job_type         TEXT NOT NULL CHECK (job_type IN ('SALES_SUMMARY','EXPENSE','SUPPLIER_INVOICE','CUSTOMER_INVOICE','REFUND')),
  source_ref       TEXT NOT NULL,
  external_id      TEXT,
  status           TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('NOT_SYNCED','QUEUED','SYNCING','SYNCED','FAILED','NEEDS_REVIEW')),
  attempts         INT NOT NULL DEFAULT 0,
  last_error       TEXT,
  next_retry_at    TIMESTAMPTZ DEFAULT now(),
  idempotency_key  TEXT NOT NULL UNIQUE,
  created_at       TIMESTAMPTZ DEFAULT now(),
  updated_at       TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_accounting_sync_jobs_pending ON accounting_sync_jobs(status, next_retry_at) WHERE status IN ('QUEUED','FAILED');
CREATE INDEX IF NOT EXISTS idx_accounting_sync_jobs_business ON accounting_sync_jobs(business_id, created_at DESC);
ALTER TABLE accounting_sync_jobs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_sync_jobs_business" ON accounting_sync_jobs;
CREATE POLICY "accounting_sync_jobs_business" ON accounting_sync_jobs
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- L45 — the review queue every reconciliation/sync discrepancy surfaces
-- into. Generic (category + JSONB reference), same shape as Phase H's own
-- `finance_review_items` — deliberately not merged with it, since this
-- queue is specifically about EXTERNAL provider/accounting mismatches
-- (never guessed/auto-resolved), while finance_review_items is Phase H's
-- internal-document-extraction queue.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reconciliation_review_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category     TEXT NOT NULL CHECK (category IN (
                 'UNMATCHED_PROVIDER_TXN','MISSING_CONFIRMATION','AMOUNT_MISMATCH',
                 'DUPLICATE_CANDIDATE','PAYOUT_DISCREPANCY','SYNC_CONFLICT'
               )),
  reference    JSONB NOT NULL,
  detail       TEXT,
  status       TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED','DISMISSED')),
  created_at   TIMESTAMPTZ DEFAULT now(),
  resolved_at  TIMESTAMPTZ,
  resolved_by  UUID REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_reconciliation_review_items_business ON reconciliation_review_items(business_id, status);
ALTER TABLE reconciliation_review_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "reconciliation_review_items_business" ON reconciliation_review_items;
CREATE POLICY "reconciliation_review_items_business" ON reconciliation_review_items
  FOR ALL USING (business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids()) OR is_super_admin());


-- ======================================================================
-- 20240060_phase_l_stripe_terminal.sql
-- ======================================================================
-- ============================================================================
-- PHASE L-B — live customer card processing via Stripe Terminal, following
-- the user's explicit provider approval ("Stripe Terminal") given after
-- reviewing the Phase L provider decision report. Nothing here activates
-- payment processing by itself — a business must still complete Stripe
-- Connect Express onboarding before payment_provider_connections.status
-- can ever become CONNECTED for them (app/api/integrations/payments/
-- stripe-terminal/connect).
--
-- Rationale for the one schema change below: the existing
-- server-authoritative POS design (Phase L-A) requires an order to exist
-- in a state that is neither "not yet placed" nor "confirmed/paid" while a
-- Terminal payment is in flight — `order_status` had no such state
-- (pending/accepted/preparing/ready/collected/cancelled only, and
-- 'pending' already means something else: an accepted online order not
-- yet actioned). Adding 'awaiting_payment' is purely additive — nothing
-- existing ever produces or expects this value, so every existing query
-- filtering by specific statuses is unaffected.
-- ============================================================================
ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'awaiting_payment';


-- ======================================================================
-- 20240061_phase_m_groups.sql
-- ======================================================================
-- ============================================================================
-- PHASE M — Franchise, Group & Multi-Business Management.
--
-- M1 AUDIT FINDINGS (full write-up in docs/FOODTAXI-TECHNICAL-BASELINE.md):
--   - `businesses` has NO group/franchise/parent column of any kind, and no
--     ALTER TABLE in the whole migration history ever added one — this is a
--     genuinely green-field addition, nothing to migrate away from.
--   - `staff.UNIQUE(business_id, user_id)` was already DROPPED in Phase C
--     (20240050, for multi-van assignment) — nothing at the DB level stops
--     one user having rows across several businesses, or now several
--     groups. The RLS helper functions (`my_business_ids()`,
--     `my_staff_business_ids()`) are already `SETOF UUID` — genuinely
--     multi-row-safe already. The single-business assumption in this app
--     is entirely an API-layer choice (`lib/staffContext.ts`'s
--     `getStaffContext()` picks "first business found" when no explicit
--     hint is given) — Phase M's real engineering work is a session/
--     business-selection layer (M90's scope switcher), not new RLS.
--   - `business_memory` (Phase F) and `notifications` (Phase D) are both
--     strictly single-business/single-user with NOT NULL FKs — no
--     nullable/group-parallel path exists for "group document" or "group
--     announcement" today. Both get genuinely new tables below; group
--     announcements FAN OUT into the existing `notifications` table for
--     delivery (reusing NotificationCentre, never a parallel inbox).
--   - The existing "claim a business" flow (app/api/places/claim) keys
--     strictly off `google_place_id`, never a name/brand string — the
--     precedent this migration's group↔business linkage follows: a group
--     always selects an EXISTING business by its real id (never by
--     matching a name string) and the business owner must explicitly
--     accept (M10) — never a silent/automatic claim.
--   - `audit_logs` (Phase C) is already a generic actor/action/entity
--     table — reused as-is for every group action below; no new audit
--     table.
--
-- CORE SECURITY PRINCIPLE (repeated here because it drives every table
-- below): group membership never implies unlimited access. Business-level
-- RLS (orders, customers, finance, staff, documents, payment/accounting
-- connections) is NOT touched by this migration at all — no policy below
-- ever adds "OR business_id IN (a group's businesses)" to an existing
-- table. Every group-level aggregate (sales summary, stock summary, etc.)
-- is computed in the API layer by an explicitly permission-checked route
-- querying each authorised business_id individually via the service-role
-- client — exactly the same pattern Phase K's Command Centre already uses
-- across a business's own vans, one level up. New tables below get their
-- OWN RLS, scoped by group membership, never by "same group" on an
-- existing business table.
--
-- DECISION (M5): a business may hold at most one ACTIVE group membership
-- at a time (enforced by a partial unique index below) — the simplest
-- safe model. Multi-group membership was audited and rejected for this
-- phase: it would require resolving territory/price-policy/template
-- conflicts across two unrelated franchises simultaneously, a real
-- liability question nothing in this phase's brief defines. A business
-- can freely leave one group and join another; it just can't be active in
-- two at once. Documented in docs/FOODTAXI-TECHNICAL-BASELINE.md.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- M1-M4 — the organisation entity itself. `owner_user_id` is the
-- creating/primary Group Owner, exactly mirroring `businesses.owner_id`'s
-- existing pattern — an owner is never merely "staff" of their own group.
-- `type` is a label only (M4: "labels do not determine access") — every
-- permission check in this phase is against `group_staff.role`/explicit
-- permissions, never `business_groups.type`.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_groups (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           TEXT NOT NULL,
  slug           TEXT NOT NULL UNIQUE,
  type           TEXT NOT NULL DEFAULT 'BUSINESS_GROUP' CHECK (type IN ('FRANCHISE', 'BUSINESS_GROUP', 'REGIONAL_GROUP', 'OTHER')),
  status         TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),
  -- Accessibility-safe defaults applied in the app layer (never a raw
  -- unvalidated colour rendered as-is) — see lib/groups/branding.ts.
  branding       JSONB NOT NULL DEFAULT '{}'::jsonb,
  owner_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE business_groups ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS group_regions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id   UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (group_id, name)
);
ALTER TABLE group_regions ENABLE ROW LEVEL SECURITY;

-- M6-M9 — group staff/roles. A SEPARATE table from business `staff`
-- (deliberately not reusing `user_role`, which is already heavily
-- overloaded and platform/business-scoped) — a group role is never a
-- FoodTaxi Super Admin (M33/M71) and never implies any business role.
-- `region_id` scopes a REGIONAL_MANAGER to one region — NULL means
-- unrestricted within the group (mirrors staffContext's vanIds=null
-- convention). UNIQUE(group_id, user_id): one role per user per group —
-- the simplest safe model, avoiding multi-role-per-group conflict
-- resolution nothing in this phase's brief defines.
CREATE TABLE IF NOT EXISTS group_staff (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('GROUP_OWNER', 'GROUP_ADMIN', 'REGIONAL_MANAGER', 'GROUP_FINANCE', 'GROUP_OPERATIONS', 'GROUP_MARKETING', 'GROUP_VIEWER')),
  region_id   UUID REFERENCES group_regions(id) ON DELETE SET NULL,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  invited_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_staff_user ON group_staff(user_id) WHERE is_active = true;
ALTER TABLE group_staff ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- M1-M2/M10-M11 — explicit Group <-> Business membership. No silent
-- membership (M2): a row is always created as PENDING by an authorised
-- group role inviting an EXISTING business (selected by its real id, never
-- a name/brand match — see the claim-flow precedent above), and only
-- becomes ACTIVE when that business's own owner explicitly accepts.
-- Leaving/removal moves the row to LEFT/REMOVED — it is NEVER deleted
-- (M11/M82: full lifecycle audit trail preserved) and NEVER cascades to
-- delete anything about the business itself (no ON DELETE CASCADE on
-- business_id from this table onto any business data — deliberately just
-- a linkage row).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_memberships (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'INVITED' CHECK (status IN ('INVITED', 'ACTIVE', 'REJECTED', 'REMOVED', 'LEFT')),
  region_id    UUID REFERENCES group_regions(id) ON DELETE SET NULL,
  reference    TEXT, -- e.g. a franchise store number, optional
  policy       JSONB NOT NULL DEFAULT '{}'::jsonb, -- per-membership policy overrides (e.g. price_policy)
  invited_by   UUID REFERENCES users(id),
  invited_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,
  responded_by UUID REFERENCES users(id),
  removed_at   TIMESTAMPTZ,
  removed_by   UUID REFERENCES users(id),
  UNIQUE (group_id, business_id)
);
-- M5's decision, enforced: at most one ACTIVE membership per business
-- across ALL groups at a time (a business can still hold historical
-- REMOVED/LEFT rows with other groups).
CREATE UNIQUE INDEX IF NOT EXISTS idx_group_memberships_one_active_per_business ON group_memberships(business_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_group_memberships_group ON group_memberships(group_id, status);
ALTER TABLE group_memberships ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- RLS helper functions, following the EXACT existing pattern
-- (my_business_ids()/my_staff_business_ids()/is_super_admin(), all
-- STABLE SECURITY DEFINER SETOF UUID) — nothing new invented.
-- ----------------------------------------------------------------------------

-- Groups the caller has an active staff role in (any role) OR owns
-- directly (business_groups.owner_user_id) — mirrors how businesses.id is
-- reachable both via my_business_ids() (owner) and my_staff_business_ids()
-- (staff) as two separate functions; here it's one function since a group
-- owner is always also expected to hold a GROUP_OWNER group_staff row
-- (enforced in application code at group-creation time), but the OR
-- clause is defence in depth in case that invariant is ever violated.
CREATE OR REPLACE FUNCTION my_group_ids()
RETURNS SETOF UUID AS $$
  SELECT id FROM business_groups WHERE owner_user_id = auth_user_id()
  UNION
  SELECT group_id FROM group_staff WHERE user_id = auth_user_id() AND is_active = true
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Business ids that are ACTIVE members of a group the caller has ANY
-- active group_staff role in — used ONLY by group-scoped tables below
-- (templates, announcements, documents, transfers) to let a group role
-- read/write group-level records that reference a member business. This
-- is deliberately NEVER used on `orders`, `customers`, `finance_*`,
-- `staff`, `payment_provider_*`, `accounting_*`, or any other sensitive
-- business table — those keep their existing RLS completely unchanged
-- (the Core Security Principle above).
CREATE OR REPLACE FUNCTION my_group_member_business_ids()
RETURNS SETOF UUID AS $$
  SELECT gm.business_id FROM group_memberships gm
  WHERE gm.status = 'ACTIVE' AND gm.group_id IN (SELECT my_group_ids())
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- The reverse direction: groups where a business the caller owns/staffs
-- is an ACTIVE member — lets a MEMBER BUSINESS (not just group staff) read
-- group-level content addressed to its group (templates, supplier
-- directory, documents, announcements) without granting it any group_staff
-- role. Actual WRITE authorisation for group content is still enforced in
-- the API layer against the caller's group_staff.role (this table's RLS,
-- like every table in this app, is the tenant/visibility boundary, not
-- the permission boundary — see lib/permissions.ts's established
-- convention, mirrored here by lib/groups/permissions.ts).
CREATE OR REPLACE FUNCTION my_active_member_group_ids()
RETURNS SETOF UUID AS $$
  SELECT gm.group_id FROM group_memberships gm
  WHERE gm.status = 'ACTIVE'
    AND (gm.business_id IN (SELECT my_business_ids()) OR gm.business_id IN (SELECT my_staff_business_ids()))
$$ LANGUAGE sql STABLE SECURITY DEFINER;

DROP POLICY IF EXISTS "business_groups_member" ON business_groups;
CREATE POLICY "business_groups_member" ON business_groups
  FOR ALL USING (id IN (SELECT my_group_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "group_regions_member" ON group_regions;
CREATE POLICY "group_regions_member" ON group_regions
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR is_super_admin());

DROP POLICY IF EXISTS "group_staff_member" ON group_staff;
CREATE POLICY "group_staff_member" ON group_staff
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR user_id = auth_user_id() OR is_super_admin());

-- A business's own owner/staff must be able to see (and respond to) an
-- invite addressed to their business, even before they've accepted it —
-- so this policy is the union of "I'm in the group" and "this is my
-- business" (mirroring the exact my_business_ids()/my_staff_business_ids()
-- pattern), never "same group = access" on anything beyond this linkage
-- row itself.
DROP POLICY IF EXISTS "group_memberships_visible" ON group_memberships;
CREATE POLICY "group_memberships_visible" ON group_memberships
  FOR ALL USING (
    group_id IN (SELECT my_group_ids())
    OR business_id IN (SELECT my_business_ids())
    OR business_id IN (SELECT my_staff_business_ids())
    OR is_super_admin()
  );

-- ----------------------------------------------------------------------------
-- M21-M30 — shared menu templates. TEMPLATE vs LIVE menu stay structurally
-- distinct (M23): a template item is never a menu_items row itself. Price
-- policy is per-item (M25/M57): REQUIRED (business must adopt the price),
-- RECOMMENDED (shown as a suggestion only), BUSINESS_CONTROLLED (business
-- sets their own, template value is informational only).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_menu_templates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  policy      TEXT NOT NULL DEFAULT 'GROUP_DEFAULT_BUSINESS_CAN_OVERRIDE' CHECK (policy IN ('GROUP_LOCKED', 'GROUP_DEFAULT_BUSINESS_CAN_OVERRIDE', 'BUSINESS_CONTROLLED')),
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_menu_templates ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS group_menu_template_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id       UUID NOT NULL REFERENCES group_menu_templates(id) ON DELETE CASCADE,
  category          TEXT NOT NULL,
  name              TEXT NOT NULL,
  description       TEXT,
  allergens         TEXT[],
  recommended_price NUMERIC(10,2),
  price_policy      TEXT NOT NULL DEFAULT 'BUSINESS_CONTROLLED' CHECK (price_policy IN ('REQUIRED', 'RECOMMENDED', 'BUSINESS_CONTROLLED')),
  image_url         TEXT,
  sort_order        INT NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_menu_template_items ENABLE ROW LEVEL SECURITY;

-- M84 — versioning. Publishing a template snapshots it; a business always
-- knows which version it's currently applying and which (if any) newer
-- version is pending review — never silently rebased onto a newer
-- version's content.
CREATE TABLE IF NOT EXISTS group_menu_template_versions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id   UUID NOT NULL REFERENCES group_menu_templates(id) ON DELETE CASCADE,
  version_number INT NOT NULL,
  snapshot      JSONB NOT NULL, -- the full item list at publish time
  published_by  UUID REFERENCES users(id),
  published_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (template_id, version_number)
);
ALTER TABLE group_menu_template_versions ENABLE ROW LEVEL SECURITY;

-- M22/M56 — the central change workflow itself: propose -> affected
-- businesses -> impact preview (computed in the app layer from this row's
-- own data, never stored) -> authorised application. A row here is the
-- ONLY thing that can ever cause a business's live menu_items to change
-- from a template — never a direct, automatic write.
CREATE TABLE IF NOT EXISTS group_menu_template_applications (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id   UUID NOT NULL REFERENCES group_menu_templates(id) ON DELETE CASCADE,
  version_id    UUID REFERENCES group_menu_template_versions(id) ON DELETE SET NULL,
  business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  status        TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPLIED', 'REJECTED', 'SUPERSEDED')),
  proposed_by   UUID REFERENCES users(id),
  proposed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  applied_by    UUID REFERENCES users(id),
  applied_at    TIMESTAMPTZ,
  result        JSONB -- { items_created, items_updated, items_skipped_local_edit }
);
CREATE INDEX IF NOT EXISTS idx_group_menu_template_applications_business ON group_menu_template_applications(business_id, status);
ALTER TABLE group_menu_template_applications ENABLE ROW LEVEL SECURITY;

-- Links a live menu_items row back to the template item it was created
-- from, so a future re-apply can tell "this was never touched locally"
-- apart from "the business already customised this" (M23: local
-- price/availability/items preserved unless the template's own policy
-- says otherwise) — nullable, never populated for an item the business
-- created itself.
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS group_template_item_id UUID REFERENCES group_menu_template_items(id) ON DELETE SET NULL;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS group_template_version_applied INT;

DROP POLICY IF EXISTS "group_menu_templates_member" ON group_menu_templates;
CREATE POLICY "group_menu_templates_member" ON group_menu_templates
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "group_menu_template_items_member" ON group_menu_template_items;
CREATE POLICY "group_menu_template_items_member" ON group_menu_template_items
  FOR ALL USING (template_id IN (SELECT id FROM group_menu_templates WHERE group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids())) OR is_super_admin());
DROP POLICY IF EXISTS "group_menu_template_versions_member" ON group_menu_template_versions;
CREATE POLICY "group_menu_template_versions_member" ON group_menu_template_versions
  FOR ALL USING (template_id IN (SELECT id FROM group_menu_templates WHERE group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids())) OR is_super_admin());
-- A member business must see (and act on) applications addressed to IT,
-- even though it isn't itself "in the group" at the group_staff level.
DROP POLICY IF EXISTS "group_menu_template_applications_visible" ON group_menu_template_applications;
CREATE POLICY "group_menu_template_applications_visible" ON group_menu_template_applications
  FOR ALL USING (
    template_id IN (SELECT id FROM group_menu_templates WHERE group_id IN (SELECT my_group_ids()))
    OR business_id IN (SELECT my_business_ids())
    OR business_id IN (SELECT my_staff_business_ids())
    OR is_super_admin()
  );

-- The "impact preview" step (M22) needs a business to see the OTHER
-- member businesses' applications for the same template only as an
-- aggregate count in the app layer, never their content — so no further
-- policy is needed here; the API route computes that count server-side
-- from its own authorised group_staff context, not by relying on this
-- table's RLS to expose other businesses' rows to a business caller.

-- ----------------------------------------------------------------------------
-- M29-M30 — group preferred-supplier directory (names/categories only —
-- account numbers/pricing/contact stay in the existing, business-private
-- `supplier_records` table, untouched) and draft/bulk purchasing
-- proposals. A proposal NEVER creates a real purchase_orders row itself
-- (M30/M118: "do NOT automatically place supplier orders or create
-- liabilities") — a business converts a line into their own real PO
-- through the existing, unmodified purchase-order flow.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_preferred_suppliers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  category    TEXT,
  notes       TEXT,
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_preferred_suppliers ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS group_purchase_proposals (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  notes       TEXT,
  status      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PROPOSED', 'CLOSED')),
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_purchase_proposals ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS group_purchase_proposal_items (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id    UUID NOT NULL REFERENCES group_purchase_proposals(id) ON DELETE CASCADE,
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  stock_item_name TEXT NOT NULL,
  quantity       NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
  notes          TEXT,
  converted_to_po_id UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_purchase_proposal_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_preferred_suppliers_member" ON group_preferred_suppliers;
CREATE POLICY "group_preferred_suppliers_member" ON group_preferred_suppliers
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "group_purchase_proposals_member" ON group_purchase_proposals;
CREATE POLICY "group_purchase_proposals_member" ON group_purchase_proposals
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "group_purchase_proposal_items_visible" ON group_purchase_proposal_items;
CREATE POLICY "group_purchase_proposal_items_visible" ON group_purchase_proposal_items
  FOR ALL USING (
    proposal_id IN (SELECT id FROM group_purchase_proposals WHERE group_id IN (SELECT my_group_ids()))
    OR business_id IN (SELECT my_business_ids())
    OR business_id IN (SELECT my_staff_business_ids())
    OR is_super_admin()
  );

-- ----------------------------------------------------------------------------
-- M31-M35 — group documents vs business-private documents, and group
-- memory (AI-retrievable text) kept as a genuinely SEPARATE store from
-- Phase F's `business_memory` (which has a NOT NULL business_id and is
-- explicitly business-private) — never a shared table with a nullable
-- column, so there is no code path that could accidentally leak one into
-- the other. No file-upload/storage infrastructure exists anywhere in
-- apps/web today (confirmed by audit) — `url` is an external link
-- (a PDF/Drive/Docs URL the group already hosts), consistent with how
-- `businesses.logo_url`/`van.profile_image_url` already work, rather than
-- introducing new Supabase Storage bucket infrastructure for this phase.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_documents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id       UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  category       TEXT NOT NULL DEFAULT 'OTHER' CHECK (category IN ('MANUAL', 'SOP', 'TRAINING', 'SUPPLIER_LIST', 'MENU_STANDARD', 'OTHER')),
  url            TEXT NOT NULL,
  visibility     TEXT NOT NULL DEFAULT 'ALL' CHECK (visibility IN ('ALL', 'REGION', 'SELECTED')),
  region_id      UUID REFERENCES group_regions(id) ON DELETE SET NULL,
  created_by     UUID REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_documents ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS group_document_targets (
  document_id UUID NOT NULL REFERENCES group_documents(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, business_id)
);
ALTER TABLE group_document_targets ENABLE ROW LEVEL SECURITY;

-- M67/M73 — optional viewed/acknowledged tracking. Deliberately named
-- "acknowledged" not "certified"/"completed" anywhere in the app layer —
-- this table only ever proves someone opened/ack'd a link, never a
-- competency or compliance fact.
CREATE TABLE IF NOT EXISTS group_document_acknowledgements (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES group_documents(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id UUID REFERENCES businesses(id) ON DELETE SET NULL,
  acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_id, user_id)
);
ALTER TABLE group_document_acknowledgements ENABLE ROW LEVEL SECURITY;

-- M65/M70 — GROUP memory, distinct from BUSINESS memory. Same embedding
-- shape as `business_memory` (Phase F) so lib/memory/* helpers can be
-- reused for the embedding/search mechanics, but a genuinely separate
-- table/RLS scope — the AI's group-memory tool and business-memory tool
-- are two different functions querying two different tables, so neither
-- can ever leak into the other's results even by a coding mistake in one
-- shared query.
CREATE TABLE IF NOT EXISTS group_memory (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id        UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  created_by      UUID REFERENCES users(id),
  category        TEXT,
  title           TEXT,
  content         TEXT NOT NULL,
  embedding       VECTOR(512),
  embedding_model TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_memory ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION match_group_memory(p_group_id UUID, p_query_embedding VECTOR(512), p_limit INT DEFAULT 5)
RETURNS TABLE (id UUID, title TEXT, content TEXT, category TEXT, similarity FLOAT) AS $$
  SELECT id, title, content, category, 1 - (embedding <=> p_query_embedding) AS similarity
  FROM group_memory
  WHERE group_id = p_group_id AND embedding IS NOT NULL
  ORDER BY embedding <=> p_query_embedding
  LIMIT p_limit
$$ LANGUAGE sql STABLE;

-- M31-M35 — internal announcements. Kept entirely separate from customer
-- marketing (Phase I `campaigns`) — this is staff-facing only. Delivery
-- FANS OUT into the existing, unmodified `notifications` table (one row
-- per targeted user) so it shows up in the same NotificationCentre every
-- other alert already uses, rather than a parallel inbox — `data->>'kind'
-- = 'group_announcement'` distinguishes it there.
CREATE TABLE IF NOT EXISTS group_announcements (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id      UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  target_scope  TEXT NOT NULL DEFAULT 'ALL' CHECK (target_scope IN ('ALL', 'REGION', 'SELECTED')),
  region_id     UUID REFERENCES group_regions(id) ON DELETE SET NULL,
  created_by    UUID REFERENCES users(id),
  sent_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_announcements ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS group_announcement_targets (
  announcement_id UUID NOT NULL REFERENCES group_announcements(id) ON DELETE CASCADE,
  business_id     UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  PRIMARY KEY (announcement_id, business_id)
);
ALTER TABLE group_announcement_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_documents_visible" ON group_documents;
CREATE POLICY "group_documents_visible" ON group_documents
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "group_document_targets_visible" ON group_document_targets;
CREATE POLICY "group_document_targets_visible" ON group_document_targets
  FOR ALL USING (
    document_id IN (SELECT id FROM group_documents WHERE group_id IN (SELECT my_group_ids()))
    OR business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids())
    OR is_super_admin()
  );
DROP POLICY IF EXISTS "group_document_acknowledgements_own" ON group_document_acknowledgements;
CREATE POLICY "group_document_acknowledgements_own" ON group_document_acknowledgements
  FOR ALL USING (
    user_id = auth_user_id()
    OR document_id IN (SELECT id FROM group_documents WHERE group_id IN (SELECT my_group_ids()))
    OR is_super_admin()
  );
DROP POLICY IF EXISTS "group_memory_member" ON group_memory;
CREATE POLICY "group_memory_member" ON group_memory
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "group_announcements_visible" ON group_announcements;
CREATE POLICY "group_announcements_visible" ON group_announcements
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "group_announcement_targets_visible" ON group_announcement_targets;
CREATE POLICY "group_announcement_targets_visible" ON group_announcement_targets
  FOR ALL USING (
    announcement_id IN (SELECT id FROM group_announcements WHERE group_id IN (SELECT my_group_ids()))
    OR business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids())
    OR is_super_admin()
  );

-- ----------------------------------------------------------------------------
-- M36 — tag an event as group-sourced (participation stays explicit via
-- the EXISTING, unmodified event_applications flow per business — this
-- column is provenance only, never an auto-apply).
-- ----------------------------------------------------------------------------
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES business_groups(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- M54-M59 — inter-business stock transfers. A two-sided, auditable
-- workflow: A proposes -> B accepts -> real stock movements on BOTH sides
-- via the existing, unmodified apply_stock_movement() RPC (Phase C) —
-- never a silent cross-business quantity edit. `to_stock_item_id` is
-- resolved (and required) only at acceptance time, by business B matching
-- their own stock catalogue — this migration never invents or auto-creates
-- a stock item on B's behalf.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_stock_transfers (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id            UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  from_business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  to_business_id      UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  from_stock_item_id  UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  to_stock_item_id    UUID REFERENCES stock_items(id) ON DELETE SET NULL,
  quantity            NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
  status              TEXT NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'COMPLETED')),
  notes               TEXT,
  proposed_by         UUID REFERENCES users(id),
  responded_by        UUID REFERENCES users(id),
  idempotency_key     TEXT NOT NULL UNIQUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at        TIMESTAMPTZ,
  completed_at        TIMESTAMPTZ,
  CHECK (from_business_id <> to_business_id)
);
CREATE INDEX IF NOT EXISTS idx_group_stock_transfers_business ON group_stock_transfers(from_business_id, to_business_id);
ALTER TABLE group_stock_transfers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_stock_transfers_visible" ON group_stock_transfers;
CREATE POLICY "group_stock_transfers_visible" ON group_stock_transfers
  FOR ALL USING (
    from_business_id IN (SELECT my_business_ids()) OR from_business_id IN (SELECT my_staff_business_ids())
    OR to_business_id IN (SELECT my_business_ids()) OR to_business_id IN (SELECT my_staff_business_ids())
    OR group_id IN (SELECT my_group_ids())
    OR is_super_admin()
  );

-- ----------------------------------------------------------------------------
-- M99 — optional group goals, same shape as Phase K's business_goals
-- (never a punitive ranking — a target, nothing more).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_goals (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id      UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  goal_type     TEXT NOT NULL CHECK (goal_type IN ('revenue', 'wastage_ceiling_pct', 'hygiene_completion_pct', 'repeat_customer_rate_pct')),
  period        TEXT NOT NULL DEFAULT 'monthly' CHECK (period IN ('weekly', 'monthly')),
  target_value  NUMERIC(12,2) NOT NULL,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_by    UUID REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_goals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_goals_member" ON group_goals;
CREATE POLICY "group_goals_member" ON group_goals
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids()) OR is_super_admin());

-- ----------------------------------------------------------------------------
-- M48-M53 — group marketing proposals. A proposal is only ever a shared
-- DRAFT — each participating business resolves its OWN audience from its
-- OWN CRM/consent (never a shared/merged customer list) and sends through
-- the EXISTING, unmodified campaign confirm flow (app/api/crm/campaigns/
-- [id]/confirm) — this table never sends anything itself, and never
-- stores a customer list.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_campaign_proposals (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  message_draft TEXT,
  status       TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PROPOSED', 'CLOSED')),
  created_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE group_campaign_proposals ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS group_campaign_participants (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id  UUID NOT NULL REFERENCES group_campaign_proposals(id) ON DELETE CASCADE,
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DECLINED', 'CAMPAIGN_CREATED')),
  campaign_id  UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  responded_at TIMESTAMPTZ,
  UNIQUE (proposal_id, business_id)
);
ALTER TABLE group_campaign_participants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_campaign_proposals_member" ON group_campaign_proposals;
CREATE POLICY "group_campaign_proposals_member" ON group_campaign_proposals
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR group_id IN (SELECT my_active_member_group_ids()) OR is_super_admin());
DROP POLICY IF EXISTS "group_campaign_participants_visible" ON group_campaign_participants;
CREATE POLICY "group_campaign_participants_visible" ON group_campaign_participants
  FOR ALL USING (
    proposal_id IN (SELECT id FROM group_campaign_proposals WHERE group_id IN (SELECT my_group_ids()))
    OR business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids())
    OR is_super_admin()
  );

-- ----------------------------------------------------------------------------
-- M77-M84 — generic bulk-operation tracking, reused by every bulk action
-- in this phase (template apply, announcement send, price-policy push).
-- `idempotency_key` makes a retried trigger a no-op, not a re-run;
-- per-business results always show succeeded/failed/skipped/reason (M78).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_bulk_operations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id        UUID NOT NULL REFERENCES business_groups(id) ON DELETE CASCADE,
  operation_type  TEXT NOT NULL CHECK (operation_type IN ('APPLY_MENU_TEMPLATE', 'SEND_ANNOUNCEMENT', 'PUSH_PRICE_POLICY')),
  reference_id    UUID, -- the template/announcement id this bulk run is for
  status          TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED')),
  initiated_by    UUID REFERENCES users(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ
);
ALTER TABLE group_bulk_operations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_bulk_operations_member" ON group_bulk_operations;
CREATE POLICY "group_bulk_operations_member" ON group_bulk_operations
  FOR ALL USING (group_id IN (SELECT my_group_ids()) OR is_super_admin());

CREATE TABLE IF NOT EXISTS group_bulk_operation_results (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_id UUID NOT NULL REFERENCES group_bulk_operations(id) ON DELETE CASCADE,
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  status       TEXT NOT NULL CHECK (status IN ('SUCCEEDED', 'FAILED', 'SKIPPED')),
  reason       TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (operation_id, business_id)
);
ALTER TABLE group_bulk_operation_results ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_bulk_operation_results_visible" ON group_bulk_operation_results;
CREATE POLICY "group_bulk_operation_results_visible" ON group_bulk_operation_results
  FOR ALL USING (
    operation_id IN (SELECT id FROM group_bulk_operations WHERE group_id IN (SELECT my_group_ids()))
    OR business_id IN (SELECT my_business_ids()) OR business_id IN (SELECT my_staff_business_ids())
    OR is_super_admin()
  );


-- ======================================================================
-- 20240062_phase_n_hardening.sql
-- ======================================================================
-- ============================================================================
-- PHASE N — production hardening. One narrow, additive, non-destructive fix
-- found during the RLS coverage audit: order_number_counters (added in
-- 20240034) never had RLS enabled. Every write to it goes through
-- generate_order_number(), a SECURITY DEFINER trigger function — no
-- application code touches this table directly — so leaving RLS off meant
-- Supabase's PostgREST layer exposed it to the anon/authenticated roles'
-- default grants with no row-level restriction at all: anyone holding the
-- public anon key (present in every browser bundle, by design) could read
-- or write order_number_counters directly over the REST API, bypassing the
-- trigger and potentially corrupting/duplicating daily order numbers.
--
-- This migration only enables RLS with zero policies, which is a pure
-- restriction (default-deny for anon/authenticated; the SECURITY DEFINER
-- function and the service-role admin client are unaffected since neither
-- goes through RLS) — it cannot break any existing read/write path.
-- ============================================================================

ALTER TABLE order_number_counters ENABLE ROW LEVEL SECURITY;


-- ======================================================================
-- 20240063_phase_b_ai_cost_tracking.sql
-- ======================================================================
-- ============================================================================
-- PHASE B — AI usage/cost tracking
-- ============================================================================
-- One row per Anthropic API call across every FoodTaxi AI feature (WhatsApp
-- order parsing, menu/brand/schedule scans, business assistant, event
-- discovery, finance document extraction, lead enrichment). Written by the
-- app's admin client right after each call resolves (success or failure),
-- never by the client/browser — so this table only ever sees server-side
-- writes, same trust model as automation_runs (20240051).
--
-- Costs here are ESTIMATES computed from a hand-maintained $/token table
-- (see lib/ai/pricing.ts), not a mirror of Anthropic's actual invoice — the
-- model ids in use are too new for any public pricing API to resolve
-- reliably. Good enough for relative cost/feature comparison and spend
-- trends, not for finance reconciliation.
-- ============================================================================

CREATE TABLE IF NOT EXISTS ai_usage_log (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feature               TEXT NOT NULL,              -- e.g. 'whatsapp_order_parse', 'menu_scan'
  model                 TEXT NOT NULL,               -- the model that actually served the call (message.model), not just the one requested — matters when a fallback kicked in
  input_tokens          INTEGER NOT NULL DEFAULT 0,
  output_tokens         INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens     INTEGER NOT NULL DEFAULT 0,
  cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd    NUMERIC(10, 6) NOT NULL DEFAULT 0,
  latency_ms            INTEGER NOT NULL DEFAULT 0,
  business_id           UUID REFERENCES businesses(id) ON DELETE SET NULL,  -- nullable: some features (e.g. admin-only event discovery) have no business context
  success               BOOLEAN NOT NULL DEFAULT true,
  error_message         TEXT,                        -- SDK/HTTP error text only (never request/response bodies, never API keys)
  created_at            TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_log_created_at ON ai_usage_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_log_feature ON ai_usage_log(feature);
CREATE INDEX IF NOT EXISTS idx_ai_usage_log_business ON ai_usage_log(business_id);

ALTER TABLE ai_usage_log ENABLE ROW LEVEL SECURITY;

-- Platform-wide AI spend is the SaaS owner's cost, not any one business's —
-- only super_admin can read it. All writes go through the admin (service
-- role) client, which bypasses RLS entirely, so no insert policy is needed.
DROP POLICY IF EXISTS "ai_usage_log_super_admin_read" ON ai_usage_log;
CREATE POLICY "ai_usage_log_super_admin_read" ON ai_usage_log
  FOR SELECT USING (is_super_admin());


-- ======================================================================
-- 20240064_founding_referrals_and_subscription_lockdown.sql
-- ======================================================================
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


-- ======================================================================
-- 20240068_stop_alerts.sql
-- ======================================================================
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


COMMIT;
