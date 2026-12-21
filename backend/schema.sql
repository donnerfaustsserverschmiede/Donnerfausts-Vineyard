-- Empty D1 schema candidate, translated from the original metadata.
-- Number allocation must be implemented atomically in the backend.
-- Monetary precision and booking triggers require integration tests before deployment.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "vineyard_audit_log" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "actor_id" TEXT,
  "action" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "entity_id" TEXT,
  "details" TEXT NOT NULL DEFAULT '{}',
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_audit_log_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS "vineyard_cashbook" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "kind" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'Sonstiges',
  "description" TEXT NOT NULL,
  "created_by" TEXT,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "source_type" TEXT,
  "source_id" TEXT,
  CONSTRAINT vineyard_cashbook_amount_check CHECK ((amount > (0))),
  CONSTRAINT vineyard_cashbook_kind_check CHECK ((kind IN ('in', 'out'))),
  CONSTRAINT vineyard_cashbook_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS "vineyard_commission_payouts" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "employee_id" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "paid_by" TEXT NOT NULL,
  "paid_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "note" TEXT,
  "payment_source" TEXT NOT NULL DEFAULT 'Kasse',
  CONSTRAINT vineyard_commission_payouts_amount_check CHECK ((amount > (0))),
  CONSTRAINT vineyard_commission_payouts_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE RESTRICT,
  CONSTRAINT vineyard_commission_payouts_paid_by_fkey FOREIGN KEY (paid_by) REFERENCES vineyard_profiles(user_id) ON DELETE RESTRICT,
  CONSTRAINT vineyard_commission_payouts_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS "vineyard_customers" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "name" TEXT NOT NULL,
  "discount_percent" REAL NOT NULL DEFAULT 0,
  "active" INTEGER NOT NULL DEFAULT 1,
  "notes" TEXT NOT NULL DEFAULT '',
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_customers_discount_percent_check CHECK (((discount_percent >= (0)) AND (discount_percent <= (100)))),
  CONSTRAINT vineyard_customers_name_key UNIQUE (name),
  CONSTRAINT vineyard_customers_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS "vineyard_employee_credentials" (
  "employee_id" TEXT NOT NULL,
  "password_hash" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_employee_credentials_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE CASCADE,
  CONSTRAINT vineyard_employee_credentials_pkey PRIMARY KEY (employee_id)
);

CREATE TABLE IF NOT EXISTS "vineyard_employee_sessions" (
  "token_hash" TEXT NOT NULL,
  "employee_id" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_employee_sessions_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE CASCADE,
  CONSTRAINT vineyard_employee_sessions_pkey PRIMARY KEY (token_hash)
);

CREATE TABLE IF NOT EXISTS "vineyard_family_entries" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "company_key" TEXT NOT NULL,
  "entry_type" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "destination_account" TEXT NOT NULL,
  "period_start" TEXT NOT NULL,
  "balance_snapshot" REAL,
  "contribution_percent" REAL,
  "note" TEXT NOT NULL DEFAULT '',
  "created_by" TEXT,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_family_entries_amount_check CHECK ((amount > (0))),
  CONSTRAINT vineyard_family_entries_company_key_check CHECK ((company_key IN ('saloon', 'kebab', 'family'))),
  CONSTRAINT vineyard_family_entries_created_by_fkey FOREIGN KEY (created_by) REFERENCES vineyard_profiles(user_id),
  CONSTRAINT vineyard_family_entries_destination_account_check CHECK ((destination_account IN ('Familienkonto', 'Unternehmenskonto'))),
  CONSTRAINT vineyard_family_entries_entry_type_check CHECK ((entry_type IN ('deposit', 'withdrawal'))),
  CONSTRAINT vineyard_family_entries_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS "vineyard_family_settings" (
  "company_key" TEXT NOT NULL,
  "company_name" TEXT NOT NULL,
  "contribution_percent" REAL NOT NULL DEFAULT 0,
  "reported_balance" REAL NOT NULL DEFAULT 0,
  "report_period_start" TEXT,
  "reported_by" TEXT,
  "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_family_settings_company_key_check CHECK ((company_key IN ('saloon', 'kebab'))),
  CONSTRAINT vineyard_family_settings_contribution_percent_check CHECK (((contribution_percent >= (0)) AND (contribution_percent <= (100)))),
  CONSTRAINT vineyard_family_settings_pkey PRIMARY KEY (company_key),
  CONSTRAINT vineyard_family_settings_reported_balance_check CHECK ((reported_balance >= (0))),
  CONSTRAINT vineyard_family_settings_reported_by_fkey FOREIGN KEY (reported_by) REFERENCES vineyard_profiles(user_id)
);

