import {randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {initialize} from './bootstrap.mjs';
import {createAuth} from './auth.mjs';
import {createHttpApi} from './http-api.mjs';
const tables=[
 'vineyard_recipe_items','vineyard_recipes','vineyard_invoice_items','vineyard_order_items','vineyard_inventory_movements',
 'vineyard_commission_payouts','vineyard_employee_sessions','vineyard_employee_credentials','vineyard_family_entries','vineyard_family_settings',
 'vineyard_orders','vineyard_invoices','vineyard_trades','vineyard_cashbook','vineyard_audit_log','vineyard_inventory','vineyard_customers',
 'vineyard_profiles','vineyard_roles','barrelworks_sequences','barrelworks_assertions'
];
const rows=x=>x[0]?.results??[];
const requireCheck=(value,step)=>{if(!value)throw Error('Live verification failed: '+step);};
async function request(server,body,token,path='rpc'){
 const result=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
  method:'POST',headers:{origin:'https://staging-smoke.invalid','content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
  body:JSON.stringify(body),signal:AbortSignal.timeout(60000)
 });
 const data=await result.json();
 return {status:result.status,data:data.data,error:data.error};
}
export async function verifyLive({db,password,displayName=process.env.BARRELWORKS_ADMIN_EMAIL||'Donnerfaust',log=()=>{}}){
 // Actual initialized master is checked without exposing its password or creating business rows.
 const actualAuth=createAuth(db);
 const master=await actualAuth.login(displayName,password);
 requireCheck(master,'master login');
 try{requireCheck((await actualAuth.actor(master))?.role_key==='master','master session');}
 finally{await actualAuth.revoke(master);}
 requireCheck(await actualAuth.actor(master)===null,'session revocation');
 log('Barrelworks live master login and revocation verified');
 // Isolate synthetic rows from operational tables, using the same D1 transport and
 // real application handlers. Random, fixed-format table namespace, never user input.
 const prefix='bwsmoke_'+randomBytes(8).toString('hex')+'_';
 const rewrite=sql=>sql.replace(/\b(?:vineyard_|barrelworks_)[a-zA-Z0-9_]+/g,m=>prefix+m);
 const shadow=Object.freeze({
  query:(sql,params=[])=>db.query(rewrite(sql),params),
  batch:st=>db.batch(st.map(s=>({...s,sql:rewrite(s.sql)})))
 });
 let server,step='isolated schema';
 try{
  const pw=randomBytes(24).toString('hex'),name='SmokeMaster';
  await initialize({db:shadow,password:pw,displayName:name});
  const api=createHttpApi(shadow,{origin:'https://staging-smoke.invalid'});
  server=createServer(async(req,res)=>{if(!await api(req,res)){res.statusCode=404;res.end();}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  async function rpc(name,params={},token){
   const r=await request(server,{name,params},token);
   requireCheck(r.status===200&&!r.error,step);return r.data;
  }
  async function reject(name,params,token){
   const r=await request(server,{name,params},token);
   requireCheck(r.status===400,step+' rejection');
  }
  step='HTTP login';
  const token=await rpc('vineyard_check_employee_password',{p_employee_id:name,p_password:pw});
  requireCheck(/^[a-f0-9]{64}$/.test(token),step);
  const a=await rpc('barrelworks_current_employee',{},token);
  requireCheck(a.role_key==='master'&&a.permissions.inventory_edit===true,step);
  step='master inventory and role guard';
  await reject('barrelworks_save_inventory',{item:{}});
  const make=(item_name,category,quantity,purchase_price,sale_price)=>rpc('barrelworks_save_inventory',{item:{item_name,category,unit:'Stück',quantity,min_stock:0,purchase_price,sale_price}},token);
  const p=await make('Smoke product','Produkte',10,0,20);
  const ing=await make('Smoke ingredient','Zutaten',10,5,0);
  requireCheck(p.quantity===10&&ing.quantity===10,step);
  const read=await request(server,{table:'vineyard_inventory',select:'id,quantity',filters:[{column:'id',op:'eq',value:p.id}],single:'one'},token,'read');
  requireCheck(read.status===200&&read.data.quantity===10,step+' read');
  requireCheck((await request(server,{table:'vineyard_employee_credentials'},token,'read')).status===400,'credential protection');
  step='customer and public catalogue';
  const customer=await rpc('barrelworks_manage_customer',{action:'create',customer:{name:'Smoke customer',discount_percent:10}},token);
  requireCheck(customer.discount_percent===10,step);
  const products=await rpc('vineyard_order_products');
  requireCheck(products.some(x=>x.id===p.id&&!Object.hasOwn(x,'quantity')),step);
  step='order completion and duplicate protection';
  const order=await rpc('vineyard_create_order_v2',{p_customer_name:'Smoke customer',p_delivery_date:new Date(Date.now()+86400000).toISOString().slice(0,10),p_delivery_requested:true,p_items:[{inventory_id:p.id,quantity:2}]});
  requireCheck(order.total===44,step);
  for(const status of ['In Bearbeitung','Abhol-/Versandbereit','Bestellung abgeschlossen']){
   const o=await rpc('vineyard_update_order_status',{p_order_id:order.id,p_status:status},token);
   requireCheck(o.status===status,step);
  }
  await reject('vineyard_update_order_status',{p_order_id:order.id,p_status:'Bestellung abgeschlossen'},token);
  const publicOrder=await rpc('vineyard_public_order',{p_customer_token:order.customer_token});
  requireCheck(publicOrder.order.status==='Bestellung abgeschlossen',step+' public status');
  step='transaction rollback';
  const tooLarge=await rpc('vineyard_create_order_v2',{p_customer_name:'Smoke customer',p_delivery_date:new Date(Date.now()+86400000).toISOString().slice(0,10),p_items:[{inventory_id:p.id,quantity:100}]});
  for(const status of ['In Bearbeitung','Abhol-/Versandbereit'])await rpc('vineyard_update_order_status',{p_order_id:tooLarge.id,p_status:status},token);
  await reject('vineyard_update_order_status',{p_order_id:tooLarge.id,p_status:'Bestellung abgeschlossen'},token);
  requireCheck(rows(await shadow.query('SELECT quantity FROM vineyard_inventory WHERE id=?',[p.id]))[0].quantity===8,step+' stock');
  requireCheck(rows(await shadow.query("SELECT count(*) n,sum(amount) amount FROM vineyard_cashbook WHERE source_type='order'"))[0].amount===44,step+' cash');
  step='trade';
  const trade=await rpc('vineyard_create_trade',{p_trade_type:'Verkauf',p_inventory_id:p.id,p_quantity:2,p_employee_id:a.user_id,p_customer_id:customer.id},token);
  requireCheck(trade.total===40&&trade.commission_amount===8,step);
  step='invoice';
  const invoice=await rpc('vineyard_save_invoice',{p_type:'Verkauf',p_status:'Offen',p_partner_name:'Smoke customer',p_employee_id:a.user_id,p_items:[{inventory_id:p.id,quantity:1,unit_price:20}]},token);
  requireCheck(invoice.total===20&&invoice.commission_amount===4,step);
  const paid=await rpc('vineyard_save_invoice',{p_invoice_id:invoice.id,p_type:'Verkauf',p_status:'Bezahlt',p_partner_name:'Smoke customer',p_employee_id:a.user_id,p_items:[{inventory_id:p.id,quantity:1,unit_price:20}]},token);
  requireCheck(paid.status==='Bezahlt',step);
  step='production';
  const recipe=await rpc('vineyard_save_recipe',{p_name:'Smoke recipe',p_output_inventory_id:p.id,p_output_quantity:3,p_items:[{inventory_id:ing.id,quantity:2}]},token);
  const produced=await rpc('vineyard_produce_recipe',{p_recipe_id:recipe,p_batches:2},token);
  requireCheck(produced.output_quantity===6,step);
  step='commission and family overview';
  const payout=await rpc('vineyard_pay_commission',{p_employee_id:a.user_id,p_payment_source:'Kasse'},token);
  requireCheck(payout===25.2,step); // 13.20 order + 8 trade + 4 invoice
  await reject('vineyard_pay_commission',{p_employee_id:a.user_id,p_payment_source:'Kasse'},token);
  requireCheck(!!(await rpc('vineyard_family_overview',{},token)).balances,step);
  step='logout';
  await rpc('vineyard_revoke_employee_session',{},token);
  await reject('barrelworks_current_employee',{},token);
  log('Barrelworks live isolated business and HTTP verification passed');
 }catch{throw Error('Live verification failed: '+step);}
 finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  // Only random namespace tables created by this invocation are dropped.
  await db.batch(tables.map(t=>({sql:'DROP TABLE IF EXISTS "'+prefix+t+'"',params:[]})));
  const leftovers=rows(await db.query('SELECT count(*) n FROM sqlite_schema WHERE name LIKE ?',[prefix+'%']))[0]?.n;
  requireCheck(leftovers===0,'isolated cleanup');
  log('Barrelworks live isolated verification cleanup passed');
 }
}
