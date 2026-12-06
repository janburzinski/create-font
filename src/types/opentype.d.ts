declare module "opentype.js" {
  export class Path {
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
    close(): void;
    getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
  }
  export class Glyph {
    constructor(options: { name: string; unicode?: number; advanceWidth: number; leftSideBearing?: number; path: Path });
  }
  export class Font {
    constructor(options: {
      familyName: string;
      styleName: string;
      unitsPerEm: number;
      ascender: number;
      descender: number;
      glyphs: Glyph[];
      designer?: string;
      version?: string;
      italicAngle?: number;
      weightClass?: number;
    });
    toArrayBuffer(): ArrayBuffer;
  }
  export function parse(buffer: ArrayBuffer): Font & { glyphs: { length: number }; numGlyphs: number };
}
