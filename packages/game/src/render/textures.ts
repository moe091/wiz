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
