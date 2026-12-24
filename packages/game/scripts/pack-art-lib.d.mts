export interface Image {
  width: number;
  height: number;
  /** RGBA8, row-major. */
  data: Uint8Array;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function blank(width: number, height: number): Image;
export function downscale(img: Image, factor: number): Image;
export function outline(img: Image, width: number, rgb: readonly number[]): Image;
export function parseColor(hex: string): number[];
export function trimBounds(img: Image): Rect;
export function blit(dst: Image, src: Image, r: Rect, x: number, y: number): void;
export function packRects(
  sizes: readonly { w: number; h: number }[],
  padding: number,
  maxSize?: number,
): { width: number; height: number; positions: { x: number; y: number }[] };

export interface AtlasFrame {
  frame: Rect;
  rotated: boolean;
  trimmed: boolean;
  spriteSourceSize: Rect;
  sourceSize: { w: number; h: number };
}

export interface AtlasJson {
  frames: Record<string, AtlasFrame>;
  meta: {
    app: string;
    image: string;
    format: string;
    size: { w: number; h: number };
    scale: string;
    downscale: number;
    outline: { width: number; color: string } | null;
    /** Frame count per animation; frames are named "<animation>/<i>". */
    animations: Record<string, number>;
  };
}

export function buildAtlas(
  animations: readonly { name: string; frames: readonly Image[] }[],
  options?: { downscale?: number; padding?: number; image?: string; outline?: { width: number; color: string } },
): { image: Image; json: AtlasJson; warnings: string[] };
