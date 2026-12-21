import {readFileSync} from 'node:fs';
import {assertReadTable} from './access.mjs';
const columns=JSON.parse(readFileSync(new URL('./read-columns.json',import.meta.url),'utf8'));
const boolFields=new Set(['active','is_available','is_branded','delivery_requested','must_change_password']);
const jsonFields=new Set(['details','permissions','vineyard_roles','vineyard_inventory']);
const operators={eq:'=',neq:'<>',gt:'>',like:'LIKE'};
const quote=x=>'"'+x+'"';
const normalize=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,boolFields.has(k)?Boolean(v):jsonFields.has(k)&&typeof v==='string'?JSON.parse(v):v]));
function expression(table,key){
 if(table==='vineyard_profiles'&&key==='email')return 't.email';
 if(!Object.hasOwn(columns,table)||!columns[table].includes(key))throw Error('Ungültiges Feld.');
 if(table==='vineyard_invoices'&&key==='total')return '(SELECT coalesce(round(sum(line_total),2),0) FROM vineyard_invoice_items WHERE invoice_id=t.id)';
 return 't.'+quote(key);
}
function projection(table,select){
 if(select==='*')return columns[table].map(k=>expression(table,k)+' AS '+quote(k)).join(',');
 // Split top-level commas only; the two allowed nested shapes are fixed joins.
 const pieces=select.match(/[^,()]+(?:\([^()]+\))?/g)||[];
 if(pieces.join(',')!==select||!pieces.length||pieces.length>60)throw Error('Ungültige Feldauswahl.');
 return pieces.map(key=>{
  if(key.startsWith('vineyard_roles:role_key(')&&table==='vineyard_profiles'){
   const fields=key.slice('vineyard_roles:role_key('.length,-1).split(',');
   if(!fields.length||fields.some(k=>!['key','label','permissions','rank_order'].includes(k)))throw Error('Ungültige Rollenauswahl.');
   return "(SELECT json_object("+fields.map(k=>"'"+k+"',"+(k==='permissions'?'json(r.permissions)':'r.'+quote(k))).join(',')+") FROM vineyard_roles r WHERE r.key=t.role_key) AS vineyard_roles";
  }
  if(key.startsWith('vineyard_inventory:inventory_id(')&&table==='vineyard_recipe_items'){
   const fields=key.slice('vineyard_inventory:inventory_id('.length,-1).split(',');
   if(!fields.length||fields.some(k=>!['item_name','unit','category'].includes(k)))throw Error('Ungültige Artikelauswahl.');
   return "(SELECT json_object("+fields.map(k=>"'"+k+"',i."+quote(k)).join(',')+") FROM vineyard_inventory i WHERE i.id=t.inventory_id) AS vineyard_inventory";
  }
  return expression(table,key)+' AS '+quote(key);
 }).join(',');
}
const validValue=v=>v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.length<=1000;
export function createReadApi(db,auth){
 return async function read({token,table,select='*',filters=[],order=[],limit=200,offset=0,count=false,head=false,single=null}){
  const actor=await auth.actor(token);
  if(!actor||actor.must_change_password)throw Error('Anmeldung erforderlich.');
  assertReadTable(actor,table);
  if(!Object.hasOwn(columns,table)||typeof select!=='string'||select.length>2000||!Number.isSafeInteger(limit)||limit<1||limit>500||!Number.isSafeInteger(offset)||offset<0||!Array.isArray(filters)||filters.length>10||!Array.isArray(order)||order.length>5)throw Error('Ungültige Abfrage.');
  if(table==='vineyard_profiles'&&actor.permissions.employees_edit===true&&select==='*')select=columns[table].join(',')+',email';
  if(table==='vineyard_profiles'&&actor.permissions.employees_edit!==true&&(select.includes('email')||filters.some(f=>f.column==='email')||order.some(o=>o.column==='email')))throw Error('Keine Berechtigung.');
  const fields=projection(table,select),params=[];
  const conditions=filters.map(f=>{
   if(!f||typeof f!=='object')throw Error('Ungültiger Filter.');
   const exp=expression(table,f.column),v=f.value;
   if(f.op==='in'){
    if(!Array.isArray(v)||v.length>500||v.some(x=>!validValue(x)))throw Error('Ungültige Werteliste.');
    if(!v.length)return '0';
    params.push(JSON.stringify(v));return exp+' IN (SELECT value FROM json_each(?))';
   }
   if(!Object.hasOwn(operators,f.op)||!validValue(v))throw Error('Ungültiger Filter.');
   if(v===null){if(!['eq','neq'].includes(f.op))throw Error('Ungültiger Filter.');return exp+(f.op==='eq'?' IS NULL':' IS NOT NULL');}
   params.push(v);return exp+' '+operators[f.op]+' ?';
  });
  const sort=order.map(o=>expression(table,o.column)+(o.ascending===false?' DESC':' ASC'));
  const from=' FROM '+quote(table)+' t'+(conditions.length?' WHERE '+conditions.join(' AND '):'');
  const fetchLimit=single?2:limit;
  const statements=[];
  if(count||head)statements.push({sql:'SELECT count(*) AS count'+from,params});
  if(!head)statements.push({sql:'SELECT '+fields+from+(sort.length?' ORDER BY '+sort.join(','):'')+' LIMIT ? OFFSET ?',params:[...params,fetchLimit,offset]});
  const result=await db.batch(statements);
  const total=count||head?result[0]?.results?.[0]?.count??0:null;
  const items=head?[]:(result.at(-1)?.results??[]).map(normalize);
  if(single&&(!['one','maybe'].includes(single)||items.length>1||single==='one'&&items.length!==1))throw Error('Datensatz nicht eindeutig oder nicht vorhanden.');
  return {data:head?null:single?items[0]??null:items,count:total};
 };
}
