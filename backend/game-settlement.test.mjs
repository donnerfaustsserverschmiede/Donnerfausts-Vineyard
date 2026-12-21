import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initializeRpRoutes,createGameTasks} from './rp-routes.mjs';
import {initializeFamilyInventory} from './family-inventory.mjs';
import {createCashReports} from './cash-reports.mjs';
test('fictional game settlement is atomic, role-gated and credited once',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec("CREATE TABLE vineyard_profiles(user_id TEXT PRIMARY KEY,active INTEGER,must_change_password INTEGER,role_key TEXT,display_name TEXT); CREATE TABLE barrelworks_assertions(ok INTEGER CHECK(ok=1));");
  const db={query:async(s,p=[])=>[{results:sql.prepare(s).all(...p)}],batch:async(st)=>{sql.exec('BEGIN');try{const out=st.map(x=>({results:sql.prepare(x.sql).all(...(x.params||[]))}));sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};
  await initializeFamilyInventory(db);await initializeRpRoutes(db);await initializeRpRoutes(db);
  const a=(id,role)=>({user_id:id,role_key:role,display_name:id});
  const covenant=a('member','covenant'),council=a('reviewer','council'),leadership=a('lead','leadership'),master=a('master','master');
  for(const x of [covenant,council,leadership,master])sql.prepare('INSERT INTO vineyard_profiles VALUES(?,1,0,?,?)').run(x.user_id,x.role_key,x.display_name);
  const tasks=createGameTasks(db),report=createCashReports(db);
  const create=async(type,amount)=>(await tasks.manage(council,{p_action:'create',p_title:'Test quest',p_task_type:type,p_reward_cents:amount})).id;
  const act=(actor,id,action)=>tasks.manage(actor,{p_action:action,p_id:id});
  const first=await create('Schutzgeldauftrag',10001);
  await assert.rejects(act(council,first,'submit'));
  await act(covenant,first,'submit');
  assert.equal((await report(council,{p_scope:'family'})).balance_cents,0);
  await assert.rejects(act(covenant,first,'approve'));await assert.rejects(act(master,first,'approve'));
  await act(council,first,'approve');
  await assert.rejects(act(council,first,'approve'));
  const second=await create('Kopfgeldauftrag',4000);
  await act(covenant,second,'submit');await act(leadership,second,'reopen');
  await act(covenant,second,'submit');await act(leadership,second,'approve');
  const data=await report(council,{p_scope:'family'});
  assert.equal(data.balance_cents,10001);assert.equal(data.count,1);assert.equal(data.entries.length,1);
  assert.equal(data.periods[0].categories.reduce((s,x)=>s+x.income_cents,0),10001);
  assert.equal((await tasks.commissions(covenant))[0].commission_cents,5000);
  assert.equal((await tasks.overview(council)).tasks.filter(x=>x.settled_at).length,2);
 }finally{sql.close();}
});
