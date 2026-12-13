CREATE TABLE IF NOT EXISTS personal_heroes(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,title TEXT NOT NULL,sheet TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,archived INTEGER NOT NULL DEFAULT 0,legacy_record_id TEXT UNIQUE,write_token TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS personal_heroes_owner ON personal_heroes(owner_id,archived,updated_at);
CREATE TABLE IF NOT EXISTS personal_hero_games(id TEXT PRIMARY KEY,hero_id TEXT NOT NULL REFERENCES personal_heroes(id),game_id TEXT NOT NULL,user_id TEXT NOT NULL,game_title TEXT NOT NULL,joined_at TEXT NOT NULL,ended_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS personal_hero_current ON personal_hero_games(game_id,user_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS personal_hero_history ON personal_hero_games(hero_id,joined_at);
