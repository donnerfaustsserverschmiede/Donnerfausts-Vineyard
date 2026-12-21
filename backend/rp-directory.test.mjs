import test from 'node:test';
import assert from 'node:assert/strict';
import {directoryPermission,createGameDirectory,createGameTasks} from './rp-routes.mjs';
test('role matrix for fictional directory and tasks',()=>{
 for(const role_key of ['master','council','leadership','covenant','barrelworker','unknown']){
  for(const action of ['read','submit'])assert.equal(directoryPermission({role_key},action),['master','council','leadership','covenant'].includes(role_key));
  for(const action of ['manage','review'])assert.equal(directoryPermission({role_key},action),['master','council','leadership'].includes(role_key));
  assert.equal(directoryPermission({role_key,must_change_password:true},'read'),false);
 }
});
test('directory denies unauthorized changes',async()=>{
 const service=createGameDirectory({batch:async()=>assert.fail('unexpected database access')});
 await assert.rejects(()=>service.manage({role_key:'covenant'},{p_action:'create',p_title:'Spielroute'}),/Keine Berechtigung/);
 await assert.rejects(()=>service.overview({role_key:'barrelworker'}),/Keine Berechtigung/);
});
test('directory automatically includes current covenant roster',async()=>{
 const service=createGameDirectory({batch:async st=>{assert.ok(st[2].sql.includes("role_key='covenant'"));return [{results:[{id:'r'}]},{results:[]},{results:[{display_name:'Charakter'}]},{results:[]}];}});
 assert.deepEqual((await service.overview({role_key:'covenant'})).covenant,['Charakter']);
});
test('task workflow guards source state and review permissions',async()=>{
 let statements;
 const service=createGameTasks({batch:async st=>{statements=st;return st.map(()=>({results:[]}));}});
 const p={p_id:'task1',p_action:'approve'};
 await assert.rejects(()=>service.manage({role_key:'covenant'},p),/Keine Berechtigung/);
 await service.manage({role_key:'covenant',user_id:'u1'},{...p,p_action:'submit'});
 assert.deepEqual(statements[1].params,['task1','Offen']);
 assert.deepEqual(statements[2].params,['task1','covenant']);
 assert.deepEqual(statements[3].params,['Zur Prüfung','u1','','task1']);
 await service.manage({role_key:'council',user_id:'u2'},p);
 assert.deepEqual(statements[1].params,['task1','Zur Prüfung']);
 assert.deepEqual(statements[2].params,['task1','council']);
 assert.ok(statements[3].sql.includes('barrelworks_game_task_rewards'));
 assert.ok(statements[4].sql.includes('barrelworks_family_game_cash'));
 assert.deepEqual(statements[5].params,['Abgeschlossen','task1']);
 assert.ok(statements[6].sql.includes('barrelworks_rp_events'));
});
