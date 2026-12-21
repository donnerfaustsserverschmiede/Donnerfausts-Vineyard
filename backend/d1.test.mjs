import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createD1} from './d1.mjs';
const config={accountId:'a'.repeat(32),databaseId:'12345678-1234-1234-1234-123456789abc',token:'test-only-token'};
test('requires configuration',()=>assert.throws(()=>createD1({...config,token:''}),/configuration/));
test('sends bound parameters separately',async()=>{
 const db=createD1({...config,fetchImpl:async(url,options)=>{
 assert.equal(options.headers.Authorization,'Bearer test-only-token');
 assert.deepEqual(JSON.parse(options.body),{sql:"SELECT * FROM example WHERE id = json_extract(?,'$')",params:[JSON.stringify("x' OR 1=1")]});
 return {ok:true,json:async()=>({success:true,result:[{success:true,results:[]}]})};
 }});
 assert.deepEqual(await db.query('SELECT * FROM example WHERE id = ?',["x' OR 1=1"]),[{success:true,results:[]}]);
});
test('does not disclose remote error body',async()=>{
 const db=createD1({...config,fetchImpl:async()=>({ok:false,status:403,json:async()=>({secret:config.token})})});
 await assert.rejects(db.query('SELECT 1'),{message:'D1 request failed: HTTP 403'});
});
test('rejects unsuccessful query',async()=>{
 const db=createD1({...config,fetchImpl:async()=>({ok:true,json:async()=>({success:true,result:[{success:false}]})})});
 await assert.rejects(db.query('SELECT 1'),/D1 query failed/);
});

test('REST string parameters preserve SQLite numeric, boolean and null types in a batch',async()=>{
 const sqlDb=new DatabaseSync(':memory:');
 try{
  const db=createD1({...config,fetchImpl:async(url,options)=>{
   const payload=JSON.parse(options.body),queries=payload.batch??[payload];
   assert.ok(queries.every(q=>q.params.every(v=>typeof v==='string')));
   return {ok:true,json:async()=>({success:true,result:queries.map(q=>({success:true,results:sqlDb.prepare(q.sql).all(...q.params)}))})};
  }});
  const result=await db.batch([{sql:"SELECT ? AS n,? AS b,? AS missing,? AS text,'?' AS literal",params:[12.5,true,null,"x' OR 1=1"]},{sql:'SELECT typeof(?) AS type',params:[42]}]);
  assert.equal(result[0].results[0].n,12.5);assert.equal(result[0].results[0].b,1);assert.equal(result[0].results[0].missing,null);assert.equal(result[0].results[0].text,"x' OR 1=1");assert.equal(result[0].results[0].literal,'?');assert.equal(result[1].results[0].type,'integer');
  await assert.rejects(db.query('SELECT ?,?',[1]));
 }finally{sqlDb.close();}
});
