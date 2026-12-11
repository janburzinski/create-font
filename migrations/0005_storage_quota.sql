-- One account can't grow the shared database without limit. Far above real use (Dec 2026: at most 6 fonts and 2 versions per account).
CREATE TRIGGER IF NOT EXISTS fonts_account_quota BEFORE INSERT ON fonts
WHEN (SELECT count(*) FROM fonts WHERE owner = NEW.owner) >= 200
BEGIN
  SELECT RAISE(ABORT, 'storage_quota');
END;

-- Automatic versions are pruned per font already (0004); this caps the ones kept by hand.
CREATE TRIGGER IF NOT EXISTS versions_account_quota BEFORE INSERT ON versions
WHEN NEW.auto = 0 AND (SELECT count(*) FROM versions WHERE owner = NEW.owner AND auto = 0) >= 500
BEGIN
  SELECT RAISE(ABORT, 'storage_quota');
END;
