import {randomUUID} from 'node:crypto';
// Fictional game map routes and character rosters; no real-world locations or employee links.
export async function initializeRpRoutes(db){
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_rp_routes (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 const columns=(await db.query("PRAGMA table_info(barrelworks_rp_routes)"))[0]?.results??[];
 if(!columns.some(column=>column.name==="route_type"))await db.query("ALTER TABLE barrelworks_rp_routes ADD COLUMN route_type TEXT NOT NULL DEFAULT ''");
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_rp_route_characters (route_id TEXT NOT NULL REFERENCES barrelworks_rp_routes(id) ON DELETE CASCADE, character_name TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(character_name)) BETWEEN 1 AND 120), PRIMARY KEY(route_id,character_name))");
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_rp_tasks (id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',character_name TEXT NOT NULL DEFAULT '',due_date TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'Offen' CHECK(status IN ('Offen','Zur Prüfung','Abgeschlossen','Storniert')),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 const taskColumns=(await db.query("PRAGMA table_info(barrelworks_rp_tasks)"))[0]?.results??[];
 if(!taskColumns.some(column=>column.name==="task_type"))await db.query("ALTER TABLE barrelworks_rp_tasks ADD COLUMN task_type TEXT NOT NULL DEFAULT ''");
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_rp_events (id TEXT PRIMARY KEY,entity TEXT NOT NULL,entity_id TEXT NOT NULL,action TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");

}

export async function listGameRoutes(db,actor){
 if(!actor||!['master','council','leadership','covenant'].includes(actor.role_key))throw Error('Keine Berechtigung.');
 const result=await db.query("SELECT id,title,route_type FROM barrelworks_rp_routes ORDER BY title,id");
 return result[0]?.results??[];
}

const S=(sql,params=[])=>({sql,params});
const G=(sql,params=[])=>S("INSERT INTO barrelworks_assertions(ok) SELECT CASE WHEN "+sql+" THEN 1 ELSE 0 END",params);
const rows=r=>r?.results??[];
export function directoryPermission(a,action){
 if(a?.must_change_password)return false;
 return (['read','submit'].includes(action)?['master','council','leadership','covenant']:['manage','review'].includes(action)?['master','council','leadership']:[]).includes(a?.role_key);
}
const requireRole=(a,action)=>{if(!directoryPermission(a,action))throw Error('Keine Berechtigung.');};
const clean=(v,max,required=false)=>{if(typeof v!=='string'||v.trim().length>max||required&&!v.trim())throw Error('Ungültige Eingabe.');return v.trim();};
const checkId=v=>clean(v,64,true);
function roleGuard(a,action){
 const roles=action==='submit'?"'master','council','leadership','covenant'":"'master','council','leadership'";
 return G("EXISTS(SELECT 1 FROM vineyard_profiles WHERE user_id=? AND active=1 AND must_change_password=0 AND role_key IN ("+roles+"))",[a.user_id]);
}
const event=(a,entity,id,action)=>S("INSERT INTO barrelworks_rp_events(id,entity,entity_id,action,actor_name) VALUES(?,?,?,?,?)",[randomUUID(),entity,id,action,a.display_name||'']);
async function finish(db,st,id){await db.batch([...st,S("DELETE FROM barrelworks_assertions")]);return {id};}
export function createGameDirectory(db){
 async function overview(a){
  requireRole(a,'read');
  const r=await db.batch([
   S("SELECT id,title,route_type FROM barrelworks_rp_routes ORDER BY title,id"),
   S("SELECT route_id,character_name FROM barrelworks_rp_route_characters ORDER BY character_name"),
   S("SELECT display_name FROM vineyard_profiles WHERE active=1 AND role_key='covenant' ORDER BY display_name"),
   S("SELECT * FROM barrelworks_rp_events WHERE entity='route' ORDER BY created_at DESC,id DESC LIMIT 100")
  ]);
  return {routes:rows(r[0]),characters:rows(r[1]),covenant:rows(r[2]).map(x=>x.display_name),history:rows(r[3]),can_manage:directoryPermission(a,'manage')};
 }
 async function manage(a,p={}){
  requireRole(a,'manage');
  const action=p.p_action;
  if(!['create','edit','delete','add_character','remove_character'].includes(action))throw Error('Ungültige Aktion.');
  const id=action==='create'?randomUUID():checkId(p.p_id),st=[roleGuard(a,'manage')];
  if(action!=='create')st.push(G("EXISTS(SELECT 1 FROM barrelworks_rp_routes WHERE id=?)",[id]));
  if(action==='create'||action==='edit'){
   const title=clean(p.p_title,100,true),type=clean(p.p_type??'',100);
   st.push(action==='create'?S("INSERT INTO barrelworks_rp_routes(id,title,route_type) VALUES(?,?,?)",[id,title,type]):S("UPDATE barrelworks_rp_routes SET title=?,route_type=? WHERE id=?",[title,type,id]));
  }else if(action==='delete'){
   st.push(S("DELETE FROM barrelworks_rp_route_characters WHERE route_id=?",[id]),S("DELETE FROM barrelworks_rp_routes WHERE id=?",[id]));
  }else{
   const name=clean(p.p_character,120,true);
   st.push(action==='add_character'?S("INSERT OR IGNORE INTO barrelworks_rp_route_characters(route_id,character_name) VALUES(?,?)",[id,name]):S("DELETE FROM barrelworks_rp_route_characters WHERE route_id=? AND character_name=?",[id,name]));
  }
  st.push(event(a,'route',id,action));return finish(db,st,id);
 }
 return Object.freeze({overview,manage});
}
// Generic fictional quest/task board; no payments, real-world locations or operational instructions.
export function createGameTasks(db){
 async function overview(a){
  requireRole(a,'read');
  const r=await db.batch([S("SELECT * FROM barrelworks_rp_tasks ORDER BY CASE status WHEN 'Offen' THEN 0 WHEN 'Zur Prüfung' THEN 1 ELSE 2 END,created_at DESC,id DESC"),S("SELECT * FROM barrelworks_rp_events WHERE entity='task' ORDER BY created_at DESC,id DESC LIMIT 100")]);
  return {tasks:rows(r[0]),history:rows(r[1]),can_manage:directoryPermission(a,'manage'),can_review:directoryPermission(a,'review')};
 }
 async function manage(a,p={}){
  const action=p.p_action;
  if(!['create','edit','submit','approve','reopen','cancel'].includes(action))throw Error('Ungültige Aktion.');
  const permission=action==='submit'?'submit':['approve','reopen'].includes(action)?'review':'manage';
  requireRole(a,permission);
  const id=action==='create'?randomUUID():checkId(p.p_id),st=[roleGuard(a,permission)];
  if(action==='create'||action==='edit'){
   const title=clean(p.p_title,100,true),description=clean(p.p_description??'',1000),character=clean(p.p_character??'',120),due=clean(p.p_due??'',10);
   const type=clean(p.p_task_type??'',40);
   if(type&&!['Kopfgeldauftrag','Schutzgeldauftrag'].includes(type))throw Error('Ungültige Auftragsart.');
   if(due&&!/^\d{4}-\d{2}-\d{2}$/.test(due))throw Error('Ungültiges Datum.');
   if(action==='create')st.push(S("INSERT INTO barrelworks_rp_tasks(id,title,description,character_name,due_date,task_type) VALUES(?,?,?,?,?,?)",[id,title,description,character,due,type]));
   else st.push(G("EXISTS(SELECT 1 FROM barrelworks_rp_tasks WHERE id=? AND status='Offen')",[id]),S("UPDATE barrelworks_rp_tasks SET title=?,description=?,character_name=?,due_date=?,task_type=? WHERE id=?",[title,description,character,due,type,id]));
  }else{
   const transitions={submit:['Offen','Zur Prüfung'],approve:['Zur Prüfung','Abgeschlossen'],reopen:['Zur Prüfung','Offen'],cancel:['Offen','Storniert']};
   const [before,after]=transitions[action];
   st.push(G("EXISTS(SELECT 1 FROM barrelworks_rp_tasks WHERE id=? AND status=?)",[id,before]),S("UPDATE barrelworks_rp_tasks SET status=? WHERE id=?",[after,id]));
  }
  st.push(event(a,'task',id,action));return finish(db,st,id);
 }
 return Object.freeze({overview,manage});
}
