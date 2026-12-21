import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {hashPassword,verifyPassword} from './auth.mjs';
import {createD1} from './d1.mjs';
const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');
const roles=JSON.parse(readFileSync(new URL('./roles.json',import.meta.url),'utf8'));
export async function initialize({db,password,displayName=process.env.BARRELWORKS_ADMIN_EMAIL||'Donnerfaust'}){
 if(typeof displayName!=='string'||!displayName.trim()||displayName.length>254)throw new Error('Invalid administrator identifier');
 if(!db)throw new Error('D1 connection required');
 if(typeof password!=='string'||password.length<12||password.length>72)throw new Error('Initial password must be 12–72 characters');
 // All DDL is non-destructive; do not copy any old business data.
 await db.query(schema);
 const statements=roles.map(r=>({sql:'INSERT OR IGNORE INTO vineyard_roles(key,label,permissions,rank_order,description,icon) VALUES(?,?,?,?,?,?)',params:[r.key,r.label,JSON.stringify(r.permissions),r.rank_order,r.description,r.icon]}));
 statements.push({sql:"INSERT OR IGNORE INTO vineyard_family_settings(company_key,company_name) VALUES('saloon','Donnerfaust Barrelworks'),('kebab','Donnerfaust Kebab')",params:[]});
 const id=randomUUID();
 const hash=await hashPassword(password);
 statements.push({sql:"INSERT INTO vineyard_profiles(user_id,display_name,role_key,active) SELECT ?,?,'master',1 WHERE NOT EXISTS(SELECT 1 FROM vineyard_profiles)",params:[id,displayName]});
 statements.push({sql:"INSERT INTO vineyard_employee_credentials(employee_id,password_hash) SELECT user_id,? FROM vineyard_profiles WHERE user_id=?",params:[hash,id]});
 await db.batch(statements);
 // Reconcile only the sole initial master, and only after proving its existing password.
 const profiles=(await db.query("SELECT p.user_id,p.display_name,p.role_key,c.password_hash FROM vineyard_profiles p LEFT JOIN vineyard_employee_credentials c ON c.employee_id=p.user_id LIMIT 2"))[0]?.results||[];
 if(profiles.length===1&&profiles[0].role_key==='master'&&profiles[0].display_name==='Donnerfaust'&&displayName!=='Donnerfaust'){
  const p=profiles[0];
  if(!await verifyPassword(password,p.password_hash))throw Error('Existing master password verification failed');
  await db.query("UPDATE vineyard_profiles SET display_name=? WHERE user_id=? AND role_key='master' AND display_name='Donnerfaust' AND (SELECT count(*) FROM vineyard_profiles)=1",[displayName,p.user_id]);
 }
}
// Intentionally separate from the staging web server. Requires an explicit operator invocation.
if(process.argv.includes('--initialize')){
 if(process.env.CLOUDFLARE_DATABASE_ID!=='1037658f-5595-4b64-9515-a5e91838013a')throw new Error('Refusing to initialize an unexpected database');
 await initialize({db:createD1(),password:process.env.BARRELWORKS_ADMIN_PASSWORD});
 console.log('Barrelworks initialization complete');
}
