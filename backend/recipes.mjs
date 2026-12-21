import {randomUUID} from 'node:crypto';
import {hasPermission} from './auth.mjs';
const S=(sql,params=[])=>({sql,params});
const guard=(sql,params)=>S('INSERT INTO barrelworks_assertions(ok) SELECT CASE WHEN '+sql+' THEN 1 ELSE 0 END',params);
const clear=S('DELETE FROM barrelworks_assertions');
const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0&&x<=1e9;
const id=x=>typeof x==='string'&&x.length>0&&x.length<=64;
const check=a=>{if(a?.must_change_password||!hasPermission(a,'inventory_edit'))throw Error('Keine Berechtigung.');};
const manage=a=>{check(a);if(!['master','familienvogt'].includes(a.role_key))throw Error('Keine Berechtigung für Rezeptverwaltung.');};
const live=(a,manage=false)=>guard("EXISTS(SELECT 1 FROM vineyard_profiles u JOIN vineyard_roles r ON r.key=u.role_key WHERE u.user_id=? AND u.active=1 AND u.must_change_password=0 AND json_extract(r.permissions,'$.inventory_edit')=1"+(manage?" AND u.role_key IN ('master','familienvogt')":'')+')',[a.user_id]);
const audit=(a,action,r,details)=>S("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) VALUES(?,?,'recipe',?,?)",[a.user_id,action,r,JSON.stringify(details)]);
export function createRecipes(db){
 async function save(a,p){
 manage(a);
 const name=typeof p.p_name==='string'?p.p_name.trim():'',items=p.p_items,output=p.p_output_inventory_id,q=Number(p.p_output_quantity);
 if(!name||name.length>200||!id(output)||!positive(q)||!Array.isArray(items)||!items.length||items.length>100||items.some(x=>!x||!id(x.inventory_id)||!positive(Number(x.quantity))))throw Error('Ungültiges Rezept.');
 const existing=p.p_recipe_id!=null,r=existing?p.p_recipe_id:randomUUID(),description=String(p.p_description??'').slice(0,4000);
 if(!id(r))throw Error('Ungültiges Rezept.');
 const statements=[live(a,true),guard("EXISTS(SELECT 1 FROM vineyard_inventory WHERE id=? AND category='Produkte')",[output])];
 if(existing)statements.push(guard('EXISTS(SELECT 1 FROM vineyard_recipes WHERE id=?)',[r]),S("UPDATE vineyard_recipes SET name=?,description=?,output_inventory_id=?,output_quantity=?,updated_by=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",[name,description,output,q,a.user_id,r]),S('DELETE FROM vineyard_recipe_items WHERE recipe_id=?',[r]));
 else statements.push(S('INSERT INTO vineyard_recipes(id,name,description,output_inventory_id,output_quantity,created_by,updated_by) VALUES(?,?,?,?,?,?,?)',[r,name,description,output,q,a.user_id,a.user_id]));
 statements.push(...items.map(x=>S('INSERT INTO vineyard_recipe_items(recipe_id,inventory_id,quantity) VALUES(?,?,?)',[r,x.inventory_id,Number(x.quantity)])),audit(a,existing?'Rezept geändert':'Rezept angelegt',r,{name,output_inventory_id:output,output_quantity:q,ingredient_count:items.length}),clear);
 await db.batch(statements);return r;
 }
 async function remove(a,r){manage(a);if(!id(r))throw Error('Ungültiges Rezept.');
 await db.batch([live(a,true),guard('EXISTS(SELECT 1 FROM vineyard_recipes WHERE id=?)',[r]),S("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) SELECT ?,'Rezept gelöscht','recipe',id,json_object('name',name) FROM vineyard_recipes WHERE id=?",[a.user_id,r]),S('DELETE FROM vineyard_recipes WHERE id=?',[r]),clear]);return null;}
 async function produce(a,r,b){check(a);b=Number(b);if(!id(r)||!positive(b))throw Error('Ungültige Produktionsmenge.');
 const t=new Date().toISOString();
 const result=await db.batch([
 live(a),guard('EXISTS(SELECT 1 FROM vineyard_recipes WHERE id=? AND active=1)',[r]),
 guard('NOT EXISTS(SELECT 1 FROM vineyard_recipe_items ri JOIN vineyard_inventory i ON i.id=ri.inventory_id WHERE ri.recipe_id=? AND i.quantity<ri.quantity*?)',[r,b]),
 S('UPDATE vineyard_inventory SET quantity=quantity-(SELECT quantity*? FROM vineyard_recipe_items WHERE recipe_id=? AND inventory_id=vineyard_inventory.id),updated_at=? WHERE id IN (SELECT inventory_id FROM vineyard_recipe_items WHERE recipe_id=?)',[b,r,t,r]),
 S("INSERT INTO vineyard_inventory_movements(inventory_id,delta,reason,created_by) SELECT ri.inventory_id,-ri.quantity*?,'Produktion: '||rc.name,? FROM vineyard_recipe_items ri JOIN vineyard_recipes rc ON rc.id=ri.recipe_id WHERE rc.id=?",[b,a.user_id,r]),
 S('UPDATE vineyard_inventory SET quantity=quantity+(SELECT output_quantity*? FROM vineyard_recipes WHERE id=?),updated_at=? WHERE id=(SELECT output_inventory_id FROM vineyard_recipes WHERE id=?)',[b,r,t,r]),
 S("INSERT INTO vineyard_inventory_movements(inventory_id,delta,reason,created_by) SELECT output_inventory_id,output_quantity*?,'Produktion: '||name,? FROM vineyard_recipes WHERE id=?",[b,a.user_id,r]),
 S("INSERT INTO vineyard_audit_log(actor_id,action,entity,entity_id,details) SELECT ?,'Rezept produziert','recipe',id,json_object('recipe',name,'batches',?,'output_quantity',output_quantity*?) FROM vineyard_recipes WHERE id=?",[a.user_id,b,b,r]),clear,
 S('SELECT id AS recipe_id,? AS batches,output_quantity*? AS output_quantity FROM vineyard_recipes WHERE id=?',[b,b,r])]);
 return result.at(-1).results[0];
 }
 return Object.freeze({save,remove,produce});
}
