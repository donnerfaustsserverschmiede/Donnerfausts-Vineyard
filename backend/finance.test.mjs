import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createFinance} from './finance.mjs';
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 const permissions={cash_edit:true,family_access:true};
 for(const [role,id] of [['master','m'],['familienrat','r'],['mitarbeiter','e']]){
  db.prepare('INSERT INTO vineyard_roles(key,label,permissions) VALUES(?,?,?)').run(role,role,JSON.stringify(permissions));
  db.prepare('INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES(?,?,?)').run(id,id,role);
 }
 db.exec("INSERT INTO vineyard_family_settings(company_key,company_name,contribution_percent) VALUES('saloon','Barrelworks',10),('kebab','Kebab',20); INSERT INTO vineyard_cashbook(kind,amount,description) VALUES('in',1000,'Test');");
 const adapter={query:async(sql,params=[])=>[{results:db.prepare(sql).all(...params)}],batch:async statements=>{db.exec('BEGIN');try{const results=statements.map(({sql,params=[]})=>({results:db.prepare(sql).all(...params)}));db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 let time=new Date('2026-12-21T11:00:00Z');
 return {db,finance:createFinance(adapter,{clock:()=>time}),nextWeek:()=>time=new Date('2026-12-28T11:00:00Z'),master:{user_id:'m',role_key:'master',permissions},rat:{user_id:'r',role_key:'familienrat',permissions},staff:{user_id:'e',role_key:'mitarbeiter',permissions}};
}
const payout=(source='Kasse')=>({p_employee_id:'e',p_payment_source:source});
test('commission payout uses calculated earned balance exactly once and only leader may pay',async()=>{
 const {db,finance,master,rat}=setup();
 try{
  db.exec("INSERT INTO vineyard_orders(order_number,status,customer_name,employee_id,commission_amount,completed_by) VALUES('BE-1','Bestellung abgeschlossen','Kunde','r',30,'e'); INSERT INTO vineyard_invoices(invoice_number,invoice_type,created_by,employee_id,commission_amount) VALUES('RE-1','Verkauf','m','e',20); INSERT INTO vineyard_invoices(invoice_number,invoice_type,created_by,employee_id,commission_amount,status) VALUES('RE-2','Verkauf','m','e',90,'Storniert');");
  await assert.rejects(finance.payCommission(rat,payout()));
  assert.equal(await finance.payCommission(master,payout()),50);
  await assert.rejects(finance.payCommission(master,payout()));
  assert.equal(db.prepare("SELECT amount FROM vineyard_cashbook WHERE source_type='commission'").get().amount,50);
  db.exec("INSERT INTO vineyard_invoices(invoice_number,invoice_type,created_by,employee_id,commission_amount) VALUES('RE-3','Verkauf','m','e',15)");
  assert.equal(await finance.payCommission(master,payout('Privat')),15);
  assert.equal(db.prepare("SELECT count(*) n FROM vineyard_cashbook WHERE source_type='commission'").get().n,1);
 }finally{db.close();}
});
test('weekly contributions and withdrawals are balanced, role-gated, and atomic',async()=>{
 const {db,finance,master,rat,staff,nextWeek}=setup();
 try{
  assert.equal((await finance.overview(master)).week_start,'2026-12-21');
  await assert.rejects(finance.overview(staff));
  await assert.rejects(finance.setPercent(rat,{p_company_key:'saloon',p_percent:50}));
  const deposit={p_company_key:'saloon',p_destination_account:'Familienkonto'};
  assert.equal((await finance.deposit(rat,deposit)).amount,100);
  await assert.rejects(finance.deposit(rat,deposit));
  assert.equal(db.prepare("SELECT amount FROM vineyard_cashbook WHERE source_type='family'").get().amount,100);
  const external={p_company_key:'kebab',p_destination_account:'Unternehmenskonto'};
  await assert.rejects(finance.deposit(rat,external));
  await finance.saveReport(rat,{p_balance:500});
  assert.equal((await finance.deposit(rat,external)).amount,100);
  await finance.saveReport(rat,{p_balance:600});
  await assert.rejects(finance.deposit(rat,external));
  assert.equal(db.prepare("SELECT count(*) n FROM vineyard_cashbook WHERE source_type='family'").get().n,1);
  const withdrawal={p_amount:40,p_account:'Familienkonto',p_note:'Test'};
  await assert.rejects(finance.withdraw(rat,withdrawal));
  await assert.rejects(finance.withdraw(master,{...withdrawal,p_amount:101}));
  await finance.withdraw(master,withdrawal);
  assert.equal((await finance.overview(master)).balances.Familienkonto,60);
  nextWeek();
  await assert.rejects(finance.deposit(rat,external));
  assert.equal((await finance.deposit(rat,deposit)).amount,90);
 }finally{db.close();}
});
