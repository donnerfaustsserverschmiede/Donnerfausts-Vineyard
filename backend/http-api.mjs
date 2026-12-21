import {createRpc} from './rpc.mjs';
const LIMIT=64*1024;
const TOKEN=/^[a-f0-9]{64}$/;
export function createHttpApi(db,{origin,clock=()=>Date.now()}={}){
 if(typeof origin!=='string'||!/^https?:\/\/[^/]+$/.test(origin))throw Error('Explicit application origin required.');
 const rpc=createRpc(db),limits=new Map();
 let activeLogins=0;
 function allow(key,max,window){
  const t=clock();
  for(const [k,v] of limits)if(v.until<=t)limits.delete(k);
  if(limits.size>10000&&!limits.has(key))return false;
  const entry=limits.get(key)||{count:0,until:t+window};
  if(entry.count>=max)return false;
  entry.count++;limits.set(key,entry);return true;
 }
 function send(res,status,data,error=null){
  res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify({data,error:error?{message:error}:null}));
 }
 async function body(req){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw Error('JSON erforderlich.');
  const raw=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>LIMIT)throw Error('Anfrage zu groß.');raw.push(chunk);}
  const value=JSON.parse(Buffer.concat(raw).toString('utf8'));
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Ungültige Anfrage.');
  return value;
 }
 return async function handle(req,res){
  const path=new URL(req.url,'http://localhost').pathname;
  if(!path.startsWith('/api/'))return false;
  if(req.method!=='POST'){send(res,405,null,'Nur POST-Anfragen erlaubt.');return true;}
  if(req.headers.origin!==origin){send(res,403,null,'Unzulässiger Ursprung.');return true;}
  const client=req.socket.remoteAddress||'unknown'; // Do not trust client-supplied forwarding headers.
  if(!allow('request:'+client,240,60000)){send(res,429,null,'Bitte versuche es später erneut.');return true;}
  const authorization=req.headers.authorization||'',token=authorization.startsWith('Bearer ')?authorization.slice(7):undefined;
  if(token!==undefined&&!TOKEN.test(token)){send(res,401,null,'Ungültige Sitzung.');return true;}
  try{
   const p=await body(req);
   if(path==='/api/rpc'){
    const login=p.name==='vineyard_check_employee_password';
    const order=p.name==='vineyard_create_order_v2';
    if(login&&(!allow('login:'+client,12,60000)||activeLogins>=3)){send(res,429,null,'Bitte versuche es später erneut.');return true;}
    if(order&&!allow('order:'+client,10,60000)){send(res,429,null,'Bitte versuche es später erneut.');return true;}
    if(login)activeLogins++;
    try{send(res,200,await rpc.invoke(p.name,p.params??{},token));}
    finally{if(login)activeLogins--;}
   }else if(path==='/api/read'){
    const result=await rpc.read({...p,token});
    res.statusCode=200;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify({...result,error:null}));
   }else send(res,404,null,'Unbekannte Schnittstelle.');
  }catch{
   // Do not return driver errors, SQL strings, passwords, stack traces or request data.
   send(res,400,null,'Die Anfrage konnte nicht ausgeführt werden. Berechtigung und Eingaben prüfen.');
  }
  return true;
 };
}
