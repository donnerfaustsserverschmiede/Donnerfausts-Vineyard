import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');
function fresh(){const db=new DatabaseSync(':memory:');db.exec(schema);return db;}
test('all nineteen original tables exist and start empty',()=>{
 const db=fresh();
 try{
 const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'vineyard_%'").all();
 assert.equal(tables.length,19);
 for(const {name} of tables)assert.equal(db.prepare('SELECT count(*) AS n FROM "'+name+'"').get().n,0);
 assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys,1);
 }finally{db.close();}
});
test('order item line total, unique numbers and cascade',()=>{
 const db=fresh();
 try{
 db.prepare("INSERT INTO vineyard_orders(id,order_number,customer_name) VALUES('o1','BE-2026-0001','Test')").run();
 db.prepare("INSERT INTO vineyard_order_items(order_id,item_name,unit,quantity,unit_price) VALUES('o1','Test','Stück',3,2.5)").run();
 assert.equal(db.prepare('SELECT line_total FROM vineyard_order_items').get().line_total,7.5);
 assert.throws(()=>db.prepare("INSERT INTO vineyard_orders(order_number,customer_name) VALUES('BE-2026-0001','Test')").run(),/UNIQUE/);
 db.prepare("DELETE FROM vineyard_orders WHERE id='o1'").run();
 assert.equal(db.prepare('SELECT count(*) AS n FROM vineyard_order_items').get().n,0);
 }finally{db.close();}
});
test('role foreign keys and cashbook checks are enforced',()=>{
 const db=fresh();
 try{
 assert.throws(()=>db.prepare("INSERT INTO vineyard_profiles(display_name,role_key) VALUES('Test','unknown')").run(),/FOREIGN KEY/);
 assert.throws(()=>db.prepare("INSERT INTO vineyard_cashbook(kind,amount,description) VALUES('in',-1,'Test')").run(),/CHECK/);
 }finally{db.close();}
});
