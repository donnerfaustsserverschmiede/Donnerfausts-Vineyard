-- Draft: defaults, generated columns and integration tests pending.
-- Auth user references mapped to local employee profiles; validate before deployment.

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
  "source_id" TEXT,
  CHECK ((amount > (0))),
  CHECK ((kind IN ('in', 'out')))
);

CREATE TABLE IF NOT EXISTS "vineyard_commission_payouts" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "employee_id" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "paid_by" TEXT NOT NULL,
  "paid_at" TEXT NOT NULL,
  "note" TEXT,
  "payment_source" TEXT NOT NULL,
  CHECK ((amount > (0))),
  FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE RESTRICT,
  FOREIGN KEY (paid_by) REFERENCES vineyard_profiles(user_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS "vineyard_customers" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "name" TEXT NOT NULL,
  "discount_percent" REAL NOT NULL,
  "active" INTEGER NOT NULL,
  "notes" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  CHECK (((discount_percent >= (0)) AND (discount_percent <= (100)))),
  UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS "vineyard_employee_credentials" (
  "employee_id" TEXT NOT NULL,
  "password_hash" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE CASCADE,
  PRIMARY KEY (employee_id)
);

CREATE TABLE IF NOT EXISTS "vineyard_employee_sessions" (
  "token_hash" TEXT NOT NULL,
  "employee_id" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE CASCADE,
  PRIMARY KEY (token_hash)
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
  "created_at" TEXT NOT NULL,
  CHECK ((amount > (0))),
  CHECK ((company_key IN ('saloon', 'kebab', 'family'))),
  FOREIGN KEY (created_by) REFERENCES vineyard_profiles(user_id),
  CHECK ((destination_account IN ('Familienkonto', 'Unternehmenskonto'))),
  CHECK ((entry_type IN ('deposit', 'withdrawal')))
);

CREATE TABLE IF NOT EXISTS "vineyard_family_settings" (
  "company_key" TEXT NOT NULL,
  "company_name" TEXT NOT NULL,
  "contribution_percent" REAL NOT NULL,
  "reported_balance" REAL NOT NULL,
  "report_period_start" TEXT,
  "reported_by" TEXT,
  "updated_at" TEXT NOT NULL,
  CHECK ((company_key IN ('saloon', 'kebab'))),
  CHECK (((contribution_percent >= (0)) AND (contribution_percent <= (100)))),
  PRIMARY KEY (company_key),
  CHECK ((reported_balance >= (0))),
  FOREIGN KEY (reported_by) REFERENCES vineyard_profiles(user_id)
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
  "owner_customer_id" TEXT,
  CHECK ((category IN ('Zutaten', 'Produkte'))),
  FOREIGN KEY (owner_customer_id) REFERENCES vineyard_customers(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS "vineyard_inventory_movements" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "inventory_id" TEXT NOT NULL,
  "delta" REAL NOT NULL,
  "reason" TEXT NOT NULL,
  "created_by" TEXT,
  "created_at" TEXT NOT NULL,
  FOREIGN KEY (inventory_id) REFERENCES vineyard_inventory(id) ON DELETE CASCADE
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
  "created_at" TEXT NOT NULL,
  FOREIGN KEY (inventory_id) REFERENCES vineyard_inventory(id),
  FOREIGN KEY (invoice_id) REFERENCES vineyard_invoices(id) ON DELETE CASCADE,
  CHECK ((quantity > (0))),
  CHECK ((unit_price >= (0)))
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
  "customer_id" TEXT,
  FOREIGN KEY (customer_id) REFERENCES vineyard_customers(id) ON DELETE SET NULL,
  FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE SET NULL,
  UNIQUE (invoice_number),
  CHECK ((invoice_type IN ('Verkauf', 'Einkauf'))),
  UNIQUE (share_token),
  CHECK ((status IN ('Offen', 'Bezahlt', 'Storniert')))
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
  "created_at" TEXT NOT NULL,
  FOREIGN KEY (inventory_id) REFERENCES vineyard_inventory(id) ON DELETE SET NULL,
  FOREIGN KEY (order_id) REFERENCES vineyard_orders(id) ON DELETE CASCADE,
  CHECK ((quantity > (0))),
  CHECK ((unit_price >= (0)))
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
  "completed_by" TEXT,
  CHECK ((commission_amount >= (0))),
  CHECK ((commission_rate >= (0))),
  FOREIGN KEY (completed_by) REFERENCES vineyard_profiles(user_id) ON DELETE SET NULL,
  FOREIGN KEY (customer_id) REFERENCES vineyard_customers(id) ON DELETE SET NULL,
  UNIQUE (customer_token),
  FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE SET NULL,
  UNIQUE (order_number),
  CHECK ((status IN ('Eingegangen', 'In Bearbeitung', 'Abhol-/Versandbereit', 'Bestellung abgeschlossen', 'Lieferung abgeschlossen', 'Storniert'))),
  CHECK ((total >= (0)))
);

CREATE TABLE IF NOT EXISTS "vineyard_profiles" (
  "user_id" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  "role_key" TEXT NOT NULL,
  "active" INTEGER NOT NULL,
  "phone" TEXT,
  "created_at" TEXT NOT NULL,
  "must_change_password" INTEGER NOT NULL,
  PRIMARY KEY (user_id),
  FOREIGN KEY (role_key) REFERENCES vineyard_roles(key)
);

CREATE TABLE IF NOT EXISTS "vineyard_recipe_items" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "recipe_id" TEXT NOT NULL,
  "inventory_id" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "created_at" TEXT NOT NULL,
  FOREIGN KEY (inventory_id) REFERENCES vineyard_inventory(id) ON DELETE RESTRICT,
  CHECK ((quantity > (0))),
  FOREIGN KEY (recipe_id) REFERENCES vineyard_recipes(id) ON DELETE CASCADE,
  UNIQUE (recipe_id, inventory_id)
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
  "updated_at" TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES vineyard_profiles(user_id),
  CHECK ((length(trim(name)) > 0)),
  FOREIGN KEY (output_inventory_id) REFERENCES vineyard_inventory(id) ON DELETE RESTRICT,
  CHECK ((output_quantity > (0))),
  FOREIGN KEY (updated_by) REFERENCES vineyard_profiles(user_id)
);

CREATE TABLE IF NOT EXISTS "vineyard_roles" (
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "permissions" TEXT NOT NULL,
  "rank_order" INTEGER,
  "description" TEXT,
  "icon" TEXT,
  PRIMARY KEY (key)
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
  "commission_amount" REAL NOT NULL,
  FOREIGN KEY (created_by) REFERENCES vineyard_profiles(user_id) ON DELETE SET NULL,
  FOREIGN KEY (customer_id) REFERENCES vineyard_customers(id) ON DELETE SET NULL,
  CHECK ((quantity > (0))),
  CHECK ((total >= (0))),
  CHECK ((trade_type IN ('Einkauf', 'Verkauf'))),
  CHECK ((unit_price >= (0)))
);