CREATE TABLE IF NOT EXISTS "vineyard_inventory" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "item_name" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'Sonstiges',
  "quantity" REAL NOT NULL DEFAULT 0,
  "unit" TEXT NOT NULL DEFAULT 'Stück',
  "min_stock" REAL NOT NULL DEFAULT 0,
  "purchase_price" REAL NOT NULL DEFAULT 0,
  "sale_price" REAL NOT NULL DEFAULT 0,
  "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "updated_by" TEXT,
  "is_available" INTEGER NOT NULL DEFAULT 1,
  "is_branded" INTEGER NOT NULL DEFAULT 0,
  "owner_customer_id" TEXT,
  CONSTRAINT vineyard_inventory_category_check CHECK ((category IN ('Zutaten', 'Produkte'))),
  CONSTRAINT vineyard_inventory_owner_customer_id_fkey FOREIGN KEY (owner_customer_id) REFERENCES vineyard_customers(id) ON DELETE SET NULL,
  CONSTRAINT vineyard_inventory_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS "vineyard_inventory_movements" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "inventory_id" TEXT NOT NULL,
  "delta" REAL NOT NULL,
  "reason" TEXT NOT NULL,
  "created_by" TEXT,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_inventory_movements_inventory_id_fkey FOREIGN KEY (inventory_id) REFERENCES vineyard_inventory(id) ON DELETE CASCADE,
  CONSTRAINT vineyard_inventory_movements_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS "vineyard_invoice_items" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "invoice_id" TEXT NOT NULL,
  "inventory_id" TEXT,
  "item_name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "unit_price" REAL NOT NULL,
  "line_total" REAL GENERATED ALWAYS AS (quantity * unit_price) STORED,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_invoice_items_inventory_id_fkey FOREIGN KEY (inventory_id) REFERENCES vineyard_inventory(id),
  CONSTRAINT vineyard_invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES vineyard_invoices(id) ON DELETE CASCADE,
  CONSTRAINT vineyard_invoice_items_pkey PRIMARY KEY (id),
  CONSTRAINT vineyard_invoice_items_quantity_check CHECK ((quantity > (0))),
  CONSTRAINT vineyard_invoice_items_unit_price_check CHECK ((unit_price >= (0)))
);

CREATE TABLE IF NOT EXISTS "vineyard_invoices" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "invoice_number" TEXT NOT NULL,
  "invoice_type" TEXT NOT NULL,
  "partner_name" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'Offen',
  "created_by" TEXT NOT NULL,
  "share_token" TEXT NOT NULL DEFAULT (lower(hex(randomblob(24)))),
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "employee_id" TEXT,
  "commission_rate" REAL NOT NULL DEFAULT 0,
  "commission_amount" REAL NOT NULL DEFAULT 0,
  "customer_id" TEXT,
  CONSTRAINT vineyard_invoices_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES vineyard_customers(id) ON DELETE SET NULL,
  CONSTRAINT vineyard_invoices_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE SET NULL,
  CONSTRAINT vineyard_invoices_invoice_number_key UNIQUE (invoice_number),
  CONSTRAINT vineyard_invoices_invoice_type_check CHECK ((invoice_type IN ('Verkauf', 'Einkauf'))),
  CONSTRAINT vineyard_invoices_pkey PRIMARY KEY (id),
  CONSTRAINT vineyard_invoices_share_token_key UNIQUE (share_token),
  CONSTRAINT vineyard_invoices_status_check CHECK ((status IN ('Offen', 'Bezahlt', 'Storniert')))
);

