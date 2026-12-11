export function uid(len = 10): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (const b of bytes) s += abc[b % abc.length];
  return s;
}
