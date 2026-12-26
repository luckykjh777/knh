CREATE TABLE IF NOT EXISTS knh_questions (id TEXT PRIMARY KEY, question TEXT NOT NULL, answer TEXT NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS knh_solved (username TEXT PRIMARY KEY, handle TEXT NOT NULL, rating INTEGER, tier INTEGER, solved INTEGER, checked_at INTEGER);

CREATE TABLE IF NOT EXISTS knh_access (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, ip TEXT NOT NULL, country TEXT, created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS knh_access_user_time ON knh_access(username,created_at);

CREATE TABLE IF NOT EXISTS knh_calls (id TEXT PRIMARY KEY, caller TEXT NOT NULL, callee TEXT NOT NULL, state TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS knh_calls_participants ON knh_calls(callee,expires_at);

CREATE TABLE IF NOT EXISTS knh_call_signals (id INTEGER PRIMARY KEY AUTOINCREMENT, call_id TEXT NOT NULL REFERENCES knh_calls(id) ON DELETE CASCADE, sender TEXT NOT NULL, payload TEXT NOT NULL);


CREATE TABLE IF NOT EXISTS knh_human (id TEXT PRIMARY KEY, action TEXT NOT NULL, expires INTEGER NOT NULL);