CREATE TABLE IF NOT EXISTS "vineyard_order_items" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "order_id" TEXT NOT NULL,
  "inventory_id" TEXT,
  "item_name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "unit_price" REAL NOT NULL,
  "line_total" REAL GENERATED ALWAYS AS (quantity * unit_price) STORED,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_order_items_inventory_id_fkey FOREIGN KEY (inventory_id) REFERENCES vineyard_inventory(id) ON DELETE SET NULL,
  CONSTRAINT vineyard_order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES vineyard_orders(id) ON DELETE CASCADE,
  CONSTRAINT vineyard_order_items_pkey PRIMARY KEY (id),
  CONSTRAINT vineyard_order_items_quantity_check CHECK ((quantity > (0))),
  CONSTRAINT vineyard_order_items_unit_price_check CHECK ((unit_price >= (0)))
);

CREATE TABLE IF NOT EXISTS "vineyard_orders" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "order_number" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'Eingegangen',
  "customer_name" TEXT NOT NULL,
  "customer_email" TEXT,
  "customer_phone" TEXT DEFAULT '',
  "customer_address" TEXT DEFAULT '',
  "customer_note" TEXT DEFAULT '',
  "employee_id" TEXT,
  "total" REAL NOT NULL DEFAULT 0,
  "commission_rate" REAL NOT NULL DEFAULT 30,
  "commission_amount" REAL NOT NULL DEFAULT 0,
  "customer_token" TEXT NOT NULL DEFAULT (lower(hex(randomblob(24)))),
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "accepted_at" TEXT,
  "completed_at" TEXT,
  "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "delivery_requested" INTEGER NOT NULL DEFAULT 0,
  "delivery_date" TEXT,
  "delivery_fee" REAL NOT NULL DEFAULT 0,
  "fulfillment_cashbook_id" TEXT,
  "created_by" TEXT,
  "customer_id" TEXT,
  "subtotal_before_discount" REAL NOT NULL DEFAULT 0,
  "customer_discount_percent" REAL NOT NULL DEFAULT 0,
  "completed_by" TEXT,
  CONSTRAINT vineyard_orders_commission_amount_check CHECK ((commission_amount >= (0))),
  CONSTRAINT vineyard_orders_commission_rate_check CHECK ((commission_rate >= (0))),
  CONSTRAINT vineyard_orders_completed_by_fkey FOREIGN KEY (completed_by) REFERENCES vineyard_profiles(user_id) ON DELETE SET NULL,
  CONSTRAINT vineyard_orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES vineyard_customers(id) ON DELETE SET NULL,
  CONSTRAINT vineyard_orders_customer_token_key UNIQUE (customer_token),
  CONSTRAINT vineyard_orders_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES vineyard_profiles(user_id) ON DELETE SET NULL,
  CONSTRAINT vineyard_orders_order_number_key UNIQUE (order_number),
  CONSTRAINT vineyard_orders_pkey PRIMARY KEY (id),
  CONSTRAINT vineyard_orders_status_check CHECK ((status IN ('Eingegangen', 'In Bearbeitung', 'Abhol-/Versandbereit', 'Bestellung abgeschlossen', 'Lieferung abgeschlossen', 'Storniert'))),
  CONSTRAINT vineyard_orders_total_check CHECK ((total >= (0)))
);

