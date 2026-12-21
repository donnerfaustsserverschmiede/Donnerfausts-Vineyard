import {randomUUID} from 'node:crypto';
import {hasPermission} from './auth.mjs';
const S=(sql,params=[])=>({sql,params});
const guard=(sql,params=[])=>S('INSERT INTO barrelworks_assertions(ok) SELECT CASE WHEN '+sql+' THEN 1 ELSE 0 END',params);
const clear=S('DELETE FROM barrelworks_assertions');
const selectRows=r=>r?.results??[];
const leaders=['master','familienvogt'];
const familyRoles=[...leaders,'familienrat'];
const cashBalance="coalesce((SELECT round(sum(CASE kind WHEN 'in' THEN amount ELSE -amount END),2) FROM vineyard_cashbook),0)";
const accountBalance="coalesce((SELECT round(sum(CASE entry_type WHEN 'deposit' THEN amount ELSE -amount END),2) FROM vineyard_family_entries WHERE destination_account=?),0)";
const check=(a,p,roles)=>{if(!hasPermission(a,p)||a.must_change_password||(roles&&!roles.includes(a.role_key)))throw Error('Keine Berechtigung.');};
const current=(a,p,lead=false)=>guard("EXISTS(SELECT 1 FROM vineyard_profiles u JOIN vineyard_roles r ON r.key=u.role_key WHERE u.user_id=? AND u.active=1 AND u.must_change_password=0 AND json_extract(r.permissions,?)=1 AND u.role_key IN ('master','familienvogt'"+(lead?'':",'familienrat'")+"))",[a.user_id,'$.'+p]);
const company=x=>{if(!['saloon','kebab'].includes(x))throw Error('Ungültiges Unternehmen.');return x;};
const account=x=>{if(!['Familienkonto','Unternehmenskonto'].includes(x))throw Error('Ungültiges Konto.');return x;};
const number=(x,max=1e9)=>{if(typeof x!=='number'||!Number.isFinite(x)||x<0||x>max)throw Error('Ungültiger Betrag.');return x;};
const cents=x=>Math.round(number(x)*100)/100;
const audit=(a,action,entity,key,details)=>S('INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) VALUES(?,?,?,?,?)',[a.user_id,action,entity,key,JSON.stringify(details)]);
function weekStart(clock){
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(clock());
 const part=k=>Number(date.find(x=>x.type===k).value);
 const d=new Date(Date.UTC(part('year'),part('month')-1,part('day')));
 d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);
}
// UI explicitly counts completed orders, all non-canceled sales invoices and sales trades.
const dueSql=`SELECT round(max(0,
 coalesce((SELECT sum(commission_amount) FROM vineyard_orders WHERE coalesce(completed_by,employee_id)=:employee AND status IN ('Bestellung abgeschlossen','Lieferung abgeschlossen')),0)
 +coalesce((SELECT sum(commission_amount) FROM vineyard_invoices WHERE employee_id=:employee AND invoice_type='Verkauf' AND status<>'Storniert'),0)
 +coalesce((SELECT sum(commission_amount) FROM vineyard_trades WHERE employee_id=:employee AND trade_type='Verkauf'),0)
 -coalesce((SELECT sum(amount) FROM vineyard_commission_payouts WHERE employee_id=:employee),0)),2) AS due`;
