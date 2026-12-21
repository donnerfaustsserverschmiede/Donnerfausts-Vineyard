import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createReadApi} from './read-api.mjs';
test('read API validates filters and joins, normalizes booleans and never exposes credentials',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  db.exec("INSERT INTO vineyard_roles(key,label,permissions) VALUES('master','Master','{\"inventory_view\":true,\"employees_view\":true}'); INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES('m','M','master'); INSERT INTO vineyard_inventory(id,item_name,category,quantity) VALUES('p','Product','Produkte',12),('i','Ingredient','Zutaten',1);");
  const read=createReadApi({batch:async st=>st.map(s=>({results:db.prepare(s.sql).all(...s.params)}))},{actor:async token=>token==='ok'?{permissions:{employees_view:true,inventory_view:true}}:null});
  const p=await read({token:'ok',table:'vineyard_inventory',select:'id,is_available',filters:[{column:'category',op:'eq',value:'Produkte'}],single:'one'});
  assert.equal(p.data.id,'p');assert.equal(p.data.is_available,true);
  const e=await read({token:'ok',table:'vineyard_profiles',select:'display_name,vineyard_roles:role_key(key,label,permissions)',single:'one'});
  assert.equal(e.data.vineyard_roles.permissions.inventory_view,true);
  const count=await read({token:'ok',table:'vineyard_inventory',head:true,count:true});assert.equal(count.count,2);
  await assert.rejects(read({token:'ok',table:'vineyard_employee_credentials'}));
  await assert.rejects(read({token:'ok',table:'vineyard_inventory',select:'password_hash'}));
  await assert.rejects(read({token:'ok',table:'vineyard_inventory',filters:[{column:'id); DROP TABLE vineyard_inventory',op:'eq',value:'x'}]}));
  await assert.rejects(read({token:'bad',table:'vineyard_inventory'}));
 }finally{db.close();}
});
