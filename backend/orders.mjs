import {randomUUID,randomBytes} from 'node:crypto';
import {hasPermission} from './auth.mjs';
const S=(sql,params=[])=>({sql,params});
const guard=(condition,params=[])=>S('INSERT INTO barrelworks_assertions(ok) SELECT CASE WHEN '+condition+' THEN 1 ELSE 0 END',params);
const clear=S('DELETE FROM barrelworks_assertions');
const row=(r)=>r[0]?.results?.[0]??null;
const roles=['master','familienvogt','familienrat','geschaeftsfuehrer'];
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=64;
const requirePermission=(actor,p)=>{if(!hasPermission(actor,p))throw new Error('Keine Berechtigung.');};
const audit=(actor,action,entity,id,details)=>S('INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) VALUES(?,?,?,?,?)',[actor?.user_id??null,action,entity,id,JSON.stringify(details)]);
const now=()=>new Date().toISOString();
const orderResult=id=>S('SELECT * FROM vineyard_orders WHERE id=?',[id]);
export function createOrders(db){
 async function create(p){
  const name=typeof p.p_customer_name==='string'?p.p_customer_name.trim():'';
  const date=p.p_delivery_date;
  if(name.length<2||name.length>200)throw new Error('Bitte gib einen gültigen Namen an.');
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date<now().slice(0,10))throw new Error('Ungültiges Lieferdatum.');
  const items=p.p_items;
  if(!Array.isArray(items)||items.length<1||items.length>50||items.some(x=>!x||!validId(x.inventory_id)||!Number.isFinite(Number(x.quantity))||Number(x.quantity)<=0||Number(x.quantity)>10000))throw new Error('Ungültige Bestellpositionen.');
  const json=JSON.stringify(items.map(x=>({inventory_id:x.inventory_id,quantity:Number(x.quantity)})));
  const id=randomUUID(),token=randomBytes(24).toString('hex'),delivery=p.p_delivery_requested===true?1:0;
  const statements=[
   guard("NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN vineyard_inventory i ON i.id=json_extract(j.value,'$.inventory_id') WHERE i.id IS NULL OR i.category<>'Produkte' OR i.is_available<>1 OR i.sale_price<=0)",[json]),
   S("UPDATE barrelworks_sequences SET value=value+1 WHERE name='order'"),
   S("INSERT INTO vineyard_orders(id,order_number,customer_name,customer_email,customer_phone,customer_address,customer_note,delivery_date,delivery_requested,customer_token) SELECT ?,'BE-'||strftime('%Y','now')||'-'||printf('%04d',value),?,'','','','',?,?,? FROM barrelworks_sequences WHERE name='order'",[id,name,date,delivery,token]),
   S("INSERT INTO vineyard_order_items(order_id,inventory_id,item_name,unit,quantity,unit_price) SELECT ?,i.id,i.item_name,i.unit,json_extract(j.value,'$.quantity'),round(i.sale_price,2) FROM json_each(?) j JOIN vineyard_inventory i ON i.id=json_extract(j.value,'$.inventory_id')",[id,json]),
   S("UPDATE vineyard_orders SET subtotal_before_discount=(SELECT round(sum(line_total),2) FROM vineyard_order_items WHERE order_id=?),delivery_fee=CASE WHEN delivery_requested=1 THEN (SELECT round(sum(line_total)*0.10,2) FROM vineyard_order_items WHERE order_id=?) ELSE 0 END WHERE id=?",[id,id,id]),
   S("UPDATE vineyard_orders SET total=round(subtotal_before_discount+delivery_fee,2) WHERE id=?",[id]),
   S("INSERT INTO vineyard_audit_log(action,entity,entity_id,details) SELECT 'Bestellung eingegangen','order',id,json_object('order_number',order_number,'customer_name',customer_name,'delivery_date',delivery_date,'delivery_requested',delivery_requested,'subtotal',subtotal_before_discount,'delivery_fee',delivery_fee,'total',total,'status',status) FROM vineyard_orders WHERE id=?",[id]),
   clear,
   S("SELECT id,order_number,customer_token,subtotal_before_discount AS subtotal,delivery_fee,total,delivery_date,delivery_requested FROM vineyard_orders WHERE id=?",[id])
  ];
  const r=await db.batch(statements);return r.at(-1).results[0];
 }
 async function status(actor,id,next){
  requirePermission(actor,'orders_manage');if(!validId(id))throw new Error('Ungültige Bestellung.');
  const user=actor.user_id,lead=roles.includes(actor.role_key)?1:0,t=now(),statements=[];
  if(next==='In Bearbeitung'){
   statements.push(guard("EXISTS(SELECT 1 FROM vineyard_orders WHERE id=? AND status='Eingegangen')",[id]),S("UPDATE vineyard_orders SET status='In Bearbeitung',employee_id=?,commission_rate=30,commission_amount=round(total*0.30,2),accepted_at=?,updated_at=? WHERE id=?",[user,t,t,id]));
  }else if(next==='Abhol-/Versandbereit'){
   statements.push(guard("EXISTS(SELECT 1 FROM vineyard_orders WHERE id=? AND status='In Bearbeitung' AND (employee_id=? OR ?=1))",[id,user,lead]),S("UPDATE vineyard_orders SET status='Abhol-/Versandbereit',updated_at=? WHERE id=?",[t,id]));
  }else if(next==='Bestellung abgeschlossen'){
   const cash=randomUUID();
   statements.push(
    guard("EXISTS(SELECT 1 FROM vineyard_orders WHERE id=? AND status='Abhol-/Versandbereit' AND fulfillment_cashbook_id IS NULL)",[id]),
    guard("EXISTS(SELECT 1 FROM vineyard_order_items WHERE order_id=?)",[id]),
    guard("NOT EXISTS(SELECT 1 FROM vineyard_order_items oi LEFT JOIN vineyard_inventory i ON i.id=oi.inventory_id WHERE oi.order_id=? GROUP BY oi.inventory_id,i.id,i.category,i.quantity HAVING i.id IS NULL OR i.category<>'Produkte' OR i.quantity<sum(oi.quantity))",[id]),
    S("UPDATE vineyard_inventory SET quantity=quantity-(SELECT sum(oi.quantity) FROM vineyard_order_items oi WHERE oi.order_id=? AND oi.inventory_id=vineyard_inventory.id),updated_at=?,updated_by=? WHERE id IN (SELECT inventory_id FROM vineyard_order_items WHERE order_id=?)",[id,t,user,id]),
    S("INSERT INTO vineyard_inventory_movements(inventory_id,delta,reason,created_by) SELECT oi.inventory_id,-oi.quantity,'Bestellung '||o.order_number||' abgeschlossen: '||oi.quantity||' '||oi.unit||' '||oi.item_name,? FROM vineyard_order_items oi JOIN vineyard_orders o ON o.id=oi.order_id WHERE o.id=?",[user,id]),
    S("INSERT INTO vineyard_cashbook(id,kind,amount,category,description,created_by,source_type,source_id) SELECT ?,'in',total,'Bestellung','Bestellung '||order_number||' abgeschlossen'||CASE WHEN delivery_requested=1 THEN ' · Lieferung +10%' ELSE '' END,?,'order',id FROM vineyard_orders WHERE id=? AND total>0",[cash,user,id]),
    S("UPDATE vineyard_orders SET status='Bestellung abgeschlossen',completed_by=?,completed_at=?,updated_at=?,commission_rate=coalesce(nullif(commission_rate,0),30),commission_amount=coalesce(nullif(commission_amount,0),round(total*0.30,2)),fulfillment_cashbook_id=CASE WHEN total>0 THEN ? ELSE NULL END WHERE id=?",[user,t,t,cash,id])
   );
  }else if(next==='Storniert'){
   statements.push(guard("EXISTS(SELECT 1 FROM vineyard_orders WHERE id=? AND status NOT IN ('Bestellung abgeschlossen','Lieferung abgeschlossen') AND (employee_id IS NULL OR employee_id=? OR ?=1))",[id,user,lead]),S("UPDATE vineyard_orders SET status='Storniert',updated_at=? WHERE id=?",[t,id]));
  }else throw new Error('Ungültiger Bestellstatus.');
  const action={'In Bearbeitung':'Bestellung angenommen','Abhol-/Versandbereit':'Bestellung abhol-/versandbereit','Bestellung abgeschlossen':'Bestellung abgeschlossen','Storniert':'Bestellung storniert'}[next];
  statements.push(S("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) SELECT ?,?,'order',id,json_object('order_number',order_number,'employee_id',employee_id,'completed_by',completed_by,'commission_rate',commission_rate,'commission_amount',commission_amount,'total',total,'delivery_requested',delivery_requested,'delivery_fee',delivery_fee,'cashbook_id',fulfillment_cashbook_id) FROM vineyard_orders WHERE id=?",[user,action,id]),clear,orderResult(id));
  const result=await db.batch(statements);return result.at(-1).results[0];
 }
 async function remove(actor,id){
  requirePermission(actor,'orders_manage');if(!validId(id))throw new Error('Ungültige Bestellung.');
  await db.batch([guard("EXISTS(SELECT 1 FROM vineyard_orders WHERE id=? AND status NOT IN ('Bestellung abgeschlossen','Lieferung abgeschlossen') AND fulfillment_cashbook_id IS NULL)",[id]),S("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) SELECT ?,'Bestellung gelöscht','order',id,json_object('order_number',order_number,'status',status,'total',total) FROM vineyard_orders WHERE id=?",[actor.user_id,id]),S('DELETE FROM vineyard_orders WHERE id=?',[id]),clear]);return null;
 }
 async function assignCustomer(actor,id,customer){
  requirePermission(actor,'orders_manage');if(!validId(id)||customer!==null&&!validId(customer))throw new Error('Ungültige Bestellung oder Kunde.');
  const t=now();
  const statements=[
   guard("EXISTS(SELECT 1 FROM vineyard_orders WHERE id=? AND status IN ('Eingegangen','In Bearbeitung'))",[id]),
   guard("(? IS NULL OR EXISTS(SELECT 1 FROM vineyard_customers WHERE id=? AND active=1))",[customer,customer]),
   S("UPDATE vineyard_orders SET customer_id=?,customer_discount_percent=coalesce((SELECT discount_percent FROM vineyard_customers WHERE id=?),0),subtotal_before_discount=CASE WHEN subtotal_before_discount>0 THEN subtotal_before_discount ELSE coalesce((SELECT sum(round(line_total,2)) FROM vineyard_order_items WHERE order_id=?),max(0,total-delivery_fee)) END WHERE id=?",[customer,customer,id,id]),
   S("UPDATE vineyard_orders SET total=round(round(subtotal_before_discount*(1-customer_discount_percent/100),2)+delivery_fee,2),updated_at=? WHERE id=?",[t,id]),
   S("UPDATE vineyard_orders SET commission_rate=30,commission_amount=round(total*0.30,2) WHERE id=? AND employee_id IS NOT NULL",[id]),
   S("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) SELECT ?,'Bestellung Kunde zugeordnet','order',id,json_object('order_number',order_number,'customer_id',customer_id,'discount_percent',customer_discount_percent,'subtotal_before_discount',subtotal_before_discount,'delivery_fee',delivery_fee,'total',total) FROM vineyard_orders WHERE id=?",[actor.user_id,id]),
   clear,orderResult(id)];
  return (await db.batch(statements)).at(-1).results[0];
 }
 async function publicOrder(token){
  if(typeof token!=='string'||!/^[a-f0-9]{48}$/.test(token))return null;
  const order=row(await db.query("SELECT o.id,o.order_number,o.status,o.customer_name,o.total,o.delivery_date,o.delivery_requested,o.delivery_fee,o.created_at,o.accepted_at,o.completed_at,coalesce(p.display_name,'') AS employee_name FROM vineyard_orders o LEFT JOIN vineyard_profiles p ON p.user_id=o.employee_id WHERE o.customer_token=?",[token]));
  if(!order)return null;
  const r=await db.query('SELECT item_name,unit,quantity,unit_price,line_total,created_at FROM vineyard_order_items WHERE order_id=? ORDER BY created_at',[order.id]);
  return {order,items:r[0].results};
 }
 return Object.freeze({create,status,remove,assignCustomer,publicOrder});
}
