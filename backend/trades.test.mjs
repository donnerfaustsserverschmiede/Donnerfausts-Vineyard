import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createTrades} from './trades.mjs';
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 db.exec("INSERT INTO vineyard_roles(key,label,permissions) VALUES('master','Master','{\"trade_edit\":true,\"orders_manage\":true}'),('staff','Staff','{}'); INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES('m','Master','master'),('e','Employee','staff'); INSERT INTO vineyard_inventory(id,item_name,category,quantity,purchase_price,sale_price) VALUES('p','Product','Produkte',10,0,20),('i','Ingredient','Zutaten',2,5,0); INSERT INTO vineyard_customers(id,name,discount_percent) VALUES('c','Kunde',10)");
 const adapter={batch:async statements=>{db.exec('BEGIN');try{const results=statements.map(({sql,params=[]})=>({results:db.prepare(sql).all(...params)}));db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,trades:createTrades(adapter),a:{user_id:'m',role_key:'master',permissions:{trade_edit:true,orders_manage:true}}};
}
const sale={p_trade_type:'Verkauf',p_inventory_id:'p',p_quantity:2,p_employee_id:'e',p_customer_id:'c'};
test('trade sale books stock, cash, commission together; edit/delete reconcile',async()=>{
 const {db,trades,a}=setup();
 try{
  const x=await trades.save(a,sale);assert.equal(x.total,40);assert.equal(x.commission_amount,8);
  const stock=()=>db.prepare("SELECT quantity FROM vineyard_inventory WHERE id='p'").get().quantity;
  assert.equal(stock(),8);
  await assert.rejects(trades.save(a,{...sale,p_trade_id:x.id,p_quantity:11}));
  assert.equal(stock(),8);assert.equal(db.prepare('SELECT amount FROM vineyard_cashbook').get().amount,40);
  await trades.save(a,{...sale,p_trade_id:x.id,p_quantity:4});
  assert.equal(stock(),6);assert.equal(db.prepare('SELECT amount FROM vineyard_cashbook').get().amount,80);
  await trades.remove(a,x.id);
  assert.equal(stock(),10);assert.equal(db.prepare('SELECT count(*) n FROM vineyard_cashbook').get().n,0);
  assert.equal(db.prepare("SELECT sum(delta) total FROM vineyard_inventory_movements WHERE inventory_id='p'").get().total,0);
 }finally{db.close();}
});
test('purchase adds stock, payout protection and role checks prevent invalid corrections',async()=>{
 const {db,trades,a}=setup();
 try{
  const x=await trades.save(a,{p_trade_type:'Einkauf',p_inventory_id:'i',p_quantity:3});
  assert.equal(x.total,15);assert.equal(db.prepare("SELECT quantity FROM vineyard_inventory WHERE id='i'").get().quantity,5);
  assert.equal(db.prepare('SELECT kind FROM vineyard_cashbook').get().kind,'out');
  const sold=await trades.save(a,sale);
  db.exec("INSERT INTO vineyard_commission_payouts(employee_id,amount,paid_by) VALUES('e',8,'m')");
  await assert.rejects(trades.remove(a,sold.id));
  await assert.rejects(trades.assignCommission(a,{p_trade_id:sold.id,p_employee_id:'m'}));
  await assert.rejects(trades.save({...a,user_id:'e'},sale));
  assert.equal(db.prepare("SELECT quantity FROM vineyard_inventory WHERE id='p'").get().quantity,8);
 }finally{db.close();}
});
test('delivery validates database discount, books once per request and rolls back insufficient stock',async()=>{
 const {db,trades,a}=setup();
 try{
  const input={p_employee_id:'e',p_inventory_id:'p',p_quantity:2,p_customer_id:'c',p_subtotal:40,p_total:36,p_discount_percent:10};
  await assert.rejects(trades.delivery(a,{...input,p_total:40,p_discount_percent:0}));
  await assert.rejects(trades.delivery(a,{...input,p_quantity:11}));
  const r=await trades.delivery(a,input);
  assert.equal(r.status,'Lieferung abgeschlossen');assert.equal(r.delivery_requested,0);assert.match(r.order_number,/^L-/);assert.equal(r.total,36);
  assert.equal(db.prepare('SELECT line_total FROM vineyard_order_items').get().line_total,36);assert.equal(r.commission_amount,10.8);
  assert.equal(db.prepare('SELECT amount FROM vineyard_cashbook').get().amount,36);
  assert.equal(db.prepare("SELECT quantity FROM vineyard_inventory WHERE id='p'").get().quantity,8);
  assert.equal(db.prepare('SELECT count(*) n FROM vineyard_orders').get().n,1);
 }finally{db.close();}
});
