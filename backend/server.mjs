import {initializeCashHistory} from './cash-reports.mjs';
import {initializeFamilyInventory} from './family-inventory.mjs';
import {initializeRpRoutes} from './rp-routes.mjs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createD1} from './d1.mjs';
import {createHttpApi} from './http-api.mjs';
import {initialize} from './bootstrap.mjs';
import {verifyLive} from './live-smoke.mjs';
// Disabled by default: operator must explicitly enable API after local and CI checks.
const newDatabase='1037658f-5595-4b64-9515-a5e91838013a';
function stagingD1(){if(process.env.CLOUDFLARE_DATABASE_ID!==newDatabase)throw Error('Unexpected database configuration');return createD1();}
// Explicit opt-in only, using the existing service and the designated new database.
if(process.env.BARRELWORKS_INITIALIZE==='1'){
 if(process.env.BARRELWORKS_ENABLE_API==='1'||process.env.BARRELWORKS_ENABLE_UI==='1')throw Error('Initialization requires the unreleased staging mode');
 const db=stagingD1(),password=process.env.BARRELWORKS_ADMIN_PASSWORD;
 await initialize({db,password});
 console.log('Barrelworks initialization complete');
 await verifyLive({db,password,log:message=>console.log(message)});
 console.log('Barrelworks staging live verification complete');
}
if(process.env.BARRELWORKS_ENABLE_API==='1'){
 const db=stagingD1();
 await initializeFamilyInventory(db);
 await initializeCashHistory(db);
 await initializeRpRoutes(db);
 const cols=(await db.query("PRAGMA table_info(vineyard_profiles)"))[0].results;
 for(const col of ['first_name','last_name','email'])if(!cols.some(c=>c.name===col))await db.query('ALTER TABLE vineyard_profiles ADD COLUMN '+col+' TEXT');
 await db.query("UPDATE vineyard_profiles SET email=lower(display_name),display_name=CASE WHEN role_key='master' THEN 'Donnerfaust' ELSE display_name END WHERE email IS NULL AND display_name LIKE '%@%'");
 await db.query("CREATE UNIQUE INDEX IF NOT EXISTS bw_email_unique ON vineyard_profiles(lower(email)) WHERE email IS NOT NULL");
 const roles=JSON.parse(await readFile(new URL('./roles.json',import.meta.url),'utf8'));
 await db.batch([...roles.map(r=>({sql:"INSERT INTO vineyard_roles(key,label,rank_order,permissions,description,icon) VALUES(?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET label=excluded.label,rank_order=excluded.rank_order,permissions=excluded.permissions,description=excluded.description,icon=excluded.icon",params:[r.key,r.label,r.rank_order,JSON.stringify(r.permissions),r.description,r.icon]})),{sql:"UPDATE vineyard_profiles SET role_key=CASE WHEN role_key IN ('familienvogt','familienrat','admin') THEN 'council' WHEN role_key IN ('geschaeftsfuehrer','verwaltung') THEN 'leadership' WHEN role_key='vertrauensmitglied' THEN 'covenant' ELSE 'barrelworker' END WHERE role_key NOT IN ('master','council','leadership','covenant','barrelworker')",params:[]},{sql:"DELETE FROM vineyard_roles WHERE key NOT IN ('master','council','leadership','covenant','barrelworker')",params:[]}]);
 console.log('Barrelworks identity migration complete');
}
const api=process.env.BARRELWORKS_ENABLE_API==='1'?createHttpApi(stagingD1(),{origin:process.env.BARRELWORKS_ORIGIN}):null;
const ui=!!api&&process.env.BARRELWORKS_ENABLE_UI==='1';
if(api){
 const checked=await stagingD1().query("SELECT EXISTS(SELECT 1 FROM vineyard_profiles p JOIN vineyard_employee_credentials c ON c.employee_id=p.user_id WHERE p.role_key='master' AND p.active=1) AS initialized");
 if(checked[0]?.results?.[0]?.initialized!==1)throw Error('Release requires an initialized master account');
}
// This staging server deliberately does not serve the legacy Supabase frontend.
// No business data changes are allowed until migrations and API tests pass.
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
 res.setHeader('Content-Type','application/json; charset=utf-8');
 const send=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body));};
 if(api&&await api(req,res))return;
 if(req.method!=='GET')return send(405,{error:'Method not allowed'});
 const path=new URL(req.url,'http://localhost').pathname.replace(/\/+$/,'')||'/';
 if(path==='/healthz')return send(200,{status:'ok',mode:ui?'released':'migration-staging'});
 if(path==='/readyz'){
  try{
   const db=stagingD1();
   const check=await db.batch([{sql:'SELECT ? AS number,? AS missing,? AS text',params:[2.5,null,'readiness']},{sql:'SELECT 1 AS ok',params:[]}]);
   const first=check[0]?.results?.[0];
   if(first?.number!==2.5||first?.missing!==null||first?.text!=='readiness'||check[1]?.results?.[0]?.ok!==1)throw Error('Readiness round-trip failed');
   console.log('D1 readiness: reachable');
   return send(200,{database:'reachable',application:ui?'released':'not-released',initialization:ui||process.env.BARRELWORKS_INITIALIZE==='1'?'verified':'not-requested'});
  }catch{console.log('D1 readiness: not-ready');return send(503,{database:'not-ready',application:'not-released'});}
 }
 // Allow only named static assets. Preview remains the default; no legacy application is served.
 if(api&&(['/bestellung.html','/bestellstatus.html','/barrelworks-client.js','/assets/donnerfaust-saloon-logo.svg'].includes(path)||ui&&['/','/index.html','/app.js','/manifest.json'].includes(path))){
  try{
   const body=await readFile(new URL('..'+(path==='/'?'/index.html':path),import.meta.url));
   res.setHeader('Content-Type',path==='/'||path.endsWith('.html')?'text/html; charset=utf-8':path.endsWith('.js')?'application/javascript; charset=utf-8':path.endsWith('.json')?'application/manifest+json':'image/svg+xml');
   res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
   res.setHeader('Referrer-Policy','no-referrer');res.statusCode=200;return res.end(body);
  }catch{return send(503,{error:'Seite nicht verfügbar'});}
 }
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
