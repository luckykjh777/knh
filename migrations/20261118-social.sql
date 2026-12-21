CREATE TABLE IF NOT EXISTS knh_publications (
  key TEXT PRIMARY KEY,
  post_id INTEGER NOT NULL UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('post','reel')),
  edited_at INTEGER
);

CREATE TABLE IF NOT EXISTS knh_stories (
  id TEXT PRIMARY KEY,
  author TEXT NOT NULL REFERENCES community_users(username),
  body TEXT NOT NULL DEFAULT '',
  tint INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS knh_stories_expires ON knh_stories(expires_at,created_at);

CREATE TABLE IF NOT EXISTS knh_highlights (
  story_id TEXT PRIMARY KEY REFERENCES knh_stories(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  pinned_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS knh_saved_collections (
  username TEXT NOT NULL,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  collection TEXT NOT NULL,
  PRIMARY KEY(username,post_id),
  FOREIGN KEY(username,post_id) REFERENCES community_bookmarks(username,post_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS knh_story_views (
  story_id TEXT NOT NULL REFERENCES knh_stories(id) ON DELETE CASCADE,
  viewer TEXT NOT NULL REFERENCES community_users(username),
  first_seen INTEGER NOT NULL,
  PRIMARY KEY(story_id,viewer)
);

CREATE TABLE IF NOT EXISTS knh_media (
  id TEXT PRIMARY KEY,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  story_id TEXT REFERENCES knh_stories(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  CHECK((post_id IS NULL) <> (story_id IS NULL)),
  UNIQUE(post_id,position),
  UNIQUE(story_id,position)
);

CREATE TABLE IF NOT EXISTS knh_media_parts (
  asset_id TEXT NOT NULL REFERENCES knh_media(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(asset_id,part)
);

CREATE TABLE IF NOT EXISTS knh_direct (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender TEXT NOT NULL REFERENCES community_users(username),
  recipient TEXT NOT NULL REFERENCES community_users(username),
  body TEXT NOT NULL,
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  nonce TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seen_at INTEGER,
  CHECK(sender <> recipient),
  UNIQUE(sender,nonce)
);

CREATE INDEX IF NOT EXISTS knh_direct_receiver ON knh_direct(recipient,sender,id);

CREATE INDEX IF NOT EXISTS knh_direct_sender ON knh_direct(sender,recipient,id);

CREATE TABLE IF NOT EXISTS knh_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient TEXT NOT NULL,
  actor TEXT NOT NULL,
  kind TEXT NOT NULL,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS knh_activity_inbox ON knh_activity(recipient,id);

CREATE TABLE IF NOT EXISTS knh_comment_parents (
  comment_id INTEGER PRIMARY KEY REFERENCES community_comments(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES community_comments(id) ON DELETE SET NULL,
  CHECK(comment_id <> parent_id)
);

CREATE INDEX IF NOT EXISTS knh_comment_replies ON knh_comment_parents(parent_id);

CREATE TABLE IF NOT EXISTS knh_comment_likes (
  comment_id INTEGER NOT NULL REFERENCES community_comments(id) ON DELETE CASCADE,
  username TEXT NOT NULL REFERENCES community_users(username),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(comment_id,username)
);

CREATE TABLE IF NOT EXISTS knh_pinned_comments (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  comment_id INTEGER NOT NULL UNIQUE REFERENCES community_comments(id) ON DELETE CASCADE
);

CREATE TRIGGER IF NOT EXISTS knh_reply_added AFTER INSERT ON knh_comment_parents BEGIN
  INSERT OR IGNORE INTO knh_activity(recipient,actor,kind,post_id,event_key,created_at)
    SELECT parent.author,child.author,'reply',child.post_id,'reply:'||child.id,unixepoch()*1000
    FROM community_comments child JOIN community_comments parent ON parent.id=NEW.parent_id
    JOIN posts p ON p.id=child.post_id WHERE child.id=NEW.comment_id AND child.author<>parent.author AND p.author<>parent.author;
END;

CREATE TRIGGER IF NOT EXISTS knh_reply_removed AFTER DELETE ON knh_comment_parents BEGIN
  DELETE FROM knh_activity WHERE event_key='reply:'||OLD.comment_id;
END;

CREATE TRIGGER IF NOT EXISTS knh_comment_like_added AFTER INSERT ON knh_comment_likes BEGIN
  INSERT OR IGNORE INTO knh_activity(recipient,actor,kind,post_id,event_key,created_at)
    SELECT author,NEW.username,'comment_like',post_id,'comment-like:'||id||':'||NEW.username,NEW.created_at
    FROM community_comments WHERE id=NEW.comment_id AND author<>NEW.username;
END;

CREATE TRIGGER IF NOT EXISTS knh_comment_like_removed AFTER DELETE ON knh_comment_likes BEGIN
  DELETE FROM knh_activity WHERE event_key='comment-like:'||OLD.comment_id||':'||OLD.username;
END;

CREATE TRIGGER IF NOT EXISTS knh_like_added AFTER INSERT ON community_post_likes BEGIN
  INSERT OR IGNORE INTO knh_activity(recipient,actor,kind,post_id,event_key,created_at)
    SELECT author,NEW.username,'like',id,'like:'||id||':'||NEW.username,NEW.created_at FROM posts WHERE id=NEW.post_id AND author<>NEW.username;
END;

CREATE TRIGGER IF NOT EXISTS knh_like_removed AFTER DELETE ON community_post_likes BEGIN
  DELETE FROM knh_activity WHERE event_key='like:'||OLD.post_id||':'||OLD.username;
END;

CREATE TRIGGER IF NOT EXISTS knh_new_comment AFTER INSERT ON community_comments BEGIN
  INSERT OR IGNORE INTO knh_activity(recipient,actor,kind,post_id,event_key,created_at)
    SELECT author,NEW.author,'comment',id,'comment:'||NEW.id,unixepoch()*1000 FROM posts WHERE id=NEW.post_id AND author<>NEW.author;
END;

CREATE TRIGGER IF NOT EXISTS knh_removed_comment AFTER DELETE ON community_comments BEGIN
  DELETE FROM knh_activity WHERE event_key='comment:'||OLD.id OR instr(event_key,'mention:comment:'||OLD.id||':')=1;
END;

CREATE TRIGGER IF NOT EXISTS knh_new_follow AFTER INSERT ON community_subscriptions WHEN NEW.subscriber<>NEW.target BEGIN
  INSERT OR IGNORE INTO knh_activity(recipient,actor,kind,event_key,created_at)
    VALUES(NEW.target,NEW.subscriber,'follow','follow:'||NEW.subscriber||':'||NEW.target,NEW.created_at);
END;

CREATE TRIGGER IF NOT EXISTS knh_removed_follow AFTER DELETE ON community_subscriptions BEGIN
  DELETE FROM knh_activity WHERE event_key='follow:'||OLD.subscriber||':'||OLD.target;
END;

CREATE TRIGGER IF NOT EXISTS knh_removed_post AFTER DELETE ON posts BEGIN
  DELETE FROM community_comments WHERE post_id=OLD.id;
  DELETE FROM community_post_likes WHERE post_id=OLD.id;
  DELETE FROM community_reposts WHERE post_id=OLD.id;
  DELETE FROM community_bookmarks WHERE post_id=OLD.id;
  UPDATE community_reports SET status='resolved' WHERE target_type='post' AND target_id=OLD.id AND status='open';
  DELETE FROM settings WHERE key='pinned_post_id' AND value=CAST(OLD.id AS TEXT);
END;