const due=dueSql.replaceAll(':employee','?');
const dueParams=id=>[id,id,id,id];
export function createFinance(db,{clock=()=>new Date()}={}){
 async function payCommission(a,p){
  check(a,'cash_edit',leaders);
  const employee=p.p_employee_id,source=p.p_payment_source;
  if(typeof employee!=='string'||!employee||employee.length>64||!['Kasse','Privat'].includes(source))throw Error('Ungültige Provisionsauszahlung.');
  const id=randomUUID();
  const r=await db.batch([
   current(a,'cash_edit',true),
   guard('EXISTS(SELECT 1 FROM vineyard_profiles WHERE user_id=? AND active=1)',[employee]),
   guard('('+due+')>0',dueParams(employee)),
   ...(source==='Kasse'?[guard(cashBalance+'>=('+due+')',dueParams(employee))]:[]),
   S('INSERT INTO vineyard_commission_payouts(id,employee_id,amount,paid_by,payment_source) SELECT ?,?,due,?,? FROM ('+due+')',[id,employee,a.user_id,source,...dueParams(employee)]),
   S("INSERT INTO vineyard_cashbook(kind,amount,category,description,created_by,source_type,source_id) SELECT 'out',amount,'Provision','Provision: '||p.display_name,?,'commission',x.id FROM vineyard_commission_payouts x JOIN vineyard_profiles p ON p.user_id=x.employee_id WHERE x.id=? AND x.payment_source='Kasse'",[a.user_id,id]),
   audit(a,'Provision ausgezahlt','commission',id,{employee_id:employee,payment_source:source}),
   S('SELECT amount FROM vineyard_commission_payouts WHERE id=?',[id]),clear
  ]);return selectRows(r.at(-2))[0]?.amount;
 }
 async function overview(a){
  check(a,'family_access',familyRoles);
  const week=weekStart(clock);
  const r=await db.batch([
   S(`SELECT s.*,CASE s.company_key WHEN 'saloon' THEN max(0,${cashBalance}) ELSE CASE WHEN s.report_period_start=? THEN s.reported_balance ELSE 0 END END AS current_balance,EXISTS(SELECT 1 FROM vineyard_family_entries e WHERE e.company_key=s.company_key AND e.entry_type='deposit' AND e.period_start=?) AS paid_this_week FROM vineyard_family_settings s ORDER BY company_key`,[week,week]),
   S("SELECT e.*,coalesce(p.display_name,'') AS employee_name FROM vineyard_family_entries e LEFT JOIN vineyard_profiles p ON p.user_id=e.created_by ORDER BY e.created_at DESC,e.id LIMIT 500"),
   S("SELECT destination_account,round(sum(CASE entry_type WHEN 'deposit' THEN amount ELSE -amount END),2) AS balance FROM vineyard_family_entries GROUP BY destination_account")
  ]);
  const settings=selectRows(r[0]).map(x=>({...x,due_amount:x.paid_this_week?0:Math.round(x.current_balance*x.contribution_percent)/100}));
  return {week_start:week,settings,entries:selectRows(r[1]),balances:Object.fromEntries(selectRows(r[2]).map(x=>[x.destination_account,x.balance])),can_manage:leaders.includes(a.role_key),can_withdraw:leaders.includes(a.role_key)};
 }
 async function setPercent(a,p){
  check(a,'family_access',leaders);const key=company(p.p_company_key),percent=number(p.p_percent,100);
  await db.batch([current(a,'family_access',true),guard('EXISTS(SELECT 1 FROM vineyard_family_settings WHERE company_key=?)',[key]),S('UPDATE vineyard_family_settings SET contribution_percent=?,updated_at=? WHERE company_key=?',[percent,clock().toISOString(),key]),audit(a,'Familienbeitragssatz geändert','family',key,{percent}),clear]);return null;
 }
 async function saveReport(a,p){
  check(a,'family_access',familyRoles);const balance=cents(p.p_balance),week=weekStart(clock);
  await db.batch([current(a,'family_access'),guard("EXISTS(SELECT 1 FROM vineyard_family_settings WHERE company_key='kebab')"),guard("NOT EXISTS(SELECT 1 FROM vineyard_family_entries WHERE company_key='kebab' AND entry_type='deposit' AND period_start=?)",[week]),S("UPDATE vineyard_family_settings SET reported_balance=?,report_period_start=?,reported_by=?,updated_at=? WHERE company_key='kebab'",[balance,week,a.user_id,clock().toISOString()]),audit(a,'Unternehmenskontostand gemeldet','family','kebab',{balance,week}),clear]);return null;
 }
 async function deposit(a,p){
  check(a,'family_access',familyRoles);
  const key=company(p.p_company_key),dest=account(p.p_destination_account),week=weekStart(clock),id=randomUUID();
  const balance=key==='saloon'?cashBalance:"CASE WHEN report_period_start=? THEN reported_balance ELSE 0 END";
  const balanceParams=key==='saloon'?[]:[week];
  const r=await db.batch([
   current(a,'family_access'),
   guard("NOT EXISTS(SELECT 1 FROM vineyard_family_entries WHERE company_key=? AND period_start=? AND entry_type='deposit')",[key,week]),
   guard("EXISTS(SELECT 1 FROM vineyard_family_settings WHERE company_key=? AND contribution_percent>0)",[key]),
   S(`INSERT INTO vineyard_family_entries(id,company_key,entry_type,amount,destination_account,period_start,balance_snapshot,contribution_percent,created_by) SELECT ?,company_key,'deposit',round(balance*contribution_percent/100,2),?,?,balance,contribution_percent,? FROM (SELECT company_key,contribution_percent,${balance} AS balance FROM vineyard_family_settings WHERE company_key=?)`,[id,dest,week,a.user_id,...balanceParams,key]),
   S("INSERT INTO vineyard_cashbook(kind,amount,category,description,created_by,source_type,source_id) SELECT 'out',amount,'Familienbeitrag','Familienbeitrag '||period_start,?,'family',id FROM vineyard_family_entries WHERE id=? AND company_key='saloon'",[a.user_id,id]),
   audit(a,'Familienbeitrag eingezahlt','family',id,{company_key:key,destination_account:dest,week}),
   S('SELECT *,contribution_percent AS percent FROM vineyard_family_entries WHERE id=?',[id]),clear
  ]);return selectRows(r.at(-2))[0];
 }
 async function withdraw(a,p){
  check(a,'family_access',leaders);
  const amount=cents(p.p_amount),dest=account(p.p_account),week=weekStart(clock),note=typeof p.p_note==='string'?p.p_note.trim():'',id=randomUUID();
  if(amount<=0||!note||note.length>1000)throw Error('Betrag und Verwendungszweck sind erforderlich.');
  await db.batch([current(a,'family_access',true),guard(accountBalance+'>=?',[dest,amount]),S("INSERT INTO vineyard_family_entries(id,company_key,entry_type,amount,destination_account,period_start,note,created_by) VALUES(?,'family','withdrawal',?,?,?,?,?)",[id,amount,dest,week,note,a.user_id]),audit(a,'Familienkassen-Auszahlung','family',id,{amount,destination_account:dest,note}),clear]);return id;
 }
 return Object.freeze({payCommission,overview,setPercent,saveReport,deposit,withdraw});
}
