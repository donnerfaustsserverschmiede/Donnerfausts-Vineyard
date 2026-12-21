// Isolated inventory for fictional roleplay game items only.
export async function initializeFamilyInventory(db){
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_family_inventory (id TEXT PRIMARY KEY, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'Stück', quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity>=0), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
}
export function createFamilyInventory(db){
 return Object.freeze({
  async list(actor){
   if(!actor||!['master','council','leadership','covenant'].includes(actor.role_key))throw Error('Keine Berechtigung.');
   const result=await db.query("SELECT id,item_name,unit,quantity FROM barrelworks_family_inventory ORDER BY item_name,id");
   return result[0]?.results??[];
  }
 });
}
