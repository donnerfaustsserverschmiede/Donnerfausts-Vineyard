import {randomUUID} from 'node:crypto';
// Isolated inventory for fictional roleplay game items only.
export async function initializeFamilyInventory(db){
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_family_inventory (id TEXT PRIMARY KEY, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'Stück', quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity>=0), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_family_inventory_history (id TEXT PRIMARY KEY, inventory_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL, action TEXT NOT NULL, delta INTEGER NOT NULL, before_quantity INTEGER, after_quantity INTEGER, previous_name TEXT, previous_unit TEXT, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 await db.query("CREATE INDEX IF NOT EXISTS bw_family_inventory_history_date ON barrelworks_family_inventory_history(created_at,id)");
 // Game credits only: isolated from the company ledger and from real payments.
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_family_game_trades (id TEXT PRIMARY KEY, inventory_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('Einkauf','Verkauf')), quantity INTEGER NOT NULL CHECK(quantity>0), unit_cents INTEGER NOT NULL CHECK(unit_cents>0), total_cents INTEGER NOT NULL CHECK(total_cents>0), actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");

 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_family_game_cash (id TEXT PRIMARY KEY, direction TEXT NOT NULL CHECK(direction IN ('Einzahlung','Auszahlung')), amount_cents INTEGER NOT NULL CHECK(amount_cents>0), actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
}
export function familyInventoryPermission(actor,action){
 if(actor?.must_change_password)return false;
 const role=actor?.role_key;
 if(action==='read'||action==='adjust')return ['master','council','leadership','covenant'].includes(role);
 if(['create','delete','edit'].includes(action))return ['master','council','leadership'].includes(role);
 return false;
}
export function createFamilyInventory(db){
 return Object.freeze({
  async overview(actor,p={}){
   if(!familyInventoryPermission(actor,'read'))throw Error('Keine Berechtigung.');
   const offset=p.p_offset??0;
   if(!Number.isSafeInteger(offset)||offset<0||offset>100000000)throw Error('Ungültige Seite.');
   const history="SELECT id,item_name,unit,action,delta,before_quantity,after_quantity,previous_name,previous_unit,actor_name,note,created_at FROM barrelworks_family_inventory_history UNION ALL SELECT id,item_name,unit,direction,CASE direction WHEN 'Einkauf' THEN quantity ELSE -quantity END,NULL,NULL,NULL,NULL,actor_name,'Automatische Spielbuchung',created_at FROM barrelworks_family_game_trades";
   const result=await db.batch([
    gameStatement("SELECT id,item_name,unit,quantity FROM barrelworks_family_inventory ORDER BY item_name,id"),
    gameStatement("SELECT COUNT(*) AS count FROM ("+history+")"),
    gameStatement(history+" ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",[100,offset])
   ]);
   return {items:result[0]?.results??[],count:result[1]?.results?.[0]?.count??0,history:result[2]?.results??[],offset,limit:100,can_manage:familyInventoryPermission(actor,'create')};
  },
  async manage(actor,p={}){
   const action=p.p_action;
   if(!['create','edit','delete','adjust'].includes(action)||!familyInventoryPermission(actor,action))throw Error('Keine Berechtigung.');
   const id=action==='create'?randomUUID():p.p_id,key=p.p_booking_id,note=p.p_note??'';
   if(typeof id!=='string'||!id||id.length>64||typeof key!=='string'||!/^[a-f0-9-]{36}$/i.test(key)||typeof note!=='string'||note.length>300)throw Error('Ungültige Eingabe.');
   const name=typeof p.p_name==='string'?p.p_name.trim():'',unit=typeof p.p_unit==='string'?p.p_unit.trim():'',delta=p.p_delta;
   if(['create','edit'].includes(action)&&(!name||name.length>100||!unit||unit.length>30))throw Error('Artikelname und Einheit erforderlich.');
   if(action==='adjust'&&(!Number.isSafeInteger(delta)||delta===0||Math.abs(delta)>100000||!note.trim()))throw Error('Gültige Bestandsänderung und Begründung erforderlich.');
   const roles=action==='adjust'?"'master','council','leadership','covenant'":"'master','council','leadership'";
   const st=[gameGuard("EXISTS(SELECT 1 FROM vineyard_profiles WHERE user_id=? AND active=1 AND must_change_password=0 AND role_key IN ("+roles+"))",[actor.user_id])];
   if(action==='create'){
    st.push(gameStatement("INSERT INTO barrelworks_family_inventory(id,item_name,unit,quantity) VALUES(?,?,?,0)",[id,name,unit]),gameStatement("INSERT INTO barrelworks_family_inventory_history(id,inventory_id,item_name,unit,action,delta,before_quantity,after_quantity,actor_id,actor_name,note) VALUES(?,?,?,?,'Angelegt',0,NULL,0,?,?,?)",[key,id,name,unit,actor.user_id,actor.display_name||'',note]));
   }else{
    st.push(gameGuard("EXISTS(SELECT 1 FROM barrelworks_family_inventory WHERE id=?"+(action==='delete'?" AND quantity=0":action==='adjust'?" AND quantity+?>=0 AND quantity+?<=9007199254740991":"")+")",action==='adjust'?[id,delta,delta]:[id]));
    if(action==='edit'){
     st.push(gameStatement("INSERT INTO barrelworks_family_inventory_history(id,inventory_id,item_name,unit,action,delta,before_quantity,after_quantity,previous_name,previous_unit,actor_id,actor_name,note) SELECT ?,id,?,?,'Bearbeitet',0,quantity,quantity,item_name,unit,?,?,? FROM barrelworks_family_inventory WHERE id=?",[key,name,unit,actor.user_id,actor.display_name||'',note,id]),gameStatement("UPDATE barrelworks_family_inventory SET item_name=?,unit=? WHERE id=?",[name,unit,id]));
    }else if(action==='delete'){
     st.push(gameStatement("INSERT INTO barrelworks_family_inventory_history(id,inventory_id,item_name,unit,action,delta,before_quantity,after_quantity,actor_id,actor_name,note) SELECT ?,id,item_name,unit,'Gelöscht',0,quantity,NULL,?,?,? FROM barrelworks_family_inventory WHERE id=?",[key,actor.user_id,actor.display_name||'',note,id]),gameStatement("DELETE FROM barrelworks_family_inventory WHERE id=?",[id]));
    }else{
     st.push(gameStatement("INSERT INTO barrelworks_family_inventory_history(id,inventory_id,item_name,unit,action,delta,before_quantity,after_quantity,actor_id,actor_name,note) SELECT ?,id,item_name,unit,'Bestandsänderung',?,quantity,quantity+?, ?,?,? FROM barrelworks_family_inventory WHERE id=?",[key,delta,delta,actor.user_id,actor.display_name||'',note,id]),gameStatement("UPDATE barrelworks_family_inventory SET quantity=quantity+? WHERE id=?",[delta,id]));
    }
   }
   st.push(gameStatement("SELECT id,inventory_id FROM barrelworks_family_inventory_history WHERE id=?",[key]),gameStatement("DELETE FROM barrelworks_assertions"));
   const result=await db.batch(st);return result.at(-2)?.results?.[0];
  },
  async list(actor){
   if(!familyInventoryPermission(actor,'read'))throw Error('Keine Berechtigung.');
   const result=await db.query("SELECT id,item_name,unit,quantity FROM barrelworks_family_inventory ORDER BY item_name,id");
   return result[0]?.results??[];
  }
 });
}

const gameStatement=(sql,params=[])=>({sql,params});
const gameGuard=(sql,params=[])=>gameStatement("INSERT INTO barrelworks_assertions(ok) SELECT CASE WHEN "+sql+" THEN 1 ELSE 0 END",params);
export function createFamilyGameTrades(db){
 const requireAccess=a=>{if(a?.must_change_password||!familyInventoryPermission(a,'adjust'))throw Error('Keine Berechtigung.');};
 async function overview(a){
  requireAccess(a);
  const [inventory,entries,totals]=await Promise.all([
   createFamilyInventory(db).list(a),
   db.query("SELECT * FROM barrelworks_family_game_trades ORDER BY created_at DESC,id DESC LIMIT 200"),
   db.query("SELECT COALESCE((SELECT SUM(CASE direction WHEN 'Verkauf' THEN total_cents ELSE -total_cents END) FROM barrelworks_family_game_trades),0)+COALESCE((SELECT SUM(CASE direction WHEN 'Einzahlung' THEN amount_cents ELSE -amount_cents END) FROM barrelworks_family_game_cash),0) AS balance_cents")
  ]);
  return {inventory,entries:entries[0]?.results??[],balance_cents:totals[0]?.results?.[0]?.balance_cents??0};
 }
 async function book(a,p){
  requireAccess(a);
  const id=p?.p_inventory_id, direction=p?.p_direction,q=p?.p_quantity,cents=p?.p_unit_cents,key=p?.p_booking_id;
  if(typeof id!=='string'||!id||id.length>64||typeof key!=='string'||!/^[a-f0-9-]{36}$/i.test(key)||!['Einkauf','Verkauf'].includes(direction)||!Number.isSafeInteger(q)||q<1||q>100000||!Number.isSafeInteger(cents)||cents<1||cents>100000000||!Number.isSafeInteger(q*cents))throw Error('Ungültige Spielbuchung.');
  const result=await db.batch([
   gameGuard("EXISTS(SELECT 1 FROM vineyard_profiles WHERE user_id=? AND active=1 AND must_change_password=0 AND role_key IN ('master','council','leadership','covenant'))",[a.user_id]),
   gameGuard("EXISTS(SELECT 1 FROM barrelworks_family_inventory WHERE id=? AND quantity+?>=0 AND quantity+?<=9007199254740991)",[id,direction==='Einkauf'?q:-q,direction==='Einkauf'?q:-q]),
   gameStatement("INSERT INTO barrelworks_family_game_trades(id,inventory_id,item_name,unit,direction,quantity,unit_cents,total_cents,actor_id,actor_name) SELECT ?,id,item_name,unit,?,?,?,?,?,? FROM barrelworks_family_inventory WHERE id=?",[key,direction,q,cents,q*cents,a.user_id,a.display_name||'',id]),
   gameStatement("UPDATE barrelworks_family_inventory SET quantity=quantity+? WHERE id=?",[direction==='Einkauf'?q:-q,id]),
   gameStatement("SELECT * FROM barrelworks_family_game_trades WHERE id=?",[key]),
   gameStatement("DELETE FROM barrelworks_assertions")
  ]);
  return result.at(-2)?.results?.[0];
 }
 return Object.freeze({overview,book});
}

// Fictional roleplay balances only; no external payment or bank integration.
export function familyGameCashPermission(actor,direction){
 if(actor?.must_change_password)return false;
 return direction==='Auszahlung'?['master','council'].includes(actor?.role_key):['read','Einzahlung'].includes(direction)&&familyInventoryPermission(actor,'read');
}
export function createFamilyGameCash(db){
 async function overview(a){
  if(!familyGameCashPermission(a,'read'))throw Error('Keine Berechtigung.');
  const [balance,entries]=await Promise.all([
   db.query("SELECT COALESCE((SELECT SUM(CASE direction WHEN 'Verkauf' THEN total_cents ELSE -total_cents END) FROM barrelworks_family_game_trades),0)+COALESCE((SELECT SUM(CASE direction WHEN 'Einzahlung' THEN amount_cents ELSE -amount_cents END) FROM barrelworks_family_game_cash),0) AS balance_cents"),
   db.query("SELECT id,direction,amount_cents,actor_name,note,created_at FROM barrelworks_family_game_cash UNION ALL SELECT id,CASE direction WHEN 'Verkauf' THEN 'Einzahlung' ELSE 'Auszahlung' END,total_cents,actor_name,direction||': '||item_name,created_at FROM barrelworks_family_game_trades ORDER BY created_at DESC,id DESC LIMIT 200")
  ]);
  return {balance_cents:balance[0]?.results?.[0]?.balance_cents??0,entries:entries[0]?.results??[],can_withdraw:familyGameCashPermission(a,'Auszahlung')};
 }
 async function book(a,p){
  const direction=p?.p_direction,amount=p?.p_amount_cents,key=p?.p_booking_id,note=p?.p_note??'';
  if(!familyGameCashPermission(a,direction)||!['Einzahlung','Auszahlung'].includes(direction))throw Error('Keine Berechtigung.');
  if(!Number.isSafeInteger(amount)||amount<1||amount>10000000000||typeof key!=='string'||!/^[a-f0-9-]{36}$/i.test(key)||typeof note!=='string'||note.length>300)throw Error('Ungültige Buchung.');
  const roles=direction==='Auszahlung'?"'master','council'":"'master','council','leadership','covenant'";
  const statements=[gameGuard("EXISTS(SELECT 1 FROM vineyard_profiles WHERE user_id=? AND active=1 AND must_change_password=0 AND role_key IN ("+roles+"))",[a.user_id])];
  if(direction==='Auszahlung')statements.push(gameGuard("(SELECT COALESCE((SELECT SUM(CASE direction WHEN 'Verkauf' THEN total_cents ELSE -total_cents END) FROM barrelworks_family_game_trades),0)+COALESCE((SELECT SUM(CASE direction WHEN 'Einzahlung' THEN amount_cents ELSE -amount_cents END) FROM barrelworks_family_game_cash),0) AS balance_cents)>=?",[amount]));
  statements.push(gameStatement("INSERT INTO barrelworks_family_game_cash(id,direction,amount_cents,actor_id,actor_name,note) VALUES(?,?,?,?,?,?)",[key,direction,amount,a.user_id,a.display_name||'',note]),gameStatement("SELECT id FROM barrelworks_family_game_cash WHERE id=?",[key]),gameStatement("DELETE FROM barrelworks_assertions"));
  const result=await db.batch(statements);return result.at(-2)?.results?.[0];
 }
 return Object.freeze({overview,book});
}
