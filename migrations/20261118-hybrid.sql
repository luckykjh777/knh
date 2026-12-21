CREATE TABLE IF NOT EXISTS knh_post_types (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'social',
  board TEXT NOT NULL DEFAULT 'free'
);

CREATE TABLE IF NOT EXISTS knh_uploads (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES community_users(username),
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  received INTEGER NOT NULL DEFAULT 0,
  complete INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  story_id TEXT REFERENCES knh_stories(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  CHECK(post_id IS NULL OR story_id IS NULL)
);

CREATE INDEX IF NOT EXISTS knh_upload_post ON knh_uploads(post_id);

CREATE INDEX IF NOT EXISTS knh_upload_story ON knh_uploads(story_id);

CREATE TABLE IF NOT EXISTS knh_upload_claims (
  upload_id TEXT PRIMARY KEY REFERENCES knh_uploads(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS knh_upload_parts (
  upload_id TEXT NOT NULL REFERENCES knh_uploads(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(upload_id,part)
);

CREATE TABLE IF NOT EXISTS knh_preferences (
  username TEXT PRIMARY KEY REFERENCES community_users(username),
  settings TEXT NOT NULL
);
