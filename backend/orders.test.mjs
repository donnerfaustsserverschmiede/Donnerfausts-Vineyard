import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createOrders} from './orders.mjs';
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 db.exec("INSERT INTO vineyard_roles(key,label,permissions) VALUES('master','Test','{\"orders_manage\":true}'); INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES('e1','Test','master'); INSERT INTO vineyard_inventory(id,item_name,category,quantity,sale_price) VALUES('p1','Testprodukt','Produkte',10,5);");
 const adapter={query:async(sql,params)=>[{results:db.prepare(sql).all(...params)}],batch:async(statements)=>{db.exec('BEGIN');try{const results=statements.map(({sql,params})=>({results:db.prepare(sql).all(...params)}));db.exec('COMMIT');return results;}catch(error){db.exec('ROLLBACK');throw error;}}};
 return {db,orders:createOrders(adapter),actor:{user_id:'e1',role_key:'master',permissions:{orders_manage:true}}};
}
const input=q=>({p_customer_name:'Testkunde',p_delivery_date:new Date(Date.now()+86400000).toISOString().slice(0,10),p_delivery_requested:true,p_items:[{inventory_id:'p1',quantity:q}]});
test('order acceptance and readiness do not book; completion books stock and cash once',async()=>{
 const {db,orders,actor}=setup();
 try{
 const o=await orders.create(input(4));
 assert.equal(o.total,22);assert.equal(o.delivery_fee,2);
 await orders.status(actor,o.id,'In Bearbeitung');
 await orders.status(actor,o.id,'Abhol-/Versandbereit');
 assert.equal(db.prepare("SELECT quantity FROM vineyard_inventory WHERE id='p1'").get().quantity,10);
 assert.equal(db.prepare('SELECT count(*) AS n FROM vineyard_cashbook').get().n,0);
 const complete=await orders.status(actor,o.id,'Bestellung abgeschlossen');
 assert.equal(complete.completed_by,'e1');assert.equal(complete.commission_amount,6.6);
 assert.equal(db.prepare("SELECT quantity FROM vineyard_inventory WHERE id='p1'").get().quantity,6);
 assert.equal(db.prepare('SELECT amount FROM vineyard_cashbook').get().amount,22);
 assert.equal(db.prepare('SELECT delta FROM vineyard_inventory_movements').get().delta,-4);
 await assert.rejects(orders.status(actor,o.id,'Bestellung abgeschlossen'));
 await assert.rejects(orders.remove(actor,o.id));
 assert.equal(db.prepare('SELECT count(*) AS n FROM vineyard_cashbook').get().n,1);
 }finally{db.close();}
});
test('insufficient stock rolls back all postings',async()=>{
 const {db,orders,actor}=setup();
 try{
 const o=await orders.create(input(11));
 await orders.status(actor,o.id,'In Bearbeitung');
 await orders.status(actor,o.id,'Abhol-/Versandbereit');
 await assert.rejects(orders.status(actor,o.id,'Bestellung abgeschlossen'));
 assert.equal(db.prepare("SELECT quantity FROM vineyard_inventory WHERE id='p1'").get().quantity,10);
 assert.equal(db.prepare('SELECT count(*) AS n FROM vineyard_cashbook').get().n,0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM vineyard_inventory_movements').get().n,0);
 assert.equal(db.prepare('SELECT status FROM vineyard_orders WHERE id=?').get(o.id).status,'Abhol-/Versandbereit');
 }finally{db.close();}
});
test('unauthorized employees cannot change orders and invalid items create no order',async()=>{
 const {db,orders,actor}=setup();
 try{
 const o=await orders.create(input(1));
 await assert.rejects(orders.status({...actor,permissions:{}},o.id,'In Bearbeitung'));
 await assert.rejects(orders.create({...input(2),p_items:[{inventory_id:'missing',quantity:1}]}));
 assert.equal(db.prepare('SELECT count(*) AS n FROM vineyard_orders').get().n,1);
 }finally{db.close();}
});
