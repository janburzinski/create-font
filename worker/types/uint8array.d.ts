// Supported by workerd but not declared by TypeScript 5.9's standard library.
interface Uint8Array<TArrayBuffer extends ArrayBufferLike> {
  toHex(): string;
}

interface Uint8ArrayConstructor {
  fromHex(string: string): Uint8Array<ArrayBuffer>;
}
