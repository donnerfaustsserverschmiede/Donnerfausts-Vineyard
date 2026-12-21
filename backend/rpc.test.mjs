import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createRpc} from './rpc.mjs';
import {hashPassword} from './auth.mjs';
test('allowlisted RPCs separate public projections and authenticated authorization',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  db.exec("INSERT INTO vineyard_roles(key,label,rank_order,permissions) VALUES('master','Master',11,'{\"inventory_edit\":true,\"orders_manage\":true}'),('staff','Mitarbeiter',1,'{}'); INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES('e1','Master','master'),('e2','Staff','staff'); INSERT INTO vineyard_customers(id,name,notes) VALUES('internal-owner','Privatkunde','Interne Daten'); INSERT INTO vineyard_inventory(id,item_name,category,quantity,sale_price,owner_customer_id) VALUES('p1','Produkt','Produkte',3,5,'internal-owner');");
  const adapter={query:async(sql,params=[])=>[{results:db.prepare(sql).all(...params)}],batch:async statements=>{db.exec('BEGIN');try{const results=statements.map(({sql,params=[]})=>({results:db.prepare(sql).all(...params)}));db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
  const pass=await hashPassword('test-password-123');
  db.prepare('INSERT INTO vineyard_employee_credentials(employee_id,password_hash) VALUES(?,?)').run('e1',pass);
  db.prepare('INSERT INTO vineyard_employee_credentials(employee_id,password_hash) VALUES(?,?)').run('e2',pass);
  const rpc=createRpc(adapter);
  const products=await rpc.invoke('vineyard_order_products');
  assert.equal(products[0].owner_customer_id,1);
  assert.equal('quantity' in products[0],false);
  assert.equal(JSON.stringify(products).includes('internal-owner'),false);
  await assert.rejects(rpc.invoke('vineyard_adjust_inventory',{p_inventory_id:'p1',p_delta:1,p_reason:'test',actor:{user_id:'e1'}}));
  const staff=await rpc.invoke('vineyard_check_employee_password',{p_employee_id:'e2',p_password:'test-password-123'});
  await assert.rejects(rpc.invoke('vineyard_adjust_inventory',{p_inventory_id:'p1',p_delta:1,p_reason:'test',actor_id:'e1'},staff));
  await assert.rejects(rpc.invoke('constructor',{},staff));
  await assert.rejects(rpc.read({table:'vineyard_employee_credentials',token:staff}));
  const master=await rpc.invoke('vineyard_check_employee_password',{p_employee_id:'Master',p_password:'test-password-123'});
  assert.equal(await rpc.invoke('vineyard_current_employee_id',{},master),'e1');
  const item=await rpc.invoke('vineyard_adjust_inventory',{p_inventory_id:'p1',p_delta:1,p_reason:'test',actor_id:'e2'},master);
  assert.equal(item.quantity,4);assert.equal(item.updated_by,'e1');
  db.exec("UPDATE vineyard_profiles SET must_change_password=1 WHERE user_id='e1'");
  await assert.rejects(rpc.invoke('vineyard_adjust_inventory',{p_inventory_id:'p1',p_delta:1,p_reason:'test'},master));
  await rpc.invoke('vineyard_revoke_employee_session',{},master);
  await assert.rejects(rpc.invoke('vineyard_current_employee_id',{},master));
 }finally{db.close();}
});
