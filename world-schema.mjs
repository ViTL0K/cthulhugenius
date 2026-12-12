// Additive, retryable migration. Worlds never reuse a room or scene identifier.
export const worldDDL = [
 `CREATE TABLE IF NOT EXISTS worlds (
   id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES site_users(id),
   title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 150), summary TEXT NOT NULL DEFAULT '', era TEXT NOT NULL DEFAULT '',
   archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)), map_file_id TEXT,
   revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
   FOREIGN KEY(id,map_file_id) REFERENCES world_files(world_id,id) ON DELETE RESTRICT)`,
 `CREATE INDEX IF NOT EXISTS worlds_owner ON worlds(owner_id,archived,updated_at)`,
 `CREATE TABLE IF NOT EXISTS game_worlds (
   game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
   world_id TEXT REFERENCES worlds(id) ON DELETE RESTRICT,
   revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)`,
 `CREATE INDEX IF NOT EXISTS game_worlds_world ON game_worlds(world_id,game_id)`,
 `CREATE TABLE IF NOT EXISTS world_files (
   id TEXT PRIMARY KEY, world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE RESTRICT,
   path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL,
   size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 8388608), width INTEGER NOT NULL, height INTEGER NOT NULL,
   sha256 TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(world_id,id), UNIQUE(world_id,sha256))`,
 `CREATE TABLE IF NOT EXISTS world_storage_budget (
   id INTEGER PRIMARY KEY CHECK(id=1), used_bytes INTEGER NOT NULL DEFAULT 0,
   limit_bytes INTEGER NOT NULL DEFAULT 100663296)`,
 `INSERT OR IGNORE INTO world_storage_budget(id) VALUES(1)`,
 `CREATE TRIGGER IF NOT EXISTS world_files_budget BEFORE INSERT ON world_files BEGIN
   SELECT RAISE(ABORT,'WORLD_STORAGE_LIMIT') WHERE (SELECT used_bytes+NEW.size>limit_bytes FROM world_storage_budget WHERE id=1);
 END`,
 `CREATE TRIGGER IF NOT EXISTS world_files_added AFTER INSERT ON world_files BEGIN
   UPDATE world_storage_budget SET used_bytes=used_bytes+NEW.size WHERE id=1;
 END`,
 `CREATE TRIGGER IF NOT EXISTS world_files_removed AFTER DELETE ON world_files BEGIN
   UPDATE world_storage_budget SET used_bytes=MAX(0,used_bytes-OLD.size) WHERE id=1;
 END`,
 `CREATE TABLE IF NOT EXISTS world_places (
   id TEXT PRIMARY KEY, world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE RESTRICT,
   parent_id TEXT, type TEXT NOT NULL CHECK(type IN ('region','country','city','location','interior','other')),
   title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 150), summary TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
   atmosphere TEXT NOT NULL DEFAULT '', map_file_id TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
   status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','ready')),
   visibility TEXT NOT NULL DEFAULT 'hidden' CHECK(visibility IN ('hidden','public')),
   revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, write_token TEXT NOT NULL DEFAULT '',
   UNIQUE(world_id,id),
   FOREIGN KEY(world_id,parent_id) REFERENCES world_places(world_id,id) ON DELETE RESTRICT,
   FOREIGN KEY(world_id,map_file_id) REFERENCES world_files(world_id,id) ON DELETE RESTRICT)`,
 `CREATE INDEX IF NOT EXISTS world_places_parent ON world_places(world_id,parent_id,sort_order,id)`,
 `CREATE INDEX IF NOT EXISTS world_places_map ON world_places(world_id,map_file_id)`,
 `CREATE TRIGGER IF NOT EXISTS world_places_cycle_insert BEFORE INSERT ON world_places BEGIN
   SELECT RAISE(ABORT,'WORLD_PLACE_CYCLE') WHERE NEW.id=NEW.parent_id;
 END`,
 `CREATE TRIGGER IF NOT EXISTS world_places_cycle_update BEFORE UPDATE OF parent_id,world_id ON world_places BEGIN
   SELECT RAISE(ABORT,'WORLD_IMMUTABLE') WHERE NEW.world_id<>OLD.world_id;
   SELECT RAISE(ABORT,'WORLD_PLACE_CYCLE') WHERE NEW.id=NEW.parent_id OR EXISTS (
     WITH RECURSIVE ancestors(id,parent_id) AS (
       SELECT id,parent_id FROM world_places WHERE world_id=NEW.world_id AND id=NEW.parent_id
       UNION SELECT p.id,p.parent_id FROM world_places p JOIN ancestors a ON p.id=a.parent_id WHERE p.world_id=NEW.world_id
     ) SELECT 1 FROM ancestors WHERE id=NEW.id);
 END`,
 `CREATE TABLE IF NOT EXISTS world_place_images (
   world_id TEXT NOT NULL, place_id TEXT NOT NULL, file_id TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
   PRIMARY KEY(place_id,file_id),
   FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id) ON DELETE CASCADE,
   FOREIGN KEY(world_id,file_id) REFERENCES world_files(world_id,id) ON DELETE RESTRICT)`,
 `CREATE INDEX IF NOT EXISTS world_place_image_file ON world_place_images(world_id,file_id)`,
 `CREATE TABLE IF NOT EXISTS world_place_materials (
   world_id TEXT NOT NULL, place_id TEXT NOT NULL, card_id TEXT NOT NULL REFERENCES room_material_cards(id) ON DELETE CASCADE,
   sort_order INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(place_id,card_id),
   FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id) ON DELETE CASCADE)`,
 `CREATE INDEX IF NOT EXISTS world_place_material_card ON world_place_materials(card_id,place_id)`
];
const pending=new WeakMap();
export function ensureWorldSchema(db){
 if(!pending.has(db))pending.set(db,db.batch(worldDDL.map(sql=>db.prepare(sql))).catch(error=>{pending.delete(db);throw error;}));
 return pending.get(db);
}
