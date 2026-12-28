import { Button, SPELL_SLOTS, SUBPX, TICK_RATE } from '@wiz/sim';
import type { FrameResult } from '../core/GameLoop.js';
import { OnlineSession } from '../core/OnlineSession.js';
import type { GameScene, SceneLayer } from '../render/GameScene.js';

const BUTTONS: [number, string][] = [
  [Button.Left, '←'], [Button.Right, '→'], [Button.Up, '↑'], [Button.Down, '↓'],
  [Button.Jump, 'J'], [Button.Dash, 'D'], [Button.Levitate, 'L'], [Button.Cast1, '1'], [Button.Cast2, '2'], [Button.Cast3, '3'], [Button.Cast4, '4'], [Button.Cast5, '5'],
];

const pxs = (u: number): string => ((u * TICK_RATE) / SUBPX).toFixed(0).padStart(5);
const pxp = (u: number): string => (u / SUBPX).toFixed(1).padStart(7);

/** Text readout of loop and player state, refreshed ~15 times a second. */
export class Hud implements SceneLayer {
  private scene!: GameScene;
  private last = 0;
  private readonly recent: string[] = [];

  constructor(private readonly root: HTMLElement) {}

  create(scene: GameScene): void {
    this.scene = scene;
  }

  update({ view, events }: FrameResult): void {
    for (const e of events) {
      this.recent.unshift(`${e.tick} p${e.player} ${e.type}`);
      if (this.recent.length > 6) this.recent.pop();
    }
    const now = performance.now();
    if (now - this.last < 66) return;
    this.last = now;

    const { loop, camera } = this.scene;
    const stepper = loop.stepper;
    const lines = [
      `fps ${this.scene.game.loop.actualFps.toFixed(0).padStart(3)}   tick ${view.tick}   tick cost ${(loop.stats.tickMs * 1000).toFixed(0)} µs`,
      `speed ×${stepper.timeScale}${stepper.paused ? '   PAUSED (N = step)' : ''}   zoom ${camera.currentZoom.toFixed(2)}` +
        `${loop.interpolate ? '' : '   no interp'}${camera.follow ? '' : '   no follow'}`,
    ];
    if (loop.session instanceof OnlineSession) {
      const n = loop.session.stats;
      lines.push(
        `net  rtt ${n.rttMs.toFixed(0)} ms   lead ${n.lead} t   slack ${n.slack.toFixed(1)}/${n.targetSlack} t (jitter ${n.slackJitter.toFixed(1)})`,
        `     clock ×${n.clockScale.toFixed(3)}   remote −${n.remoteDelay.toFixed(1)} t   mispredict ${n.mispredictions}/${n.snapshots}` +
          `   last fix ${n.lastCorrectionPx.toFixed(1)} px   resyncs ${n.resyncs}   skips ${n.skips}`,
        `     ↓ ${(n.bytesIn / 1024).toFixed(0)} KB  ↑ ${(n.bytesOut / 1024).toFixed(0)} KB`,
      );
    }
    view.localPlayerIds.forEach((id, slot) => {
      const f = loop.stats.lastInputs[slot];
      const held = BUTTONS.map(([bit, s]) => (f && f.buttons & bit ? s : '·')).join(' ');
      lines.push(`input p${id} ${held}   aim ${f?.aim ?? 0}`);
    });

    for (const id of view.localPlayerIds) {
      const p = view.players.get(id)?.state;
      if (!p) continue;
      const cfg = view.statsOf(p);
      const mana = Math.round((p.mana / cfg.maxMana) * 20);
      lines.push(
        '',
        `p${id} pos  ${pxp(p.x)} ${pxp(p.y)} px`,
        `   vel  ${pxs(p.vx)} ${pxs(p.vy)} px/s`,
        `   ground ${p.grounded ? `yes (solid ${p.groundId})` : 'no'}   coyote ${p.coyote}   buffer ${p.jumpBuffer}`,
        `   dash ${p.dashTicks > 0 ? `active ${p.dashTicks}` : p.dashCooldown > 0 ? `cooldown ${p.dashCooldown}` : 'ready'}` +
          `   drop ${p.dropTicks}${p.levitating ? '   LEVITATING' : ''}`,
        `   mana [${'█'.repeat(mana)}${' '.repeat(20 - mana)}] ${p.mana}` + (p.manaDelay > 0 ? `  regen in ${p.manaDelay}` : ''),
        `   hp ${p.hp}/${cfg.maxHp}${p.respawnTicks > 0 ? `   DEAD (respawn in ${p.respawnTicks})` : ''}${p.spawnProtect > 0 ? '   protected' : ''}` +
          `   K/D ${p.kills}/${p.deaths}`,
        `   ${SPELL_SLOTS.map((s, i) => `slot ${i + 1} ${p[s.spell] < 0 ? 'empty' : p[s.cooldown] > 0 ? `cd ${p[s.cooldown]}` : 'ready'}`).join('   ')}` +
          (p.castSlot >= 0 ? `   casting ${p.castTicks}` : ''),
      );
    }
    if (this.recent.length) lines.push('', ...this.recent.map((e) => `  ${e}`));
    this.root.textContent = lines.join('\n');
  }
}
