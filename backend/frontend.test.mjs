import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script,createContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('active frontend pages are syntactically valid and have no legacy database endpoint',()=>{
 for(const path of ['app.js','barrelworks-client.js']){const source=read(path);assert.doesNotMatch(source,/supabase\.co|cdn\.jsdelivr\.net\/npm\/@supabase/i);new Script(source);}
 for(const path of ['index.html','bestellung.html','bestellstatus.html']){
  const source=read(path);assert.doesNotMatch(source,/supabase\.co|cdn\.jsdelivr\.net\/npm\/@supabase/i);
  assert.match(source,/barrelworks-client\.js/);
  for(const match of source.matchAll(/<script>([\s\S]*?)<\/script>/g))new Script(match[1]);
 }
});
test('client uses only same-origin RPC/read endpoints and explicit mutation handlers',async()=>{
 const requests=[];
 const context=createContext({window:{},sessionStorage:{getItem:()=> 'a'.repeat(64)},fetch:async(url,init)=>{requests.push({url,headers:init.headers,body:JSON.parse(init.body)});return {ok:true,json:async()=>({data:null,error:null,count:1})};}});
 new Script(read('barrelworks-client.js')).runInContext(context);
 const client=context.window.barrelworksClient;
 await client.from('vineyard_inventory').select('id').eq('id','p').single();
 assert.equal(requests[0].url,'/api/read');assert.equal(requests[0].body.filters[0].value,'p');
 await client.from('vineyard_cashbook').delete().eq('id','b');
 assert.equal(requests[1].body.name,'barrelworks_manage_cash');assert.equal(requests[1].body.params.id,'b');
 await client.rpc('vineyard_public_order',{p_customer_token:'t'});
 assert.equal(requests[2].headers.Authorization,undefined);
 const denied=await client.from('vineyard_employee_credentials').update({password_hash:'x'}).eq('id','y');
 assert.ok(denied.error);assert.equal(requests.length,3);
});
