import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createRecipes} from './recipes.mjs';
test('recipe production and rollback',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 db.exec("INSERT INTO vineyard_roles(key,label) VALUES('master','Test'); INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES('e1','Test','master'); INSERT INTO vineyard_inventory(id,item_name,category,quantity) VALUES('i1','Zutat','Zutaten',10),('p1','Produkt','Produkte',0);");
  db.prepare('UPDATE vineyard_roles SET permissions=? WHERE key=?').run(JSON.stringify({inventory_edit:true}),'master');
 const adapter={batch:async statements=>{db.exec('BEGIN');try{const results=statements.map(({sql,params=[]})=>({results:db.prepare(sql).all(...params)}));db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const recipes=createRecipes(adapter),actor={user_id:'e1',role_key:'master',permissions:{inventory_edit:true}};
 const input={p_name:'Test',p_output_inventory_id:'p1',p_output_quantity:3,p_items:[{inventory_id:'i1',quantity:2}]};
 await assert.rejects(recipes.save({...actor,permissions:{}},input));
 await assert.rejects(recipes.save({...actor,role_key:'mitarbeiter'},input));
 const id=await recipes.save(actor,input);
 assert.equal((await recipes.produce(actor,id,2)).output_quantity,6);
 const stock=()=>db.prepare('SELECT id,quantity FROM vineyard_inventory ORDER BY id').all().map(x=>x.quantity);
 assert.deepEqual(stock(),[6,6]);
 await assert.rejects(recipes.produce(actor,id,4));
 assert.deepEqual(stock(),[6,6]);
 assert.equal(db.prepare('SELECT count(*) AS n FROM vineyard_inventory_movements').get().n,2);
 await assert.rejects(recipes.save(actor,{...input,p_recipe_id:id,p_items:[{inventory_id:'missing',quantity:2}]}));
 assert.equal(db.prepare('SELECT inventory_id FROM vineyard_recipe_items').get().inventory_id,'i1');
 await recipes.remove(actor,id);
 assert.equal(db.prepare('SELECT count(*) AS n FROM vineyard_recipe_items').get().n,0);
 }finally{db.close();}
});
