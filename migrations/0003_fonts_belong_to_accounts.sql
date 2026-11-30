-- Every font belongs to an account and every version to a font.
-- Deleting an account deletes its fonts; deleting a font deletes its history.
PRAGMA defer_foreign_keys = true;

CREATE TABLE fonts_new (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  doc TEXT NOT NULL,
  preview TEXT,
  glyph_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- fonts still under a pre-account device key have no account to belong to
INSERT INTO fonts_new SELECT id, owner, name, doc, preview, glyph_count, created_at, updated_at FROM fonts WHERE owner IN (SELECT id FROM "user");

CREATE TABLE versions_new (
  id TEXT PRIMARY KEY,
  font_id TEXT NOT NULL REFERENCES fonts_new (id) ON DELETE CASCADE,
  owner TEXT NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  doc TEXT NOT NULL,
  preview TEXT,
  auto INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
INSERT INTO versions_new SELECT v.id, v.font_id, v.owner, v.label, v.doc, v.preview, v.auto, v.created_at
  FROM versions v JOIN fonts_new f ON f.id = v.font_id AND f.owner = v.owner;

DROP TABLE versions;
DROP TABLE fonts;
ALTER TABLE fonts_new RENAME TO fonts;
ALTER TABLE versions_new RENAME TO versions;

CREATE INDEX fonts_owner ON fonts (owner, updated_at DESC);
CREATE INDEX versions_font ON versions (font_id, created_at DESC);
CREATE INDEX versions_owner ON versions (owner);
