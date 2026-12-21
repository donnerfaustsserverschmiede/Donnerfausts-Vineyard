import test from 'node:test';
import assert from 'node:assert/strict';
import {createFamilyInventory,familyInventoryPermission} from './family-inventory.mjs';
import {listGameRoutes} from './rp-routes.mjs';

for(const [name,read] of [
 ['inventory',(db,actor)=>createFamilyInventory(db).list(actor)],
 ['game directory',(db,actor)=>listGameRoutes(db,actor)]
]){
 test(name+' denies unauthorized actors before querying',async()=>{
  const db={query:async()=>{assert.fail('Unauthorized database access');}};
  for(const actor of [null,{}, {role_key:'barrelworker'},{role_key:'unknown'}]){
   await assert.rejects(()=>read(db,actor),/Keine Berechtigung/);
  }
 });
 test(name+' permits designated roles',async()=>{
  const expected=[{id:'example'}];
  const db={query:async()=>[{results:expected}]};
  for(const role_key of ['master','council','leadership','covenant']){
   assert.deepEqual(await read(db,{role_key}),expected);
  }
 });
}

test('virtual inventory permission matrix',()=>{
 for(const role_key of ['master','council','leadership','covenant','barrelworker','unknown']){
  const actor={role_key};
  for(const action of ['read','adjust'])assert.equal(familyInventoryPermission(actor,action),['master','council','leadership','covenant'].includes(role_key));
  for(const action of ['create','delete','edit'])assert.equal(familyInventoryPermission(actor,action),['master','council','leadership'].includes(role_key));
  assert.equal(familyInventoryPermission(actor,'unknown'),false);
 }
 assert.equal(familyInventoryPermission(null,'adjust'),false);
});
