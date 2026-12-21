import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createD1} from './d1.mjs';
const config={accountId:'a'.repeat(32),databaseId:'12345678-1234-1234-1234-123456789abc',token:'test-only-token'};
test('requires configuration',()=>assert.throws(()=>createD1({...config,token:''}),/configuration/));
test('sends bound parameters separately',async()=>{
 const db=createD1({...config,fetchImpl:async(url,options)=>{
 assert.equal(options.headers.Authorization,'Bearer test-only-token');
 assert.deepEqual(JSON.parse(options.body),{sql:'SELECT * FROM example WHERE id = ?',params:["x' OR 1=1"]});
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
