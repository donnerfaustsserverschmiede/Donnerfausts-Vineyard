import {randomUUID} from 'node:crypto';
import {hasPermission,hashPassword} from './auth.mjs';
const S=(sql,params=[])=>({sql,params});
const guard=(sql,params=[])=>S('INSERT INTO barrelworks_assertions(ok) SELECT CASE WHEN '+sql+' THEN 1 ELSE 0 END',params);
const clear=S('DELETE FROM barrelworks_assertions');
const now=()=>new Date().toISOString();
const id=x=>typeof x==='string'&&x.length>0&&x.length<=64;
const requireId=x=>{if(!id(x))throw Error('Ungültige ID.');return x;};
const str=(x,max,empty=false)=>{if(typeof x!=='string'||x.trim().length>max||(!empty&&!x.trim()))throw Error('Ungültiger Text.');return x.trim();};
const num=(x,min=0,max=1e9)=>{if(typeof x!=='number'||!Number.isFinite(x)||x<min||x>max)throw Error('Ungültiger Zahlenwert.');return x;};
const money=x=>Math.round(num(x)*100)/100;
const flag=x=>{if(typeof x!=='boolean')throw Error('Ungültiger Status.');return Number(x);};
const perm=(a,p)=>{if(!hasPermission(a,p)||a.must_change_password)throw Error('Keine Berechtigung.');};
const current=(a,p)=>guard("EXISTS(SELECT 1 FROM vineyard_profiles u JOIN vineyard_roles r ON r.key=u.role_key WHERE u.user_id=? AND u.active=1 AND u.must_change_password=0 AND json_extract(r.permissions,?)=1)",[a.user_id,'$.'+p]);
const catalogRoles=['master','familienvogt','familienrat','geschaeftsfuehrer'];
const catalog=(a)=>{perm(a,'inventory_edit');if(!catalogRoles.includes(a.role_key))throw Error('Keine Berechtigung für Lagerstammdaten.');};
const currentCatalog=(a)=>guard("EXISTS(SELECT 1 FROM vineyard_profiles u JOIN vineyard_roles r ON r.key=u.role_key WHERE u.user_id=? AND u.active=1 AND u.must_change_password=0 AND json_extract(r.permissions,'$.inventory_edit')=1 AND u.role_key IN ('master','familienvogt','familienrat','geschaeftsfuehrer'))",[a.user_id]);
const audit=(a,action,entity,key,details={})=>S('INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) VALUES(?,?,?,?,?)',[a.user_id,action,entity,key,JSON.stringify(details)]);
const exists=(table,key)=>guard('EXISTS(SELECT 1 FROM '+table+' WHERE id=?)',[key]);
const result=(table,key)=>S('SELECT * FROM '+table+' WHERE id=?',[key]);
async function commit(db,statements){const r=await db.batch([...statements,clear]);return r.at(-2)?.results?.[0]??null;}
export function createOperations(db){
 async function employee(a,p){
  perm(a,'employees_edit');
  const action=p.p_action;
  if(!['create','update','delete'].includes(action))throw Error('Ungültige Mitarbeiteraktion.');
  const creating=action==='create',deleting=action==='delete';
  const key=creating?randomUUID():requireId(p.p_employee_id);
  if(key===a.user_id)throw Error('Das eigene Konto kann hier nicht geändert werden.');
  const targetGuard=guard("EXISTS(SELECT 1 FROM vineyard_profiles t JOIN vineyard_roles tr ON tr.key=t.role_key JOIN vineyard_profiles u ON u.user_id=? JOIN vineyard_roles ar ON ar.key=u.role_key WHERE t.user_id=? AND t.active=1 AND t.role_key<>'master' AND tr.rank_order<ar.rank_order)",[a.user_id,key]);
  const st=[current(a,'employees_edit')];
  if(!creating)st.push(targetGuard);
  if(deleting){
   st.push(S('UPDATE vineyard_profiles SET active=0 WHERE user_id=?',[key]),S('DELETE FROM vineyard_employee_sessions WHERE employee_id=?',[key]),audit(a,'Mitarbeiter deaktiviert','employee',key),S('SELECT user_id,display_name,role_key,active FROM vineyard_profiles WHERE user_id=?',[key]));
   return commit(db,st);
  }
  const first=str(p.p_first_name,100),last=str(p.p_last_name,100),email=str(p.p_email,254).toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Ungültige E-Mail-Adresse.');
  const name=first+' '+last,role=str(p.p_role_key,64);
  if(role==='master'||role==='admin')throw Error('Diese Rolle darf nicht vergeben werden.');
  const password=p.p_password;
  if(creating&&!password)throw Error('Ein Passwort ist erforderlich.');
  const hash=password==null||password===''?null:await hashPassword(password);
  st.push(guard("EXISTS(SELECT 1 FROM vineyard_roles tr JOIN vineyard_profiles u ON u.user_id=? JOIN vineyard_roles ar ON ar.key=u.role_key WHERE tr.key=? AND tr.rank_order<ar.rank_order)",[a.user_id,role]),guard('NOT EXISTS(SELECT 1 FROM vineyard_profiles WHERE active=1 AND lower(email)=lower(?) AND user_id<>?)',[email,key]));
  if(creating)st.push(S('INSERT INTO vineyard_profiles(user_id,display_name,role_key,first_name,last_name,email) VALUES(?,?,?,?,?,?)',[key,name,role,first,last,email]));
  else st.push(S('UPDATE vineyard_profiles SET display_name=?,role_key=?,first_name=?,last_name=?,email=? WHERE user_id=?',[name,role,first,last,email,key]));
  if(hash)st.push(S("INSERT INTO vineyard_employee_credentials(employee_id,password_hash,updated_at) VALUES(?,?,?) ON CONFLICT(employee_id) DO UPDATE SET password_hash=excluded.password_hash,updated_at=excluded.updated_at",[key,hash,now()]),S('UPDATE vineyard_profiles SET must_change_password=0 WHERE user_id=?',[key]));
  if(!creating)st.push(S('DELETE FROM vineyard_employee_sessions WHERE employee_id=?',[key]));
  st.push(audit(a,creating?'Mitarbeiter angelegt':'Mitarbeiter geändert','employee',key,{display_name:name,role_key:role,password_changed:!!hash}),S('SELECT user_id,display_name,role_key,active FROM vineyard_profiles WHERE user_id=?',[key]));
  return commit(db,st);
 }
 async function adjustInventory(a,key,delta,reason){
  perm(a,'inventory_edit');requireId(key);num(delta,-1e9);if(delta===0)throw Error('Menge darf nicht null sein.');reason=str(reason,1000);
  return commit(db,[current(a,'inventory_edit'),exists('vineyard_inventory',key),guard('EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=? AND quantity+?>=0)',[key,delta]),S('UPDATE vineyard_inventory SET quantity=quantity+?,updated_at=?,updated_by=? WHERE id=?',[delta,now(),a.user_id,key]),S('INSERT INTO vineyard_inventory_movements(inventory_id,delta,reason,created_by) VALUES(?,?,?,?)',[key,delta,reason,a.user_id]),audit(a,'Lagerbestand angepasst','inventory',key,{delta,reason}),result('vineyard_inventory',key)]);
 }
 async function availability(a,key,available){
  catalog(a);requireId(key);const f=flag(available);
  return commit(db,[currentCatalog(a),guard("EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=? AND category='Produkte')",[key]),S('UPDATE vineyard_inventory SET is_available=?,updated_at=?,updated_by=? WHERE id=?',[f,now(),a.user_id,key]),audit(a,'Produktverfügbarkeit geändert','inventory',key,{is_available:available}),result('vineyard_inventory',key)]);
 }
 async function catalogMeta(a,key,p){
  catalog(a);requireId(key);
  const st=[currentCatalog(a),exists('vineyard_inventory',key)];
  if(Object.hasOwn(p,'owner_customer_id')){
   const owner=p.owner_customer_id==null?null:requireId(p.owner_customer_id);
   st.push(guard('(? IS NULL OR EXISTS(SELECT 1 FROM vineyard_customers WHERE id=?))',[owner,owner]),S('UPDATE vineyard_inventory SET owner_customer_id=?,updated_by=?,updated_at=? WHERE id=?',[owner,a.user_id,now(),key]));
  }
  if(Object.hasOwn(p,'is_branded')){
   const branded=flag(p.is_branded);
   st.push(guard("EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=? AND category='Produkte')",[key]),S('UPDATE vineyard_inventory SET is_branded=?,updated_by=?,updated_at=? WHERE id=?',[branded,a.user_id,now(),key]));
  }
  if(!Object.hasOwn(p,'owner_customer_id')&&!Object.hasOwn(p,'is_branded'))throw Error('Keine Änderung.');
  st.push(audit(a,'Produktstammdaten geändert','inventory',key),result('vineyard_inventory',key));return commit(db,st);
 }
 async function saveInventory(a,key,p){
  catalog(a);const create=key==null;key=create?randomUUID():requireId(key);
  const name=str(p.item_name,200),category=p.category,unit=str(p.unit,40),quantity=num(p.quantity),min=num(p.min_stock),purchase=money(p.purchase_price),sale=money(p.sale_price),owner=p.owner_customer_id==null?null:requireId(p.owner_customer_id);
  if(!['Zutaten','Produkte'].includes(category)||category==='Zutaten'&&sale!==0||category==='Produkte'&&purchase!==0)throw Error('Ungültige Produktkategorie oder Preis.');
  const st=[currentCatalog(a),guard('(? IS NULL OR EXISTS(SELECT 1 FROM vineyard_customers WHERE id=?))',[owner,owner])];
  if(create)st.push(S('INSERT INTO vineyard_inventory(id,item_name,category,unit,quantity,min_stock,purchase_price,sale_price,owner_customer_id,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[key,name,category,unit,quantity,min,purchase,sale,owner,a.user_id,now()]),S("INSERT INTO vineyard_inventory_movements(inventory_id,delta,reason,created_by) SELECT ?,?,'Anfangsbestand',? WHERE ?<>0",[key,quantity,a.user_id,quantity]));
  else st.push(exists('vineyard_inventory',key),S("INSERT INTO vineyard_inventory_movements(inventory_id,delta,reason,created_by) SELECT id,?-quantity,'Bestandskorrektur',? FROM vineyard_inventory WHERE id=? AND quantity<>?",[quantity,a.user_id,key,quantity]),S('UPDATE vineyard_inventory SET item_name=?,category=?,unit=?,quantity=?,min_stock=?,purchase_price=?,sale_price=?,owner_customer_id=?,updated_by=?,updated_at=? WHERE id=?',[name,category,unit,quantity,min,purchase,sale,owner,a.user_id,now(),key]));
  st.push(audit(a,create?'Lagerartikel angelegt':'Lagerartikel geändert','inventory',key,{name,category,quantity}),result('vineyard_inventory',key));return commit(db,st);
 }
 async function removeInventory(a,key){
  catalog(a);requireId(key);
  return commit(db,[currentCatalog(a),exists('vineyard_inventory',key),guard('NOT EXISTS(SELECT 1 FROM vineyard_order_items WHERE inventory_id=?) AND NOT EXISTS(SELECT 1 FROM vineyard_invoice_items WHERE inventory_id=?) AND NOT EXISTS(SELECT 1 FROM vineyard_trades WHERE inventory_id=?) AND NOT EXISTS(SELECT 1 FROM vineyard_inventory_movements WHERE inventory_id=?) AND EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=? AND quantity=0)',[key,key,key,key,key]),audit(a,'Lagerartikel gelöscht','inventory',key),S('DELETE FROM vineyard_inventory WHERE id=?',[key]),S('SELECT NULL AS deleted')]);
 }
 async function customer(a,action,key,p={}){
  perm(a,'orders_manage');const create=action==='create';key=create?randomUUID():requireId(key);const st=[current(a,'orders_manage')];
  if(!create)st.push(exists('vineyard_customers',key));
  if(action==='delete'){
   st.push(guard('NOT EXISTS(SELECT 1 FROM vineyard_orders WHERE customer_id=?) AND NOT EXISTS(SELECT 1 FROM vineyard_invoices WHERE customer_id=?) AND NOT EXISTS(SELECT 1 FROM vineyard_trades WHERE customer_id=?) AND NOT EXISTS(SELECT 1 FROM vineyard_inventory WHERE owner_customer_id=?)',[key,key,key,key]),audit(a,'Kunde gelöscht','customer',key),S('DELETE FROM vineyard_customers WHERE id=?',[key]),S('SELECT NULL AS deleted'));return commit(db,st);
  }
  if(action==='toggle')st.push(S('UPDATE vineyard_customers SET active=?,updated_at=? WHERE id=?',[flag(p.active),now(),key]));
  else if(create||action==='update'){
   const name=str(p.name,200),discount=num(p.discount_percent,0,100),notes=str(p.notes??'',4000,true);
   if(create)st.push(S('INSERT INTO vineyard_customers(id,name,discount_percent,notes) VALUES(?,?,?,?)',[key,name,discount,notes]));
   else st.push(S('UPDATE vineyard_customers SET name=?,discount_percent=?,notes=?,updated_at=? WHERE id=?',[name,discount,notes,now(),key]));
  }else throw Error('Ungültige Kundenaktion.');
  st.push(audit(a,'Kunde '+(create?'angelegt':'geändert'),'customer',key),result('vineyard_customers',key));return commit(db,st);
 }
 async function cash(a,action,key,p={}){
  perm(a,'cash_edit');const create=action==='create';key=create?randomUUID():requireId(key);const st=[current(a,'cash_edit')];
  if(!create)st.push(guard('EXISTS(SELECT 1 FROM vineyard_cashbook WHERE id=? AND source_type IS NULL AND source_id IS NULL)',[key]));
  if(action==='delete'){
   st.push(audit(a,'Manuelle Kassenbuchung gelöscht','cashbook',key),S('DELETE FROM vineyard_cashbook WHERE id=?',[key]),S('SELECT NULL AS deleted'));return commit(db,st);
  }
  const kind=p.kind,amount=money(p.amount),category=str(p.category,100),description=str(p.description,1000);
  if(!['in','out'].includes(kind)||amount<=0)throw Error('Ungültige Kassenbuchung.');
  if(create)st.push(S('INSERT INTO vineyard_cashbook(id,kind,amount,category,description,created_by) VALUES(?,?,?,?,?,?)',[key,kind,amount,category,description,a.user_id]));
  else if(action==='update')st.push(S('UPDATE vineyard_cashbook SET kind=?,amount=?,category=?,description=? WHERE id=?',[kind,amount,category,description,key]));
  else throw Error('Ungültige Kassenaktion.');
  st.push(audit(a,'Manuelle Kassenbuchung '+(create?'angelegt':'geändert'),'cashbook',key,{kind,amount,category,description}),result('vineyard_cashbook',key));return commit(db,st);
 }
 async function publicInvoice(token){
  if(typeof token!=='string'||!/^[a-f0-9]{48}$/.test(token))return null;
  const r=await db.batch([S("SELECT i.invoice_number,i.invoice_type,i.partner_name,i.status,i.created_at,coalesce(p.display_name,'') AS employee_name FROM vineyard_invoices i LEFT JOIN vineyard_profiles p ON p.user_id=i.employee_id WHERE i.share_token=? AND i.status<>'Storniert'",[token]),S("SELECT item_name,unit,quantity,unit_price,line_total FROM vineyard_invoice_items WHERE invoice_id=(SELECT id FROM vineyard_invoices WHERE share_token=? AND status<>'Storniert') ORDER BY created_at,id",[token])]);
  return r[0]?.results?.[0]?{invoice:r[0].results[0],items:r[1].results}:null;
 }
 return Object.freeze({employee,adjustInventory,availability,saveInventory,catalogMeta,removeInventory,customer,cash,publicInvoice});
}
