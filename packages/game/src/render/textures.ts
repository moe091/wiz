import type Phaser from 'phaser';
import { makeCanvas, type Ctx } from './deco/materials.js';

/* Small textures painted in code, shared by scenery and effects. */

/** Registers a painted canvas as a texture and returns its key. */
export function texture(scene: Phaser.Scene, key: string, w: number, h: number, paint: (ctx: Ctx) => void): string {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, makeCanvas(w, h, paint));
  return key;
}

/** Soft white spot, tinted and blended additively wherever light is needed. */
export function glowTexture(scene: Phaser.Scene): string {
  const key = 'glow', size = 256, r = size / 2;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, size, size, (ctx) => {
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.5)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

/** Bright dot with a small halo: sparks and embers. */
export function sparkTexture(scene: Phaser.Scene): string {
  const key = 'spark', size = 32, r = size / 2;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, size, size, (ctx) => {
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

/** Billowing flames filling a disc, ragged at the edge. */
export function blastTexture(scene: Phaser.Scene): string {
  const key = 'blast', size = 512, r = size / 2;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, size, size, (ctx) => {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 150; i++) {
      const a = Math.random() * Math.PI * 2, d = r * 0.88 * Math.sqrt(Math.random());
      const puff = Math.min(r - d, r * (0.12 + 0.22 * Math.random())); // never past the disc
      const x = r + Math.cos(a) * d, y = r + Math.sin(a) * d;
      const g = ctx.createRadialGradient(x, y, 0, x, y, puff);
      g.addColorStop(0, 'rgba(255,255,255,0.26)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - puff, y - puff, puff * 2, puff * 2);
    }
  });
}

/** One upright ray of an aurora: bright low down, thinning out upwards, soft on both sides. */
export function rayTexture(scene: Phaser.Scene): string {
  const key = 'ray', w = 64, h = 128;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, w, h, (ctx) => {
    const up = ctx.createLinearGradient(0, 0, 0, h);
    up.addColorStop(0, 'rgba(255,255,255,0)');
    up.addColorStop(0.45, 'rgba(255,255,255,0.4)');
    up.addColorStop(0.78, 'rgba(255,255,255,1)');
    up.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = up;
    ctx.fillRect(0, 0, w, h);
    const across = ctx.createLinearGradient(0, 0, w, 0);
    across.addColorStop(0, 'rgba(0,0,0,0)');
    across.addColorStop(0.5, 'rgba(0,0,0,1)');
    across.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = across;
    ctx.fillRect(0, 0, w, h);
  });
}

/** An icicle, tip down: lit facets on the left, deep ones on the right. */
export function spikeTexture(scene: Phaser.Scene): string {
  const key = 'spike', w = 56, h = 152;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, w, h, (ctx) => {
    const shape = (color: string, ...pts: number[]): void => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!);
      ctx.closePath();
      ctx.fill();
    };
    shape('#7cc9f7', 28, 150, 5, 44, 12, 12, 22, 24, 30, 2, 38, 20, 47, 10, 51, 46); // outline
    shape('#c9efff', 28, 146, 8, 45, 14, 17, 22, 28, 25, 60);
    shape('#ffffff', 28, 140, 13, 46, 17, 26, 22, 34);
    shape('#3f86d8', 28, 146, 33, 56, 38, 24, 45, 15, 48, 46);
    shape('#8fd4fb', 28, 146, 24, 58, 30, 7, 36, 26, 34, 58);
    shape('rgba(255,255,255,0.85)', 28, 120, 26, 60, 30, 16, 31, 60);
  });
}

/** A glowing V, open at the top: bright at its point, fading out up both arms. */
export function vTexture(scene: Phaser.Scene): string {
  const key = 'slam-v', w = 128, h = 128;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, w, h, (ctx) => {
    const fade = ctx.createLinearGradient(0, 8, 0, h - 14);
    fade.addColorStop(0, 'rgba(255,255,255,0)');
    fade.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    fade.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.strokeStyle = fade;
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const [width, alpha] of [[26, 0.12], [17, 0.22], [9, 0.55], [4, 1]] as const) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(16, 10);
      ctx.quadraticCurveTo(26, 72, w / 2, h - 16);
      ctx.quadraticCurveTo(w - 26, 72, w - 16, 10);
      ctx.stroke();
    }
  });
}

