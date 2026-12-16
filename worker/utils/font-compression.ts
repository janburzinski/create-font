import { brotliCompressSync, constants } from "node:zlib";

// A headless export compresses up to 18 styles in one MCP request.
// Quality 10 keeps the ZIP smaller than the browser encoder's without the cost of 11.
export function compressFont(stream: Uint8Array): Uint8Array {
  // Match the browser encoder's input limit.
  if (stream.length > 1 << 24) throw new Error("brotliCompress handles up to 16 MiB");
  return brotliCompressSync(stream, {
    params: {
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
      [constants.BROTLI_PARAM_QUALITY]: 10,
    },
  });
}
