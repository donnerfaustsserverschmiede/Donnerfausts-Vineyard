import {randomBytes,createHash,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
const opts={N:32768,r:8,p:3,maxmem:64*1024*1024};
const validToken=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
const digest=t=>createHash('sha256').update(t).digest('hex');
const validPassword=p=>typeof p==='string'&&p.length>=8&&p.length<=72&&Buffer.byteLength(p)<=288;
export async function hashPassword(password){
 if(!validPassword(password))throw new Error('Das Passwort muss 8 bis 72 Zeichen haben.');
 const salt=randomBytes(16).toString('hex');
 const hash=await scrypt(password,salt,64,opts);
 return 'scrypt-v1:'+salt+':'+hash.toString('hex');
}
export async function verifyPassword(password,encoded){
 if(typeof password!=='string'||password.length<1||password.length>72||Buffer.byteLength(password)>288)return false;
 const match=typeof encoded==='string'&&encoded.match(/^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/);
 const actual=await scrypt(password,match?match[1]:'00000000000000000000000000000000',64,opts);
 return !!match&&timingSafeEqual(actual,Buffer.from(match[2],'hex'));
}
const rows=r=>r[0]?.results||[];
export function hasPermission(actor,key){
 return !!actor&&actor.permissions?.[key]===true;
}
export function createAuth(db){
 async function actor(token){
  if(!validToken(token))return null;
  const r=rows(await db.query('SELECT p.user_id,p.display_name,p.first_name,p.last_name,p.role_key,p.must_change_password,r.rank_order,r.label AS role_label,r.permissions FROM vineyard_employee_sessions s JOIN vineyard_profiles p ON p.user_id=s.employee_id JOIN vineyard_roles r ON r.key=p.role_key WHERE s.token_hash=? AND s.expires_at>? AND p.active=1',[digest(token),new Date().toISOString()]))[0];
  if(!r)return null;
  return {...r,permissions:JSON.parse(r.permissions)};
 }
 async function login(employeeId,password){
  if(typeof employeeId!=='string'||!employeeId.trim()||employeeId.length>254)return null;
  const matches=rows(await db.query('SELECT c.employee_id,c.password_hash FROM vineyard_employee_credentials c JOIN vineyard_profiles p ON p.user_id=c.employee_id WHERE (c.employee_id=? OR lower(coalesce(p.email,p.display_name))=lower(?)) AND p.active=1 LIMIT 2',[employeeId,employeeId.trim()]));
  const r=matches.length===1?matches[0]:null;
  if(!await verifyPassword(password,r?.password_hash))return null;
  const token=randomBytes(32).toString('hex');
  const expires=new Date(Date.now()+12*3600*1000).toISOString();
  const result=await db.query('INSERT INTO vineyard_employee_sessions(token_hash,employee_id,expires_at) SELECT ?,p.user_id,? FROM vineyard_profiles p JOIN vineyard_employee_credentials c ON c.employee_id=p.user_id WHERE p.user_id=? AND p.active=1 AND c.password_hash=? RETURNING employee_id',[digest(token),expires,r.employee_id,r.password_hash]);
  return rows(result).length?token:null;
 }
 async function revoke(token){
  if(!validToken(token))return false;
  await db.query('DELETE FROM vineyard_employee_sessions WHERE token_hash=?',[digest(token)]);
  return true;
 }
 async function hasPassword(employeeId){
  if(typeof employeeId!=='string'||employeeId.length>64)return false;
  return rows(await db.query('SELECT 1 FROM vineyard_employee_credentials c JOIN vineyard_profiles p ON p.user_id=c.employee_id WHERE c.employee_id=? AND p.active=1',[employeeId])).length>0;
 }
 return Object.freeze({actor,login,revoke,hasPassword});
}
