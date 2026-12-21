import {randomUUID,randomBytes} from 'node:crypto';
import {hasPermission} from './auth.mjs';
const S=(sql,params=[])=>({sql,params});
const guard=(sql,params=[])=>S('INSERT INTO barrelworks_assertions(ok) SELECT CASE WHEN '+sql+' THEN 1 ELSE 0 END',params);
const clear=S('DELETE FROM barrelworks_assertions');
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=64;
const n=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const check=a=>{if(a?.must_change_password||!hasPermission(a,'invoice_edit'))throw Error('Keine Berechtigung.');};
const current=a=>guard("EXISTS(SELECT 1 FROM vineyard_profiles u JOIN vineyard_roles r ON r.key=u.role_key WHERE u.user_id=? AND u.active=1 AND u.must_change_password=0 AND json_extract(r.permissions,'$.invoice_edit')=1)",[a.user_id]);
// A revision must not retroactively invalidate already paid commissions.
export const commissionSolvent=employee=>guard(`NOT EXISTS(SELECT 1 FROM vineyard_profiles p WHERE p.user_id=${employee} AND
 coalesce((SELECT sum(amount) FROM vineyard_commission_payouts WHERE employee_id=p.user_id),0)>
 round(coalesce((SELECT sum(commission_amount) FROM vineyard_orders WHERE coalesce(completed_by,employee_id)=p.user_id AND status IN ('Bestellung abgeschlossen','Lieferung abgeschlossen')),0)+
 coalesce((SELECT sum(commission_amount) FROM vineyard_invoices WHERE employee_id=p.user_id AND invoice_type='Verkauf' AND status<>'Storniert'),0)+
 coalesce((SELECT sum(commission_amount) FROM vineyard_trades WHERE employee_id=p.user_id AND trade_type='Verkauf'),0),2))`);
