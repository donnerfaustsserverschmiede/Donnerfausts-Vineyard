import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createInvoices} from './invoices.mjs';
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 db.exec("INSERT INTO vineyard_roles(key,label,permissions) VALUES('master','Master','{\"invoice_edit\":true}'),('staff','Staff','{}'); INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES('m','Master','master'),('e','Employee','staff'); INSERT INTO vineyard_inventory(id,item_name,category,quantity,sale_price) VALUES('p','Product','Produkte',10,20)");
 const adapter={batch:async statements=>{db.exec('BEGIN');try{const results=statements.map(({sql,params=[]})=>({results:db.prepare(sql).all(...params)}));db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,invoices:createInvoices(adapter),a:{user_id:'m',role_key:'master',permissions:{invoice_edit:true}}};
}
const input={p_type:'Verkauf',p_status:'Offen',p_partner_name:'Partner',p_employee_id:'e',p_items:[{inventory_id:'p',quantity:2,unit_price:15}]};
test('invoices compute commission from catalog price; paid ledger has a single linked booking',async()=>{
 const {db,invoices,a}=setup();
 try{
  const open=await invoices.save(a,input);
  assert.equal(open.total,30);assert.equal(open.commission_amount,8);
  assert.equal(db.prepare('SELECT count(*) n FROM vineyard_cashbook').get().n,0);
  const paid=await invoices.save(a,{...input,p_invoice_id:open.id,p_status:'Bezahlt'});
  assert.equal(paid.invoice_number,open.invoice_number);assert.equal(paid.share_token,open.share_token);
  const ledger=()=>db.prepare('SELECT kind,amount,source_id FROM vineyard_cashbook').all();
  assert.equal(ledger()[0].amount,30);
  await invoices.save(a,{...input,p_invoice_id:open.id,p_status:'Bezahlt',p_items:[{inventory_id:'p',quantity:3,unit_price:10}]});
  assert.equal(ledger().length,1);assert.equal(ledger()[0].amount,30);
  await assert.rejects(invoices.save(a,{...input,p_invoice_id:open.id,p_status:'Storniert'}));
  assert.equal(ledger().length,1);
  await invoices.remove(a,open.id);
  assert.equal(db.prepare('SELECT count(*) n FROM vineyard_invoice_items').get().n,0);
  assert.equal(ledger().length,1);
 }finally{db.close();}
});
test('failed invoice revisions roll back and cannot erase paid commission',async()=>{
 const {db,invoices,a}=setup();
 try{
  const x=await invoices.save(a,{...input,p_status:'Bezahlt'});
  db.exec("INSERT INTO vineyard_commission_payouts(employee_id,amount,paid_by) VALUES('e',8,'m')");
  await assert.rejects(invoices.save(a,{...input,p_invoice_id:x.id,p_status:'Storniert'}));
  await assert.rejects(invoices.remove(a,x.id));
  await assert.rejects(invoices.save(a,{...input,p_invoice_id:x.id,p_items:[{inventory_id:'missing',quantity:1,unit_price:2}]}));
  await assert.rejects(invoices.save({...a,user_id:'e'},input));
  assert.equal(db.prepare('SELECT status FROM vineyard_invoices').get().status,'Bezahlt');
  assert.equal(db.prepare('SELECT amount FROM vineyard_cashbook').get().amount,30);
  assert.equal(db.prepare('SELECT count(*) n FROM vineyard_invoice_items').get().n,1);
 }finally{db.close();}
});