/** A pressure wave: sharp at the outer edge, thinning out inwards. */
export function waveTexture(scene: Phaser.Scene): string {
  const key = 'wave', size = 256, r = size / 2;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, size, size, (ctx) => {
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, alpha] of [[0, 0], [0.45, 0.04], [0.75, 0.25], [0.9, 0.95], [0.94, 1], [1, 0]] as const) g.addColorStop(at, `rgba(255,255,255,${alpha})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

/** A soap bubble: a bright rim, next to nothing in the middle, and a reflection at the top left. */
export function bubbleTexture(scene: Phaser.Scene): string {
  const key = 'bubble', size = 192, r = size / 2;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, size, size, (ctx) => {
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, alpha] of [[0, 0.05], [0.6, 0.1], [0.82, 0.32], [0.9, 0.95], [0.93, 0.9], [0.96, 0.25], [1, 0]] as const) g.addColorStop(at, `rgba(255,255,255,${alpha})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(r, r, r * 0.7, Math.PI * 1.1, Math.PI * 1.38);
    ctx.stroke();
  });
}

/** A chip of dark stone, lit from above. */
export function rockTexture(scene: Phaser.Scene): string {
  const key = 'rock', size = 32;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, size, size, (ctx) => {
    for (const [color, pts] of [['#5d6f6b', [3, 18, 9, 5, 21, 3, 29, 13, 25, 26, 11, 29]], ['#9fb3ac', [9, 5, 21, 3, 29, 13, 16, 14, 3, 18]]] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!);
      ctx.closePath();
      ctx.fill();
    }
  });
}

/** A cut gem standing on its point, with a soft halo. */
export function diamondTexture(scene: Phaser.Scene): string {
  const key = 'diamond', size = 96, r = size / 2;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, size, size, (ctx) => {
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const rhombus = (w: number, h: number): void => {
      ctx.beginPath();
      for (const [x, y] of [[0, -h], [w, 0], [0, h], [-w, 0]] as const) ctx.lineTo(r + x, r + y);
      ctx.closePath();
    };
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    rhombus(18, 27);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    rhombus(8, 13);
    ctx.fill();
  });
}

/** A crescent bulging to the right: sharp and bright along its front, thinning out behind. */
export function crescentTexture(scene: Phaser.Scene): string {
  const key = 'crescent', w = 72, h = 128;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, w, h, (ctx) => {
    // One on top of the other, each thinner and with its back further forward.
    const LAYERS = 14;
    for (let i = 0; i < LAYERS; i++) {
      const t = i / (LAYERS - 1), end = 4 + t * 14;
      ctx.beginPath();
      ctx.moveTo(4 + t * 10, end);
      ctx.quadraticCurveTo(132 - t * 6, h / 2, 4 + t * 10, h - end);
      ctx.quadraticCurveTo(38 + t * 76, h / 2, 4 + t * 10, end);
      ctx.fillStyle = `rgba(255,255,255,${0.09 + 0.16 * t})`;
      ctx.fill();
    }
  });
}

/** A bar lying on its side: bright along its middle, soft towards both edges, the same all along. */
export function beamTexture(scene: Phaser.Scene): string {
  const key = 'beam', w = 8, h = 64;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, w, h, (ctx) => {
    for (let y = 1; y < h - 1; y++) {
      const off = Math.abs((y + 0.5) / h - 0.5) * 2;
      ctx.fillStyle = `rgba(255,255,255,${(1 - off ** 2) ** 2})`;
      ctx.fillRect(0, y, w, 1);
    }
  });
}

/** A soft streak lying on its side, brightest near its front (the right). */
export function streakTexture(scene: Phaser.Scene): string {
  const key = 'streak', w = 64, h = 16;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, w, h, (ctx) => {
    for (let x = 1; x < w - 1; x++) {
      const t = x / w, along = Math.min(1, t * 1.25) ** 2 * Math.min(1, (1 - t) * 5), g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0.08, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, `rgba(255,255,255,${along})`);
      g.addColorStop(0.92, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 1, h);
    }
  });
}
