-- DRAFT ONLY: column layout; constraints, defaults, indexes and authorization pending.
-- Do not deploy until validated. No business records included.

CREATE TABLE IF NOT EXISTS "vineyard_audit_log" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "actor_id" TEXT,
  "action" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "entity_id" TEXT,
  "details" TEXT NOT NULL,
  "created_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_cashbook" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "kind" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "category" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "created_by" TEXT,
  "created_at" TEXT NOT NULL,
  "source_type" TEXT,
  "source_id" TEXT
);

CREATE TABLE IF NOT EXISTS "vineyard_commission_payouts" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "employee_id" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "paid_by" TEXT NOT NULL,
  "paid_at" TEXT NOT NULL,
  "note" TEXT,
  "payment_source" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_customers" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "name" TEXT NOT NULL,
  "discount_percent" REAL NOT NULL,
  "active" INTEGER NOT NULL,
  "notes" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_employee_credentials" (
  "employee_id" TEXT NOT NULL,
  "password_hash" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_employee_sessions" (
  "token_hash" TEXT NOT NULL,
  "employee_id" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL,
  "created_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_family_entries" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "company_key" TEXT NOT NULL,
  "entry_type" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "destination_account" TEXT NOT NULL,
  "period_start" TEXT NOT NULL,
  "balance_snapshot" REAL,
  "contribution_percent" REAL,
  "note" TEXT NOT NULL,
  "created_by" TEXT,
  "created_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_family_settings" (
  "company_key" TEXT NOT NULL,
  "company_name" TEXT NOT NULL,
  "contribution_percent" REAL NOT NULL,
  "reported_balance" REAL NOT NULL,
  "report_period_start" TEXT,
  "reported_by" TEXT,
  "updated_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_inventory" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "item_name" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "unit" TEXT NOT NULL,
  "min_stock" REAL NOT NULL,
  "purchase_price" REAL NOT NULL,
  "sale_price" REAL NOT NULL,
  "updated_at" TEXT NOT NULL,
  "updated_by" TEXT,
  "is_available" INTEGER NOT NULL,
  "is_branded" INTEGER NOT NULL,
  "owner_customer_id" TEXT
);

CREATE TABLE IF NOT EXISTS "vineyard_inventory_movements" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "inventory_id" TEXT NOT NULL,
  "delta" REAL NOT NULL,
  "reason" TEXT NOT NULL,
  "created_by" TEXT,
  "created_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_invoice_items" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "invoice_id" TEXT NOT NULL,
  "inventory_id" TEXT,
  "item_name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "unit_price" REAL NOT NULL,
  "line_total" REAL,
  "created_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_invoices" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "invoice_number" TEXT NOT NULL,
  "invoice_type" TEXT NOT NULL,
  "partner_name" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "created_by" TEXT NOT NULL,
  "share_token" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "employee_id" TEXT,
  "commission_rate" REAL NOT NULL,
  "commission_amount" REAL NOT NULL,
  "customer_id" TEXT
);

CREATE TABLE IF NOT EXISTS "vineyard_order_items" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "order_id" TEXT NOT NULL,
  "inventory_id" TEXT,
  "item_name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "unit_price" REAL NOT NULL,
  "line_total" REAL,
  "created_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_orders" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "order_number" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "customer_name" TEXT NOT NULL,
  "customer_email" TEXT,
  "customer_phone" TEXT,
  "customer_address" TEXT,
  "customer_note" TEXT,
  "employee_id" TEXT,
  "total" REAL NOT NULL,
  "commission_rate" REAL NOT NULL,
  "commission_amount" REAL NOT NULL,
  "customer_token" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "accepted_at" TEXT,
  "completed_at" TEXT,
  "updated_at" TEXT NOT NULL,
  "delivery_requested" INTEGER NOT NULL,
  "delivery_date" TEXT,
  "delivery_fee" REAL NOT NULL,
  "fulfillment_cashbook_id" TEXT,
  "created_by" TEXT,
  "customer_id" TEXT,
  "subtotal_before_discount" REAL NOT NULL,
  "customer_discount_percent" REAL NOT NULL,
  "completed_by" TEXT
);

CREATE TABLE IF NOT EXISTS "vineyard_profiles" (
  "user_id" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  "role_key" TEXT NOT NULL,
  "active" INTEGER NOT NULL,
  "phone" TEXT,
  "created_at" TEXT NOT NULL,
  "must_change_password" INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_recipe_items" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "recipe_id" TEXT NOT NULL,
  "inventory_id" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "created_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_recipes" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "output_inventory_id" TEXT NOT NULL,
  "output_quantity" REAL NOT NULL,
  "active" INTEGER NOT NULL,
  "created_by" TEXT,
  "updated_by" TEXT,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_roles" (
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "permissions" TEXT NOT NULL,
  "rank_order" INTEGER,
  "description" TEXT,
  "icon" TEXT
);

CREATE TABLE IF NOT EXISTS "vineyard_trades" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "trade_type" TEXT NOT NULL,
  "inventory_id" TEXT NOT NULL,
  "item_name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "unit_price" REAL NOT NULL,
  "total" REAL NOT NULL,
  "inventory_movement_id" TEXT,
  "cashbook_id" TEXT,
  "created_by" TEXT,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "customer_id" TEXT,
  "employee_id" TEXT,
  "commission_rate" REAL NOT NULL,
  "commission_amount" REAL NOT NULL
);
