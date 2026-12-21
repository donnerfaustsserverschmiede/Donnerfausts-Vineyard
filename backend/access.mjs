// Internal table access policy. Mutations require dedicated business handlers.
const readPermissions=Object.freeze({
 vineyard_inventory:'inventory_view',
 vineyard_inventory_movements:'inventory_view',
 vineyard_recipes:'inventory_view',
 vineyard_recipe_items:'inventory_view',
 vineyard_cashbook:'cash_view',
 vineyard_orders:'orders_manage',
 vineyard_order_items:'orders_manage',
 vineyard_customers:'orders_manage',
 vineyard_invoices:'invoice_view',
 vineyard_invoice_items:'invoice_view',
 vineyard_family_entries:'family_access',
 vineyard_family_settings:'family_access',
 vineyard_audit_log:'admin_access',
 vineyard_profiles:'employees_view',
 vineyard_roles:'employees_view',
 vineyard_trades:'trade_edit',
 vineyard_commission_payouts:'invoice_view'
});
export function canReadTable(actor,table){
 return !!actor && Object.hasOwn(readPermissions,table) && actor.permissions?.[readPermissions[table]]===true;
}
export function assertReadTable(actor,table){
 if(!canReadTable(actor,table))throw new Error('Keine Berechtigung.');
}
