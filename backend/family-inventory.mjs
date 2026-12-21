// Isolated inventory for fictional roleplay game items only.
export async function initializeFamilyInventory(db){
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_family_inventory (id TEXT PRIMARY KEY, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'Stück', quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity>=0), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 // Game credits only: isolated from the company ledger and from real payments.
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_family_game_trades (id TEXT PRIMARY KEY, inventory_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('Einkauf','Verkauf')), quantity INTEGER NOT NULL CHECK(quantity>0), unit_cents INTEGER NOT NULL CHECK(unit_cents>0), total_cents INTEGER NOT NULL CHECK(total_cents>0), actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");

}
export function familyInventoryPermission(actor,action){
 const role=actor?.role_key;
 if(action==='read'||action==='adjust')return ['master','council','leadership','covenant'].includes(role);
 if(['create','delete','edit'].includes(action))return ['master','council','leadership'].includes(role);
 return false;
}
export function createFamilyInventory(db){
 return Object.freeze({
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
   db.query("SELECT COALESCE(SUM(CASE direction WHEN 'Verkauf' THEN total_cents ELSE -total_cents END),0) AS balance_cents FROM barrelworks_family_game_trades")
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