CREATE TABLE IF NOT EXISTS "vineyard_profiles" (
  "user_id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "display_name" TEXT NOT NULL,
  "first_name" TEXT,
  "last_name" TEXT,
  "email" TEXT,
  "role_key" TEXT NOT NULL DEFAULT 'mitarbeiter',
  "active" INTEGER NOT NULL DEFAULT 1,
  "phone" TEXT,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "must_change_password" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT vineyard_profiles_pkey PRIMARY KEY (user_id),
  CONSTRAINT vineyard_profiles_role_key_fkey FOREIGN KEY (role_key) REFERENCES vineyard_roles(key)
);

CREATE TABLE IF NOT EXISTS "vineyard_recipe_items" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "recipe_id" TEXT NOT NULL,
  "inventory_id" TEXT NOT NULL,
  "quantity" REAL NOT NULL,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_recipe_items_inventory_id_fkey FOREIGN KEY (inventory_id) REFERENCES vineyard_inventory(id) ON DELETE RESTRICT,
  CONSTRAINT vineyard_recipe_items_pkey PRIMARY KEY (id),
  CONSTRAINT vineyard_recipe_items_quantity_check CHECK ((quantity > (0))),
  CONSTRAINT vineyard_recipe_items_recipe_id_fkey FOREIGN KEY (recipe_id) REFERENCES vineyard_recipes(id) ON DELETE CASCADE,
  CONSTRAINT vineyard_recipe_items_recipe_id_inventory_id_key UNIQUE (recipe_id, inventory_id)
);

CREATE TABLE IF NOT EXISTS "vineyard_recipes" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "output_inventory_id" TEXT NOT NULL,
  "output_quantity" REAL NOT NULL,
  "active" INTEGER NOT NULL DEFAULT 1,
  "created_by" TEXT,
  "updated_by" TEXT,
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT vineyard_recipes_created_by_fkey FOREIGN KEY (created_by) REFERENCES vineyard_profiles(user_id),
  CONSTRAINT vineyard_recipes_name_check CHECK ((length(trim(name)) > 0)),
  CONSTRAINT vineyard_recipes_output_inventory_id_fkey FOREIGN KEY (output_inventory_id) REFERENCES vineyard_inventory(id) ON DELETE RESTRICT,
  CONSTRAINT vineyard_recipes_output_quantity_check CHECK ((output_quantity > (0))),
  CONSTRAINT vineyard_recipes_pkey PRIMARY KEY (id),
  CONSTRAINT vineyard_recipes_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES vineyard_profiles(user_id)
);

CREATE TABLE IF NOT EXISTS "vineyard_roles" (
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "permissions" TEXT NOT NULL DEFAULT '{}',
  "rank_order" INTEGER,
  "description" TEXT,
  "icon" TEXT,
  CONSTRAINT vineyard_roles_pkey PRIMARY KEY (key)
);

CREATE TABLE IF NOT EXISTS "vineyard_trades" (
  "id" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()%4)+1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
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
  "created_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "updated_at" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "customer_id" TEXT,
  "employee_id" TEXT,
  "commission_rate" REAL NOT NULL DEFAULT 0,
  "commission_amount" REAL NOT NULL DEFAULT 0,
  CONSTRAINT vineyard_trades_created_by_fkey FOREIGN KEY (created_by) REFERENCES vineyard_profiles(user_id) ON DELETE SET NULL,
  CONSTRAINT vineyard_trades_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES vineyard_customers(id) ON DELETE SET NULL,
  CONSTRAINT vineyard_trades_pkey PRIMARY KEY (id),
  CONSTRAINT vineyard_trades_quantity_check CHECK ((quantity > (0))),
  CONSTRAINT vineyard_trades_total_check CHECK ((total >= (0))),
  CONSTRAINT vineyard_trades_trade_type_check CHECK ((trade_type IN ('Einkauf', 'Verkauf'))),
  CONSTRAINT vineyard_trades_unit_price_check CHECK ((unit_price >= (0)))
);

CREATE TABLE IF NOT EXISTS barrelworks_sequences (name TEXT PRIMARY KEY, value INTEGER NOT NULL CHECK(value >= 0));
INSERT OR IGNORE INTO barrelworks_sequences(name,value) VALUES ('invoice',0),('order',0);

