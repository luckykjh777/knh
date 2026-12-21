CREATE TABLE IF NOT EXISTS knh_sanctions (id TEXT PRIMARY KEY,username TEXT NOT NULL,stage INTEGER NOT NULL,scope TEXT NOT NULL,reason TEXT NOT NULL,content_id INTEGER,created_at INTEGER NOT NULL,ends_at INTEGER,notified_at INTEGER,seen_at INTEGER,revoked_at INTEGER,revoke_reason TEXT,operator TEXT NOT NULL);

CREATE INDEX IF NOT EXISTS knh_sanctions_user ON knh_sanctions(username,created_at);
