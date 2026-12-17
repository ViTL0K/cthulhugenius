-- Additive and repeatable. Existing place, map and material IDs are retained.
CREATE TABLE IF NOT EXISTS world_place_profiles(world_id TEXT NOT NULL,place_id TEXT PRIMARY KEY,role TEXT NOT NULL DEFAULT 'place' CHECK(role IN('place','building','floor','room')),level_label TEXT NOT NULL DEFAULT '',level_number REAL,latitude REAL,longitude REAL,revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,CHECK((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)),FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS world_place_views(id TEXT PRIMARY KEY,world_id TEXT NOT NULL,place_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN('exterior','section','floor_plan')),asset_id TEXT,map_id TEXT,revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(world_id,id),UNIQUE(place_id,kind),CHECK((asset_id IS NOT NULL)+(map_id IS NOT NULL)=1),FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id) ON DELETE RESTRICT,FOREIGN KEY(world_id,asset_id) REFERENCES atlas_assets(world_id,id) ON DELETE RESTRICT,FOREIGN KEY(world_id,map_id) REFERENCES atlas_maps(world_id,id) ON DELETE RESTRICT);

CREATE INDEX IF NOT EXISTS world_views_asset ON world_place_views(world_id,asset_id);

CREATE INDEX IF NOT EXISTS world_views_map ON world_place_views(world_id,map_id);

CREATE TABLE IF NOT EXISTS world_navigation_links(id TEXT PRIMARY KEY,world_id TEXT NOT NULL,from_view_id TEXT NOT NULL,to_view_id TEXT NOT NULL,label TEXT NOT NULL DEFAULT '',visibility TEXT NOT NULL DEFAULT 'hidden' CHECK(visibility IN('hidden','public')),revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(world_id,id),UNIQUE(from_view_id,to_view_id),FOREIGN KEY(world_id,from_view_id) REFERENCES world_place_views(world_id,id) ON DELETE RESTRICT,FOREIGN KEY(world_id,to_view_id) REFERENCES world_place_views(world_id,id) ON DELETE RESTRICT);

CREATE INDEX IF NOT EXISTS world_navigation_world ON world_navigation_links(world_id,from_view_id,id);

CREATE TABLE IF NOT EXISTS world_editor_layouts(world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE RESTRICT,user_id TEXT NOT NULL REFERENCES site_users(id),node_kind TEXT NOT NULL CHECK(node_kind IN('place','view','material')),node_id TEXT NOT NULL,x REAL NOT NULL CHECK(x BETWEEN -1000000 AND 1000000),y REAL NOT NULL CHECK(y BETWEEN -1000000 AND 1000000),revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,PRIMARY KEY(world_id,user_id,node_kind,node_id));

CREATE TRIGGER IF NOT EXISTS world_view_map_insert BEFORE INSERT ON world_place_views WHEN NEW.map_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'WORLD_VIEW_MAP_PLACE') WHERE NOT EXISTS(SELECT 1 FROM atlas_maps WHERE id=NEW.map_id AND world_id=NEW.world_id AND place_id=NEW.place_id);END;

CREATE TRIGGER IF NOT EXISTS world_view_map_update BEFORE UPDATE OF map_id,place_id,world_id ON world_place_views WHEN NEW.map_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'WORLD_VIEW_MAP_PLACE') WHERE NOT EXISTS(SELECT 1 FROM atlas_maps WHERE id=NEW.map_id AND world_id=NEW.world_id AND place_id=NEW.place_id);END;

CREATE TRIGGER IF NOT EXISTS world_layout_place_removed AFTER DELETE ON world_places BEGIN DELETE FROM world_editor_layouts WHERE node_kind='place' AND node_id=OLD.id AND world_id=OLD.world_id;END;

CREATE TRIGGER IF NOT EXISTS world_layout_view_removed AFTER DELETE ON world_place_views BEGIN DELETE FROM world_editor_layouts WHERE node_kind='view' AND node_id=OLD.id AND world_id=OLD.world_id;END;

CREATE TRIGGER IF NOT EXISTS world_layout_material_removed AFTER DELETE ON world_library_cards BEGIN DELETE FROM world_editor_layouts WHERE node_kind='material' AND node_id=OLD.id AND world_id=OLD.world_id;END;
