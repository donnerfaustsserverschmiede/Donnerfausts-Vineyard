import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createD1} from './d1.mjs';
// This staging server deliberately does not serve the legacy Supabase frontend.
// No business data changes are allowed until migrations and API tests pass.
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
 res.setHeader('Content-Type','application/json; charset=utf-8');
 const send=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body));};
 if(req.method!=='GET')return send(405,{error:'Method not allowed'});
 if(req.url==='/healthz')return send(200,{status:'ok',mode:'migration-staging'});
 if(req.url==='/readyz'){
  try{
   const db=createD1();
   await db.query('SELECT 1 AS ok');
   return send(200,{database:'reachable',application:'not-released'});
  }catch{return send(503,{database:'not-ready',application:'not-released'});}
 }
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/'||path==='/index.html'||path==='/style.css'){
  try{
   const css=path==='/style.css';
   const body=await readFile(new URL(css?'../style.css':'./preview.html',import.meta.url));
   res.setHeader('Content-Type',css?'text/css; charset=utf-8':'text/html; charset=utf-8');
   res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'");
   res.statusCode=200;return res.end(body);
  }catch{return send(503,{error:'Vorschau nicht verfügbar'});}
 }
 return send(404,{error:'Not found'});
});
server.listen(Number(process.env.PORT||10000),'0.0.0.0',()=>console.log('Barrelworks staging service listening'));
process.on('SIGTERM',()=>server.close(()=>process.exit(0)));
