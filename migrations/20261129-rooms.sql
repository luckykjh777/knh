CREATE TABLE IF NOT EXISTS knh_rooms (id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',owner TEXT NOT NULL REFERENCES community_users(username),private INTEGER NOT NULL DEFAULT 0,invite TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS knh_room_members (room_id TEXT NOT NULL REFERENCES knh_rooms(id) ON DELETE CASCADE,username TEXT NOT NULL REFERENCES community_users(username),last_read INTEGER NOT NULL DEFAULT 0,muted INTEGER NOT NULL DEFAULT 0,banned INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(room_id,username));

CREATE TABLE IF NOT EXISTS knh_room_messages (id INTEGER PRIMARY KEY AUTOINCREMENT,room_id TEXT NOT NULL REFERENCES knh_rooms(id) ON DELETE CASCADE,author TEXT NOT NULL REFERENCES community_users(username),body TEXT NOT NULL,created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS knh_room_timeline ON knh_room_messages(room_id,id);

CREATE TABLE IF NOT EXISTS knh_delivery_preferences (username TEXT PRIMARY KEY REFERENCES community_users(username),email_requested INTEGER NOT NULL DEFAULT 0);
