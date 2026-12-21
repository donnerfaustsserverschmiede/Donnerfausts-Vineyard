// Fictional game map routes and character rosters; no real-world locations or employee links.
export async function initializeRpRoutes(db){
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_rp_routes (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 await db.query("CREATE TABLE IF NOT EXISTS barrelworks_rp_route_characters (route_id TEXT NOT NULL REFERENCES barrelworks_rp_routes(id) ON DELETE CASCADE, character_name TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(character_name)) BETWEEN 1 AND 120), PRIMARY KEY(route_id,character_name))");
}
