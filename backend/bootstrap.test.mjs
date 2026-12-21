import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {initialize} from './bootstrap.mjs';
import {createAuth,verifyPassword} from './auth.mjs';
const roles=JSON.parse(readFileSync(new URL('./roles.json',import.meta.url),'utf8'));
test('empty startup seeds only original roles, settings and one new master; restart does not overwrite existing data',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  const db={
   query:async(statement,params=[])=>{
    if(statement.includes('CREATE TABLE IF NOT EXISTS')){sql.exec(statement);return [{results:[]}];}
    return [{results:sql.prepare(statement).all(...params)}];
   },
   batch:async statements=>{
    sql.exec('BEGIN');
    try{const results=statements.map(({sql:statement,params=[]})=>({results:sql.prepare(statement).all(...params)}));sql.exec('COMMIT');return results;}
    catch(e){sql.exec('ROLLBACK');throw e;}
   }
  };
  await assert.rejects(initialize({db,password:'short',displayName:'Testmaster'}));
  assert.equal(sql.prepare("SELECT count(*) n FROM sqlite_schema WHERE name LIKE 'vineyard_%'").get().n,0);
  await initialize({db,password:'example-test-password',displayName:'Testmaster'});
  assert.equal(sql.prepare('SELECT count(*) n FROM vineyard_roles').get().n,roles.length);
  for(const role of roles)assert.deepEqual(JSON.parse(sql.prepare('SELECT permissions FROM vineyard_roles WHERE key=?').get(role.key).permissions),role.permissions);
  const p=sql.prepare('SELECT * FROM vineyard_profiles').all();
  assert.equal(p.length,1);assert.equal(p[0].role_key,'master');assert.equal(p[0].active,1);
  assert.equal(sql.prepare('SELECT count(*) n FROM vineyard_employee_credentials').get().n,1);
  const hash=sql.prepare('SELECT password_hash FROM vineyard_employee_credentials').get().password_hash;
  assert.equal(await verifyPassword('example-test-password',hash),true);
  for(const table of ['inventory','customers','orders','trades','invoices','cashbook','commission_payouts'])assert.equal(sql.prepare('SELECT count(*) n FROM vineyard_'+table).get().n,0);
  sql.prepare("INSERT INTO vineyard_customers(name) VALUES('Local-only test')").run();
  await initialize({db,password:'second-test-password',displayName:'Unexpected replacement'});
  assert.equal(sql.prepare('SELECT count(*) n FROM vineyard_profiles').get().n,1);
  assert.equal(sql.prepare('SELECT password_hash FROM vineyard_employee_credentials').get().password_hash,hash);
  assert.equal(sql.prepare('SELECT count(*) n FROM vineyard_customers').get().n,1);
  const token=await createAuth(db).login('Testmaster','example-test-password');
  assert.match(token,/^[a-f0-9]{64}$/);
  assert.equal((await createAuth(db).actor(token)).role_key,'master');
 }finally{sql.close();}
});
