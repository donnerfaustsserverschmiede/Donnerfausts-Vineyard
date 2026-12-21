import {hasPermission} from './auth.mjs';
import {familyGameCashPermission} from './family-inventory.mjs';

// A separate append-only record of the regular ledger's changes.
// Existing bookings are captured as a starting snapshot; no old changes are fabricated.
const snapshot=prefix=>"json_object('kind',"+prefix+".kind,'amount',"+prefix+".amount,'category',"+prefix+".category,'description',"+prefix+".description,'source_type',"+prefix+".source_type,'source_id',"+prefix+".source_id,'created_by',"+prefix+".created_by,'created_at',"+prefix+".created_at)";
export async function initializeCashHistory(db){
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_cash_history (id TEXT PRIMARY KEY, booking_id TEXT NOT NULL, action TEXT NOT NULL, before_json TEXT, after_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 await db.query("CREATE INDEX IF NOT EXISTS bw_cash_history_booking ON barrelworks_cash_history(booking_id)");
 for(const [event,action,before,after] of [['INSERT','Angelegt','NULL',snapshot('NEW')],['UPDATE','Geändert',snapshot('OLD'),snapshot('NEW')],['DELETE','Gelöscht',snapshot('OLD'),'NULL']]){
  const ref=event==='DELETE'?'OLD':'NEW';
  await db.query("CREATE TRIGGER IF NOT EXISTS bw_cash_history_"+event.toLowerCase()+" AFTER "+event+" ON vineyard_cashbook BEGIN INSERT INTO barrelworks_cash_history(id,booking_id,action,before_json,after_json) VALUES(lower(hex(randomblob(16))),"+ref+".id,'"+action+"',"+before+","+after+"); END");
 }
 await db.query("INSERT OR IGNORE INTO barrelworks_cash_history(id,booking_id,action,after_json) SELECT 'initial:'||t.id,t.id,'Ausgangsbestand',"+snapshot('t')+" FROM vineyard_cashbook t WHERE NOT EXISTS(SELECT 1 FROM barrelworks_cash_history h WHERE h.booking_id=t.id)");
}
const company="SELECT id,kind,CAST(ROUND(amount*100) AS INTEGER) AS cents,COALESCE(NULLIF(source_type,''),NULLIF(category,''),'Sonstiges') AS source,created_at FROM vineyard_cashbook";
const family="SELECT id,CASE direction WHEN 'Einzahlung' THEN 'in' ELSE 'out' END AS kind,amount_cents AS cents,'Manuelle Buchung' AS source,created_at FROM barrelworks_family_game_cash UNION ALL SELECT id,CASE direction WHEN 'Verkauf' THEN 'in' ELSE 'out' END,total_cents,direction,created_at FROM barrelworks_family_game_trades";
const familyEntries="SELECT id,direction,amount_cents,actor_name,note,created_at FROM barrelworks_family_game_cash UNION ALL SELECT id,CASE direction WHEN 'Verkauf' THEN 'Einzahlung' ELSE 'Auszahlung' END,total_cents,actor_name,direction||': '||item_name,created_at FROM barrelworks_family_game_trades";
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const zone=new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Berlin',timeZoneName:'longOffset'});
function midnight(d){
 const utc=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());
 const z=zone.formatToParts(new Date(utc)).find(x=>x.type==='timeZoneName').value;
 const m=z.match(/GMT([+-])(\d\d):(\d\d)/);
 const offset=m?(m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3])):0;
 return new Date(utc-offset*60000).toISOString();
}
export function cashPeriods(now=new Date()){
 const parts=Object.fromEntries(fmt.formatToParts(now).map(p=>[p.type,p.value]));
 const day=new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day));
 const week=new Date(day);week.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);
 const nextWeek=new Date(week);nextWeek.setUTCDate(week.getUTCDate()+7);
 return [{name:'Woche',start:midnight(week),end:midnight(nextWeek)},{name:'Monat',start:midnight(new Date(Date.UTC(+parts.year,+parts.month-1,1))),end:midnight(new Date(Date.UTC(+parts.year,+parts.month,1)))}];
}
const rows=r=>r?.results??[];
const totals="COALESCE(SUM(CASE WHEN kind='in' THEN cents ELSE 0 END),0) AS income_cents,COALESCE(SUM(CASE WHEN kind='out' THEN cents ELSE 0 END),0) AS expense_cents,COUNT(*) AS count";
export function createCashReports(db){
 return async function report(a,p={}){
  const scope=p.p_scope,offset=p.p_offset??0,historyOffset=p.p_history_offset??0;
  if(a?.must_change_password||!(scope==='company'?hasPermission(a,'cash_view'):scope==='family'&&familyGameCashPermission(a,'read')))throw Error('Keine Berechtigung.');
  if(![offset,historyOffset].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=100000000))throw Error('Ungültige Seite.');
  const source=scope==='company'?company:family;
  const periods=cashPeriods(),limit=100;
  const st=[{sql:"SELECT "+totals+" FROM ("+source+")",params:[]}];
  for(const period of periods)st.push({sql:"SELECT source,"+totals+" FROM ("+source+") WHERE julianday(created_at)>=julianday(?) AND julianday(created_at)<julianday(?) GROUP BY source ORDER BY income_cents DESC,source",params:[period.start,period.end]});
  st.push({sql:(scope==='company'?"SELECT * FROM vineyard_cashbook":"SELECT * FROM ("+familyEntries+") AS ledger")+" ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",params:[limit,offset]});
  if(scope==='company')st.push({sql:"SELECT COUNT(*) AS count FROM barrelworks_cash_history",params:[]},{sql:"SELECT * FROM barrelworks_cash_history ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",params:[limit,historyOffset]});
  // Use a single read-only batch for a consistent report, including empty ledgers.
  const result=await db.batch(st);
  if(result.length!==st.length)throw Error('Unvollständiger Kassenbericht.');
  const all=rows(result[0])[0]??{};
  return {income_cents:all.income_cents??0,expense_cents:all.expense_cents??0,balance_cents:(all.income_cents??0)-(all.expense_cents??0),count:all.count??0,limit,offset,periods:periods.map((period,i)=>({...period,categories:rows(result[i+1])})),entries:rows(result[3]),history_count:rows(result[4])[0]?.count??0,history_offset:historyOffset,history:rows(result[5]),can_withdraw:scope==='family'&&familyGameCashPermission(a,'Auszahlung')};
 };
}
