-- Additive portal collaboration migration. No existing tables are rebuilt.
CREATE TABLE IF NOT EXISTS staff_evidence_sources(object_id TEXT PRIMARY KEY,source_game TEXT NOT NULL,created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS staff_uploads(kind TEXT NOT NULL,object_id TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES site_users(id),container_id TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(kind,object_id,user_id));

CREATE TABLE IF NOT EXISTS staff_grants(kind TEXT NOT NULL CHECK(kind IN('world','game','world_material','room_material')),object_id TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES site_users(id),role TEXT NOT NULL CHECK(role IN('viewer','editor','cohost')),notes INTEGER NOT NULL DEFAULT 0 CHECK(notes IN(0,1)),revision INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL REFERENCES site_users(id),updated_at TEXT NOT NULL,PRIMARY KEY(kind,object_id,user_id));

CREATE INDEX IF NOT EXISTS staff_grants_user ON staff_grants(user_id,kind,object_id);

CREATE TABLE IF NOT EXISTS staff_invitations(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN('world','game','world_material','room_material')),object_id TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('viewer','editor','cohost')),notes INTEGER NOT NULL DEFAULT 0 CHECK(notes IN(0,1)),operation TEXT NOT NULL CHECK(operation IN('share','transfer')),state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN('pending','accepted','rejected','revoked')),sender_id TEXT NOT NULL REFERENCES site_users(id),owner_id TEXT NOT NULL REFERENCES site_users(id),recipient_id TEXT REFERENCES site_users(id),retained_role TEXT CHECK(retained_role IN('viewer','editor','cohost')),games TEXT NOT NULL DEFAULT '[]',write_token TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);

CREATE INDEX IF NOT EXISTS staff_invitations_email ON staff_invitations(email,state,created_at);

CREATE UNIQUE INDEX IF NOT EXISTS staff_pending_invite ON staff_invitations(kind,object_id,email,operation) WHERE state='pending';

CREATE TABLE IF NOT EXISTS staff_inheritance(kind TEXT NOT NULL CHECK(kind IN('world_material','room_material')),object_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)),revision INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(kind,object_id));

CREATE TABLE IF NOT EXISTS staff_hidden(kind TEXT NOT NULL CHECK(kind IN('world','game')),object_id TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES site_users(id),hidden INTEGER NOT NULL CHECK(hidden IN(0,1)),PRIMARY KEY(kind,object_id,user_id));

CREATE TABLE IF NOT EXISTS staff_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor_id TEXT NOT NULL REFERENCES site_users(id),action TEXT NOT NULL,kind TEXT NOT NULL,object_id TEXT NOT NULL,details TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL);

CREATE INDEX IF NOT EXISTS staff_audit_object ON staff_audit(kind,object_id,id);
