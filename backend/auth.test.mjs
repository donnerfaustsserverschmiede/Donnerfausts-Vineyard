import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createAuth,hashPassword,verifyPassword,hasPermission} from './auth.mjs';
test('password verification and unique salts',async()=>{
 const hash=await hashPassword('test-password-123');
 assert.equal(await verifyPassword('test-password-123',hash),true);
 assert.equal(await verifyPassword('wrong-password',hash),false);
 assert.notEqual(hash,await hashPassword('test-password-123'));
 assert.equal(await verifyPassword('test-password-123',null),false);
 await assert.rejects(hashPassword('short'));
});
test('sessions are hashed, revocable and tied to current role',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 db.prepare('INSERT INTO vineyard_roles(key,label,permissions) VALUES(?,?,?)').run('master','Test',JSON.stringify({orders_manage:true}));
 db.prepare('INSERT INTO vineyard_profiles(user_id,display_name,role_key) VALUES(?,?,?)').run('e1','Test','master');
 db.prepare('INSERT INTO vineyard_employee_credentials(employee_id,password_hash) VALUES(?,?)').run('e1',await hashPassword('test-password-123'));
 const auth=createAuth({query:async(sql,params)=>[{results:db.prepare(sql).all(...params)}]});
 const token=await auth.login('e1','test-password-123');
 assert.match(token,/^[a-f0-9]{64}$/);
 assert.notEqual(token,db.prepare('SELECT token_hash FROM vineyard_employee_sessions').get().token_hash);
 assert.equal(hasPermission(await auth.actor(token),'orders_manage'),true);
 assert.equal(hasPermission(await auth.actor(token),'cashbook_edit'),false);
 db.prepare("UPDATE vineyard_employee_sessions SET expires_at='2000-01-01T00:00:00.000Z'").run();
 assert.equal(await auth.actor(token),null);
 const token2=await auth.login('e1','test-password-123');
 await auth.revoke(token2);
 assert.equal(await auth.actor(token2),null);
 }finally{db.close();}
});
