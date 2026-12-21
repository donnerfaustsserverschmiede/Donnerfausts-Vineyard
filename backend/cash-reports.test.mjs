import test from 'node:test';
import assert from 'node:assert/strict';
import {cashPeriods,createCashReports,initializeCashHistory} from './cash-reports.mjs';
test('Berlin calendar weeks and months handle year and DST boundaries',()=>{
 const [w,m]=cashPeriods(new Date('2026-03-29T22:30:00Z'));
 assert.equal(w.start,'2026-03-29T22:00:00.000Z');
 assert.equal(w.end,'2026-04-05T22:00:00.000Z');
 assert.equal(m.start,'2026-02-28T23:00:00.000Z');
 assert.equal(m.end,'2026-03-31T22:00:00.000Z');
 const [winter,month]=cashPeriods(new Date('2026-12-31T23:30:00Z'));
 assert.equal(winter.start,'2026-12-27T23:00:00.000Z');
 assert.equal(month.start,'2026-12-31T23:00:00.000Z');
});
test('cash report authorizes scope before accessing data',async()=>{
 const report=createCashReports({batch:async()=>assert.fail('unauthorized data access')});
 for(const actor of [null,{role_key:'barrelworker'},{role_key:'council',must_change_password:true}])await assert.rejects(()=>report(actor,{p_scope:'family'}),/Keine Berechtigung/);
 await assert.rejects(()=>report({permissions:{}},{p_scope:'company'}),/Keine Berechtigung/);
 await assert.rejects(()=>report({role_key:'council'},{p_scope:'family',p_offset:-1}),/Ungültige Seite/);
});
test('summary aggregates entire ledger independently of history page',async()=>{
 let statements;
 const report=createCashReports({batch:async st=>{statements=st;return [{results:[{income_cents:900,expense_cents:100,count:302}]},{results:[{source:'sale',income_cents:500,expense_cents:0}]},{results:[]},{results:[{id:'one'}]},{results:[{count:310}]},{results:[{id:'change'}]}];}});
 const data=await report({permissions:{cash_view:true}},{p_scope:'company',p_offset:200,p_history_offset:100});
 assert.equal(data.balance_cents,800);assert.equal(data.count,302);assert.equal(data.history_count,310);
 assert.equal(data.periods[0].categories[0].income_cents,500);
 assert.ok(statements.slice(0,3).every(s=>!s.sql.includes('LIMIT')));
 assert.deepEqual(statements[3].params,[100,200]);
 assert.deepEqual(statements[5].params,[100,100]);
 assert.ok(statements.every(s=>!s.sql.includes('barrelworks_family_game')));
});
test('virtual family report has its own ledger and permission for withdrawals',async()=>{
 let statements;
 const report=createCashReports({batch:async st=>{statements=st;return st.map(()=>({results:[]}));}});
 assert.equal((await report({role_key:'covenant'},{p_scope:'family'})).can_withdraw,false);
 assert.equal((await report({role_key:'council'},{p_scope:'family'})).can_withdraw,true);
 assert.ok(statements.every(s=>!s.sql.includes('vineyard_cashbook')));
});
test('cash history initialization registers create/update/delete snapshots',async()=>{
 const sql=[];await initializeCashHistory({query:async s=>sql.push(s)});
 assert.equal(sql.filter(s=>s.includes('CREATE TRIGGER')).length,3);
 assert.ok(sql.some(s=>s.includes('AFTER UPDATE')&&s.includes('OLD.amount')&&s.includes('NEW.amount')));
 assert.ok(sql.some(s=>s.includes('AFTER DELETE')&&s.includes('OLD.amount')));
 assert.ok(sql.some(s=>s.includes('Ausgangsbestand')&&s.includes('NOT EXISTS')));
});
