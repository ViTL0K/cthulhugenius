CREATE TABLE IF NOT EXISTS world_room_conditions_169(world_id TEXT NOT NULL,place_id TEXT PRIMARY KEY,state TEXT NOT NULL CHECK(state IN('available','collapsed','damaged','closed')),damage_percent REAL DEFAULT NULL CHECK(damage_percent IS NULL OR damage_percent BETWEEN 0 AND 100),revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,FOREIGN KEY(world_id,place_id) REFERENCES world_places(world_id,id) ON DELETE CASCADE);
INSERT INTO world_room_conditions_169 SELECT world_id,place_id,state,damage_percent,revision,updated_at FROM world_room_conditions;
DROP TABLE world_room_conditions;
ALTER TABLE world_room_conditions_169 RENAME TO world_room_conditions;
