-- Release 143. Additive D1 migration after 0142; mirrored from world-continuity-schema.mjs.
CREATE TABLE IF NOT EXISTS world_material_versions(world_id TEXT NOT NULL,material_id TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(material_id,revision),FOREIGN KEY(world_id,material_id) REFERENCES world_library_cards(world_id,id) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS world_material_version_blocks(material_id TEXT NOT NULL,revision INTEGER NOT NULL,position INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(material_id,revision,position),FOREIGN KEY(material_id,revision) REFERENCES world_material_versions(material_id,revision) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS world_place_archives(world_id TEXT NOT NULL,place_id TEXT PRIMARY KEY,archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN(0,1)),updated_at TEXT NOT NULL,FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id) ON DELETE RESTRICT);

CREATE TABLE IF NOT EXISTS world_place_asset_images(world_id TEXT NOT NULL,place_id TEXT NOT NULL,asset_id TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(place_id,asset_id),FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id),FOREIGN KEY(world_id,asset_id) REFERENCES atlas_assets(world_id,id));

CREATE INDEX IF NOT EXISTS world_place_asset_lookup ON world_place_asset_images(world_id,asset_id);

CREATE TABLE IF NOT EXISTS world_adventure_records(id TEXT PRIMARY KEY,world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE RESTRICT,game_key TEXT NOT NULL,title TEXT NOT NULL,summary TEXT NOT NULL DEFAULT '',created_by TEXT NOT NULL,created_at TEXT NOT NULL);

CREATE INDEX IF NOT EXISTS world_adventure_record_list ON world_adventure_records(world_id,created_at,id);

CREATE TABLE IF NOT EXISTS world_adventure_items(record_id TEXT NOT NULL REFERENCES world_adventure_records(id) ON DELETE RESTRICT,kind TEXT NOT NULL CHECK(kind IN('place','map','material','route')),entity_id TEXT NOT NULL,version TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(record_id,kind,entity_id));

CREATE TABLE IF NOT EXISTS world_material_version_assets(material_id TEXT NOT NULL,revision INTEGER NOT NULL,asset_id TEXT NOT NULL REFERENCES atlas_assets(id) ON DELETE RESTRICT,PRIMARY KEY(material_id,revision,asset_id),FOREIGN KEY(material_id,revision) REFERENCES world_material_versions(material_id,revision) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS world_record_materials(record_id TEXT NOT NULL REFERENCES world_adventure_records(id),world_id TEXT NOT NULL,material_id TEXT NOT NULL,PRIMARY KEY(record_id,material_id),FOREIGN KEY(world_id,material_id) REFERENCES world_library_cards(world_id,id) ON DELETE RESTRICT);

CREATE TABLE IF NOT EXISTS world_import_locks(token TEXT PRIMARY KEY,world_id TEXT NOT NULL REFERENCES worlds(id));

CREATE INDEX IF NOT EXISTS world_library_attachment ON world_library_cards(world_id,file_path);

CREATE INDEX IF NOT EXISTS atlas_version_source ON atlas_map_versions(source_id,preview_id);

CREATE INDEX IF NOT EXISTS atlas_tile_asset ON atlas_tiles(asset_id,version_id);
