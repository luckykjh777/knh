CREATE TABLE IF NOT EXISTS knh_requests (id TEXT PRIMARY KEY,username TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'received',created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS knh_request_events (id INTEGER PRIMARY KEY AUTOINCREMENT,request_id TEXT NOT NULL,actor TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS knh_requests_user ON knh_requests(username,created_at);
