import {randomUUID,randomBytes} from 'node:crypto';
import {hasPermission} from './auth.mjs';
import {commissionSolvent} from './invoices.mjs';
const S=(sql,params=[])=>({sql,params});
const guard=(sql,params=[])=>S('INSERT INTO barrelworks_assertions(ok) SELECT CASE WHEN '+sql+' THEN 1 ELSE 0 END',params);
const clear=S('DELETE FROM barrelworks_assertions');
const id=x=>typeof x==='string'&&x.length>0&&x.length<=64;
const n=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const check=(a,p)=>{if(a?.must_change_password||!hasPermission(a,p))throw Error('Keine Berechtigung.');};
const current=(a,p)=>guard("EXISTS(SELECT 1 FROM vineyard_profiles u JOIN vineyard_roles r ON r.key=u.role_key WHERE u.user_id=? AND u.active=1 AND u.must_change_password=0 AND json_extract(r.permissions,?)=1)",[a.user_id,'$.'+p]);
const actorGuard=e=>guard('EXISTS(SELECT 1 FROM vineyard_profiles WHERE user_id=? AND active=1)',[e]);
const customerGuard=c=>guard('(? IS NULL OR EXISTS(SELECT 1 FROM vineyard_customers WHERE id=? AND active=1))',[c,c]);
const audit=(a,action,entity,key,details)=>S('INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) VALUES(?,?,?,?,?)',[a.user_id,action,entity,key,JSON.stringify(details)]);
// Verified against original vineyard_create_trade, vineyard_assign_trade_commission and vineyard_create_delivery.
const saleRate=20,deliveryRate=30;
const snapshot=(a,k,r,action)=>S("INSERT INTO vineyard_audit_log(id,actor_id,action,entity,entity_id,details) SELECT ?,? ,?,'trade',id,json_object('employee_id',employee_id,'trade_type',trade_type,'inventory_id',inventory_id,'quantity',quantity,'unit_price',unit_price,'total',total,'commission_amount',commission_amount) FROM vineyard_trades WHERE id=?",[r,a.user_id,action,k]);
const oldSolvent=r=>({...commissionSolvent("(SELECT json_extract(details,'$.employee_id') FROM vineyard_audit_log WHERE id=?)"),params:[r]});
function reverse(a,key){
 return [
  guard("EXISTS(SELECT 1 FROM vineyard_trades t JOIN vineyard_inventory i ON i.id=t.inventory_id WHERE t.id=? AND i.quantity+CASE t.trade_type WHEN 'Einkauf' THEN -t.quantity ELSE t.quantity END>=0)",[key]),
  S("INSERT INTO vineyard_inventory_movements(inventory_id,delta,reason,created_by) SELECT inventory_id,CASE trade_type WHEN 'Einkauf' THEN -quantity ELSE quantity END,'Korrektur Handel '||id,? FROM vineyard_trades WHERE id=?",[a.user_id,key]),
  S("UPDATE vineyard_inventory SET quantity=quantity+(SELECT CASE t.trade_type WHEN 'Einkauf' THEN -t.quantity ELSE t.quantity END FROM vineyard_trades t WHERE t.id=?),updated_by=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=(SELECT inventory_id FROM vineyard_trades WHERE id=?)",[key,a.user_id,key]),
  S("DELETE FROM vineyard_cashbook WHERE source_type='trade' AND source_id=?",[key])
 ];
}
export function createTrades(db){
 async function save(a,p){
  check(a,'trade_edit');
  const existing=p.p_trade_id!=null,key=existing?p.p_trade_id:randomUUID(),type=p.p_trade_type,inventory=p.p_inventory_id,q=p.p_quantity,e=type==='Verkauf'?p.p_employee_id:null,c=type==='Verkauf'?p.p_customer_id??null:null;
  if(!id(key)||!id(inventory)||!['Einkauf','Verkauf'].includes(type)||!n(q,0.0001,100000)||type==='Verkauf'&&!id(e)||c!==null&&!id(c))throw Error('Ungültiger Handelsvorgang.');
  const movement=randomUUID(),cash=randomUUID(),revision=randomUUID();
  const st=[current(a,'trade_edit'),customerGuard(c)];
  if(e)st.push(actorGuard(e));
  if(existing)st.push(guard('EXISTS(SELECT 1 FROM vineyard_trades WHERE id=?)',[key]),snapshot(a,key,revision,'Handel vorheriger Stand'),...reverse(a,key),S('DELETE FROM vineyard_trades WHERE id=?',[key]));
  st.push(
   guard("EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=? AND (CASE WHEN ?='Verkauf' THEN category='Produkte' AND is_available=1 AND sale_price>0 AND quantity>=? ELSE purchase_price>0 END))",[inventory,type,q]),
   S("INSERT INTO vineyard_trades(id,trade_type,inventory_id,item_name,unit,quantity,unit_price,total,inventory_movement_id,cashbook_id,created_by,customer_id,employee_id,commission_rate,commission_amount) SELECT ?,?,id,item_name,unit,?,CASE WHEN ?='Einkauf' THEN purchase_price ELSE sale_price END,round(?*CASE WHEN ?='Einkauf' THEN purchase_price ELSE sale_price END,2),?,?,?, ?,?,CASE WHEN ?='Verkauf' THEN ? ELSE 0 END,CASE WHEN ?='Verkauf' THEN round(round(?*sale_price,2)*?/100,2) ELSE 0 END FROM vineyard_inventory WHERE id=?",[key,type,q,type,q,type,movement,cash,a.user_id,c,e,type,saleRate,type,q,saleRate,inventory]),
   S("INSERT INTO vineyard_inventory_movements(id,inventory_id,delta,reason,created_by) SELECT ?,inventory_id,CASE trade_type WHEN 'Einkauf' THEN quantity ELSE -quantity END,trade_type||' '||id,? FROM vineyard_trades WHERE id=?",[movement,a.user_id,key]),
   S("UPDATE vineyard_inventory SET quantity=quantity+?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_by=? WHERE id=?",[type==='Einkauf'?q:-q,a.user_id,inventory]),
   S("INSERT INTO vineyard_cashbook(id,kind,amount,category,description,created_by,source_type,source_id) SELECT ?,CASE trade_type WHEN 'Einkauf' THEN 'out' ELSE 'in' END,total,'Ein- und Verkauf',trade_type||': '||quantity||' '||unit||' '||item_name,?,'trade',id FROM vineyard_trades WHERE id=?",[cash,a.user_id,key]),
   ...(existing?[oldSolvent(revision)]:[]),
   audit(a,existing?'Handel geändert':'Handel gebucht','trade',key,{trade_type:type,inventory_id:inventory,quantity:q,employee_id:e,customer_id:c}),
   S('SELECT *,id AS trade_id FROM vineyard_trades WHERE id=?',[key]),clear
  );
  return (await db.batch(st)).at(-2).results[0];
 }
 async function remove(a,key){
  check(a,'trade_edit');if(!id(key))throw Error('Ungültiger Handelsvorgang.');
  const revision=randomUUID();
  await db.batch([current(a,'trade_edit'),guard('EXISTS(SELECT 1 FROM vineyard_trades WHERE id=?)',[key]),snapshot(a,key,revision,'Handel gelöscht'),...reverse(a,key),S('DELETE FROM vineyard_trades WHERE id=?',[key]),oldSolvent(revision),clear]);return null;
 }
 async function assignCommission(a,p){
  check(a,'trade_edit');const key=p.p_trade_id,e=p.p_employee_id,c=p.p_customer_id??null;
  if(!id(key)||!id(e)||c!==null&&!id(c))throw Error('Ungültige Provisionszuordnung.');
  const revision=randomUUID();
  const r=await db.batch([current(a,'trade_edit'),actorGuard(e),customerGuard(c),guard("EXISTS(SELECT 1 FROM vineyard_trades WHERE id=? AND trade_type='Verkauf')",[key]),snapshot(a,key,revision,'Provision vorheriger Stand'),S('UPDATE vineyard_trades SET employee_id=?,customer_id=?,commission_rate=?,commission_amount=round(total*?/100,2) WHERE id=?',[e,c,saleRate,saleRate,key]),oldSolvent(revision),audit(a,'Handelsprovision zugeordnet','trade',key,{employee_id:e,customer_id:c}),S('SELECT * FROM vineyard_trades WHERE id=?',[key]),clear]);return r.at(-2).results[0];
 }
 async function delivery(a,p){
  check(a,'orders_manage');
  const e=p.p_employee_id,i=p.p_inventory_id,q=p.p_quantity,c=p.p_customer_id??null,subtotal=p.p_subtotal,total=p.p_total;
  if(!id(e)||!id(i)||c!==null&&!id(c)||!n(q,0.0001,100000)||!n(subtotal,0.01,1e9)||!n(total,0.01,1e9))throw Error('Ungültige Lieferung.');
  const key=randomUUID(),cash=randomUUID(),token=randomBytes(24).toString('hex');
  const discount="coalesce((SELECT discount_percent FROM vineyard_customers WHERE id=? AND active=1),0)";
  const r=await db.batch([
   current(a,'orders_manage'),actorGuard(e),customerGuard(c),
   guard("EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=? AND category='Produkte' AND quantity>=?)",[i,q]),
   guard("abs(round(?*(1-"+discount+"/100),2)-?)<0.005",[subtotal,c,total]),
   S("UPDATE barrelworks_sequences SET value=value+1 WHERE name='order'"),
   S("INSERT INTO vineyard_orders(id,order_number,status,customer_name,employee_id,completed_by,total,commission_rate,commission_amount,customer_token,created_by,customer_id,subtotal_before_discount,customer_discount_percent,delivery_requested,delivery_date,completed_at,fulfillment_cashbook_id) SELECT ?,'L-'||strftime('%Y%m%d%H%M%f','now')||'-'||printf('%04d',value),'Lieferung abgeschlossen',coalesce((SELECT name FROM vineyard_customers WHERE id=?),'Großhändler'),?,?,round(?,2),?,round(?*?/100,2),?,?,?,round(?,2),"+discount+",0,date('now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),? FROM barrelworks_sequences WHERE name='order'",[key,c,e,e,total,deliveryRate,total,deliveryRate,token,a.user_id,c,subtotal,c,cash]),
   S("INSERT INTO vineyard_order_items(order_id,inventory_id,item_name,unit,quantity,unit_price) SELECT ?,id,item_name,unit,?,?/? FROM vineyard_inventory WHERE id=?",[key,q,total,q,i]),
   S("UPDATE vineyard_inventory SET quantity=quantity-?,updated_by=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",[q,a.user_id,i]),
   S("INSERT INTO vineyard_inventory_movements(inventory_id,delta,reason,created_by) VALUES(?,?,'Lieferung '||?,?)",[i,-q,key,a.user_id]),
   S("INSERT INTO vineyard_cashbook(id,kind,amount,category,description,created_by,source_type,source_id) SELECT ?,'in',total,'Lieferung','Lieferung '||order_number,?,'order',id FROM vineyard_orders WHERE id=?",[cash,a.user_id,key]),
   audit(a,'Lieferung erfasst','delivery',key,{employee_id:e,inventory_id:i,quantity:q,subtotal,total,customer_id:c}),
   S('SELECT * FROM vineyard_orders WHERE id=?',[key]),clear
  ]);return r.at(-2).results[0];
 }
 return Object.freeze({save,remove,assignCommission,delivery});
}