-- Transaction-local assertions: insert a failing value to abort a batch.
CREATE TABLE IF NOT EXISTS barrelworks_assertions (ok INTEGER NOT NULL CHECK(ok=1));
CREATE INDEX IF NOT EXISTS barrelworks_sessions_employee ON vineyard_employee_sessions(employee_id);
CREATE INDEX IF NOT EXISTS barrelworks_sessions_expiration ON vineyard_employee_sessions(expires_at);
CREATE INDEX IF NOT EXISTS barrelworks_order_items_order ON vineyard_order_items(order_id);
CREATE INDEX IF NOT EXISTS barrelworks_order_items_inventory ON vineyard_order_items(inventory_id);
CREATE INDEX IF NOT EXISTS barrelworks_orders_status ON vineyard_orders(status);
CREATE INDEX IF NOT EXISTS barrelworks_movements_inventory ON vineyard_inventory_movements(inventory_id);
CREATE INDEX IF NOT EXISTS barrelworks_invoice_items_invoice ON vineyard_invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS barrelworks_cashbook_source ON vineyard_cashbook(source_type,source_id);
CREATE UNIQUE INDEX IF NOT EXISTS barrelworks_order_cash_once ON vineyard_cashbook(source_id) WHERE source_type='order';
CREATE TRIGGER IF NOT EXISTS barrelworks_stock_nonnegative_insert BEFORE INSERT ON vineyard_inventory WHEN NEW.quantity<0 BEGIN SELECT RAISE(ABORT,'Bestand kann nicht negativ werden.'); END;
CREATE TRIGGER IF NOT EXISTS barrelworks_stock_nonnegative_update BEFORE UPDATE OF quantity ON vineyard_inventory WHEN NEW.quantity<0 BEGIN SELECT RAISE(ABORT,'Bestand kann nicht negativ werden.'); END;
CREATE TRIGGER IF NOT EXISTS barrelworks_inventory_category_guard BEFORE UPDATE OF category ON vineyard_inventory WHEN NEW.category IS NOT OLD.category AND (EXISTS(SELECT 1 FROM vineyard_recipe_items WHERE inventory_id=OLD.id) OR EXISTS(SELECT 1 FROM vineyard_recipes WHERE output_inventory_id=OLD.id)) BEGIN SELECT RAISE(ABORT,'Lagerartikel wird in einem Rezept verwendet.'); END;
CREATE TRIGGER IF NOT EXISTS barrelworks_recipe_output_insert BEFORE INSERT ON vineyard_recipes WHEN (SELECT category FROM vineyard_inventory WHERE id=NEW.output_inventory_id) IS NOT 'Produkte' BEGIN SELECT RAISE(ABORT,'Das Rezept-Ergebnis muss ein Produkt sein.'); END;
CREATE TRIGGER IF NOT EXISTS barrelworks_recipe_output_update BEFORE UPDATE OF output_inventory_id ON vineyard_recipes WHEN (SELECT category FROM vineyard_inventory WHERE id=NEW.output_inventory_id) IS NOT 'Produkte' BEGIN SELECT RAISE(ABORT,'Das Rezept-Ergebnis muss ein Produkt sein.'); END;
CREATE TRIGGER IF NOT EXISTS barrelworks_recipe_input_insert BEFORE INSERT ON vineyard_recipe_items WHEN NOT EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=NEW.inventory_id AND category IN ('Zutaten','Produkte')) BEGIN SELECT RAISE(ABORT,'Ungültige Rezeptzutat.'); END;
CREATE TRIGGER IF NOT EXISTS barrelworks_recipe_input_update BEFORE UPDATE OF inventory_id ON vineyard_recipe_items WHEN NOT EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=NEW.inventory_id AND category IN ('Zutaten','Produkte')) BEGIN SELECT RAISE(ABORT,'Ungültige Rezeptzutat.'); END;
