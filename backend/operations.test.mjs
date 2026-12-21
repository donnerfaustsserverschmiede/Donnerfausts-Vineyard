import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createOperations} from './operations.mjs';
import {createAuth,hashPassword} from './auth.mjs';
const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');
const permissions={employees_edit:true,inventory_edit:true,orders_manage:true,cash_edit:true};
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec(schema);
 for(const [key,rank] of [['master',11],['lead',10],['staff',1]])db.prepare('INSERT INTO vineyard_roles(key,label,rank_order,permissions) VALUES(?,?,?,?)').run(key,key,rank,JSON.stringify(key==='staff'?{}:permissions));
 for(const [key,role] of [['e1','master'],['e2','lead'],['e3','staff']])db.prepare('INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES(?,?,?)').run(key,key,role);
 const adapter={query:async(sql,params=[])=>[{results:db.prepare(sql).all(...params)}],batch:async statements=>{db.exec('BEGIN');try{const results=statements.map(({sql,params=[]})=>({results:db.prepare(sql).all(...params)}));db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,adapter,ops:createOperations(adapter),a:{user_id:'e1',role_key:'master',permissions}};
}
const stock={item_name:'Testprodukt',category:'Produkte',unit:'Stück',quantity:10,min_stock:2,purchase_price:0,sale_price:5,owner_customer_id:null};
test('inventory initial balance, corrections and insufficient stock rollback',async()=>{
 const {db,ops,a}=setup();
 try{
  const p=await ops.saveInventory(a,null,stock);
  await ops.adjustInventory(a,p.id,-3,'Verbrauch');
  await assert.rejects(ops.adjustInventory(a,p.id,-8,'Fehler'));
  assert.equal(db.prepare('SELECT quantity FROM vineyard_inventory').get().quantity,7);
  assert.equal(db.prepare('SELECT sum(delta) AS total FROM vineyard_inventory_movements').get().total,7);
  await ops.saveInventory(a,p.id,{...stock,quantity:8});
  assert.equal(db.prepare('SELECT sum(delta) AS total FROM vineyard_inventory_movements').get().total,8);
  await assert.rejects(ops.removeInventory(a,p.id));
  await assert.rejects(ops.availability({...a,permissions:{}},p.id,false));
  assert.equal((await ops.availability(a,p.id,false)).is_available,0);
 }finally{db.close();}
});
test('cash cannot modify linked transactions or impersonate actor',async()=>{
 const {db,ops,a}=setup();
 try{
  const p={kind:'in',amount:3.333,category:'Sonstiges',description:'Test',created_by:'e3'};
  const x=await ops.cash(a,'create',null,p);
  assert.equal(x.amount,3.33);assert.equal(x.created_by,'e1');
  db.prepare("UPDATE vineyard_cashbook SET source_type='order',source_id='o' WHERE id=?").run(x.id);
  await assert.rejects(ops.cash(a,'update',x.id,{...p,amount:50}));
  await assert.rejects(ops.cash(a,'delete',x.id));
  assert.equal(db.prepare('SELECT amount FROM vineyard_cashbook').get().amount,3.33);
  await assert.rejects(ops.cash({...a,user_id:'e3'},'create',null,p));
 }finally{db.close();}
});
test('customers may be disabled but referenced history cannot be deleted',async()=>{
 const {db,ops,a}=setup();
 try{
  const c=await ops.customer(a,'create',null,{name:'Firma',discount_percent:10,notes:''});
  const p=await ops.saveInventory(a,null,{...stock,owner_customer_id:c.id});
  await assert.rejects(ops.customer(a,'delete',c.id));
  await ops.customer(a,'toggle',c.id,{active:false});
  assert.equal(db.prepare('SELECT active FROM vineyard_customers').get().active,0);
  assert.equal(db.prepare('SELECT owner_customer_id FROM vineyard_inventory WHERE id=?').get(p.id).owner_customer_id,c.id);
  await assert.rejects(ops.customer(a,'update',c.id,{name:'Firma',discount_percent:101}));
 }finally{db.close();}
});
test('employee changes respect rank, protect master, revoke credentials and preserve history',async()=>{
 const {db,adapter,ops,a}=setup();
 try{
  const lead={...a,user_id:'e2',role_key:'lead'};
  await assert.rejects(ops.employee(lead,{p_action:'delete',p_employee_id:'e1'}));
  await assert.rejects(ops.employee(a,{p_action:'create',p_display_name:'New master',p_role_key:'master',p_password:'test-password-123'}));
  const e=await ops.employee(a,{p_action:'create',p_display_name:'New staff',p_first_name:'New',p_last_name:'Staff',p_email:'staff@example.test',p_role_key:'staff',p_password:'test-password-123'});
  const auth=createAuth(adapter);
  const token=await auth.login('staff@example.test','test-password-123');assert.ok(token);
  await assert.rejects(ops.employee(lead,{p_action:'update',p_employee_id:e.user_id,p_display_name:'New staff',p_first_name:'New',p_last_name:'Staff',p_email:'staff@example.test',p_role_key:'lead'}));
  await ops.employee(lead,{p_action:'update',p_employee_id:e.user_id,p_display_name:'Staff renamed',p_first_name:'Staff',p_last_name:'Renamed',p_email:'staff@example.test',p_role_key:'staff',p_password:'new-test-password'});
  assert.equal(await auth.actor(token),null);assert.equal(await auth.login(e.user_id,'test-password-123'),null);
  const next=await auth.login('staff@example.test','new-test-password');assert.ok(next);
  await ops.employee(a,{p_action:'delete',p_employee_id:e.user_id});
  assert.equal(await auth.actor(next),null);
  assert.equal(db.prepare('SELECT active FROM vineyard_profiles WHERE user_id=?').get(e.user_id).active,0);
  assert.equal(db.prepare("SELECT count(*) n FROM vineyard_profiles WHERE role_key='master'").get().n,1);
 }finally{db.close();}
});
test('public invoice returns only approved fields and rejects canceled/invalid tokens',async()=>{
 const {db,ops}=setup();
 try{
  const t='a'.repeat(48);
  db.prepare("INSERT INTO vineyard_invoices(id,invoice_number,invoice_type,partner_name,created_by,share_token) VALUES('inv','RE-1','Verkauf','Kunde','e1',?)").run(t);
  db.exec("INSERT INTO vineyard_invoice_items(invoice_id,item_name,unit,quantity,unit_price) VALUES('inv','Test','Stück',2,3)");
  const r=await ops.publicInvoice(t);
  assert.equal(r.invoice.invoice_number,'RE-1');assert.equal(r.items[0].line_total,6);
  assert.equal('share_token' in r.invoice,false);assert.equal('created_by' in r.invoice,false);
  assert.equal(await ops.publicInvoice('bad'),null);
  db.exec("UPDATE vineyard_invoices SET status='Storniert' WHERE id='inv'");
  assert.equal(await ops.publicInvoice(t),null);
 }finally{db.close();}
});
