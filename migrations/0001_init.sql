CREATE TABLE IF NOT EXISTS fonts (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  doc TEXT NOT NULL,
  preview TEXT,
  glyph_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS fonts_owner ON fonts (owner, updated_at DESC);

CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY,
  font_id TEXT NOT NULL,
  owner TEXT NOT NULL,
  label TEXT NOT NULL,
  doc TEXT NOT NULL,
  preview TEXT,
  auto INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS versions_font ON versions (font_id, created_at DESC);
