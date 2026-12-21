import {createCashReports} from './cash-reports.mjs';
import {listGameRoutes,createGameDirectory,createGameTasks} from './rp-routes.mjs';
import {createFamilyInventory,createFamilyGameTrades,createFamilyGameCash} from './family-inventory.mjs';
import {createAuth,hasPermission} from './auth.mjs';
import {createOrders} from './orders.mjs';
import {createRecipes} from './recipes.mjs';
import {createOperations} from './operations.mjs';
import {createTrades} from './trades.mjs';
import {createInvoices} from './invoices.mjs';
import {createFinance} from './finance.mjs';
import {createReadApi} from './read-api.mjs';
const rows=r=>r[0]?.results??[];
// Transport-independent allowlist: no client SQL, table writes, role claims or actor IDs.
// HTTP integration must add request size, origin and rate limiting before public exposure.
export function createRpc(db){
 const auth=createAuth(db),orders=createOrders(db),recipes=createRecipes(db),ops=createOperations(db);
 const presence=new Map();
 const familyInventory=createFamilyInventory(db),familyGameTrades=createFamilyGameTrades(db),familyGameCash=createFamilyGameCash(db);
 const read=createReadApi(db,auth),finance=createFinance(db),invoices=createInvoices(db),trades=createTrades(db);
 const cashReport=createCashReports(db);
 const directory=createGameDirectory(db),gameTasks=createGameTasks(db);
 const publicHandlers=Object.freeze({
  vineyard_order_products:async()=>rows(await db.query("SELECT id,item_name,unit,sale_price,CASE WHEN owner_customer_id IS NULL THEN 0 ELSE 1 END AS owner_customer_id,is_branded FROM vineyard_inventory WHERE category='Produkte' AND is_available=1 AND sale_price>0 ORDER BY item_name")),
  vineyard_create_order_v2:p=>orders.create(p),
  vineyard_public_order:p=>orders.publicOrder(p.p_customer_token),
  vineyard_public_invoice:p=>ops.publicInvoice(p.p_share_token),
  vineyard_check_employee_password:async p=>{
   const token=await auth.login(p.p_employee_id,p.p_password);
   if(token){
    const actor=await auth.actor(token);
    if(actor)await db.query("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) VALUES(?,'Mitarbeiter angemeldet','session',?,?)",[actor.user_id,actor.user_id,JSON.stringify({display_name:actor.display_name})]);
   }
   return token;
  }
 });
 const privateHandlers=Object.freeze({
  barrelworks_cash_report:(a,p)=>cashReport(a,p),
  vineyard_order_employees:async(a)=>{
   if(!['orders_manage','invoice_view','invoice_edit','trade_edit','employees_view','inventory_edit'].some(k=>hasPermission(a,k)))throw Error('Keine Berechtigung.');
   return rows(await db.query('SELECT user_id,display_name,role_key,active FROM vineyard_profiles WHERE active=1 ORDER BY display_name'));
  },
  vineyard_update_order_status:(a,p)=>orders.status(a,p.p_order_id,p.p_status),
  vineyard_delete_order:(a,p)=>orders.remove(a,p.p_order_id),
  vineyard_assign_order_customer:(a,p)=>orders.assignCustomer(a,p.p_order_id,p.p_customer_id??null),
  vineyard_adjust_inventory:(a,p)=>ops.adjustInventory(a,p.p_inventory_id,p.p_delta,p.p_reason),
  vineyard_set_product_availability:(a,p)=>ops.availability(a,p.p_inventory_id,p.p_is_available),
  vineyard_delete_inventory:(a,p)=>ops.removeInventory(a,p.p_inventory_id),
  vineyard_save_recipe:(a,p)=>recipes.save(a,p),
  vineyard_delete_recipe:(a,p)=>recipes.remove(a,p.p_recipe_id),
  vineyard_produce_recipe:(a,p)=>recipes.produce(a,p.p_recipe_id,p.p_batches),
  vineyard_manage_employee:(a,p)=>ops.employee(a,p),
  vineyard_create_trade:(a,p)=>trades.save(a,{...p,p_trade_id:null}),
  vineyard_update_trade:(a,p)=>trades.save(a,p),
  vineyard_delete_trade:(a,p)=>trades.remove(a,p.p_trade_id),
  vineyard_assign_trade_commission:(a,p)=>trades.assignCommission(a,p),
  vineyard_create_delivery:(a,p)=>trades.delivery(a,p),
  vineyard_save_invoice:(a,p)=>invoices.save(a,p),
  vineyard_delete_invoice:(a,p)=>invoices.remove(a,p.p_invoice_id),
  vineyard_pay_commission:(a,p)=>finance.payCommission(a,p),
  vineyard_family_overview:a=>finance.overview(a),
  vineyard_family_inventory_list:a=>familyInventory.list(a),
  vineyard_family_inventory_overview:(a,p)=>familyInventory.overview(a,p),
  vineyard_family_inventory_manage:(a,p)=>familyInventory.manage(a,p),
  vineyard_family_game_cash_overview:a=>familyGameCash.overview(a),
  vineyard_family_game_cash_book:(a,p)=>familyGameCash.book(a,p),
  vineyard_family_game_trade_overview:a=>familyGameTrades.overview(a),
  vineyard_family_game_trade_book:(a,p)=>familyGameTrades.book(a,p),
  vineyard_family_game_routes_list:a=>listGameRoutes(db,a),
  vineyard_family_game_routes_overview:a=>directory.overview(a),
  vineyard_family_game_routes_manage:(a,p)=>directory.manage(a,p),
  vineyard_family_game_tasks_overview:a=>gameTasks.overview(a),
  vineyard_family_game_task_commissions:a=>gameTasks.commissions(a),
  vineyard_family_game_tasks_manage:(a,p)=>gameTasks.manage(a,p),
  vineyard_family_set_percent:(a,p)=>finance.setPercent(a,p),
  vineyard_family_save_report:(a,p)=>finance.saveReport(a,p),
  vineyard_family_deposit:(a,p)=>finance.deposit(a,p),
  vineyard_family_withdraw:(a,p)=>finance.withdraw(a,p),
  barrelworks_inventory_meta:(a,p)=>ops.catalogMeta(a,p.id,p.item),
  barrelworks_save_inventory:(a,p)=>ops.saveInventory(a,p.id??null,p.item),
  barrelworks_manage_customer:(a,p)=>ops.customer(a,p.action,p.id??null,p.customer),
  barrelworks_manage_cash:(a,p)=>ops.cash(a,p.action,p.id??null,p.booking)
 });
 async function invoke(name,p={},token){
  if(typeof name!=='string'||p===null||typeof p!=='object'||Array.isArray(p))throw Error('Ungültige Anfrage.');
  if(Object.hasOwn(publicHandlers,name))return publicHandlers[name](p);
  if(name==='vineyard_revoke_employee_session'){
   presence.delete(token);const a=await auth.actor(token);const revoked=await auth.revoke(token);
   if(a)await db.query("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) VALUES(?,'Mitarbeiter abgemeldet','session',?,?)",[a.user_id,a.user_id,JSON.stringify({display_name:a.display_name})]);
   return revoked;
  }
  const a=await auth.actor(token);
  if(!a)throw Error('Anmeldung erforderlich.');
  if(name==='vineyard_current_employee_id')return a.user_id;
  if(name==='barrelworks_current_employee')return a;
  if(a.must_change_password)throw Error('Passwortänderung erforderlich.');
  if(name==='barrelworks_presence'){
   const now=Date.now();
   for(const [key,entry] of presence)if(entry.expires<=now)presence.delete(key);
   if(presence.size>=2048&&!presence.has(token))throw Error('Präsenz momentan nicht verfügbar.');
   presence.set(token,{user_id:a.user_id,display_name:a.display_name,expires:now+60000});
   return [...new Map([...presence.values()].map(x=>[x.user_id,{user_id:x.user_id,display_name:x.display_name}])).values()];
  }
  if(!Object.hasOwn(privateHandlers,name))throw Error('Unbekannte Funktion.');
  if(name.startsWith('vineyard_family_')&&!['master','council','leadership','covenant'].includes(a.role_key))throw Error('Keine Berechtigung.');
  return privateHandlers[name](a,p);
 }
 return Object.freeze({invoke,read});
}
