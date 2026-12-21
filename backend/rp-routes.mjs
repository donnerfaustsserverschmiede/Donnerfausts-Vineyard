// Fictional game map routes and character rosters; no real-world locations or employee links.
export async function initializeRpRoutes(db){
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_rp_routes (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 const columns=(await db.query("PRAGMA table_info(barrelworks_rp_routes)"))[0]?.results??[];
 if(!columns.some(column=>column.name==="route_type"))await db.query("ALTER TABLE barrelworks_rp_routes ADD COLUMN route_type TEXT NOT NULL DEFAULT ''");
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_rp_route_characters (route_id TEXT NOT NULL REFERENCES barrelworks_rp_routes(id) ON DELETE CASCADE, character_name TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(character_name)) BETWEEN 1 AND 120), PRIMARY KEY(route_id,character_name))");
}

export async function listGameRoutes(db,actor){
 if(!actor||!['master','council','leadership','covenant'].includes(actor.role_key))throw Error('Keine Berechtigung.');
 const result=await db.query("SELECT id,title,route_type FROM barrelworks_rp_routes ORDER BY title,id");
 return result[0]?.results??[];
}
