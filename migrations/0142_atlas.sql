-- Release 142. Additive D1 migration after 0141; mirrored from atlas-schema.mjs.
CREATE TABLE IF NOT EXISTS atlas_grants(id TEXT PRIMARY KEY,world_id TEXT NOT NULL REFERENCES worlds(id),entity_type TEXT NOT NULL CHECK(entity_type IN ('world','place','map','object','material','route')),entity_id TEXT NOT NULL,game_id TEXT REFERENCES games(id) ON DELETE CASCADE,subject_user_id TEXT NOT NULL DEFAULT '',mask INTEGER NOT NULL CHECK(mask BETWEEN 0 AND 31),revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS atlas_grant_scope ON atlas_grants(world_id,entity_type,entity_id,COALESCE(game_id,''),subject_user_id);

CREATE INDEX IF NOT EXISTS atlas_grant_context ON atlas_grants(world_id,game_id,subject_user_id);

CREATE TRIGGER IF NOT EXISTS atlas_grant_added AFTER INSERT ON atlas_grants BEGIN UPDATE worlds SET revision=revision+1,updated_at=NEW.updated_at WHERE id=NEW.world_id; END;

CREATE TRIGGER IF NOT EXISTS atlas_grant_changed AFTER UPDATE ON atlas_grants BEGIN UPDATE worlds SET revision=revision+1,updated_at=NEW.updated_at WHERE id=NEW.world_id; END;

CREATE TRIGGER IF NOT EXISTS atlas_grant_removed AFTER DELETE ON atlas_grants BEGIN UPDATE worlds SET revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=OLD.world_id; END;

CREATE TABLE IF NOT EXISTS world_exploration(world_id TEXT NOT NULL,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,place_id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('unknown','discovered','visited')),revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,PRIMARY KEY(game_id,place_id),FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id));

CREATE TABLE IF NOT EXISTS world_private_notes(world_id TEXT NOT NULL REFERENCES worlds(id),entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,PRIMARY KEY(world_id,entity_type,entity_id));

CREATE TABLE IF NOT EXISTS atlas_assets(id TEXT PRIMARY KEY,world_id TEXT NOT NULL REFERENCES worlds(id),legacy_file_id TEXT REFERENCES world_files(id) ON DELETE RESTRICT,path TEXT NOT NULL UNIQUE,name TEXT NOT NULL,type TEXT NOT NULL,size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 33554432),width INTEGER NOT NULL,height INTEGER NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('source','preview','tile','document')),state TEXT NOT NULL CHECK(state IN ('uploading','ready')),manifest_hash TEXT,created_at TEXT NOT NULL,UNIQUE(world_id,id));

CREATE INDEX IF NOT EXISTS atlas_asset_world ON atlas_assets(world_id,state,created_at);

CREATE TABLE IF NOT EXISTS atlas_asset_parts(asset_id TEXT NOT NULL REFERENCES atlas_assets(id) ON DELETE CASCADE,part INTEGER NOT NULL,size INTEGER NOT NULL,sha256 TEXT NOT NULL,PRIMARY KEY(asset_id,part));

CREATE TRIGGER IF NOT EXISTS atlas_asset_budget BEFORE INSERT ON atlas_assets WHEN NEW.legacy_file_id IS NULL BEGIN SELECT RAISE(ABORT,'WORLD_STORAGE_LIMIT') WHERE (SELECT used_bytes+NEW.size>limit_bytes FROM world_storage_budget WHERE id=1); END;

CREATE TRIGGER IF NOT EXISTS atlas_asset_added AFTER INSERT ON atlas_assets WHEN NEW.legacy_file_id IS NULL BEGIN UPDATE world_storage_budget SET used_bytes=used_bytes+NEW.size WHERE id=1;END;

CREATE TRIGGER IF NOT EXISTS atlas_asset_removed AFTER DELETE ON atlas_assets WHEN OLD.legacy_file_id IS NULL BEGIN UPDATE world_storage_budget SET used_bytes=MAX(0,used_bytes-OLD.size) WHERE id=1;END;

CREATE TABLE IF NOT EXISTS atlas_maps(id TEXT PRIMARY KEY,world_id TEXT NOT NULL REFERENCES worlds(id),place_id TEXT,title TEXT NOT NULL,current_version_id TEXT,revision INTEGER NOT NULL DEFAULT 1,needs_review INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(world_id,id),FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id),FOREIGN KEY(world_id,id,current_version_id) REFERENCES atlas_map_versions(world_id,map_id,id));

CREATE UNIQUE INDEX IF NOT EXISTS atlas_map_place ON atlas_maps(world_id,COALESCE(place_id,''));

CREATE TABLE IF NOT EXISTS atlas_map_versions(id TEXT PRIMARY KEY,world_id TEXT NOT NULL,map_id TEXT NOT NULL,image_version INTEGER NOT NULL,source_id TEXT NOT NULL,preview_id TEXT,tile_size INTEGER NOT NULL DEFAULT 512,tile_levels TEXT NOT NULL DEFAULT '[]',tiles_revision INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,UNIQUE(world_id,map_id,id),UNIQUE(map_id,image_version),FOREIGN KEY(world_id,map_id) REFERENCES atlas_maps(world_id,id),FOREIGN KEY(world_id,source_id) REFERENCES atlas_assets(world_id,id),FOREIGN KEY(world_id,preview_id) REFERENCES atlas_assets(world_id,id));