const auditOld=(a,id,action)=>S("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) SELECT ?,?,'invoice',id,json_object('invoice_number',invoice_number,'type',invoice_type,'status',status,'partner',partner_name,'employee_id',employee_id,'commission_amount',commission_amount,'total',(SELECT coalesce(round(sum(round(line_total,2)),2),0) FROM vineyard_invoice_items WHERE invoice_id=vineyard_invoices.id)) FROM vineyard_invoices WHERE id=?",[a.user_id,action,id]);
// The existing UI defines sale commission as 20% of catalog price, independent of manual invoice price.
// Verified against the original vineyard_save_invoice: invoices book cash on payment, not stock.
export function createInvoices(db){
 async function save(a,p){
  check(a);
  const existing=p.p_invoice_id!=null,id=existing?p.p_invoice_id:randomUUID(),type=p.p_type,status=p.p_status,employee=p.p_employee_id??null,partner=typeof p.p_partner_name==='string'?p.p_partner_name.trim():'',customer=p.p_customer_id??null,items=p.p_items;
  if(!validId(id)||!['Verkauf','Einkauf'].includes(type)||!['Offen','Bezahlt','Storniert'].includes(status)||!partner||partner.length>200||employee!==null&&!validId(employee)||type==='Verkauf'&&!employee||customer!==null&&!validId(customer)||!Array.isArray(items)||!items.length||items.length>50||items.some(x=>!x||!validId(x.inventory_id)||!n(x.quantity,0.0001,100000)||!n(x.unit_price,0,1e9)))throw Error('Ungültige Rechnung.');
  const json=JSON.stringify(items.map(x=>({inventory_id:x.inventory_id,quantity:x.quantity,unit_price:Math.round(x.unit_price*100)/100})));
  const st=[current(a),guard('(? IS NULL OR EXISTS(SELECT 1 FROM vineyard_profiles WHERE user_id=? AND active=1))',[employee,employee]),guard('(? IS NULL OR EXISTS(SELECT 1 FROM vineyard_customers WHERE id=? AND active=1))',[customer,customer]),guard("NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN vineyard_inventory i ON i.id=json_extract(j.value,'$.inventory_id') WHERE i.id IS NULL OR (?='Verkauf' AND (i.category<>'Produkte' OR i.is_available<>1)))",[json,type])];
  // Capture the previous recipient in the audit row so a reassignment cannot evade payout protection.
  const revision=randomUUID();
  if(existing){
   st.push(guard("EXISTS(SELECT 1 FROM vineyard_invoices WHERE id=? AND (status<>'Bezahlt' OR (?='Bezahlt' AND invoice_type=?)))",[id,status,type]),S("INSERT INTO vineyard_audit_log(id,actor_id,action,entity,entity_id,details) SELECT ?,?,'Rechnung vorheriger Stand','invoice',id,json_object('employee_id',employee_id,'status',status,'commission_amount',commission_amount,'total',(SELECT coalesce(round(sum(round(line_total,2)),2),0) FROM vineyard_invoice_items WHERE invoice_id=vineyard_invoices.id)) FROM vineyard_invoices WHERE id=?",[revision,a.user_id,id]),S('DELETE FROM vineyard_invoice_items WHERE invoice_id=?',[id]),S("UPDATE vineyard_invoices SET invoice_type=?,partner_name=?,status=?,employee_id=?,customer_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",[type,partner,status,employee,customer,id]));
  }else{
   st.push(S("UPDATE barrelworks_sequences SET value=value+1 WHERE name='invoice'"),S("INSERT INTO vineyard_invoices(id,invoice_number,invoice_type,partner_name,status,created_by,employee_id,customer_id,share_token) SELECT ?,'RE-'||strftime('%Y','now')||'-'||printf('%04d',value),?,?,?,?,?,?,? FROM barrelworks_sequences WHERE name='invoice'",[id,type,partner,status,a.user_id,employee,customer,randomBytes(24).toString('hex')]));
  }
  st.push(
   S("INSERT INTO vineyard_invoice_items(invoice_id,inventory_id,item_name,unit,quantity,unit_price) SELECT ?,i.id,i.item_name,i.unit,json_extract(j.value,'$.quantity'),json_extract(j.value,'$.unit_price') FROM json_each(?) j JOIN vineyard_inventory i ON i.id=json_extract(j.value,'$.inventory_id')",[id,json]),
   S("UPDATE vineyard_invoices SET commission_rate=CASE WHEN invoice_type='Verkauf' THEN 20 ELSE 0 END,commission_amount=CASE WHEN invoice_type='Verkauf' AND status<>'Storniert' THEN (SELECT round(sum(it.quantity*i.sale_price)*0.20,2) FROM vineyard_invoice_items it JOIN vineyard_inventory i ON i.id=it.inventory_id WHERE it.invoice_id=?) ELSE 0 END WHERE id=?",[id,id]),
   ...(existing?[{...commissionSolvent("(SELECT json_extract(details,'$.employee_id') FROM vineyard_audit_log WHERE id=?)"),params:[revision]}]:[]),
   S("UPDATE vineyard_cashbook SET kind=(SELECT CASE invoice_type WHEN 'Verkauf' THEN 'in' ELSE 'out' END FROM vineyard_invoices WHERE id=?),amount=(SELECT round(sum(round(line_total,2)),2) FROM vineyard_invoice_items WHERE invoice_id=?),category=(SELECT invoice_type FROM vineyard_invoices WHERE id=?),description=(SELECT 'Rechnung '||invoice_number||' – '||partner_name FROM vineyard_invoices WHERE id=?) WHERE source_type='invoice' AND source_id=? AND EXISTS(SELECT 1 FROM vineyard_invoices WHERE id=? AND status='Bezahlt')",[id,id,id,id,id,id]),
   S("INSERT INTO vineyard_cashbook(kind,amount,category,description,created_by,source_type,source_id) SELECT CASE i.invoice_type WHEN 'Verkauf' THEN 'in' ELSE 'out' END,t.total,i.invoice_type,'Rechnung '||i.invoice_number||' – '||i.partner_name,?,'invoice',i.id FROM vineyard_invoices i JOIN (SELECT invoice_id,round(sum(round(line_total,2)),2) AS total FROM vineyard_invoice_items WHERE invoice_id=? GROUP BY invoice_id) t ON t.invoice_id=i.id WHERE i.id=? AND i.status='Bezahlt' AND NOT EXISTS(SELECT 1 FROM vineyard_cashbook WHERE source_type='invoice' AND source_id=i.id)",[a.user_id,id,id]),
   auditOld(a,id,existing?'Rechnung geändert':'Rechnung erstellt'),
   S('SELECT i.*,(SELECT round(sum(round(line_total,2)),2) FROM vineyard_invoice_items WHERE invoice_id=i.id) AS total FROM vineyard_invoices i WHERE id=?',[id]),clear
  );
  return (await db.batch(st)).at(-2).results[0];
 }
 async function remove(a,id){
  check(a);if(!validId(id))throw Error('Ungültige Rechnung.');
  const revision=randomUUID();
  await db.batch([current(a),guard('EXISTS(SELECT 1 FROM vineyard_invoices WHERE id=?)',[id]),S("INSERT INTO vineyard_audit_log(id,actor_id,action,entity,entity_id,details) SELECT ?,?,'Rechnung gelöscht','invoice',id,json_object('invoice_number',invoice_number,'employee_id',employee_id,'status',status,'commission_amount',commission_amount,'total',(SELECT round(sum(round(line_total,2)),2) FROM vineyard_invoice_items WHERE invoice_id=vineyard_invoices.id)) FROM vineyard_invoices WHERE id=?",[revision,a.user_id,id]),S('DELETE FROM vineyard_invoices WHERE id=?',[id]),{...commissionSolvent("(SELECT json_extract(details,'$.employee_id') FROM vineyard_audit_log WHERE id=?)"),params:[revision]},clear]);return null;
 }
 return Object.freeze({save,remove});
}
