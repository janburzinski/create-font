import type { FontDoc } from "../types/font";

/** The editor needs outlines before it needs a browser font for Preview and Test. */
export async function loadLiveFace(doc: FontDoc) {
  const { loadLiveFace } = await import("./otf");
  return loadLiveFace(doc);
}
