// D1 rows top out at about 2 MB; keep the document and its preview below that.
export const MAX_BODY = 1_900_000;

export const FONT_SUMMARY_COLUMNS =
  "id, name, preview, glyph_count AS glyphCount, created_at AS createdAt, updated_at AS updatedAt";
