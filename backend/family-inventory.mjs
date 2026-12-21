// Isolated inventory for fictional roleplay game items only.
export async function initializeFamilyInventory(db){
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_family_inventory (id TEXT PRIMARY KEY, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'Stück', quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity>=0), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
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