CREATE TABLE IF NOT EXISTS world_routes(id TEXT PRIMARY KEY,world_id TEXT NOT NULL REFERENCES worlds(id),from_id TEXT NOT NULL,to_id TEXT NOT NULL,transport TEXT NOT NULL,title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',price_minor INTEGER CHECK(price_minor IS NULL OR price_minor>=0),currency TEXT NOT NULL DEFAULT '',duration_minutes INTEGER CHECK(duration_minutes IS NULL OR duration_minutes>=0),direction TEXT NOT NULL DEFAULT 'both' CHECK(direction IN ('one','both')),schedule TEXT NOT NULL DEFAULT '',available INTEGER NOT NULL DEFAULT 1,visibility TEXT NOT NULL DEFAULT 'hidden' CHECK(visibility IN ('hidden','public')),notes TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(world_id,id),CHECK(from_id<>to_id),FOREIGN KEY(world_id,from_id) REFERENCES world_places(world_id,id),FOREIGN KEY(world_id,to_id) REFERENCES world_places(world_id,id));

CREATE INDEX IF NOT EXISTS world_routes_endpoints ON world_routes(world_id,from_id,to_id);

CREATE TABLE IF NOT EXISTS world_library_cards(id TEXT PRIMARY KEY,world_id TEXT NOT NULL REFERENCES worlds(id),parent_id TEXT,kind TEXT NOT NULL CHECK(kind IN ('category','entry')),title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',cover_source TEXT NOT NULL DEFAULT '',cover_thumb TEXT NOT NULL DEFAULT '',crop TEXT NOT NULL DEFAULT '{}',image TEXT NOT NULL DEFAULT '',file_path TEXT NOT NULL DEFAULT '',file_type TEXT NOT NULL DEFAULT '',audience TEXT NOT NULL DEFAULT 'hidden',targets TEXT NOT NULL DEFAULT '[]',sort_order INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(world_id,id),FOREIGN KEY(world_id,parent_id) REFERENCES world_library_cards(world_id,id) ON DELETE CASCADE);

CREATE INDEX IF NOT EXISTS world_library_parent ON world_library_cards(world_id,parent_id,sort_order,id);

CREATE TABLE IF NOT EXISTS world_library_blocks(card_id TEXT NOT NULL REFERENCES world_library_cards(id) ON DELETE CASCADE,position INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(card_id,position));

CREATE TABLE IF NOT EXISTS world_library_meta(card_id TEXT PRIMARY KEY REFERENCES world_library_cards(id) ON DELETE CASCADE,category TEXT NOT NULL DEFAULT '');

CREATE TABLE IF NOT EXISTS world_library_types(card_id TEXT PRIMARY KEY REFERENCES world_library_cards(id) ON DELETE CASCADE,kind TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS world_library_text_cards(card_id TEXT PRIMARY KEY REFERENCES world_library_cards(id) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS world_place_documents(world_id TEXT NOT NULL,place_id TEXT NOT NULL,material_id TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(place_id,material_id),FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id),FOREIGN KEY(world_id,material_id) REFERENCES world_library_cards(world_id,id));

CREATE TABLE IF NOT EXISTS world_library_adventures(world_id TEXT NOT NULL,material_id TEXT NOT NULL,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,PRIMARY KEY(material_id,game_id),FOREIGN KEY(world_id,material_id) REFERENCES world_library_cards(world_id,id));

CREATE TABLE IF NOT EXISTS atlas_objects(id TEXT PRIMARY KEY,world_id TEXT NOT NULL,map_id TEXT NOT NULL,coordinate_version_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('marker','polygon','polyline','label')),geometry TEXT NOT NULL,label TEXT NOT NULL DEFAULT '',place_id TEXT,material_id TEXT,route_id TEXT,layer INTEGER NOT NULL DEFAULT 0,display TEXT NOT NULL DEFAULT '{}',visibility TEXT NOT NULL DEFAULT 'hidden' CHECK(visibility IN ('hidden','public')),revision INTEGER NOT NULL DEFAULT 1,deleted INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(world_id,id),CHECK((place_id IS NOT NULL)+(material_id IS NOT NULL)+(route_id IS NOT NULL)<=1),FOREIGN KEY(world_id,map_id) REFERENCES atlas_maps(world_id,id),FOREIGN KEY(world_id,map_id,coordinate_version_id) REFERENCES atlas_map_versions(world_id,map_id,id),FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id),FOREIGN KEY(world_id,material_id) REFERENCES world_library_cards(world_id,id),FOREIGN KEY(world_id,route_id) REFERENCES world_routes(world_id,id));

CREATE INDEX IF NOT EXISTS atlas_objects_map ON atlas_objects(map_id,deleted,layer,id);

CREATE TABLE IF NOT EXISTS atlas_object_history(object_id TEXT NOT NULL REFERENCES atlas_objects(id),revision INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(object_id,revision));

CREATE TABLE IF NOT EXISTS atlas_version_objects(version_id TEXT NOT NULL REFERENCES atlas_map_versions(id),object_id TEXT NOT NULL,object_revision INTEGER NOT NULL,PRIMARY KEY(version_id,object_id),FOREIGN KEY(object_id,object_revision) REFERENCES atlas_object_history(object_id,revision));

CREATE TABLE IF NOT EXISTS atlas_tiles(world_id TEXT NOT NULL,map_id TEXT NOT NULL,version_id TEXT NOT NULL,level INTEGER NOT NULL,col INTEGER NOT NULL,row INTEGER NOT NULL,asset_id TEXT NOT NULL,PRIMARY KEY(version_id,level,col,row),FOREIGN KEY(world_id,map_id,version_id) REFERENCES atlas_map_versions(world_id,map_id,id),FOREIGN KEY(world_id,asset_id) REFERENCES atlas_assets(world_id,id));
