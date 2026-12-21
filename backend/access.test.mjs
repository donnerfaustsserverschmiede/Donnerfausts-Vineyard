import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canReadTable,assertReadTable} from './access.mjs';
test('anonymous access is denied',()=>assert.equal(canReadTable(null,'vineyard_inventory'),false));
test('permissions are explicit and isolated',()=>{
 const actor={permissions:{inventory_view:true,cash_view:false}};
 assert.equal(canReadTable(actor,'vineyard_inventory'),true);
 assert.equal(canReadTable(actor,'vineyard_cashbook'),false);
 assert.throws(()=>assertReadTable(actor,'vineyard_family_entries'));
});
test('credentials, sessions and arbitrary identifiers are never exposed',()=>{
 const actor={permissions:{admin_access:true,employees_view:true,inventory_view:true}};
 for(const table of ['vineyard_employee_credentials','vineyard_employee_sessions','sqlite_schema','__proto__','constructor','vineyard_inventory; SELECT 1'])assert.equal(canReadTable(actor,table),false);
});
test('truthy non-boolean permission is denied',()=>assert.equal(canReadTable({permissions:{inventory_view:'true'}},'vineyard_inventory'),false));
