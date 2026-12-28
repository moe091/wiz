import type Phaser from 'phaser';

export interface FloatTextStyle {
  readonly color: string;
  readonly size: number;
  readonly stroke?: string;
  /** How far it goes up before it is gone (px). Negative: down. */
  readonly rise?: number;
}

/** A word or number that pops up in the level, drifts away and fades. */
export function floatText(scene: Phaser.Scene, x: number, y: number, text: string, style: FloatTextStyle): void {
  const { color, size, stroke = '#000', rise = 28 + size / 2 } = style;
  const t = scene.add
    .text(x, y, text, { fontFamily: 'monospace', fontSize: `${size}px`, fontStyle: 'bold', color, stroke, strokeThickness: size / 5 })
    .setOrigin(0.5, 1)
    .setDepth(20)
    .setResolution(2) // the camera zooms in on it
    .setScale(1.7);
  scene.tweens.add({ targets: t, scale: 1, duration: 140, ease: 'Quad.easeOut' });
  scene.tweens.add({ targets: t, y: y - rise, alpha: 0, duration: 900, ease: 'Quad.easeIn', onComplete: () => t.destroy() });
}
