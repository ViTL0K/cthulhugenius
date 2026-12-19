CREATE INDEX IF NOT EXISTS world_geo_coordinates ON world_place_profiles(world_id,longitude,latitude,place_id);
CREATE TABLE IF NOT EXISTS world_geo_layers(id TEXT PRIMARY KEY,world_id TEXT NOT NULL,map_id TEXT NOT NULL,year INTEGER NOT NULL CHECK(year BETWEEN 1 AND 3000),source TEXT NOT NULL,corners TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,FOREIGN KEY(world_id,map_id) REFERENCES atlas_maps(world_id,id) ON DELETE RESTRICT);
CREATE INDEX IF NOT EXISTS world_geo_layer_world ON world_geo_layers(world_id,id);
