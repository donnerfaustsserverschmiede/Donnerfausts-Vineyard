import test from 'node:test';
import assert from 'node:assert/strict';
import {createFamilyInventory,familyInventoryPermission,createFamilyGameTrades,familyGameCashPermission,createFamilyGameCash} from './family-inventory.mjs';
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

test('game trade refuses unauthorized actors and invalid bookings before database access',async()=>{
 const service=createFamilyGameTrades({query:async()=>assert.fail('unexpected query'),batch:async()=>assert.fail('unexpected batch')});
 const valid={p_inventory_id:'example',p_direction:'Einkauf',p_quantity:2,p_unit_cents:125,p_booking_id:'12345678-1234-1234-1234-123456789012'};
 for(const actor of [null,{role_key:'barrelworker'},{role_key:'master',must_change_password:true}]){
  await assert.rejects(()=>service.overview(actor),/Keine Berechtigung/);
  await assert.rejects(()=>service.book(actor,valid),/Keine Berechtigung/);
 }
 for(const change of [{p_quantity:0},{p_quantity:1.5},{p_unit_cents:-1},{p_direction:'invalid'},{p_booking_id:'bad'}]){
  await assert.rejects(()=>service.book({role_key:'master'}, {...valid,...change}),/Ungültige Spielbuchung/);
 }
});
test('game trade records price and opposite stock deltas in one batch without touching company tables',async()=>{
 const batches=[];
 const service=createFamilyGameTrades({batch:async statements=>{batches.push(statements);return statements.map((s,i)=>({results:i===statements.length-2?[{id:'confirmed'}]:[]}));}});
 const actor={role_key:'covenant',user_id:'u1',display_name:'Test'};
 for(const direction of ['Einkauf','Verkauf']){
  const result=await service.book(actor,{p_inventory_id:'item1',p_direction:direction,p_quantity:2,p_unit_cents:125,p_booking_id:'12345678-1234-1234-1234-123456789012'});
  assert.equal(result.id,'confirmed');
  const st=batches.at(-1),delta=direction==='Einkauf'?2:-2;
  assert.equal(st[2].params[4],250);
  assert.deepEqual(st[3].params,[delta,'item1']);
  assert.ok(st[1].sql.includes('quantity+?>=0'));
  assert.ok(st.every(s=>!/(vineyard_cashbook|vineyard_inventory|vineyard_trades)/.test(s.sql)));
 }
});

test('fictional cash role matrix',()=>{
 for(const role_key of ['master','council','leadership','covenant','barrelworker','unknown']){
  const a={role_key};
  assert.equal(familyGameCashPermission(a,'read'),['master','council','leadership','covenant'].includes(role_key));
  assert.equal(familyGameCashPermission(a,'Einzahlung'),['master','council','leadership','covenant'].includes(role_key));
  assert.equal(familyGameCashPermission(a,'Auszahlung'),['master','council'].includes(role_key));
  assert.equal(familyGameCashPermission({...a,must_change_password:true},'Einzahlung'),false);
 }
});
test('fictional cash denies unauthorized withdrawals and invalid amounts',async()=>{
 const service=createFamilyGameCash({query:async()=>assert.fail('unexpected query'),batch:async()=>assert.fail('unexpected batch')});
 const p={p_direction:'Auszahlung',p_amount_cents:100,p_booking_id:'12345678-1234-1234-1234-123456789012'};
 for(const role_key of ['leadership','covenant','barrelworker'])await assert.rejects(()=>service.book({role_key},p),/Keine Berechtigung/);
 await assert.rejects(()=>service.book({role_key:'council'},{...p,p_amount_cents:0}),/Ungültige Buchung/);
});

test('virtual inventory rejects unauthorized management and invalid adjustments',async()=>{
 const service=createFamilyInventory({batch:async()=>assert.fail('unexpected write')});
 const p={p_id:'item1',p_booking_id:'12345678-1234-1234-1234-123456789012',p_name:'Spielgegenstand',p_unit:'Stück'};
 for(const action of ['create','edit','delete'])await assert.rejects(()=>service.manage({role_key:'covenant'},{...p,p_action:action}),/Keine Berechtigung/);
 await assert.rejects(()=>service.manage({role_key:'barrelworker'},{...p,p_action:'adjust',p_delta:1,p_note:'Korrektur'}),/Keine Berechtigung/);
 await assert.rejects(()=>service.manage({role_key:'covenant'},{...p,p_action:'adjust',p_delta:0,p_note:'Korrektur'}),/Gültige Bestandsänderung/);
 await assert.rejects(()=>service.manage({role_key:'covenant'},{...p,p_action:'adjust',p_delta:1}),/Begründung/);
});
test('virtual inventory writes movements and history atomically and guards nonnegative stock',async()=>{
 let statements;
 const service=createFamilyInventory({batch:async s=>{statements=s;return s.map((x,i)=>({results:i===s.length-2?[{id:'confirmed'}]:[]}));}});
 const p={p_id:'item1',p_booking_id:'12345678-1234-1234-1234-123456789012',p_name:'Spielgegenstand',p_unit:'Stück',p_note:'Korrektur'};
 const result=await service.manage({role_key:'covenant',user_id:'u1'},{...p,p_action:'adjust',p_delta:-2});
 assert.equal(result.id,'confirmed');
 assert.ok(statements[1].sql.includes('quantity+?>=0'));
 assert.ok(statements[2].sql.includes('barrelworks_family_inventory_history'));
 assert.deepEqual(statements[3].params,[-2,'item1']);
 await service.manage({role_key:'council',user_id:'u1'},{...p,p_action:'delete'});
 assert.ok(statements[1].sql.includes('quantity=0'));
 assert.ok(statements[2].sql.includes('Gelöscht'));
 await service.manage({role_key:'leadership',user_id:'u1'},{...p,p_action:'edit'});
 assert.ok(statements[2].sql.includes('previous_name'));
 await service.manage({role_key:'master',user_id:'u1'},{...p,p_action:'create'});
 assert.ok(statements[1].sql.includes('VALUES(?,?,?,0)'));
 assert.ok(statements[2].sql.includes('Angelegt'));
});
test('virtual inventory history includes manual and automatic game movements',async()=>{
 let statements;
 const service=createFamilyInventory({batch:async s=>{statements=s;return [{results:[]},{results:[{count:210}]},{results:[]}];}});
 const result=await service.overview({role_key:'covenant'},{p_offset:100});
 assert.equal(result.can_manage,false);assert.equal(result.count,210);
 assert.ok(statements[2].sql.includes('UNION ALL'));
 assert.deepEqual(statements[2].params,[100,100]);
});
