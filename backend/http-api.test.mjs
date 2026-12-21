import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHttpApi} from './http-api.mjs';
test('HTTP API origin, request method, token, public route and safe error handling',async()=>{
 const secret='server-only-test-secret';
 const db={query:async(sql)=>{if(sql.includes('SELECT id,item_name'))return [{results:[{id:'p',item_name:'Test',sale_price:5}]}];throw Error(secret);}};
 const origin='https://example.test';
 const handler=createHttpApi(db,{origin});
 const server=createServer(async(req,res)=>{if(!await handler(req,res)){res.statusCode=404;res.end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port+'/api/rpc';
 try{
  const request=(data,headers={})=>fetch(url,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(data)});
  assert.equal((await fetch(url)).status,405);
  assert.equal((await request({name:'vineyard_order_products'},{origin:'https://othertest.example'})).status,403);
  const pub=await request({name:'vineyard_order_products'});assert.equal(pub.status,200);assert.equal((await pub.json()).data[0].item_name,'Test');
  assert.equal((await request({name:'vineyard_update_order_status'})).status,400);
  assert.equal((await request({name:'vineyard_order_products'},{authorization:'Bearer bad'})).status,401);
  const fail=await request({name:'vineyard_public_invoice',params:{p_share_token:'a'.repeat(48)}});assert.equal(fail.status,400);assert.equal((await fail.text()).includes(secret),false);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
