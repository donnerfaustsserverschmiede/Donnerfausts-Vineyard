import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initialize} from './bootstrap.mjs';
import {verifyLive} from './live-smoke.mjs';
test('end-to-end pre-release smoke with real handlers, isolated test tables and cleanup',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  const db={
   query:async(s,params=[])=>{
    if(s.includes('CREATE TABLE IF NOT EXISTS')){sql.exec(s);return [{results:[]}];}
    return [{results:sql.prepare(s).all(...params)}];
   },
   batch:async st=>{
    sql.exec('BEGIN');try{const r=st.map(({sql:s,params=[]})=>({results:sql.prepare(s).all(...params)}));sql.exec('COMMIT');return r;}
    catch(e){sql.exec('ROLLBACK');throw e;}
   }
  };
  const password='local-smoke-password';
  await initialize({db,password,displayName:'Testmaster'});
  await verifyLive({db,password,displayName:'Testmaster'});
  assert.equal(sql.prepare("SELECT count(*) n FROM sqlite_schema WHERE name LIKE 'bwsmoke_%'").get().n,0);
  for(const t of ['inventory','orders','trades','invoices','cashbook','employee_sessions'])assert.equal(sql.prepare('SELECT count(*) n FROM vineyard_'+t).get().n,0);
  assert.equal(sql.prepare('SELECT count(*) n FROM vineyard_profiles').get().n,1);
 }finally{sql.close();}
});
