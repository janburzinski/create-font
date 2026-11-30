-- Reverse index order returns the newest autosaves first, including ties by rowid.
CREATE INDEX versions_auto_history ON versions (font_id, owner, created_at) WHERE auto = 1;

CREATE TRIGGER versions_keep_latest_auto
AFTER INSERT ON versions
WHEN NEW.auto = 1
BEGIN
  DELETE FROM versions
  WHERE rowid IN (
    SELECT rowid
    FROM versions
    WHERE font_id = NEW.font_id AND owner = NEW.owner AND auto = 1
    ORDER BY created_at DESC, rowid DESC
    LIMIT -1 OFFSET 60
  );
END;
